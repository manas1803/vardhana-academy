use crate::{
    members::verify_admin,
    storage::{open, path},
};
use serde_json::{json, Value};
use sqlx::{sqlite::SqliteConnectOptions, Connection, SqliteConnection};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

static WARNING: Mutex<Option<String>> = Mutex::new(None);
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn local(file: &Path) -> PathBuf {
    file.with_file_name("Backups")
}
fn setting(file: &Path) -> PathBuf {
    file.with_file_name("backup-location.txt")
}
fn folder(file: &Path) -> Result<PathBuf, String> {
    match fs::read_to_string(setting(file)) {
        Ok(value) => existing(&value),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(local(file)),
        Err(e) => Err(err(e)),
    }
}
fn existing(value: &str) -> Result<PathBuf, String> {
    let dir = PathBuf::from(value);
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("Backup folder unavailable. Connect the drive or change the folder.".into());
    }
    Ok(dir)
}
async fn verify(db: &mut SqliteConnection) -> Result<(), String> {
    let integrity: String = sqlx::query_scalar("PRAGMA integrity_check")
        .fetch_one(&mut *db)
        .await
        .map_err(err)?;
    let valid:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM workspace WHERE id=1 AND json_type(meta,'$.version')='integer' AND json_type(meta,'$.next')='integer' AND json_type(meta,'$.receipt')='integer' AND json_type(meta,'$.mid')='integer') AND EXISTS(SELECT 1 FROM Company) AND EXISTS(SELECT 1 FROM Users WHERE role='Admin' AND json_extract(payload,'$.hash') IS NOT NULL) AND (SELECT user_version FROM pragma_user_version)=2").fetch_one(&mut *db).await.map_err(err)?;
    if integrity != "ok"
        || !valid
        || sqlx::query("PRAGMA foreign_key_check")
            .fetch_optional(db)
            .await
            .map_err(err)?
            .is_some()
    {
        return Err("Backup failed validation. Choose a complete Vardhana backup with an administrator account.".into());
    }
    Ok(())
}
async fn check_file(file: &Path) -> Result<(), String> {
    let opts = SqliteConnectOptions::new().filename(file).read_only(true);
    let mut db = SqliteConnection::connect_with(&opts).await.map_err(err)?;
    verify(&mut db).await?;
    db.close().await.map_err(err)
}
async fn stamp(db: &mut SqliteConnection) -> Result<String, String> {
    sqlx::query_scalar("SELECT strftime('%Y-%m-%d_%H-%M-%f','now','localtime')")
        .fetch_one(db)
        .await
        .map_err(err)
}
async fn snapshot(db: &mut SqliteConnection, dir: &Path, kind: &str) -> Result<PathBuf, String> {
    fs::create_dir_all(dir).map_err(err)?;
    let label = stamp(db).await?;
    let out = dir.join(format!("Vardhana_{label}_{kind}.sqlite3"));
    let temp = out.with_extension("partial");
    if out.exists() || temp.exists() {
        return Err("Backup name already in use. Retry shortly.".into());
    }
    let result = async {
        sqlx::query("VACUUM main INTO ?")
            .bind(temp.to_string_lossy().to_string())
            .execute(&mut *db)
            .await
            .map_err(err)?;
        check_file(&temp).await?;
        fs::rename(&temp, &out).map_err(err)
    }
    .await;
    if let Err(e) = result {
        let _ = fs::remove_file(temp);
        return Err(e);
    }
    Ok(out)
}
fn list(dir: &Path) -> Result<Vec<Value>, String> {
    let mut files = Vec::new();
    if !dir.exists() {
        return Ok(files);
    }
    for item in fs::read_dir(dir).map_err(err)? {
        let item = item.map_err(err)?;
        let name = item.file_name().to_string_lossy().to_string();
        if name.starts_with("Vardhana_")
            && name.ends_with(".sqlite3")
            && item.file_type().map_err(err)?.is_file()
        {
            files.push(json!({"id":name,"bytes":item.metadata().map_err(err)?.len()}));
        }
    }
    files.sort_by(|a, b| b["id"].as_str().cmp(&a["id"].as_str()));
    Ok(files)
}
async fn automatic(db: &mut SqliteConnection, file: &Path) -> Result<(), String> {
    let admin: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM Users WHERE role='Admin')")
        .fetch_one(&mut *db)
        .await
        .map_err(err)?;
    if !admin {
        return Ok(());
    }
    let dir = folder(file)?;
    let (today, earliest): (String, String) = sqlx::query_as(
        "SELECT date('now','localtime'), date('now','localtime','-6 days')",
    )
    .fetch_one(&mut *db)
    .await
    .map_err(err)?;
    let files = list(&dir)?;
    let weekly: Vec<_> = files
        .iter()
        .filter_map(|r| r["id"].as_str())
        .filter(|n| n.ends_with("_weekly.sqlite3"))
        .collect();
    // A copy from exactly seven calendar days ago is due for renewal.
    if weekly.iter().any(|name| {
        name.get(9..19).is_some_and(|date| date >= earliest.as_str() && date <= today.as_str())
    }) {
        return Ok(());
    }
    snapshot(db, &dir, "weekly").await?;
    // Only prune this installation's local automatic copies. Never remove external files.
    if dir == local(file) {
        for name in weekly.iter().skip(29) {
            fs::remove_file(dir.join(name)).map_err(err)?;
        }
    }
    Ok(())
}
pub async fn weekly(db: &mut SqliteConnection, file: &Path) {
    let _guard = LOCK.lock().await;
    let warning = automatic(db, file).await.err();
    *WARNING.lock().unwrap() = warning;
}

