use serde_json::Value;
use sqlx::{sqlite::SqliteConnectOptions, Connection, SqliteConnection};
use tauri::Manager;

pub(crate) async fn connect(path: &std::path::Path) -> Result<SqliteConnection, String> {
    let opts = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .foreign_keys(true);
    SqliteConnection::connect_with(&opts).await.map_err(err)
}
pub(crate) async fn open(path: &std::path::Path) -> Result<SqliteConnection, String> {
    let mut db = connect(path).await?;
    let v: i64 = sqlx::query_scalar("PRAGMA user_version")
        .fetch_one(&mut db)
        .await
        .map_err(err)?;
    match v {
        0 => {
            sqlx::raw_sql(include_str!("../../database/schema.sql"))
                .execute(&mut db)
                .await
                .map_err(err)?;
        }
        1 | 2 => (),
        _ => return Err("Unsupported database version".into()),
    }
    let mut tx = db.begin().await.map_err(err)?;
    if v == 1 {
        sqlx::raw_sql(include_str!("../../database/multiple_visits.sql"))
            .execute(&mut *tx).await.map_err(err)?;
    }
    // Existing workspaces gain an empty expense ledger on first open.
    sqlx::query("CREATE TABLE IF NOT EXISTS Expenses (
        payload TEXT NOT NULL CHECK(json_valid(payload)),
        id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.id')) VIRTUAL UNIQUE NOT NULL,
        paise INTEGER GENERATED ALWAYS AS (json_extract(payload,'$.paise')) VIRTUAL NOT NULL
        CHECK(typeof(paise)='integer' AND paise>0)
    )").execute(&mut *tx).await.map_err(err)?;
    let numeric_staff: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM Staff WHERE id <> '' AND id NOT GLOB '*[^0-9]*')"
    ).fetch_one(&mut *tx).await.map_err(err)?;
    sqlx::raw_sql("CREATE INDEX IF NOT EXISTS visit_summary ON Attendance(receipt,mid,date);
        CREATE INDEX IF NOT EXISTS visit_member ON Attendance(mid,date);
        CREATE INDEX IF NOT EXISTS member_phone ON Members(phone);
        CREATE INDEX IF NOT EXISTS member_name ON Members(name COLLATE NOCASE);
        CREATE INDEX IF NOT EXISTS enrollment_member ON Receipts(mid,end);")
        .execute(&mut *tx).await.map_err(err)?;
    if numeric_staff {
        sqlx::raw_sql(include_str!("../../database/staff_ids.sql"))
            .execute(&mut *tx).await.map_err(err)?;
    }
    let upgraded: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='session_milestone')"
    ).fetch_one(&mut *tx).await.map_err(err)?;
    if !upgraded {
        // Old channel settings are not permission to enable new WhatsApp events.
        sqlx::raw_sql("DROP TRIGGER IF EXISTS welcome_message;
            DROP TRIGGER IF EXISTS attendance_message;
            DROP TRIGGER IF EXISTS withdraw_permission;
            DROP VIEW IF EXISTS message_context;
            DROP TABLE IF EXISTS automatic_channels;")
            .execute(&mut *tx).await.map_err(err)?;
    }
    // Reinstall the view once, including on workspaces with the old milestone trigger.
    let old_context: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='view' AND name='message_context' AND instr(sql,'package_sessions')=0)"
    ).fetch_one(&mut *tx).await.map_err(err)?;
    if old_context {
        sqlx::query("DROP VIEW message_context").execute(&mut *tx).await.map_err(err)?;
    }
    sqlx::raw_sql(include_str!("messaging.sql")).execute(&mut *tx).await.map_err(err)?;
    if !upgraded {
        sqlx::query("UPDATE outbox SET state='skipped',result='Previous messaging configuration retired' WHERE state IN ('sending','queued','retry','failed','unknown')")
            .execute(&mut *tx).await.map_err(err)?;
    }
    tx.commit().await.map_err(err)?;
    Ok(db)
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub(crate) fn path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(err)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join("academy.sqlite3"))
}

