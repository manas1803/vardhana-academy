use crate::storage::{open, path};
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::pbkdf2;
use serde_json::Value;
use sqlx::{Connection, SqliteConnection};
use std::num::NonZeroU32;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
pub async fn delete_member(
    app: tauri::AppHandle,
    mid: String,
    uid: String,
    password: String,
    expected: i64,
) -> Result<(), String> {
    let mut db = open(&path(&app)?).await?;
    remove(&mut db, &mid, &uid, &password, expected).await
}

pub(crate) async fn verify_admin(db: &mut SqliteConnection, uid: &str, password: &str) -> Result<(), String> {
    let invalid = "Incorrect administrator password.";
    let admin: String = sqlx::query_scalar("SELECT payload FROM Users WHERE id=? AND role='Admin'")
        .bind(uid)
        .fetch_optional(db)
        .await
        .map_err(err)?
        .ok_or(invalid)?;
    let user: Value = serde_json::from_str(&admin).map_err(err)?;
    let hash = STANDARD
        .decode(user["hash"].as_str().ok_or(invalid)?)
        .map_err(|_| invalid)?;
    let salt = user["salt"].as_str().ok_or(invalid)?;
    if password.is_empty() || hash.len() != 32 {
        return Err(invalid.into());
    }
    pbkdf2::verify(
        pbkdf2::PBKDF2_HMAC_SHA256,
        NonZeroU32::new(600_000).unwrap(),
        salt.as_bytes(),
        password.as_bytes(),
        &hash,
    )
    .map_err(|_| invalid)?;

    Ok(())
}