// Copy data into the installed schema. Never replace an open SQLite file or import executable schema.
async fn restore(
    db: &mut SqliteConnection,
    file: &Path,
    source: &Path,
    expected: i64,
) -> Result<PathBuf, String> {
    check_file(source).await?;
    let safety = snapshot(db, &local(file), "before-restore").await?;
    sqlx::query("ATTACH DATABASE ? AS saved")
        .bind(source.to_string_lossy().to_string())
        .execute(&mut *db)
        .await
        .map_err(err)?;
    let mut tx = db.begin().await.map_err(err)?;
    let changed = sqlx::query(
        "UPDATE workspace SET meta=meta WHERE id=1 AND json_extract(meta,'$.version')=?",
    )
    .bind(expected)
    .execute(&mut *tx)
    .await
    .map_err(err)?;
    if changed.rows_affected() != 1 {
        return Err("Workspace changed. Reopen the app first.".into());
    }
    let sending: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM outbox WHERE state='sending')")
            .fetch_one(&mut *tx)
            .await
            .map_err(err)?;
    if sending {
        return Err("Wait for current WhatsApp delivery to finish.".into());
    }
    sqlx::raw_sql(
        "PRAGMA defer_foreign_keys=ON;
        DELETE FROM automatic_channels;
        DROP TRIGGER IF EXISTS inactive_enrollment;
        DROP TRIGGER IF EXISTS inactive_visit;
        DELETE FROM outbox;
        DELETE FROM messaging_settings;
        DELETE FROM source_rows;
        DELETE FROM sources;
        INSERT INTO sources SELECT * FROM saved.sources;
        INSERT INTO source_rows SELECT * FROM saved.source_rows;
        INSERT INTO messaging_settings SELECT * FROM saved.messaging_settings;",
    )
    .execute(&mut *tx)
    .await
    .map_err(err)?;
    macro_rules! replace {
        ($($name:literal),+) => {$(sqlx::raw_sql(concat!("DELETE FROM main.",$name,"; INSERT INTO main.",$name,"(payload) SELECT payload FROM saved.",$name," ORDER BY rowid;"))
            .execute(&mut *tx).await.map_err(err)?;)+}
    }
    replace!(
        "Users",
        "Company",
        "Members",
        "Staff",
        "Courses",
        "Enquiries",
        "Receipts",
        "Attendance",
        "StaffAttendance",
        "Sales",
        "Expenses",
        "Days",
        "Timings",
        "Ratings",
        "Services",
        "BalanceHistory"
    );
    // A restore must never reactivate a previously consumed recovery code.
    sqlx::raw_sql("UPDATE Users SET payload=json_remove(payload,'$.recoverySalt','$.recoveryHash');
        DROP TRIGGER IF EXISTS only_automatic_messages;
        INSERT INTO outbox SELECT * FROM saved.outbox;
        UPDATE outbox SET state='skipped',result='Paused after restore' WHERE state IN ('queued','retry','sending','unknown','failed');")
        .execute(&mut *tx).await.map_err(err)?;
    sqlx::raw_sql(include_str!("messaging.sql"))
        .execute(&mut *tx)
        .await
        .map_err(err)?;
    sqlx::query("UPDATE workspace SET meta=json_set((SELECT meta FROM saved.workspace WHERE id=1),'$.version',?+1) WHERE id=1")
        .bind(expected).execute(&mut *tx).await.map_err(err)?;
    verify(&mut tx).await?;
    tx.commit().await.map_err(err)?;
    Ok(safety)
}

