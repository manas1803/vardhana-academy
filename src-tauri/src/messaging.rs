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
    for (key, fields) in [
        (
            "wa",
            &[
                "token", "number", "version", "language", "welcome", "renewal",
            ][..],
        ),
        ("sms", &["auth", "attendance"][..]),
    ] {
        if v[key] != true {
            continue;
        }
        for f in fields {
            let t = s(v, f);
            if t.trim().is_empty() || t.contains(['\r', '\n']) {
                return Err(format!("Missing or invalid {f}"));
            }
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
) -> Result<Value, String> {
    let mut db = open(&path(&app)?).await?;
    if action == "attendance_status" {
        let state: Option<String> = sqlx::query_scalar(
            "SELECT state FROM outbox WHERE kind='attendance' AND channel='SMS' AND event=? AND receipt=?"
        ).bind(s(&params,"event")).bind(s(&params,"receipt"))
            .fetch_optional(&mut db).await.map_err(err)?;
        return Ok(json!(state));
    }
    if action == "mode" {
        let channels: Vec<String> = sqlx::query_scalar("SELECT channel FROM automatic_channels")
            .fetch_all(&mut db).await.map_err(err)?;
        let cfg = config(&mut db).await.unwrap_or(json!({}));
        let sms = channels.iter().any(|k|k=="SMS") && cfg["sms"] == true && validate(&cfg).is_ok();
        return Ok(json!({"wa":channels.iter().any(|k|k=="WhatsApp"),"sms":sms,
            "reminders":sms && !s(&cfg,"reminder").is_empty()}));
    }
    let old = config(&mut db).await;
    let locked = old.is_err();
    let mut cfg = old.unwrap_or(json!({}));
    let enabled: Vec<String> = sqlx::query_scalar("SELECT channel FROM automatic_channels")
        .fetch_all(&mut db).await.map_err(err)?;
    cfg["wa"] = json!(cfg["wa"] == true && enabled.iter().any(|k|k=="WhatsApp"));
    cfg["sms"] = json!(cfg["sms"] == true && enabled.iter().any(|k|k=="SMS"));
    match action.as_str() {
        "save" | "attendance_setup" => {
            let mut next = if action == "attendance_setup" {
                let mut settings = cfg.clone();
                settings["sms"] = json!(true);
                settings["auth"] = params["auth"].clone();
                settings["attendance"] = params["attendance"].clone();
                settings
            } else { params };
            for k in ["token", "auth"] {
                if s(&next, k).is_empty() {
                    next[k] = cfg[k].clone()
                }
            }
            validate(&next)?;
            let bytes = protect(next.to_string().as_bytes(), true)?;
            use sqlx::Connection;
            let mut tx = db.begin().await.map_err(err)?;
            sqlx::query("INSERT OR REPLACE INTO messaging_settings VALUES(1,?)")
                .bind(bytes)
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            sqlx::query("DELETE FROM automatic_channels").execute(&mut *tx).await.map_err(err)?;
            for (key,channel) in [("wa","WhatsApp"),("sms","SMS")] {
                if cfg[key] != true || next[key] != true {
                    sqlx::query("UPDATE outbox SET state='skipped',result='Messaging mode changed' WHERE channel=? AND state IN ('queued','retry')")
                        .bind(channel).execute(&mut *tx).await.map_err(err)?;
                }
                if next[key] == true {
                    sqlx::query("INSERT INTO automatic_channels VALUES(?)")
                        .bind(channel).execute(&mut *tx).await.map_err(err)?;
                }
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
    for k in ["token", "auth"] {
        cfg[format!("{k}Saved")] = json!(!s(&cfg, k).is_empty());
        cfg[k] = json!("")
    }
    let log:String=sqlx::query_scalar("SELECT json_group_array(json_object('id',id,'created',datetime(created,'unixepoch','+330 minutes'),'channel',channel,'kind',kind,'receipt',receipt,'last',substr(phone,-4),'state',state,'result',result)) FROM (SELECT * FROM outbox ORDER BY state IN ('queued','retry','unknown','failed') DESC,id DESC LIMIT 200)").fetch_one(&mut db).await.map_err(err)?;
    Ok(
        json!({"settings":cfg,"locked":locked && action!="save","log":serde_json::from_str::<Value>(&log).map_err(err)?}),
    )
}

#[tauri::command]
pub async fn save_qr(app: tauri::AppHandle, mid: String, receipt: String) -> Result<String,String> {
    use std::io::Write;
    use tauri::Manager;
    if [&mid,&receipt].iter().any(|v| v.is_empty() || v.len()>20 || !v.bytes().all(|b|b.is_ascii_digit())) {
        return Err("Invalid card number".into());
    }
    let code = format!("VA-{mid}-{receipt}");
    let png = card(&code)?;
    let folder = app.path().download_dir().map_err(err)?;
    for n in 0..1000 {
        let suffix = if n==0 {String::new()} else {format!(" ({n})")};
        let file = folder.join(format!("{code}{suffix}.png"));
        match std::fs::File::create_new(&file) {
            Ok(mut f) => {
                f.write_all(&png).map_err(err)?;
                return Ok(file.display().to_string());
            }
            Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists => continue,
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
    let fields = if media.is_some() {
        &["name", "mid", "course", "start", "end", "sessions", "slot"][..]
    } else {
        &["name", "mid", "course", "end"][..]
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
fn sms_body(c: &Value, j: &Value) -> Value {
    let mut recipient = json!({"mobiles":s(j,"phone").trim_start_matches('+'),"VAR1":j["mid"],"VAR2":j["days"].to_string(),"VAR3":j["end"]});
    if j["kind"] == "attendance" {
        recipient["VAR4"] = json!(j["remaining"].to_string())
    }
    json!({"template_id":c[s(j,"kind")],"recipients":[recipient]})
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
    if j["channel"] == "SMS" {
        let response = request(
            client
                .post("https://control.msg91.com/api/v5/flow")
                .header("authkey", s(c, "auth"))
                .json(&sms_body(c, j)),
            false,
        )
        .await?;
        return sms_result(&response);
    }
    let url = format!(
        "https://graph.facebook.com/{}/{}",
        s(c, "version"),
        s(c, "number")
    );
    let mut media = None;
    if j["kind"] != "expired" {
        let code = format!("VA-{}-{}", s(j, "mid"), s(j, "card"));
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
fn sms_result(response: &Value) -> Outcome {
    match s(response, "type") {
        "success" => Ok(s(response, "message").chars().take(80).collect()),
        "error" => Err(("failed", "Check MSG91 account and approved template".into())),
        _ => Err(("unknown", "Check MSG91 delivery report".into())),
    }
}

async fn claim(db: &mut SqliteConnection, wa: bool, sms: bool) -> Result<Option<Value>, String> {
    let id:Option<i64>=sqlx::query_scalar("UPDATE outbox SET state='sending',attempts=attempts+1,next_attempt=unixepoch()+180 WHERE id=(
 SELECT id FROM outbox WHERE state IN ('queued','retry') AND next_attempt<=unixepoch()
 AND ((channel='WhatsApp' AND ?) OR (channel='SMS' AND ?)) ORDER BY kind='attendance' DESC,id LIMIT 1) RETURNING id")
 .bind(wa).bind(sms).fetch_optional(&mut *db).await.map_err(err)?;
    let Some(id) = id else { return Ok(None) };
    let row:Option<String>=sqlx::query_scalar("SELECT json_object('id',id,'mid',mid,'card',(SELECT id FROM Receipts WHERE mid=message_context.mid ORDER BY CAST(id AS INTEGER) LIMIT 1),'name',name,'phone',phone,'receipt',receipt,'course',course,'slot',slot,'sessions',sessions,'remaining',remaining,'days',days,'start',start,'end',end,'channel',channel,'kind',kind,'attempts',attempts,'skip',skip) FROM message_context WHERE id=?")
 .bind(id).fetch_optional(&mut *db).await.map_err(err)?;
    Ok(Some(match row {
        Some(text) => serde_json::from_str(&text).map_err(err)?,
        None => json!({"id":id,"skip":"Missing enrollment"}),
    }))
}
async fn finish(db: &mut SqliteConnection, j: &Value, outcome: Outcome) -> Result<(), String> {
    let (mut state, detail) = match outcome {
        Ok(id) => ("accepted", id),
        Err(e) => e,
    };
    let attempts = j["attempts"].as_i64().unwrap_or(1);
    if state == "retry" && attempts >= 12 {
        state = "failed"
    }
    let wait = (30_i64 << attempts.clamp(0, 7)).min(3600);
    sqlx::query("UPDATE outbox SET state=?,result=?,next_attempt=unixepoch()+? WHERE id=? AND state='sending'")
 .bind(state).bind(detail).bind(wait).bind(j["id"].as_i64()).execute(db).await.map_err(err)?;
    Ok(())
}
async fn tick(db: &mut SqliteConnection, client: &Client) -> Result<(), String> {
    let enabled:i64 = sqlx::query_scalar("SELECT count(*) FROM automatic_channels").fetch_one(&mut *db).await.map_err(err)?;
    if enabled == 0 { return Ok(()); }
    let settings = config(db).await?;
    if settings["sms"] == true && !s(&settings, "reminder").is_empty() {
        sqlx::query(include_str!("reminders.sql"))
        .bind("09")
        .execute(&mut *db)
        .await
        .map_err(err)?;
    }
    sqlx::query("UPDATE outbox SET state='unknown',result='Interrupted. Check provider before retrying' WHERE state='sending' AND next_attempt<unixepoch()").execute(&mut *db).await.map_err(err)?;
    sqlx::query("UPDATE outbox SET state='skipped',result='No longer applicable' WHERE state IN ('queued','retry') AND id IN (SELECT id FROM message_context WHERE skip IS NOT NULL)").execute(&mut *db).await.map_err(err)?;
    for _ in 0..20 {
        let cfg = config(db).await?;
        validate(&cfg)?;
        let Some(j) = claim(db, cfg["wa"] == true, cfg["sms"] == true).await? else {
            break;
        };
        let outcome = if let Some(reason) = j["skip"].as_str() {
            Err(("skipped", reason.to_string()))
        } else {
            send(client, &cfg, &j).await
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
    fn profile_protection(){
        let bytes=protect(b"synthetic-test-key",true).unwrap();
        assert_ne!(bytes,b"synthetic-test-key");
        assert_eq!(protect(&bytes,false).unwrap(),b"synthetic-test-key");
    }

    #[test]
    fn queue_lifecycle(){
        tauri::async_runtime::block_on(async {
            let mut db=open(std::path::Path::new(":memory:")).await.unwrap();
            sqlx::raw_sql(r#"
            INSERT INTO automatic_channels VALUES('WhatsApp'),('SMS');
            INSERT INTO Members(payload) VALUES('{"id":"1000","name":"Test","phone":"+919876543210","smsConsent":"+919876543210"}');
            INSERT INTO Courses(payload) VALUES('{"id":"1","name":"Swim"}');
            INSERT INTO Receipts(payload) VALUES(json_object('id','42','mid','1000','course','1','start',date('now','+330 minutes'),'end',date('now','+330 minutes','+7 days'),'sessions',10,'slot','6 AM'));
            INSERT INTO Attendance(payload) VALUES(json_object('id','9','mid','1000','receipt','42','smsRemaining',9,'date',date('now','+330 minutes')));
            UPDATE Receipts SET payload=payload;
            INSERT INTO Attendance(payload) VALUES(json_object('id','8','mid','1000','receipt','42','date',date('now','+330 minutes','-1 day')));
            "#).execute(&mut db).await.unwrap();
            assert!(claim(&mut db,false,false).await.unwrap().is_none());
            let wa=claim(&mut db,true,false).await.unwrap().unwrap();
            assert_eq!(wa["kind"],"welcome");
            assert!(wa["skip"].is_null());
            let c=json!({"language":"en","welcome":"welcome","attendance":"test"});
            let msg=wa_body(&c,&wa,Some("media"));
            assert_eq!(msg["template"]["components"][0]["parameters"][0]["image"]["id"],"media");
            assert_eq!(msg["template"]["components"][1]["parameters"][1]["text"],"1000");
            let qr=card("VA-1000-42").unwrap();
            assert_eq!(&qr[1..4],b"PNG");
            finish(&mut db,&wa,Ok("mock-id".into())).await.unwrap();
            let sms=claim(&mut db,true,true).await.unwrap().unwrap();
            assert_eq!(sms["kind"],"attendance");
            assert_eq!(sms_body(&c,&sms)["recipients"][0],json!({"mobiles":"919876543210","VAR1":"1000","VAR2":"7","VAR3":sms["end"],"VAR4":"9"}));
            finish(&mut db,&sms,Err(("retry","offline".into()))).await.unwrap();
            assert!(claim(&mut db,true,true).await.unwrap().is_none());
            sqlx::raw_sql("DELETE FROM Attendance WHERE id='9'; UPDATE outbox SET next_attempt=0;").execute(&mut db).await.unwrap();
            let deleted=claim(&mut db,true,true).await.unwrap().unwrap();
            assert!(deleted["skip"].is_string());
            finish(&mut db,&deleted,Err(("skipped","removed".into()))).await.unwrap();
            for _ in 0..2{
                sqlx::query(include_str!("reminders.sql")).bind("00").execute(&mut db).await.unwrap();
            }
            let count:i64=sqlx::query_scalar("SELECT count(*) FROM outbox WHERE kind='reminder'").fetch_one(&mut db).await.unwrap();
            assert_eq!(count,1);
            sqlx::raw_sql("INSERT INTO Receipts(payload) SELECT json_set(payload,'$.id','43','$.end',date('now','+330 minutes','+30 days')) FROM Receipts WHERE id='42';").execute(&mut db).await.unwrap();
            let outdated=claim(&mut db,true,true).await.unwrap().unwrap();
            assert_eq!(outdated["skip"],"Reminder outdated");
            let renewed=claim(&mut db,true,true).await.unwrap().unwrap();
            assert_eq!(renewed["kind"],"renewal");
            finish(&mut db,&renewed,Err(("retry","offline".into()))).await.unwrap();
            sqlx::query("UPDATE Members SET payload=json_set(payload,'$.phone','+919876543211')").execute(&mut db).await.unwrap();
            let state:String=sqlx::query_scalar("SELECT state FROM outbox WHERE kind='renewal'").fetch_one(&mut db).await.unwrap();
            assert_eq!(state,"skipped");
            assert!(sms_result(&json!({"type":"error"})).is_err());
            assert!(sms_result(&json!({"type":"success","message":"test"})).is_ok());
        });
    }
}
