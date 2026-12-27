use crate::{
    members::verify_admin,
    storage::{open, path},
};
use serde_json::{json, Value};
use sqlx::{Connection, SqliteConnection};

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
pub async fn adjust_receipt(
    app: tauri::AppHandle,
    uid: String,
    password: String,
    expected: i64,
    request: Value,
) -> Result<Value, String> {
    let mut db = open(&path(&app)?).await?;
    let mut tx = db.begin().await.map_err(err)?;
    verify_admin(&mut tx, &uid, &password).await?;
    let result = apply(&mut tx, &uid, expected, request).await?;
    tx.commit().await.map_err(err)?;
    Ok(result)
}

async fn apply(
    db: &mut SqliteConnection,
    uid: &str,
    expected: i64,
    request: Value,
) -> Result<Value, String> {
    let id = request["id"].as_str().ok_or("Missing receipt")?;
    let action = request["action"].as_str().ok_or("Missing action")?;
    let reason = request["reason"].as_str().unwrap_or("").trim();
    let method = request["method"].as_str().unwrap_or("");
    if reason.is_empty() || reason.chars().count() > 500 {
        return Err("Enter a reason (up to 500 characters).".into());
    }
    let (raw,login,date,at):(String,String,String,String)=sqlx::query_as("SELECT r.payload,json_extract(u.payload,'$.login'),date('now','localtime'),datetime('now','localtime') FROM Receipts r, Users u WHERE r.id=? AND u.id=? AND u.role='Admin'")
        .bind(id).bind(uid).fetch_one(&mut *db).await.map_err(err)?;
    let mut r: Value = serde_json::from_str(&raw).map_err(err)?;
    if !r["refund"].is_null()
        || !r["voided"].is_null()
        || (r["cancel"] == true && (r["cancellation"].is_null() || action == "cancellation"))
    {
        return Err("This receipt is already closed.".into());
    }
    let mut event = json!({"date":date,"at":at,"uid":uid,"by":login,"reason":reason});
    match action {
        "cancellation" | "voided" => {}
        "refund" => {
            if !matches!(method, "Cash" | "UPI" | "Card" | "Bank transfer") {
                return Err("Choose a refund method.".into());
            }
            let mut total = 0i64;
            for p in r["payments"].as_array().ok_or("Missing payment history")? {
                let paid = p["paid"]
                    .as_f64()
                    .or_else(|| p["paid"].as_str()?.parse().ok())
                    .ok_or("Invalid payment")?;
                if !paid.is_finite() || paid < 0.0 {
                    return Err("Invalid payment".into());
                }
                total = total
                    .checked_add((paid * 100.0).round() as i64)
                    .ok_or("Invalid payment total")?;
            }
            if total <= 0 || request["paise"].as_i64() != Some(total) {
                return Err("Only a full refund of all payments is allowed.".into());
            }
            event["paise"] = json!(total);
            event["method"] = json!(method);
        }
        _ => return Err("Unknown receipt action.".into()),
    }
    r["cancel"] = json!(true);
    r[action] = event;
    let changed=sqlx::query("UPDATE workspace SET meta=json_set(meta,'$.version',?+1) WHERE id=1 AND json_extract(meta,'$.version')=?")
        .bind(expected).bind(expected).execute(&mut *db).await.map_err(err)?;
    if changed.rows_affected() != 1 {
        return Err("Data changed. Reopen the application and review this receipt.".into());
    }
    sqlx::query("UPDATE Receipts SET payload=? WHERE id=?")
        .bind(r.to_string())
        .bind(id)
        .execute(&mut *db)
        .await
        .map_err(err)?;
    sqlx::query("UPDATE outbox SET state='skipped',result='Enrollment closed' WHERE receipt=? AND kind IN ('low','finished') AND state IN ('queued','retry','failed')").bind(id).execute(db).await.map_err(err)?;
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn full_refunds() {
        tauri::async_runtime::block_on(async {
            let mut db = open(std::path::Path::new(":memory:")).await.unwrap();
            sqlx::raw_sql(r#"
              INSERT INTO workspace VALUES(1,'{"version":3}');
              INSERT INTO Users(payload) VALUES('{"id":"1","role":"Admin","login":"AD100"}');
              INSERT INTO Members(payload) VALUES('{"id":"1"}');
              INSERT INTO Receipts(payload) VALUES('{"id":"10","mid":"1","total":4500,"payments":[{"paid":1000.35},{"paid":1999.65}]}'),('{"id":"11","mid":"1","payments":[]}');
            "#).execute(&mut db).await.unwrap();
            let mut cmd = json!({"id":"10","action":"refund","reason":"Requested","method":"UPI","paise":100000});
            assert!(apply(&mut db, "1", 3, cmd.clone()).await.is_err());
            cmd["action"] = json!("cancellation");
            let prior = apply(&mut db, "1", 3, cmd.clone()).await.unwrap();
            cmd["action"] = json!("refund");
            cmd["paise"] = json!(300000);
            assert!(apply(&mut db, "1", 3, cmd.clone()).await.is_err());
            let result = apply(&mut db, "1", 4, cmd.clone()).await.unwrap();
            assert_eq!(result["payments"], prior["payments"]);
            assert_eq!(result["refund"]["paise"], 300000);
            assert_eq!(result["cancellation"], prior["cancellation"]);
            assert!(apply(&mut db, "1", 5, cmd.clone()).await.is_err());
            cmd["action"] = json!("voided");
            assert!(apply(&mut db, "1", 5, cmd.clone()).await.is_err());
            cmd["id"] = json!("11");
            cmd["reason"] = json!(" ");
            assert!(apply(&mut db, "1", 5, cmd.clone()).await.is_err());
            cmd["reason"] = json!("Duplicate");
            assert_eq!(
                apply(&mut db, "1", 5, cmd).await.unwrap()["voided"]["by"],
                "AD100"
            );
        });
    }
}