#[tauri::command]
pub async fn manage_backups(
    app: tauri::AppHandle,
    uid: String,
    password: String,
    action: String,
    value: String,
    expected: i64,
) -> Result<Value, String> {
    let _guard = LOCK.lock().await;
    let file = path(&app)?;
    let mut db = open(&file).await?;
    let admin: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM Users WHERE id=? AND role='Admin')")
            .bind(&uid)
            .fetch_one(&mut db)
            .await
            .map_err(err)?;
    if !admin {
        return Err("Administrator access required.".into());
    }
    if action != "list" {
        verify_admin(&mut db, &uid, &password).await?;
    }
    let mut note = String::new();
    match action.as_str() {
        "list" => {}
        "create" => {
            let copy = snapshot(&mut db, &folder(&file)?, "manual").await?;
            note = format!("Verified backup saved to {}", copy.display());
        }
        "folder" => {
            let dir = if value.trim().is_empty() {
                local(&file)
            } else {
                existing(value.trim())?
            };
            snapshot(&mut db, &dir, "manual").await?;
            if dir == local(&file) {
                if setting(&file).exists() {
                    fs::remove_file(setting(&file)).map_err(err)?;
                }
            } else {
                fs::write(setting(&file), dir.to_string_lossy().as_bytes()).map_err(err)?;
            }
            note = "Folder updated and a verified backup created.".into();
        }
        "restore" => {
            let dir = folder(&file)?;
            if !list(&dir)?.iter().any(|r| r["id"] == value) {
                return Err("Select an available backup.".into());
            }
            let safety = restore(&mut db, &file, &dir.join(value), expected).await?;
            return Ok(json!({"safety":safety}));
        }
        _ => return Err("Unsupported action.".into()),
    }
    if action != "list" {
        *WARNING.lock().unwrap() = None;
    }
    let dir = folder(&file);
    let files = dir.as_ref().map_err(Clone::clone).and_then(|p| list(p));
    let warning = files
        .as_ref()
        .err()
        .cloned()
        .or_else(|| WARNING.lock().unwrap().clone());
    Ok(
        json!({"folder":dir.unwrap_or_default(),"local":local(&file),"files":files.unwrap_or_default(),"warning":warning,"note":note}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovery() {
        tauri::async_runtime::block_on(async {
            let temp = tempfile::tempdir().unwrap();
            let file = temp.path().join("academy.sqlite3");
            let mut db = open(&file).await.unwrap();
            sqlx::raw_sql(r#"
               INSERT INTO workspace VALUES(1,'{"version":10,"mid":2,"receipt":3,"next":8}');
               INSERT INTO Company(payload) VALUES('{"id":"1","name":"Test"}');
               INSERT INTO Users(payload) VALUES('{"id":"1","role":"Admin","login":"AD100","hash":"synthetic"}');
               INSERT INTO Members(payload) VALUES('{"id":"1","name":"A"}');
               INSERT INTO Receipts(payload) VALUES('{"id":"1","mid":"1","payments":[{"paid":50}]}');
               INSERT INTO Attendance(payload) VALUES('{"id":"1","mid":"1","receipt":"1"}');
               UPDATE Members SET payload=json_set(payload,'$.inactive',1);
               INSERT INTO automatic_channels VALUES('WhatsApp');
               INSERT INTO outbox(kind,channel,receipt,phone,event) VALUES('low','WhatsApp','1','+919999999999','milestone');
            "#).execute(&mut db).await.unwrap();
            assert!(verify_admin(&mut db, "1", "wrong").await.is_err());
            assert!(verify_admin(&mut db, "2", "wrong").await.is_err());
            automatic(&mut db, &file).await.unwrap();
            automatic(&mut db, &file).await.unwrap();
            assert_eq!(list(&local(&file)).unwrap().len(), 1);
            let dir = temp.path().join("Backups");
            assert_eq!(folder(&file).unwrap(), dir);
            let copy = list(&dir).unwrap()[0]["id"].as_str().unwrap().to_owned();
            assert!(copy.starts_with(&format!("Vardhana_{}_", &stamp(&mut db).await.unwrap()[..10])));
            assert!(copy.ends_with("_weekly.sqlite3"));
            let mut previous = dir.join(copy);
            for (days, expected) in [(6, 1), (7, 2)] {
                let date: String = sqlx::query_scalar("SELECT date('now','localtime',?)")
                    .bind(format!("-{days} days")).fetch_one(&mut db).await.unwrap();
                let old = dir.join(format!("Vardhana_{date}_12-00-00.000_weekly.sqlite3"));
                fs::rename(previous, &old).unwrap();
                previous = old;
                automatic(&mut db, &file).await.unwrap();
                assert_eq!(list(&dir).unwrap().len(), expected);
            }
            let source = snapshot(&mut db, &local(&file), "manual").await.unwrap();
            sqlx::raw_sql(
                "DELETE FROM Attendance; UPDATE workspace SET meta=json_set(meta,'$.version',11);",
            )
            .execute(&mut db)
            .await
            .unwrap();
            let bad = temp.path().join("invalid.sqlite3");
            fs::write(&bad, b"broken").unwrap();
            assert!(restore(&mut db, &file, &bad, 11).await.is_err());
            fs::copy(&source, &bad).unwrap();
            let mut broken = open(&bad).await.unwrap();
            sqlx::query("DROP TABLE Expenses")
                .execute(&mut broken)
                .await
                .unwrap();
            broken.close().await.unwrap();
            assert!(restore(&mut db, &file, &bad, 11).await.is_err());
            db.close().await.unwrap();
            let mut db = open(&file).await.unwrap();
            assert_eq!(
                sqlx::query_scalar::<_, i64>("SELECT count(*) FROM Attendance")
                    .fetch_one(&mut db)
                    .await
                    .unwrap(),
                0
            );
            let safety = restore(&mut db, &file, &source, 11).await.unwrap();
            db.close().await.unwrap();
            let mut db = open(&file).await.unwrap();
            for sql in [
                "SELECT count(*) FROM Attendance",
                "SELECT count(*) FROM outbox WHERE state='skipped'",
                "SELECT count(*) FROM workspace WHERE json_extract(meta,'$.version')=12",
                "SELECT count(*) FROM Members WHERE json_extract(payload,'$.inactive')=1",
            ] {
                assert_eq!(
                    sqlx::query_scalar::<_, i64>(sql)
                        .fetch_one(&mut db)
                        .await
                        .unwrap(),
                    1
                );
            }
            assert_eq!(
                sqlx::query_scalar::<_, i64>("SELECT count(*) FROM automatic_channels")
                    .fetch_one(&mut db)
                    .await
                    .unwrap(),
                0
            );
            restore(&mut db, &file, &safety, 12).await.unwrap();
            assert_eq!(
                sqlx::query_scalar::<_, i64>("SELECT count(*) FROM Attendance")
                    .fetch_one(&mut db)
                    .await
                    .unwrap(),
                0
            );
        });
    }
}
