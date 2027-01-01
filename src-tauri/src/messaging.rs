use crate::storage::{open, path};
use reqwest::{Client, RequestBuilder};
use serde_json::{json, Value};
use sqlx::SqliteConnection;
use std::time::Duration;
pub(crate) static WAKE: tokio::sync::Notify = tokio::sync::Notify::const_new();

#[cfg(windows)]
fn protect(bytes: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr() as *mut _,
    };
    let mut out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };
    // DPAPI allocates the output for the signed-in Windows profile. Copy before freeing.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 || out.pbData.is_null() {
            return Err("Re-enter credentials on this Windows account.".into());
        }
        let owned = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        Ok(owned)
    }
}
#[cfg(not(windows))]
fn protect(_: &[u8], _: bool) -> Result<Vec<u8>, String> {
    Err("Provider settings require Windows.".into())
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
async fn config(db: &mut SqliteConnection) -> Result<Value, String> {
    let raw: Option<Vec<u8>> =
        sqlx::query_scalar("SELECT config FROM messaging_settings WHERE id=1")
            .fetch_optional(db)
            .await
            .map_err(err)?;
    match raw {
        Some(v) => serde_json::from_slice(&protect(&v, false)?).map_err(err),
        None => Ok(json!({})),
    }
}
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}
#[tauri::command]
pub async fn messaging(
    app: tauri::AppHandle,
    action: String,
    params: Value,
    uid: Option<String>,
    password: Option<String>,
) -> Result<Value, String> {
    let mut db = open(&path(&app)?).await?;
    if action == "mode" {
        let wa: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM automatic_channels WHERE channel='WhatsApp')",
        )
        .fetch_one(&mut db)
        .await
        .map_err(err)?;
        return Ok(json!({"wa":wa}));
    }
    if action != "status" {
        crate::members::verify_admin(&mut db, uid.as_deref().unwrap_or_default(),
            password.as_deref().unwrap_or_default()).await?;
    }
    if action.starts_with("vision_") {
        return vision(path(&app)?.with_file_name("vision360.dat"), &action, params).await;
    }
    let old = config(&mut db).await;
    let locked = old.is_err();
    let initial = matches!(&old, Ok(v) if v["wa"].is_null());
    let mut cfg = old.unwrap_or(json!({}));
    let enabled: Vec<String> = sqlx::query_scalar("SELECT channel FROM automatic_channels")
        .fetch_all(&mut db)
        .await
        .map_err(err)?;
    cfg["wa"] = json!(cfg["wa"] == true && enabled.iter().any(|k| k == "WhatsApp"));
    match action.as_str() {
        "save" => {
            let next = json!({"wa": params["wa"].as_bool().ok_or("Select a messaging mode.")?});
            if next["wa"] == true {
                vision::active(&path(&app)?.with_file_name("vision360.dat"))?;
            }
            let bytes = protect(next.to_string().as_bytes(), true)?;
            use sqlx::Connection;
            let mut tx = db.begin().await.map_err(err)?;
            sqlx::query("INSERT OR REPLACE INTO messaging_settings VALUES(1,?)")
                .bind(bytes)
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            sqlx::query("DELETE FROM automatic_channels")
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            if cfg["wa"] != true || next["wa"] != true {
                sqlx::query("UPDATE outbox SET state='skipped',result='Messaging mode changed' WHERE state IN ('queued','retry')")
                    .execute(&mut *tx).await.map_err(err)?;
            }
            if next["wa"] == true {
                sqlx::query("INSERT INTO automatic_channels VALUES('WhatsApp')")
                    .execute(&mut *tx)
                    .await
                    .map_err(err)?;
            }
            tx.commit().await.map_err(err)?;
            cfg = next;
        }
        "retry" => {
            sqlx::query("UPDATE outbox SET state='queued',attempts=0,next_attempt=0,result=NULL WHERE id=? AND state IN ('failed','unknown','retry')").bind(params.as_i64()).execute(&mut db).await.map_err(err)?;
        }
        "cancel" => {
            sqlx::query("UPDATE outbox SET state='skipped',result='Cancelled by administrator' WHERE id=? AND state IN ('queued','failed','unknown','retry')").bind(params.as_i64()).execute(&mut db).await.map_err(err)?;
        }
        "status" => (),
        _ => return Err("Unknown action".into()),
    }
    let public = json!({"wa":cfg["wa"] == true});
    let log:String=sqlx::query_scalar("SELECT json_group_array(json_object('id',id,'created',datetime(created,'unixepoch','+330 minutes'),'channel',channel,'kind',kind,'receipt',receipt,'last',substr(phone,-4),'state',state,'result',result)) FROM (SELECT * FROM outbox WHERE channel='WhatsApp' AND kind IN ('staff','enquiry','low','finished','welcome','last_day') ORDER BY state IN ('queued','retry','unknown','failed') DESC,id DESC LIMIT 200)").fetch_one(&mut db).await.map_err(err)?;
    Ok(
        json!({"initial":initial && action!="save","settings":public,"locked":locked && action!="save","log":serde_json::from_str::<Value>(&log).map_err(err)?}),
    )
}

