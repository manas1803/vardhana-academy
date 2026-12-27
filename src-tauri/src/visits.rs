use crate::storage::{connect, path};
use serde_json::{json, Value};
use sqlx::{Connection, SqliteConnection};
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
pub async fn member_photo(app: tauri::AppHandle, mid: String) -> Result<Option<String>, String> {
    sqlx::query_scalar("SELECT json_extract(payload,'$.photo') FROM Members WHERE id=?")
        .bind(mid)
        .fetch_one(&mut connect(&path(&app)?).await?)
        .await
        .map_err(err)
}

#[tauri::command]
pub async fn check_in(app: tauri::AppHandle, request: Value) -> Result<Value, String> {
    let result = scan(&mut connect(&path(&app)?).await?, request).await?;
    crate::messaging::WAKE.notify_one();
    Ok(result)
}

async fn scan(db: &mut SqliteConnection, req: Value) -> Result<Value, String> {
    let mut tx = db.begin().await.map_err(err)?;
    let mid = req["mid"].as_str().ok_or("Missing MID")?;
    let date = req["date"].as_str().ok_or("Missing date")?;
    let (name,inactive,valid):(String,bool,bool)=sqlx::query_as("SELECT name,coalesce(json_extract(payload,'$.inactive'),0),coalesce(date(?,'+0 days')=? AND ?<=date('now','localtime'),0) FROM Members WHERE id=?")
        .bind(date).bind(date).bind(date).bind(mid).fetch_optional(&mut *tx).await.map_err(err)?.ok_or("Member not found. Check the code or contact reception.")?;
    if inactive {
        return Err("This member is inactive. Contact reception.".into());
    }
    if !valid {
        return Err("Choose a valid attendance date.".into());
    }
    if let Some(card) = req["card"].as_str() {
        let found:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM Receipts WHERE mid=? AND (id=? OR json_extract(payload,'$.cardId')=?))")
        .bind(mid).bind(card).bind(card).fetch_one(&mut *tx).await.map_err(err)?;
        if !found {
            return Err("Member card not found.".into());
        }
    }
    let records:Vec<(String,i64)>=sqlx::query_as("SELECT json_remove(payload,'$.member','$.payments'),
        (SELECT count(*) FROM Attendance a WHERE a.receipt=r.id)
        FROM Receipts r WHERE mid=? AND start<=? AND end>=? AND NOT coalesce(json_extract(payload,'$.cancel'),0)")
        .bind(mid).bind(date).bind(date).fetch_all(&mut *tx).await.map_err(err)?;
    if records.is_empty() {
        let expired:bool=sqlx::query_scalar("SELECT coalesce(max(end)<?,0) FROM Receipts WHERE mid=? AND NOT coalesce(json_extract(payload,'$.cancel'),0)")
            .bind(date).bind(mid).fetch_one(&mut *tx).await.map_err(err)?;
        return Err(if expired {
            "Membership expired. Contact reception."
        } else {
            "No active course for this date. Contact reception."
        }
        .into());
    }
    let mut eligible = Vec::new();
    for (raw, n) in records {
        let r: Value = serde_json::from_str(&raw).map_err(err)?;
        let sessions = r["sessions"]
            .as_i64()
            .or_else(|| r["sessions"].as_str()?.parse().ok())
            .unwrap_or(0);
        if sessions > n {
            eligible.push((r, n, sessions - n - 1));
        }
    }
    if eligible.is_empty() {
        return Err("No sessions remaining. Contact reception.".into());
    }
    let (r, n, left) = if eligible.len() == 1 {
        eligible.pop().unwrap()
    } else {
        eligible
            .into_iter()
            .find(|(r, _, _)| r["id"] == req["receipt"])
            .ok_or("Multiple courses available")?
    };
    let (id,time):(String,String)=sqlx::query_as("UPDATE workspace SET meta=json_set(meta,'$.next',json_extract(meta,'$.next')+1,'$.version',json_extract(meta,'$.version')+1) WHERE id=1 AND json_extract(meta,'$.version')=? RETURNING cast(json_extract(meta,'$.next')-1 AS TEXT),time('now','localtime')")
        .bind(req["expected"].as_i64()).fetch_optional(&mut *tx).await.map_err(err)?.ok_or("Workspace changed. Reopen the app.")?;
    let mut a = json!({"id":id,"mid":mid,"name":name,"receipt":r["id"],"date":date,"inTime":time,"sessionsLeft":left,"recordedAt":req["now"],"teacher":r["teacher"],"instructor":r["instructor"],"slot":r["slot"]});
    if left == 0 {
        a["milestone"] = json!("finished");
    } else if left == 4 || (left < 4 && n == 0) {
        a["milestone"] = json!("low");
    }
    sqlx::query("INSERT INTO Attendance(payload) VALUES(?)")
        .bind(a.to_string())
        .execute(&mut *tx)
        .await
        .map_err(err)?;
    tx.commit().await.map_err(err)?;
    Ok(json!({"visit":a,"end":r["end"],"used":n+1}))
}