async fn remove(
    db: &mut SqliteConnection,
    mid: &str,
    uid: &str,
    password: &str,
    expected: i64,
) -> Result<(), String> {
    let mut tx = db.begin().await.map_err(err)?;
    verify_admin(&mut tx, uid, password).await?;
    let changed=sqlx::query("UPDATE workspace SET meta=json_set(meta,'$.version',?+1) WHERE id=1 AND json_extract(meta,'$.version')=?")
        .bind(expected).bind(expected).execute(&mut *tx).await.map_err(err)?;
    if changed.rows_affected() != 1 {
        return Err("Workspace changed. Reopen the application.".into());
    }
    let in_flight:i64=sqlx::query_scalar("SELECT count(*) FROM outbox WHERE state='sending' AND receipt IN (SELECT id FROM Receipts WHERE mid=?)")
        .bind(mid).fetch_one(&mut *tx).await.map_err(err)?;
    if in_flight > 0 {
        return Err("A message is being sent. Retry when it finishes.".into());
    }

    macro_rules! apply {
        ($sql:literal) => {
            sqlx::query($sql)
                .bind(mid)
                .execute(&mut *tx)
                .await
                .map_err(err)?
        };
    }
    apply!("DELETE FROM outbox WHERE receipt IN (SELECT id FROM Receipts WHERE mid=?)");
    apply!("DELETE FROM Attendance WHERE mid=?");
    apply!("DELETE FROM BalanceHistory WHERE mid=?");
    apply!("DELETE FROM Receipts WHERE mid=?");
    apply!("DELETE FROM Enquiries WHERE mid=?");
    apply!("UPDATE Enquiries SET payload=json_remove(payload,'$.ref') WHERE json_extract(payload,'$.ref')=?");
    // The supplied exports keep MID in different columns. Never delete by phone or name.
    apply!(
        "DELETE FROM source_rows WHERE CAST(CASE file
        WHEN 'ActiveDeactiveMember.xlsx' THEN json_extract(cells,'$.A')
        WHEN 'EnrollmentDetails.xlsx' THEN json_extract(cells,'$.A')
        WHEN 'BalancePayment.xlsx' THEN json_extract(cells,'$.B')
        WHEN 'AttendenceDetails.xlsx' THEN json_extract(cells,'$.C')
        END AS TEXT)=?"
    );
    if apply!("DELETE FROM Members WHERE id=?").rows_affected() != 1 {
        return Err("Member not found.".into());
    }
    tx.commit().await.map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn lifecycle() {
        tauri::async_runtime::block_on(async {
            let mut db = open(std::path::Path::new(":memory:")).await.unwrap();
            let mut key = [0; 32];
            pbkdf2::derive(
                pbkdf2::PBKDF2_HMAC_SHA256,
                NonZeroU32::new(600000).unwrap(),
                b"salt",
                b"synthetic",
                &mut key,
            );
            let user = json!({"id":"9","name":"Test","role":"Admin","login":"AD100","salt":"salt","hash":STANDARD.encode(key)});
            sqlx::query("INSERT INTO Users(payload) VALUES(?)")
                .bind(user.to_string())
                .execute(&mut db)
                .await
                .unwrap();
            sqlx::raw_sql(r#"
                INSERT INTO workspace VALUES(1,'{"version":3,"mid":102,"receipt":10}');
                INSERT INTO Members(payload) VALUES('{"id":"100","phone":"+919999999999"}'),('{"id":"101","phone":"+919999999999"}');
                INSERT INTO Enquiries(payload) VALUES('{"id":"1","mid":"100"}'),('{"id":"2","ref":"100","mid":"101"}');
                INSERT INTO Receipts(payload) VALUES('{"id":"8","mid":"100","payments":[{"paid":20}]}'),('{"id":"9","mid":"101","payments":[{"paid":20}]}');
                INSERT INTO Attendance(payload) VALUES('{"id":"11","mid":"100","date":"2026-01-01","receipt":"8"}'),('{"id":"12","mid":"100","date":"2026-01-02"}'),('{"id":"13","mid":"101","date":"2026-01-01","receipt":"9"}');
                INSERT INTO BalanceHistory(payload) VALUES('{"id":"10","mid":"100","paid":500}');
                INSERT INTO sources VALUES('AttendenceDetails.xlsx','test','{}',2);
                INSERT INTO source_rows VALUES('AttendenceDetails.xlsx',2,'{"C":"100"}'),('AttendenceDetails.xlsx',3,'{"C":"101"}');
                INSERT INTO automatic_channels VALUES('WhatsApp');
                INSERT INTO outbox(kind,channel,receipt,phone,event) VALUES('low','WhatsApp','8','+919999999999','11');
                UPDATE Members SET payload=json_set(payload,'$.inactive',1) WHERE id='100';
            "#).execute(&mut db).await.unwrap();
            let state: String = sqlx::query_scalar("SELECT state FROM outbox")
                .fetch_one(&mut db)
                .await
                .unwrap();
            assert_eq!(state, "skipped");
            let visit = r#"INSERT INTO Attendance(payload) VALUES('{"id":"14","mid":"100","date":"2026-01-03","receipt":"8"}')"#;
            assert!(sqlx::query(visit).execute(&mut db).await.is_err());
            assert!(sqlx::query(
                r#"INSERT INTO Receipts(payload) VALUES('{"id":"15","mid":"100"}')"#
            )
            .execute(&mut db)
            .await
            .is_err());
            sqlx::query(
                "UPDATE Members SET payload=json_set(payload,'$.inactive',0) WHERE id='100'",
            )
            .execute(&mut db)
            .await
            .unwrap();
            sqlx::query(visit).execute(&mut db).await.unwrap();
            assert!(remove(&mut db, "100", "9", "wrong", 3).await.is_err());
            assert!(remove(&mut db, "100", "9", "synthetic", 2).await.is_err());
            assert!(remove(&mut db, "100", "8", "synthetic", 3).await.is_err());
            let count: i64 = sqlx::query_scalar("SELECT count(*) FROM Attendance")
                .fetch_one(&mut db)
                .await
                .unwrap();
            assert_eq!(count, 4);
            remove(&mut db, "100", "9", "synthetic", 3).await.unwrap();
            let remaining:String=sqlx::query_scalar("SELECT json_array((SELECT id FROM Members),(SELECT count(*) FROM Members),(SELECT count(*) FROM Receipts),(SELECT count(*) FROM Attendance),(SELECT count(*) FROM Enquiries),(SELECT count(*) FROM BalanceHistory),(SELECT count(*) FROM outbox),(SELECT count(*) FROM source_rows),(SELECT line FROM source_rows),(SELECT json_extract(payload,'$.ref') FROM Enquiries),(SELECT json_extract(meta,'$.version') FROM workspace))").fetch_one(&mut db).await.unwrap();
            assert_eq!(remaining, r#"["101",1,1,1,1,0,0,1,3,null,4]"#);
            assert!(sqlx::query("PRAGMA foreign_key_check")
                .fetch_all(&mut db)
                .await
                .unwrap()
                .is_empty());
        });
    }
}
