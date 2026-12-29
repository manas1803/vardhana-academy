use crate::storage::{open, path};
use reqwest::{multipart, Client, RequestBuilder};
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
fn validate(v: &Value) -> Result<(), String> {
    if v["wa"] != true {
        return Ok(());
    }
    for f in [
        "token", "number", "version", "language", "staff", "enquiry", "low", "finished",
    ] {
        let t = s(v, f);
        if t.trim().is_empty() || t.contains(['\r', '\n']) {
            return Err(format!("Missing or invalid {f}"));
        }
    }
    if v["wa"] == true
        && (!s(v, "number").bytes().all(|b| b.is_ascii_digit())
            || !s(v, "version").starts_with('v')
            || !s(v, "version")[1..]
                .bytes()
                .all(|b| b.is_ascii_digit() || b == b'.'))
    {
        return Err("Check Graph version and phone number ID".into());
    }
    Ok(())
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
        "check_sender" => {
            let mut input = params;
            input["wa"] = json!(true);
            if s(&input, "token").is_empty() {
                if input["number"] != cfg["number"] {
                    return Err("Enter the access token for this phone number ID.".into());
                }
                input["token"] = cfg["token"].clone();
            }
            validate(&input)?;
            let url = format!(
                "https://graph.facebook.com/{}/{}?fields=display_phone_number",
                s(&input, "version"),
                s(&input, "number")
            );
            let response = Client::new()
                .get(url)
                .bearer_auth(s(&input, "token"))
                .timeout(Duration::from_secs(15))
                .send()
                .await
                .map_err(|_| "Could not reach Meta. Check your internet connection.")?;
            if !response.status().is_success() {
                return Err("Meta could not confirm the sender. Check the ID, token, API version and account permissions.".into());
            }
            let body: Value = response.json().await.map_err(|_| "Invalid Meta response.")?;
            if s(&body, "display_phone_number").is_empty() {
                return Err("Meta did not return a WhatsApp number.".into());
            }
            return Ok(body["display_phone_number"].clone());
        }
        "save" => {
            let mut next = params;
            if s(&next, "token").is_empty() {
                next["token"] = cfg["token"].clone();
            }
            validate(&next)?;
            if next["wa"] == true {
                for key in ["welcome", "expiring", "last_day"] {
                    if s(&next,key).trim().is_empty() {
                        return Err(format!("Missing {key} template"));
                    }
                }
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
    let mut public = json!({"tokenSaved":!s(&cfg,"token").is_empty()});
    for k in [
        "welcome", "expiring", "last_day", "wa", "number", "version", "language", "staff", "low", "finished", "enquiry",
    ] {
        if !cfg[k].is_null() {
            public[k] = cfg[k].clone();
        }
    }
    let log:String=sqlx::query_scalar("SELECT json_group_array(json_object('id',id,'created',datetime(created,'unixepoch','+330 minutes'),'channel',channel,'kind',kind,'receipt',receipt,'last',substr(phone,-4),'state',state,'result',result)) FROM (SELECT * FROM outbox WHERE channel='WhatsApp' AND kind IN ('staff','enquiry','low','finished','welcome','expiring','last_day') ORDER BY state IN ('queued','retry','unknown','failed') DESC,id DESC LIMIT 200)").fetch_one(&mut db).await.map_err(err)?;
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
fn wa_body(c: &Value, j: &Value, media: Option<&str>) -> Value {
    let mut parts = vec![];
    if let Some(id) = media {
        parts.push(json!({"type":"header","parameters":[{"type":"image","image":{"id":id}}]}))
    }
    let fields: &[&str] = match s(j, "kind") {
        "welcome" | "staff" => &["name", "mid"],
        "enquiry" => &["name"],
        "expiring" | "low" => &["name", "mid", "course", "remaining"],
        "last_day" | "finished" => &["name", "mid", "course"],
        _ => unreachable!("unsupported message"),
    };
    let params: Vec<_> = fields
        .iter()
        .map(|k| {
            let value = &j[*k];
            let text = value
                .as_str()
                .map(str::to_owned)
                .unwrap_or_else(|| value.to_string())
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            json!({"type":"text","text":text})
        })
        .collect();
    parts.push(json!({"type":"body","parameters":params}));
    json!({"messaging_product":"whatsapp","to":s(j,"phone").trim_start_matches('+'),"type":"template","template":{"name":c[s(j,"kind")],"language":{"code":c["language"]},"components":parts}})
}
type Outcome = Result<String, (&'static str, String)>;
async fn request(builder: RequestBuilder, upload: bool) -> Result<Value, (&'static str, String)> {
    let r = builder.send().await.map_err(|e| {
        if e.is_connect() || upload {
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
                if upload {
                    "retry"
                } else {
                    "unknown"
                }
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
async fn send(client: &Client, c: &Value, j: &Value) -> Outcome {
    let phone = s(j, "phone");
    if !phone.starts_with("+91")
        || phone.len() != 13
        || !phone[1..].bytes().all(|b| b.is_ascii_digit())
    {
        return Err(("failed", "Check Indian contact number".into()));
    }
    let url = format!(
        "https://graph.facebook.com/{}/{}",
        s(c, "version"),
        s(c, "number")
    );
    let mut media = None;
    if j["kind"] == "staff" {
        let code = format!("VA-ST-{}", s(j, "receipt").trim_start_matches("ST:"));
        let image = card(&code).map_err(|e| ("failed", e))?;
        let part = multipart::Part::bytes(image)
            .file_name("attendance.png")
            .mime_str("image/png")
            .unwrap();
        let form = multipart::Form::new()
            .text("messaging_product", "whatsapp")
            .text("type", "image/png")
            .part("file", part);
        let result = request(
            client
                .post(format!("{url}/media"))
                .bearer_auth(s(c, "token"))
                .multipart(form),
            true,
        )
        .await?;
        media = Some(
            result["id"]
                .as_str()
                .ok_or(("failed", "QR upload rejected".into()))?
                .to_string(),
        );
    }
    let result = request(
        client
            .post(format!("{url}/messages"))
            .bearer_auth(s(c, "token"))
            .json(&wa_body(c, j, media.as_deref())),
        false,
    )
    .await?;
    result["messages"][0]["id"]
        .as_str()
        .map(str::to_owned)
        .ok_or(("unknown", "No WhatsApp message ID".into()))
}
async fn claim(db: &mut SqliteConnection) -> Result<Option<Value>, String> {
    let id:Option<i64>=sqlx::query_scalar("UPDATE outbox SET state='sending',attempts=attempts+1,next_attempt=unixepoch()+180 WHERE id=(
 SELECT id FROM outbox WHERE state IN ('queued','retry') AND next_attempt<=unixepoch()
 AND channel='WhatsApp' AND kind IN ('staff','enquiry','low','finished','welcome','expiring','last_day')
 AND EXISTS(SELECT 1 FROM automatic_channels WHERE channel='WhatsApp')
 ORDER BY id LIMIT 1) RETURNING id")
 .fetch_optional(&mut *db).await.map_err(err)?;
    let Some(id) = id else { return Ok(None) };
    let row:Option<String>=sqlx::query_scalar("SELECT json_object('id',id,'mid',mid,'name',name,'phone',phone,'receipt',receipt,'course',course,'remaining',remaining,'kind',kind,'attempts',attempts,'skip',skip) FROM delivery_context WHERE id=?")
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
    sqlx::query("UPDATE outbox SET state='skipped', result=ctx.skip
        FROM delivery_context ctx WHERE outbox.id=ctx.id
        AND outbox.state IN ('queued','retry') AND ctx.skip IS NOT NULL")
        .execute(db).await.map_err(err)?;
    Ok(())
}

async fn schedule_packages(db: &mut SqliteConnection) -> Result<(), String> {
    sqlx::query("INSERT OR IGNORE INTO outbox(kind,channel,receipt,phone,event)
        SELECT kind,'WhatsApp',receipt,phone,event FROM package_alerts")
        .execute(db).await.map_err(err)?;
    Ok(())
}

async fn tick(db: &mut SqliteConnection, client: &Client) -> Result<(), String> {
    let enabled: i64 = sqlx::query_scalar("SELECT count(*) FROM automatic_channels")
        .fetch_one(&mut *db)
        .await
        .map_err(err)?;
    if enabled == 0 {
        return Ok(());
    }
    sqlx::query("UPDATE outbox SET state='unknown',result='Interrupted. Check provider before retrying' WHERE state='sending' AND next_attempt<unixepoch()").execute(&mut *db).await.map_err(err)?;
    let settings = config(db).await?;
    if settings["wa"] == true && !s(&settings,"expiring").is_empty() && !s(&settings,"last_day").is_empty() {
        schedule_packages(db).await?;
    }
    skip_outdated(db).await?;
    for _ in 0..20 {
        let cfg = config(db).await?;
        validate(&cfg)?;
        if cfg["wa"] != true {
            break;
        }
        let Some(j) = claim(db).await? else {
            break;
        };
        let outcome = if let Some(reason) = j["skip"].as_str() {
            Err(("skipped", reason.to_string()))
        } else {
            if s(&cfg,s(&j,"kind")).is_empty() {
                Err(("failed", "Configure the approved template in WhatsApp settings".into()))
            } else {
                send(client, &cfg, &j).await
            }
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
                if tick(&mut db, &client).await.is_err() {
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
            for days in [5,4,4,0,-1] {
                sqlx::query("UPDATE Receipts SET payload=json_set(payload,'$.end',date('now','localtime',?))")
                    .bind(format!("{days} days")).execute(&mut db).await.unwrap();
                schedule_packages(&mut db).await.unwrap();
                schedule_packages(&mut db).await.unwrap();
                let job = claim(&mut db).await.unwrap();
                if let Some(j) = job {
                    assert_eq!(j["remaining"], days);
                    assert_eq!(j["kind"], if days == 0 { "last_day" } else { "expiring" });
                    assert!(j["skip"].is_null());
                } else {
                    assert!(days == 5 || days == -1 || days == 4);
                }
            }
            assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM outbox").fetch_one(&mut db).await.unwrap(),3);
        });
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
            assert_eq!(
                wa_body(&json!({}), &staff, Some("qr"))["template"]["components"][0]["parameters"]
                    [0]["image"]["id"],
                "qr"
            );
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