pub async fn summary(db: &mut SqliteConnection) -> Result<Value, String> {
    let raw:String=sqlx::query_scalar("SELECT json_group_array(json_object('mid',mid,'receipt',receipt,'used',used,'date',last,'today',today,'linked',linked)) FROM (
        SELECT mid,receipt,count(*) used,max(date) last,sum(date=date('now','localtime')) today,receipt IS NOT NULL OR sourceCourse IS NOT NULL linked FROM Attendance GROUP BY receipt,mid,sourceCourse IS NOT NULL AND receipt IS NULL)")
        .fetch_one(db).await.map_err(err)?;
    serde_json::from_str(&raw).map_err(err)
}

#[tauri::command]
pub async fn remove_visit(
    app: tauri::AppHandle,
    id: String,
    expected: i64,
    uid: String,
) -> Result<Value, String> {
    let mut db = connect(&path(&app)?).await?;
    let mut tx = db.begin().await.map_err(err)?;
    let changed=sqlx::query("UPDATE workspace SET meta=json_set(meta,'$.version',?+1) WHERE id=1 AND json_extract(meta,'$.version')=? AND EXISTS(SELECT 1 FROM Users WHERE id=? AND role='Admin')")
        .bind(expected).bind(expected).bind(uid).execute(&mut *tx).await.map_err(err)?;
    if changed.rows_affected() != 1 {
        return Err("Administrator required or workspace changed.".into());
    }
    let removed = sqlx::query("DELETE FROM Attendance WHERE id=? AND coalesce(sourceCourse,'')=''")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(err)?;
    if removed.rows_affected() != 1 {
        return Err("Cannot remove this visit.".into());
    }
    let result = summary(&mut tx).await?;
    tx.commit().await.map_err(err)?;
    Ok(result)
}