#[tauri::command]
pub async fn load_local(app: tauri::AppHandle) -> Result<Option<Value>, String> {
    let file = path(&app)?;
    let mut db = open(&file).await?;
    let state = read_mode(&mut db,true).await?;
    if state.is_some() {
        crate::backups::weekly(&mut db, &file).await;
    }
    Ok(state)
}
#[cfg(test)]
async fn read(db: &mut SqliteConnection) -> Result<Option<Value>, String> {read_mode(db,false).await}
async fn read_mode(db: &mut SqliteConnection,compact:bool) -> Result<Option<Value>, String> {
    let mut tx = db.begin().await.map_err(err)?;
    let Some(meta): Option<String> = sqlx::query_scalar("SELECT meta FROM workspace WHERE id=1")
        .fetch_optional(&mut *tx)
        .await
        .map_err(err)?
    else {
        return Ok(None);
    };
    let mut state: Value = serde_json::from_str(&meta).map_err(err)?;
    macro_rules! load {
        ($table:literal) => {{
            let raw: String = sqlx::query_scalar(concat!(
                "SELECT json_group_array(json(payload)) FROM (SELECT payload FROM ",
                $table,
                " ORDER BY rowid DESC)"
            ))
            .fetch_one(&mut *tx)
            .await
            .map_err(err)?;
            state["tables"][$table] = serde_json::from_str(&raw).map_err(err)?;
        }};
    }
    if compact {
        let raw:String=sqlx::query_scalar("SELECT json_group_array(json(doc)) FROM (
            SELECT CASE WHEN length(json_extract(payload,'$.photo'))>0 THEN json_set(payload,'$.photo','local-photo:'||id) ELSE payload END doc FROM Members ORDER BY rowid DESC)")
            .fetch_one(&mut *tx).await.map_err(err)?;
        state["tables"]["Members"]=serde_json::from_str(&raw).map_err(err)?;
        let raw:String=sqlx::query_scalar("SELECT json_group_array(json(doc)) FROM (SELECT json_remove(payload,'$.member.photo') doc FROM Receipts ORDER BY rowid DESC)")
            .fetch_one(&mut *tx).await.map_err(err)?;
        state["tables"]["Receipts"]=serde_json::from_str(&raw).map_err(err)?;
        state["tables"]["VisitStats"]=crate::visits::summary(&mut tx).await?;
    }else{
        load!("Members");
        load!("Receipts");
        load!("Attendance");
    }
    load!("Staff");
    load!("Courses");
    load!("Users");
    load!("Enquiries");
    load!("StaffAttendance");
    load!("Company");
    load!("Sales");
    load!("Expenses");
    load!("Days");
    load!("Timings");
    load!("Ratings");
    load!("Services");
    load!("BalanceHistory");
    tx.commit().await.map_err(err)?;
    Ok(Some(state))
}

#[tauri::command]
pub async fn collection_totals(app:tauri::AppHandle,uid:String,today:String)->Result<Value,String>{
    let mut db=connect(&path(&app)?).await?;
    let admin:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM Users WHERE id=? AND role='Admin')")
        .bind(uid).fetch_one(&mut db).await.map_err(err)?;
    if !admin{return Err("Administrator required".into());}
    collections(&mut db,&today).await
}

async fn collections(db:&mut SqliteConnection,today:&str)->Result<Value,String>{
    let raw:String=sqlx::query_scalar("WITH entries AS (
        SELECT p.value->>'date' AS day,cast(round((p.value->>'paid')*100) AS INTEGER) AS amount,
            p.value->>'executive' AS agent,0 AS source FROM Receipts r,json_each(r.payload,'$.payments') p
            WHERE json_extract(r.payload,'$.voided') IS NULL AND (NOT coalesce(json_extract(r.payload,'$.cancel'),0)
            OR json_extract(r.payload,'$.cancellation') IS NOT NULL OR json_extract(r.payload,'$.refund') IS NOT NULL)
        UNION ALL SELECT date,cast(round(paid*100) AS INTEGER),executive,1 FROM BalanceHistory
        UNION ALL SELECT date,cast(round(total*100) AS INTEGER),json_extract(payload,'$.executive'),2 FROM Sales)
        SELECT json_group_array(json_object('date',day,'paise',total,'source',source,'executive',executive,'count',n))
        FROM (SELECT day,source,coalesce(nullif(trim(agent),''),'Unassigned') executive,sum(amount) total,count(*) n
        FROM entries WHERE day<>'' AND day<=? AND amount<>0 GROUP BY day,source,executive)")
        .bind(today).fetch_one(db).await.map_err(err)?;
    serde_json::from_str(&raw).map_err(err)
}

