use crate::{
    members::verify_admin,
    storage::{open, path},
};
use serde_json::Value;
use sqlx::{Connection, SqliteConnection};

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
pub async fn delete_receipt_entry(
    app: tauri::AppHandle,
    uid: String,
    password: String,
    expected: i64,
    id: String,
    installment: Option<usize>,
) -> Result<Vec<Value>, String> {
    let mut db = open(&path(&app)?).await?;
    let mut tx = db.begin().await.map_err(err)?;
    verify_admin(&mut tx, &uid, &password).await?;
    let result = remove(&mut tx, expected, &id, installment).await?;
    tx.commit().await.map_err(err)?;
    Ok(result)
}

async fn remove(
    db: &mut SqliteConnection,
    expected: i64,
    id: &str,
    installment: Option<usize>,
) -> Result<Vec<Value>, String> {
    let raw:String=sqlx::query_scalar("SELECT payload FROM Receipts WHERE id=? AND NOT COALESCE(json_extract(payload,'$.cancel'),0)")
        .bind(id).fetch_one(&mut *db).await.map_err(err)?;
    let mut r: Value = serde_json::from_str(&raw).map_err(err)?;
    let mid = r["mid"].as_str().ok_or("Missing member")?.to_owned();
    if let Some(index) = installment {
        let payments = r["payments"].as_array_mut().ok_or("Missing payments")?;
        if index >= payments.len() {
            return Err("Payment not found.".into());
        }
        let removed = payments.remove(index);
        if index == 0 && r["registrationDate"].is_null() {
            r["registrationDate"] = removed["date"].clone();
        }
    } else {
        let blocked:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM Attendance WHERE receipt=?) OR EXISTS(SELECT 1 FROM outbox WHERE receipt=? AND state='sending')")
            .bind(id).bind(id).fetch_one(&mut *db).await.map_err(err)?;
        if blocked {
            return Err(
                "Check linked attendance or a message in progress before deleting this receipt."
                    .into(),
            );
        }
    }
    let changed=sqlx::query("UPDATE workspace SET meta=json_set(meta,'$.version',?+1) WHERE id=1 AND json_extract(meta,'$.version')=?")
        .bind(expected).bind(expected).execute(&mut *db).await.map_err(err)?;
    if changed.rows_affected() != 1 {
        return Err("Data changed. Reopen the application and review this receipt.".into());
    }
    if installment.is_some() {
        sqlx::query("UPDATE Receipts SET payload=? WHERE id=?")
            .bind(r.to_string())
            .bind(id)
            .execute(&mut *db)
            .await
            .map_err(err)?;
        return Ok(vec![r]);
    }
    // Cards issued for renewals use the first receipt number, even after a correction.
    let card:String=sqlx::query_scalar("SELECT coalesce(json_extract(payload,'$.cardId'),id) FROM Receipts WHERE mid=? ORDER BY CAST(id AS INTEGER) LIMIT 1")
        .bind(&mid).fetch_one(&mut *db).await.map_err(err)?;
    sqlx::query("DELETE FROM outbox WHERE receipt=?")
        .bind(id)
        .execute(&mut *db)
        .await
        .map_err(err)?;
    sqlx::query("DELETE FROM Receipts WHERE id=?")
        .bind(id)
        .execute(&mut *db)
        .await
        .map_err(err)?;
    let updated:Vec<String>=sqlx::query_scalar("UPDATE Receipts SET payload=json_set(payload,'$.cardId',?) WHERE id=(SELECT id FROM Receipts WHERE mid=? ORDER BY CAST(id AS INTEGER) LIMIT 1) RETURNING payload")
        .bind(card).bind(mid).fetch_all(&mut *db).await.map_err(err)?;
    updated
        .iter()
        .map(|raw| serde_json::from_str(raw).map_err(err))
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mistaken_entries() {
        tauri::async_runtime::block_on(async {
            let mut db = open(std::path::Path::new(":memory:")).await.unwrap();
            sqlx::raw_sql(r#"
              INSERT INTO workspace VALUES(1,'{"version":3}');
              INSERT INTO Users(payload) VALUES('{"id":"1","role":"Admin","login":"AD100"}');
              INSERT INTO Members(payload) VALUES('{"id":"1"}');
              INSERT INTO Receipts(payload) VALUES('{"id":"10","mid":"1","total":4500,"payments":[{"paid":1000.35},{"paid":1999.65}]}'),('{"id":"11","mid":"1","payments":[]}');
            "#).execute(&mut db).await.unwrap();

            assert!(remove(&mut db, 2, "10", None).await.is_err());
            assert!(remove(&mut db, 3, "10", Some(2)).await.is_err());
            let result = remove(&mut db, 3, "10", Some(1)).await.unwrap();
            assert_eq!(result[0]["payments"], serde_json::json!([{"paid":1000.35}]));
            let result = remove(&mut db, 4, "10", None).await.unwrap();
            assert_eq!(result[0]["id"], "11");
            assert_eq!(result[0]["cardId"], "10");
            assert!(remove(&mut db, 5, "10", None).await.is_err());
            sqlx::query(r#"INSERT INTO Attendance(payload) VALUES('{"id":"1","mid":"1","receipt":"11","date":"2026-12-27"}')"#).execute(&mut db).await.unwrap();
            assert!(remove(&mut db, 5, "11", None).await.is_err());
        });
    }
}