#[tauri::command]
pub async fn history(app: tauri::AppHandle, request: Value) -> Result<Value, String> {
    history_rows(&mut connect(&path(&app)?).await?, request).await
}
async fn history_rows(db: &mut SqliteConnection, req: Value) -> Result<Value, String> {
    let mut tx = db.begin().await.map_err(err)?;
    if req["directory"] == true {
        let q = req["q"].as_str().unwrap_or("").trim().to_lowercase();
        let page = req["page"].as_i64().unwrap_or(0).clamp(0, 1_000_000_000);
        let admin: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM Users WHERE id=? AND role='Admin')")
                .bind(req["uid"].as_str())
                .fetch_one(&mut *tx)
                .await
                .map_err(err)?;
        let active = match (admin, req["filter"].as_str()) {
            (false, _) | (_, Some("enabled")) => 0,
            (_, Some("inactive")) => 1,
            _ => -1,
        };
        macro_rules! directory{
            ($prefix:literal,$suffix:literal)=>{
                sqlx::query_scalar(concat!($prefix," FROM Members WHERE (?=-1 OR coalesce(json_extract(payload,'$.inactive'),0)=?)
                    AND (?='' OR instr(id,?) OR instr(lower(name),?) OR instr(phone,?)) ",$suffix))
                    .bind(active).bind(active).bind(&q).bind(&q).bind(&q).bind(&q)
            }
        }
        let total: i64 = directory!("SELECT count(*)", "")
            .fetch_one(&mut *tx)
            .await
            .map_err(err)?;
        let ids: Vec<String> = directory!("SELECT id", "ORDER BY rowid DESC LIMIT ? OFFSET ?")
            .bind(if page > 0 { 8 } else { -1 })
            .bind((page.max(1) - 1) * 8)
            .fetch_all(&mut *tx)
            .await
            .map_err(err)?;
        tx.commit().await.map_err(err)?;
        return Ok(json!({"ids":ids,"total":total,"prior":{}}));
    }
    let start = req["from"].as_str().filter(|s| !s.is_empty()).unwrap_or("");
    let end = req["to"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or("9999-12-31");
    let q = req["q"].as_str().unwrap_or("").trim().to_lowercase();
    macro_rules! where_sql {()=>{" FROM Attendance a WHERE a.date BETWEEN ? AND ? AND
        ((a.receipt IS NULL AND coalesce(a.sourceCourse,'')<>'') OR EXISTS(
            SELECT 1 FROM Receipts r WHERE r.id=a.receipt AND json_extract(r.payload,'$.voided') IS NULL
            AND (NOT coalesce(json_extract(r.payload,'$.cancel'),0) OR json_extract(r.payload,'$.cancellation') IS NOT NULL OR json_extract(r.payload,'$.refund') IS NOT NULL)))
        AND (?='' OR instr(lower(a.mid),?) OR instr(lower(json_extract(a.payload,'$.name')),?) OR instr(a.receipt,?) OR instr((SELECT phone FROM Members WHERE id=a.mid),?))"}}
    macro_rules! filtered {
        ($sql:expr) => {
            sqlx::query_scalar($sql)
                .bind(start)
                .bind(end)
                .bind(&q)
                .bind(&q)
                .bind(&q)
                .bind(&q)
                .bind(&q)
        };
    }
    let page = req["page"].as_i64().unwrap_or(0);
    let total: i64 = if page > 0 {
        filtered!(concat!("SELECT count(*)", where_sql!()))
            .fetch_one(&mut *tx)
            .await
            .map_err(err)?
    } else {
        0
    };
    let offset = (page.clamp(1, 1_000_000_000) - 1) * 8;
    let raw: String = filtered!(concat!(
        "SELECT json_group_array(json(payload)) FROM (SELECT a.payload",
        where_sql!(),
        " ORDER BY a.rowid DESC LIMIT ? OFFSET ?)"
    ))
    .bind(if page > 0 { 8 } else { -1 })
    .bind(offset)
    .fetch_one(&mut *tx)
    .await
    .map_err(err)?;
    let rows: Value = serde_json::from_str(&raw).map_err(err)?;
    let mut prior = json!({});
    if req["slot"] == true {
        let counts:Vec<(String,i64)>=sqlx::query_as("SELECT receipt,count(*) FROM Attendance WHERE date<? AND receipt IS NOT NULL GROUP BY receipt")
            .bind(start).fetch_all(&mut *tx).await.map_err(err)?;
        for (id, n) in counts {
            prior[id] = json!(n);
        }
    }
    tx.commit().await.map_err(err)?;
    Ok(json!({"rows":rows,"total":total,"prior":prior}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn indexed_scan_history() {
        tauri::async_runtime::block_on(async {
            let mut db = crate::storage::open(std::path::Path::new(":memory:"))
                .await
                .unwrap();
            sqlx::raw_sql(r#"
                INSERT INTO workspace VALUES(1,'{"version":1,"next":20001}');
                WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<10000)
                INSERT INTO Members(payload) SELECT json_object('id',cast(i AS TEXT),'name','Swimmer '||i) FROM n;
                INSERT INTO Receipts(payload) SELECT json_object('id',id,'mid',id,'start','2020-01-01','end','2099-01-01','sessions',6) FROM Members;
                INSERT INTO Attendance(payload) SELECT json_object('id',id,'mid',id,'receipt',id,'date','2020-01-01') FROM Members;
                ANALYZE;
            "#).execute(&mut db).await.unwrap();
            let mut req = json!({"mid":"5000","card":"5000","expected":1,"date":"2020-01-02"});
            let dir = history_rows(&mut db, json!({"directory":true,"page":2}))
                .await
                .unwrap();
            assert_eq!(dir["total"], 10000);
            assert_eq!(dir["ids"][0], "9992");
            let start = std::time::Instant::now();
            let result = scan(&mut db, req.clone()).await.unwrap();
            println!(
                "10k members/receipts/visits, in-memory scan transaction: {:?}",
                start.elapsed()
            );
            assert_eq!(result["visit"]["sessionsLeft"], 4);
            assert_eq!(result["visit"]["milestone"], "low");
            assert!(scan(&mut db, req.clone()).await.is_err());
            req["expected"] = json!(2);
            req["card"] = json!("5001");
            assert!(scan(&mut db, req.clone()).await.is_err());
            req["card"] = json!("5000");
            for i in 2..=5 {
                req["expected"] = json!(i);
                let result = scan(&mut db, req.clone()).await.unwrap();
                assert_eq!(result["visit"]["sessionsLeft"], 5 - i);
                if i == 5 {
                    assert_eq!(result["visit"]["milestone"], "finished");
                }
            }
            req["expected"] = json!(6);
            assert!(scan(&mut db, req).await.is_err());
            let result = history_rows(
                &mut db,
                json!({"page":2,"from":"2020-01-01","to":"2020-01-02"}),
            )
            .await
            .unwrap();
            assert_eq!(result["total"], 10005);
            assert_eq!(result["rows"].as_array().unwrap().len(), 8);
            let result = history_rows(
                &mut db,
                json!({"page":1,"q":"5000","from":"2020-01-02","slot":true}),
            )
            .await
            .unwrap();
            assert_eq!(result["total"], 5);
            assert_eq!(result["prior"]["5000"], 1);
            let stats = summary(&mut db).await.unwrap();
            assert_eq!(
                stats
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|r| r["mid"] == "5000")
                    .unwrap()["used"],
                6
            );
        });
    }
}