#[tauri::command]
pub async fn save_local(
    app: tauri::AppHandle,
    meta: Value,
    changes: Value,
    expected: i64,
) -> Result<(), String> {
    let notify = ["Attendance","Staff","Enquiries","Members","Receipts"].iter().any(|k|changes.get(*k).is_some());
    write(&mut open(&path(&app)?).await?, meta, changes, expected).await?;
    if notify {
        crate::messaging::WAKE.notify_one();
    }
    Ok(())
}
pub(crate) async fn check_package(db: &mut SqliteConnection, id: &str) -> Result<(), String> {
    let conflict: bool = sqlx::query_scalar(
        "SELECT count(*) > 1 FROM Receipts r
         WHERE r.mid=(SELECT mid FROM Receipts WHERE id=?)
           AND r.end>=date('now','localtime') AND NOT coalesce(json_extract(r.payload,'$.cancel'),0)
           AND CAST(json_extract(r.payload,'$.sessions') AS INTEGER) >
               (SELECT count(*) FROM Attendance a WHERE a.receipt=r.id)"
    ).bind(id).fetch_one(db).await.map_err(err)?;
    if conflict {
        return Err("Complete the existing package first. Only one active or scheduled package is allowed.".into());
    }
    Ok(())
}

async fn write(
    db: &mut SqliteConnection,
    meta: Value,
    changes: Value,
    expected: i64,
) -> Result<(), String> {
    let mut tx = db.begin().await.map_err(err)?;
    sqlx::query("PRAGMA defer_foreign_keys=ON")
        .execute(&mut *tx)
        .await
        .map_err(err)?;
    let old: Option<i64> =
        sqlx::query_scalar("SELECT json_extract(meta,'$.version') FROM workspace WHERE id=1")
            .fetch_optional(&mut *tx)
            .await
            .map_err(err)?;
    if old.unwrap_or(-1) != expected {
        return Err("Workspace changed. Reopen the app.".into());
    }
    let partial=old.is_some() && changes["_partial"]==true;
    if old.is_some() {
        if let Some(users) = changes.get("Users") {
            crate::accounts::authorize(&mut tx, users, &changes["_accountProof"]).await?;
        }
    }
    if partial && changes.get("Attendance").is_some(){return Err("Use individual visit commands".into());}
    let mut packages = Vec::<String>::new();
    if let Some(receipts) = changes.get("Receipts").filter(|_| old.is_some()) {
        // Check new or extended packages without blocking payments on legacy overlaps.
        packages = sqlx::query_scalar(
            "SELECT i.value->>'id' FROM json_each(?) i LEFT JOIN Receipts r ON r.id=i.value->>'id'
             WHERE r.id IS NULL OR r.end < (i.value->>'end') OR r.mid IS NOT (i.value->>'mid')
                OR CAST(i.value->>'sessions' AS INTEGER) > CAST(r.payload->>'sessions' AS INTEGER)"
        ).bind(receipts.to_string()).fetch_all(&mut *tx).await.map_err(err)?;
        // Preserve historical closures and require admin verification for deletions.
        let invalid: bool = sqlx::query_scalar("WITH incoming AS (SELECT value AS doc,json_extract(value,'$.id') AS id FROM json_each(?))
            SELECT CASE WHEN ? THEN 0 ELSE EXISTS(SELECT id FROM Receipts EXCEPT SELECT id FROM incoming) END
            OR EXISTS(SELECT 1 FROM incoming i LEFT JOIN Receipts r ON i.id=r.id WHERE
              json_extract(i.doc,'$.cancel','$.refund','$.cancellation','$.voided') IS NOT
              json_extract(coalesce(r.payload,'{}'),'$.cancel','$.refund','$.cancellation','$.voided')
              OR json_array_length(i.doc,'$.payments') < json_array_length(r.payload,'$.payments')
              OR (json_extract(r.payload,'$.cancel') AND json_extract(i.doc,'$.payments') IS NOT json_extract(r.payload,'$.payments')))").bind(receipts.to_string()).bind(partial).fetch_one(&mut *tx).await.map_err(err)?;
        if invalid {return Err("Use the administrator receipt actions.".into());}
    }
    if let Some(members) = changes.get("Members").filter(|_|!partial) {
        let missing: i64 = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM Members WHERE id NOT IN (SELECT json_extract(value,'$.id') FROM json_each(?) WHERE json_extract(value,'$.id') IS NOT NULL))")
            .bind(members.to_string()).fetch_one(&mut *tx).await.map_err(err)?;
        if missing != 0 { return Err("Use password-confirmed permanent deletion.".into()); }
    }
    sqlx::query("INSERT OR REPLACE INTO workspace(id,meta) VALUES(1,?)")
        .bind(meta.to_string())
        .execute(&mut *tx)
        .await
        .map_err(err)?;
    macro_rules! save { ($table:literal) => {{
        if let Some(rows)=changes.get($table){
            if !rows.is_array(){return Err("Invalid table".into())}
            let raw=rows.to_string();
            sqlx::query(concat!("DELETE FROM ",$table," WHERE id NOT IN (SELECT json_extract(value,'$.id') FROM json_each(?))")).bind(&raw).execute(&mut *tx).await.map_err(err)?;
            sqlx::query(concat!("INSERT INTO ",$table,"(payload) SELECT value FROM json_each(?) WHERE true ORDER BY key DESC ON CONFLICT(id) DO UPDATE SET payload=excluded.payload WHERE payload<>excluded.payload")).bind(raw).execute(&mut *tx).await.map_err(err)?;
        }
    }} }
    if partial {
        if let Some(rows)=changes["Members"].as_array(){
            for m in rows {
                let mut doc=m.clone();
                if m["photo"].as_str().is_some_and(|s|s.starts_with("local-photo:")){
                    let photo:Option<String>=sqlx::query_scalar("SELECT json_extract(payload,'$.photo') FROM Members WHERE id=?")
                        .bind(m["id"].as_str()).fetch_one(&mut *tx).await.map_err(err)?;
                    doc["photo"]=photo.into();
                }
                sqlx::query("INSERT INTO Members(payload) VALUES(?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload")
                    .bind(doc.to_string()).execute(&mut *tx).await.map_err(err)?;
            }
        }
        if let Some(rows)=changes["Receipts"].as_array(){
            for r in rows {
                sqlx::query("UPDATE Attendance SET payload=json_set(Attendance.payload,'$.teacher',r.teacher,'$.slot',json_extract(r.payload,'$.slot'),'$.instructor',json_extract(r.payload,'$.instructor')) FROM Receipts r WHERE Attendance.receipt=r.id AND r.id=? AND Attendance.teacher IS NULL AND r.teacher IS NOT NULL")
                    .bind(r["id"].as_str()).execute(&mut *tx).await.map_err(err)?;
                sqlx::query("INSERT INTO Receipts(payload) VALUES(json_remove(?,'$.member.photo')) ON CONFLICT(id) DO UPDATE SET payload=CASE WHEN json_type(Receipts.payload,'$.member.photo') IS NULL THEN excluded.payload ELSE json_set(excluded.payload,'$.member.photo',json_extract(Receipts.payload,'$.member.photo')) END")
                    .bind(r.to_string()).execute(&mut *tx).await.map_err(err)?;
            }
        }
        if let Some(pair)=changes["_staffRename"].as_array().filter(|p|p.len()==2){
            sqlx::query("UPDATE Attendance SET payload=json_set(payload,'$.teacher',?) WHERE teacher=?")
                .bind(pair[1].as_str()).bind(pair[0].as_str()).execute(&mut *tx).await.map_err(err)?;
        }
    }else{
        save!("Members");
        save!("Receipts");
        save!("Attendance");
    }
    for id in packages {
        check_package(&mut tx, &id).await?;
    }
    save!("Staff");
    save!("Courses");
    save!("Users");
    save!("Enquiries");
    save!("StaffAttendance");
    save!("Company");
    save!("Sales");
    save!("Expenses");
    save!("Days");
    save!("Timings");
    save!("Ratings");
    save!("Services");
    save!("BalanceHistory");
    if let Some(registration) = changes.get("_registration") {
        crate::messaging::queue_documents(&mut tx, registration).await?;
    }
    tx.commit().await.map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn one_package_until_finished() {
        tauri::async_runtime::block_on(async {
            let mut db = open(std::path::Path::new(":memory:")).await.unwrap();
            write(&mut db, json!({"version":1}), json!({"Members":[{"id":"1"}],
                "Receipts":[{"id":"1","mid":"1","sessions":1,"end":"2098-01-01"}]}), -1).await.unwrap();
            let next = json!({"_partial":true,"Receipts":[{"id":"2","mid":"1","sessions":2,
                "start":"2099-01-01","end":"2099-02-01"}]});
            assert!(write(&mut db, json!({"version":2}), next.clone(), 1).await.unwrap_err().contains("existing package"));
            sqlx::query("INSERT INTO Attendance(payload) VALUES(json_object('id','1','mid','1','receipt','1','date','2020-01-01'))")
                .execute(&mut db).await.unwrap();
            write(&mut db, json!({"version":2}), next, 1).await.unwrap();
        });
    }

    #[test]
    fn compact_registration(){
        tauri::async_runtime::block_on(async {
            let mut db=open(std::path::Path::new(":memory:")).await.unwrap();
            write(&mut db,json!({"version":1}),json!({"Members":[{"id":"1","photo":"data:abc"}]}),-1).await.unwrap();
            let patch=json!({"_partial":true,"Members":[{"id":"2","photo":"data:def"}],"Receipts":[{"id":"20","mid":"2","payments":[],"member":{"photo":"data:def"}}]});
            write(&mut db,json!({"version":2}),patch,1).await.unwrap();
            let light=read_mode(&mut db,true).await.unwrap().unwrap();
            assert_eq!(light["tables"]["Members"][0]["photo"],"local-photo:2");
            assert!(light["tables"]["Receipts"][0]["member"]["photo"].is_null());
            assert!(light["tables"]["Attendance"].is_null());
            assert_eq!(light["tables"]["VisitStats"],json!([]));
            let edit=json!({"_partial":true,"Members":[{"id":"2","photo":"local-photo:2","name":"Edited"}],"Receipts":[{"id":"20","mid":"2","payments":[{"paid":10}]}]});
            write(&mut db,json!({"version":3}),edit,2).await.unwrap();
            let full=read(&mut db).await.unwrap().unwrap();
            assert_eq!(full["tables"]["Members"][0]["photo"],"data:def");
            assert_eq!(full["tables"]["Members"][1]["photo"],"data:abc");
            assert_eq!(full["tables"]["Receipts"][0]["payments"][0]["paid"],10);
            sqlx::query(r#"UPDATE Receipts SET payload=json_set(payload,'$.payments',json('[{"date":"2026-01-01","paid":15},{"date":"2026-01-01","paid":25}]'))"#).execute(&mut db).await.unwrap();
            let report=collections(&mut db,"2026-01-02").await.unwrap();
            assert_eq!(report[0]["paise"],4000);
            assert_eq!(report[0]["count"],2);
        });
    }
    #[test]
    fn storage_roundtrip() {
        tauri::async_runtime::block_on(async {
            let mut db = open(std::path::Path::new(":memory:")).await.unwrap();
            let rows = json!({"Expenses":[{"id":"20","category":"Rent","date":"2026-04-01","paise":150050}],"Members":[{"id":"1000","name":"Sample"}],"Staff":[{"id":"1"}],"StaffAttendance":[{"id":"2","staffId":"ST100IN","code":"VA-ST-100"}],
                "Courses":[{"id":"1"}],"Receipts":[{"id":"1","mid":"1000","course":"1","teacher":"1","payments":[{"paid":25}]}],
                "Attendance":[{"id":"1","receipt":"1","teacher":"1","date":"2026-12-21","mid":"1000"}]});
            write(&mut db,json!({"version":1}),rows.clone(),-1).await.unwrap();
            assert!(write(&mut db,json!({"version":2}),json!({}),0).await.is_err());
            assert!(write(&mut db,json!({"version":2}),json!({"Members":[]}),1).await.is_err());
            let state = read(&mut db).await.unwrap().unwrap();
            assert_eq!(state["version"],1);
            assert_eq!(state["tables"]["Members"],rows["Members"]);
            assert_eq!(state["tables"]["Expenses"],rows["Expenses"]);
            assert!(write(&mut db,json!({"version":2}),json!({"Expenses":[{"id":"21","paise":-1}]}),1).await.is_err());
            assert_eq!(read(&mut db).await.unwrap().unwrap()["tables"]["Expenses"],rows["Expenses"]);
            assert_eq!(state["tables"]["StaffAttendance"],rows["StaffAttendance"]);
            let cents:i64=sqlx::query_scalar("SELECT paise FROM payments").fetch_one(&mut db).await.unwrap();
            assert_eq!(cents,2500);
        });
    }
    #[test]
    #[ignore = "requires imported local records"]
    fn verify_import_copy() {
        tauri::async_runtime::block_on(async {
            let path=std::path::Path::new("../database/Vardhana.sqlite3");
            let mut db=open(path).await.unwrap();
            let state=read(&mut db).await.unwrap().unwrap();
            assert_eq!(state["tables"]["Attendance"].as_array().unwrap().len(),18169);
            assert_eq!(state["tables"]["Members"].as_array().unwrap().len(),1797);
            let mut scratch=open(std::path::Path::new(":memory:")).await.unwrap();
            write(&mut scratch,json!({"version":1}),state["tables"].clone(),-1).await.unwrap();
            let saved=read(&mut scratch).await.unwrap().unwrap();
            assert_eq!(saved["tables"],state["tables"]);
        });
    }
}