#[tauri::command]
pub async fn save_qr(
    app: tauri::AppHandle,
    mid: String,
    receipt: String,
) -> Result<String, String> {
    use std::io::Write;
    use tauri::Manager;
    if [&mid, &receipt]
        .iter()
        .any(|v| v.is_empty() || v.len() > 20 || !v.bytes().all(|b| b.is_ascii_digit()))
    {
        return Err("Invalid card number".into());
    }
    let code = format!("VA-{mid}-{receipt}");
    let png = card(&code)?;
    let folder = app.path().download_dir().map_err(err)?;
    for n in 0..1000 {
        let suffix = if n == 0 {
            String::new()
        } else {
            format!(" ({n})")
        };
        let file = folder.join(format!("{code}{suffix}.png"));
        match std::fs::File::create_new(&file) {
            Ok(mut f) => {
                f.write_all(&png).map_err(err)?;
                return Ok(file.display().to_string());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(err(e)),
        }
    }
    Err("Too many copies of this QR card".into())
}
fn card(code: &str) -> Result<Vec<u8>, String> {
    let qr = qrcode::QrCode::new(code).map_err(err)?;
    let n = qr.width();
    let size = (n + 8) * 12;
    let mut data = vec![255; size * size];
    for y in 0..n {
        for x in 0..n {
            if qr[(x, y)] == qrcode::Color::Dark {
                for i in 0..12 {
                    let a = ((y + 4) * 12 + i) * size + (x + 4) * 12;
                    data[a..a + 12].fill(0);
                }
            }
        }
    }
    let mut buf = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut buf, size as u32, size as u32);
        let data: Vec<u8> = data.into_iter().flat_map(|pixel| [pixel; 3]).collect();
        enc.set_color(png::ColorType::Rgb);
        enc.write_header()
            .map_err(err)?
            .write_image_data(&data)
            .map_err(err)?;
    }
    Ok(buf)
}
type Outcome = Result<String, (&'static str, String)>;
async fn request(builder: RequestBuilder) -> Result<Value, (&'static str, String)> {
    let r = builder.send().await.map_err(|e| {
        if e.is_connect() {
            ("retry", "Connection failed".into())
        } else {
            ("unknown", "Check provider before retrying".into())
        }
    })?;
    let status = r.status();
    if status.as_u16() == 429 {
        return Err(("retry", "Provider rate limit".into()));
    }
    if !status.is_success() {
        return Err((
            if status.is_server_error() {
                "unknown"
            } else {
                "failed"
            },
            format!("Provider HTTP {}", status.as_u16()),
        ));
    }
    r.json()
        .await
        .map_err(|_| ("unknown", "Unrecognized provider reply".into()))
}
async fn claim(db: &mut SqliteConnection) -> Result<Option<Value>, String> {
    let id:Option<i64>=sqlx::query_scalar("UPDATE outbox SET state='sending',attempts=attempts+1,next_attempt=unixepoch()+180 WHERE id=(
 SELECT id FROM outbox WHERE state IN ('queued','retry') AND next_attempt<=unixepoch()
 AND channel='WhatsApp' AND kind IN ('staff','enquiry','low','finished','welcome')
 AND (kind NOT IN ('low','finished') OR created+9000<=unixepoch())
 AND EXISTS(SELECT 1 FROM automatic_channels WHERE channel='WhatsApp')
 ORDER BY id LIMIT 1) RETURNING id")
 .fetch_optional(&mut *db).await.map_err(err)?;
    let Some(id) = id else { return Ok(None) };
    let row:Option<String>=sqlx::query_scalar("SELECT json_object('id',id,'mid',mid,'name',name,'phone',phone,'receipt',receipt,'course',course,'remaining',remaining,'kind',kind,'attempts',attempts,'skip',skip,'end',(SELECT date(created,'unixepoch','+330 minutes') FROM outbox WHERE outbox.id=delivery_context.id)) FROM delivery_context WHERE id=?")
 .bind(id).fetch_optional(&mut *db).await.map_err(err)?;
    Ok(Some(match row {
        Some(text) => serde_json::from_str(&text).map_err(err)?,
        None => json!({"id":id,"skip":"Record removed"}),
    }))
}
async fn finish(db: &mut SqliteConnection, j: &Value, outcome: Outcome) -> Result<(), String> {
    let (mut state, detail) = match outcome {
        Ok(id) => ("accepted", id),
        Err(e) => e,
    };
    // A rescan may have arrived while a stale job was claimed. Recheck
    // atomically before applying a skip. No provider request was made.
    if state=="skipped" && matches!(detail.as_str(),"Low session alert outdated"|"Sessions restored") {
        sqlx::query("UPDATE outbox SET
            state=CASE WHEN ctx.skip IS NULL THEN 'queued' ELSE 'skipped' END,
            result=ctx.skip,next_attempt=0,attempts=max(0,outbox.attempts-1)
            FROM delivery_context ctx WHERE outbox.id=ctx.id AND outbox.id=? AND outbox.state='sending'")
            .bind(j["id"].as_i64()).execute(db).await.map_err(err)?;
        return Ok(());
    }
    let attempts = j["attempts"].as_i64().unwrap_or(1);
    if state == "retry" && attempts >= 12 {
        state = "failed"
    }
    let wait = (30_i64 << attempts.clamp(0, 7)).min(3600);
    sqlx::query("UPDATE outbox SET state=?,result=?,next_attempt=unixepoch()+? WHERE id=? AND state='sending'")
 .bind(state).bind(detail).bind(wait).bind(j["id"].as_i64()).execute(db).await.map_err(err)?;
    Ok(())
}
async fn skip_outdated(db: &mut SqliteConnection) -> Result<(), String> {
    sqlx::query("UPDATE outbox SET state='skipped',result='Reminder retired' WHERE kind IN ('expiring','last_day') AND channel='WhatsApp' AND state IN ('queued','retry')")
        .execute(&mut *db).await.map_err(err)?;
    sqlx::query("UPDATE outbox SET state='skipped', result=ctx.skip
        FROM delivery_context ctx WHERE outbox.id=ctx.id
        AND outbox.state IN ('queued','retry') AND ctx.skip IS NOT NULL")
        .execute(db).await.map_err(err)?;
    Ok(())
}

async fn tick(db: &mut SqliteConnection, client: &Client, file: &std::path::Path) -> Result<(), String> {
    let enabled: i64 = sqlx::query_scalar("SELECT count(*) FROM automatic_channels")
        .fetch_one(&mut *db)
        .await
        .map_err(err)?;
    if enabled == 0 {
        return Ok(());
    }
    sqlx::query("UPDATE outbox SET state='unknown',result='Interrupted. Check provider before retrying' WHERE state='sending' AND next_attempt<unixepoch()").execute(&mut *db).await.map_err(err)?;
    skip_outdated(db).await?;
    for _ in 0..20 {
        let cfg = config(db).await?;
        if cfg["wa"] != true {
            break;
        }
        let Ok(account) = vision::active(file) else { break };
        let Some(j) = claim(db).await? else {
            break;
        };
        let outcome = if let Some(reason) = j["skip"].as_str() {
            Err(("skipped", reason.to_string()))
        } else {
            vision::deliver(client, db, &account, &j).await
        };
        finish(db, &j, outcome).await?;
    }
    Ok(())
}
pub async fn run(app: tauri::AppHandle) {
    let Ok(client) = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(25))
        .build()
    else {
        return;
    };
    loop {
        let _ = tokio::time::timeout(Duration::from_secs(20), WAKE.notified()).await;
        if let Ok(file) = path(&app) {
            if !file.exists() {
                continue;
            }
            if let Ok(mut db) = open(&file).await {
                if tick(&mut db, &client, &file.with_file_name("vision360.dat")).await.is_err() {
                    eprintln!("Messaging paused. Check provider settings and database access.")
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn profile_protection() {
        let bytes = protect(b"synthetic-test-key", true).unwrap();
        assert_ne!(bytes, b"synthetic-test-key");
        assert_eq!(protect(&bytes, false).unwrap(), b"synthetic-test-key");
    }

    #[test]
    fn restored_milestones() {
        tauri::async_runtime::block_on(async {
            for (kind, left) in [("low",4),("finished",0),("low",2)] {
                let mut db = open(std::path::Path::new(":memory:")).await.unwrap();
                sqlx::raw_sql(r#"
                    INSERT INTO automatic_channels VALUES('WhatsApp');
                    INSERT INTO Members(payload) VALUES('{"id":"1","phone":"+919876543210"}');
                    INSERT INTO Courses(payload) VALUES('{"id":"1","name":"Swim"}');
                "#).execute(&mut db).await.unwrap();
                sqlx::query("INSERT INTO Receipts(payload) VALUES(?)")
                    .bind(json!({"id":"42","mid":"1","course":"1","sessions":left+1}).to_string())
                    .execute(&mut db).await.unwrap();
                let row=json!({"id":"7","mid":"1","receipt":"42","date":"2026-01-01","sessionsLeft":left}).to_string();
                async fn insert(db:&mut SqliteConnection,row:&str){
                    sqlx::query("INSERT INTO Attendance(payload) VALUES(?)").bind(row).execute(db).await.unwrap();
                }
                async fn undo(db:&mut SqliteConnection){
                    sqlx::query("DELETE FROM Attendance WHERE id='7'").execute(db).await.unwrap();
                }
                async fn state(db:&mut SqliteConnection)->String{
                    let rows:Vec<String>=sqlx::query_scalar("SELECT state FROM outbox").fetch_all(db).await.unwrap();
                    assert_eq!(rows.len(),1);
                    rows[0].clone()
                }
                insert(&mut db,&row).await;
                assert!(claim(&mut db).await.unwrap().is_none());
                advance_delay(&mut db).await;
                let job=claim(&mut db).await.unwrap().unwrap();
                assert_eq!(job["kind"],kind);
                finish(&mut db,&job,Err(("retry","Connection failed".into()))).await.unwrap();
                undo(&mut db).await;
                insert(&mut db,&row).await;
                assert_eq!(state(&mut db).await,"retry");
                assert!(claim(&mut db).await.unwrap().is_none());
                undo(&mut db).await;
                skip_outdated(&mut db).await.unwrap();
                assert_eq!(state(&mut db).await,"skipped","{kind} at {left}");
                insert(&mut db,&row).await;
                assert!(claim(&mut db).await.unwrap().is_none());
                advance_delay(&mut db).await;
                let replacement=claim(&mut db).await.unwrap().unwrap();
                assert_eq!(replacement["id"],job["id"]);
                assert_eq!(replacement["remaining"],left);
                assert_eq!(replacement["attempts"],1);
                assert!(replacement["skip"].is_null());
                finish(&mut db,&replacement,Ok("provider-id".into())).await.unwrap();
                undo(&mut db).await;
                insert(&mut db,&row).await;
                assert_eq!(state(&mut db).await,"accepted");
                assert!(claim(&mut db).await.unwrap().is_none());

                for status in ["unknown","failed","sending","delivered","queued"] {
                    sqlx::query("UPDATE outbox SET state=?").bind(status).execute(&mut db).await.unwrap();
                    undo(&mut db).await;
                    skip_outdated(&mut db).await.unwrap();
                    insert(&mut db,&row).await;
                    assert_eq!(state(&mut db).await,status);
                }
                for reason in ["Cancelled by administrator","Paused after restore","Contact changed","Messaging mode changed","No longer applicable"] {
                    sqlx::query("UPDATE outbox SET state='skipped',result=?").bind(reason).execute(&mut db).await.unwrap();
                    undo(&mut db).await;
                    insert(&mut db,&row).await;
                    assert_eq!(state(&mut db).await,if reason=="No longer applicable"{"queued"}else{"skipped"});
                }
                undo(&mut db).await;
                advance_delay(&mut db).await;
                let stale=claim(&mut db).await.unwrap().unwrap();
                let reason=stale["skip"].as_str().unwrap().to_owned();
                insert(&mut db,&row).await;
                finish(&mut db,&stale,Err(("skipped",reason))).await.unwrap();
                assert_eq!(state(&mut db).await,"queued");
                undo(&mut db).await;
                skip_outdated(&mut db).await.unwrap();
                sqlx::query("DELETE FROM automatic_channels").execute(&mut db).await.unwrap();
                insert(&mut db,&row).await;
                assert_eq!(state(&mut db).await,"skipped","{kind} at {left}");
            }
        });
    }

    #[test]
    fn registration_and_package_days() {
        tauri::async_runtime::block_on(async {
            let mut db = open(std::path::Path::new(":memory:")).await.unwrap();
            sqlx::raw_sql(r#"
                INSERT INTO automatic_channels VALUES('WhatsApp');
                INSERT INTO Members(payload) VALUES('{"id":"1000","name":"Test","phone":"+919876543210","welcomeOnRegistration":true}');
                INSERT INTO Courses(payload) VALUES('{"id":"1","name":"Swim"}');
                INSERT INTO Receipts(payload) VALUES(json_object('id','42','mid','1000','course','1','sessions',6,
                    'start','2020-01-01','end',date('now','localtime','+5 days')));
            "#).execute(&mut db).await.unwrap();
            assert_eq!(claim(&mut db).await.unwrap().unwrap()["kind"], "welcome");
            assert!(claim(&mut db).await.unwrap().is_none());
        });
    }

    async fn advance_delay(db: &mut SqliteConnection) {
        sqlx::query("UPDATE outbox SET created=unixepoch()-9000 WHERE kind IN ('low','finished')")
            .execute(db).await.unwrap();
    }

    #[test]
    fn queue_lifecycle() {
        tauri::async_runtime::block_on(async {
            let mut db = open(std::path::Path::new(":memory:")).await.unwrap();
            sqlx::raw_sql(r#"
            INSERT INTO automatic_channels VALUES('WhatsApp');
            INSERT INTO Staff(payload) VALUES('{"id":"ST100IN","name":"Coach","phone":"+919876543210","newCard":true}');
            INSERT INTO Enquiries(payload) VALUES('{"id":"77","name":"Test","phone":"+919876543210","acknowledge":true}');
            INSERT INTO Members(payload) VALUES('{"id":"1000","name":"Test","phone":"+919876543210"}');
            INSERT INTO Courses(payload) VALUES('{"id":"1","name":"Swim"}');
            INSERT INTO Receipts(payload) VALUES('{"id":"42","mid":"1000","course":"1","sessions":6}');
            UPDATE Enquiries SET payload=json_set(payload,'$.name','Updated');
            "#).execute(&mut db).await.unwrap();
            let staff = claim(&mut db).await.unwrap().unwrap();
            assert_eq!(staff["receipt"], "ST:100");
            assert_eq!(staff["kind"], "staff");
            let enquiry = claim(&mut db).await.unwrap().unwrap();
            assert_eq!(enquiry["name"], "Updated");
            assert!(claim(&mut db).await.unwrap().is_none());
            for left in (0..6).rev() {
                let row = json!({"id":left.to_string(),"mid":"1000","receipt":"42","date":"2026-12-01","sessionsLeft":left});
                sqlx::query("INSERT INTO Attendance(payload) VALUES(?)")
                    .bind(row.to_string())
                    .execute(&mut db)
                    .await
                    .unwrap();
                assert!(claim(&mut db).await.unwrap().is_none());
                advance_delay(&mut db).await;
                let job = claim(&mut db).await.unwrap();
                if left == 4 || left == 0 {
                    let job = job.unwrap();
                    assert_eq!(job["kind"], if left == 4 { "low" } else { "finished" });
                    assert_eq!(job["remaining"], left);
                    assert!(job["skip"].is_null());
                    finish(&mut db, &job, Ok("provider".into())).await.unwrap();
                } else {
                    assert!(job.is_none());
                }
            }
            sqlx::raw_sql(r#"DELETE FROM Attendance WHERE id='0';
                INSERT INTO Attendance(payload) VALUES('{"id":"7","mid":"1000","receipt":"42","date":"2026-12-02","sessionsLeft":0}');"#)
                .execute(&mut db).await.unwrap();
            assert!(claim(&mut db).await.unwrap().is_none());
        });
    }
}
#[path = "vision.rs"]
mod vision;
use vision::vision;

#[tauri::command]
pub fn registration_qr(mid: String, receipt: String) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let png = card(&format!("VA-{mid}-{receipt}"))?;
    Ok(format!("data:image/png;base64,{}", STANDARD.encode(png)))
}

pub(crate) async fn queue_documents(db: &mut SqliteConnection, registration: &Value) -> Result<(), String> {
    let mid = s(registration, "mid");
    let receipt = s(registration, "receipt");
    let files = registration["files"].as_array().filter(|v| v.len()==2)
        .ok_or("Registration requires two PDFs")?;
    if !files.iter().all(|f| f.as_str().is_some_and(|d| d.starts_with("JVBERi0"))) {
        return Err("Invalid registration PDFs".into());
    }
    let new_member = registration["newMember"] == true;
    let reference = format!("{}:{mid}", if new_member {"MB"} else {"DOC"});
    if !new_member {
        sqlx::query("INSERT OR IGNORE INTO outbox(kind,channel,receipt,phone,event)
            SELECT 'welcome','WhatsApp',?,phone,id FROM Members WHERE id=? AND length(phone)=13")
            .bind(&reference).bind(mid).execute(&mut *db).await.map_err(err)?;
    }
    let encrypted = protect(registration["files"].to_string().as_bytes(), true)?;
    let saved = sqlx::query("INSERT INTO registration_files(job,enrollment,docs)
        SELECT o.id,r.id,? FROM outbox o JOIN Members m ON m.id=o.event AND m.phone=o.phone
        JOIN Receipts r ON r.mid=m.id WHERE o.kind='welcome' AND o.state='queued'
        AND o.receipt=? AND o.event=? AND r.id=? AND NOT coalesce(r.payload->>'cancel',0)")
        .bind(encrypted).bind(reference).bind(mid).bind(receipt)
        .execute(db).await.map_err(err)?;
    if saved.rows_affected()!=1 { return Err("Could not queue registration documents".into()); }
    Ok(())
}
