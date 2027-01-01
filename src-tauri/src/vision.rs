use super::{err, protect, s};
use serde_json::{json, Value};
use std::{fs, path::PathBuf, time::Duration};

pub(super) async fn vision(file: PathBuf, action: &str, input: Value) -> Result<Value, String> {
    let mut cfg = load(&file)?;
    match action {
        "vision_get" => {}
        "vision_save" => {
            let number = s(&input, "number");
            if !(10..=15).contains(&number.len()) || !number.bytes().all(|b| b.is_ascii_digit()) {
                return Err("Enter a WhatsApp number with 10 to 15 digits.".into());
            }
            for key in ["token", "password"] {
                if !s(&input, key).is_empty() {
                    cfg[key] = input[key].clone();
                } else if number != s(&cfg, "number") || s(&cfg, key).is_empty() {
                    return Err("Enter the token and password for this number.".into());
                }
            }
            cfg["number"] = json!(number);
            for key in ["enabled", "collection"] {
                cfg[key] = json!(input[key] == true);
            }
            let tmp = file.with_extension("tmp");
            fs::write(&tmp, protect(cfg.to_string().as_bytes(), true)?).map_err(err)?;
            fs::rename(tmp, &file).map_err(err)?;
        }
        "vision_login" if cfg["enabled"] == true && !s(&cfg, "token").is_empty() => {
            let error = "Could not load the WhatsApp QR code. Check your token and connection.";
            let body = reqwest::Client::builder()
                .timeout(Duration::from_secs(20))
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .map_err(|_| error)?
                .get("https://wts.vision360solutions.co.in/api/qrCode")
                .query(&[("token", s(&cfg, "token"))])
                .send()
                .await
                .and_then(|r| r.error_for_status())
                .map_err(|_| error)?
                .text()
                .await
                .map_err(|_| error)?;
            let data = serde_json::from_str::<Value>(&body).unwrap_or(Value::String(body));
            return login_result(&data).ok_or_else(|| error.into());
        }
        _ => return Err("Enable WhatsApp and save your token first.".into()),
    }
    Ok(
        json!({"number":s(&cfg,"number"),"enabled":cfg["enabled"] == true,
        "collection":cfg["collection"] == true,"saved":!s(&cfg,"token").is_empty() && !s(&cfg,"password").is_empty()}),
    )
}

fn login_result(data: &Value) -> Option<Value> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    if data["connected"] == true {
        return Some(json!("connected"));
    }
    if let Some(raw) = data.as_str() {
        let text = raw.trim();
        if matches!(
            text.to_ascii_lowercase().as_str(),
            "connected" | "already connected" | "whatsapp is connected"
        ) {
            return Some(json!("connected"));
        }
        let code = text.rsplit_once("base64,").map_or(text, |(_, v)| v);
        if code.len() < 2_000_000 && (code.starts_with("iVBOR") || code.starts_with("/9j/")) {
            let bytes = STANDARD.decode(code).ok()?;
            let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                "png"
            } else if bytes.starts_with(&[255, 216, 255]) {
                "jpeg"
            } else {
                return None;
            };
            return Some(json!(format!("data:image/{mime};base64,{code}")));
        }
    }
    data.as_object()?
        .iter()
        .filter(|(k, _)| {
            matches!(
                k.to_lowercase().as_str(),
                "qr" | "qrcode"
                    | "qr_code"
                    | "base64"
                    | "image"
                    | "data"
                    | "result"
                    | "status"
                    | "message"
            )
        })
        .find_map(|(_, v)| login_result(v))
}

#[test]
fn login_responses() {
    assert_eq!(
        login_result(&json!({"message":"Connected"})),
        Some(json!("connected"))
    );
    assert!(login_result(&json!({"message":"Disconnected"})).is_none());
    assert!(
        login_result(&json!({"data":{"qrCode":"data:image/png;base64,iVBORw0KGgo="}})).is_some()
    );
}

fn load(file: &std::path::Path) -> Result<Value, String> {
    let cfg: Value = match fs::read(file) {
        Ok(data) => serde_json::from_slice(&protect(&data, false)?)
            .map_err(|_| "Cannot read WhatsApp API settings.")?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => json!({}),
        Err(e) => return Err(err(e)),
    };
    Ok(cfg)
}

pub(super) fn active(file: &std::path::Path) -> Result<Value, String> {
    let data = load(file)?;
    if data["enabled"] != true || s(&data, "token").is_empty() {
        return Err("Enable WhatsApp Status and save a WhatsApp API token first.".into());
    }
    Ok(data)
}

use super::{card, request, Outcome};
use reqwest::{multipart::Part, Client};
type Failure = (&'static str, String);

fn render(company: &Value, job: &Value) -> Result<(String, String), Failure> {
    let catalog: Value = serde_json::from_str(include_str!("../../src/waCatalog.json"))
        .map_err(|_| ("failed", "Invalid template catalog".into()))?;
    let key = match s(job, "kind") {
        "finished" => "end0".to_owned(),
        other => other.to_owned(),
    };
    let body = company["waTemplates"][&key]
        .as_str()
        .or_else(|| catalog[&key][1].as_str())
        .filter(|v| !v.trim().is_empty())
        .ok_or(("failed", "Missing WhatsApp template".into()))?;
    let mut text = String::new();
    let mut rest = body;
    while let Some((before, tail)) = rest.split_once('{') {
        text.push_str(before);
        let (tag, after) = tail
            .split_once('}')
            .ok_or(("failed", "Invalid template field".into()))?;
        let v = match tag {
            "academy" => &company["name"],
            "academyPhone" => &company["phone"],
            "academyEmail" => &company["email"],
            "academyAddress" => &company["address"],
            "academyWebsite" => &company["website"],
            "id" => &job["mid"],
            "name" | "course" | "remaining" | "end" => &job[tag],
            _ => return Err(("failed", "Unknown template field".into())),
        };
        if let Some(value) = v.as_str() {
            text.push_str(value)
        } else if v.is_number() {
            text.push_str(&v.to_string())
        }
        rest = after;
    }
    text.push_str(rest);
    Ok((key, text))
}

fn attachment(data: &str) -> Result<Part, Failure> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let invalid = || {
        (
            "failed",
            "Check the attachment in WhatsApp templates".to_owned(),
        )
    };
    let (header, raw) = data.split_once(',').ok_or_else(invalid)?;
    if raw.len() > 7_000_000 {
        return Err(invalid());
    }
    let bytes = STANDARD.decode(raw).map_err(|_| invalid())?;
    let (mime, name) = match header {
        "data:application/pdf;base64" if bytes.starts_with(b"%PDF-") => {
            ("application/pdf", "academy.pdf")
        }
        "data:image/webp;base64" if bytes.get(8..12) == Some(b"WEBP") => {
            ("image/webp", "academy.webp")
        }
        "data:image/png;base64" if bytes.starts_with(b"\x89PNG") => ("image/png", "academy.png"),
        "data:image/jpeg;base64" if bytes.starts_with(&[255, 216, 255]) => {
            ("image/jpeg", "academy.jpg")
        }
        _ => return Err(invalid()),
    };
    Part::bytes(bytes)
        .file_name(name)
        .mime_str(mime)
        .map_err(|_| invalid())
}

fn accepted(reply: &Value) -> Outcome {
    let status = s(reply, "status").to_ascii_lowercase();
    if reply["success"] == false
        || reply["status"] == false
        || matches!(status.as_str(), "error" | "failed" | "failure")
    {
        return Err(("failed", "WhatsApp API rejected the message".into()));
    }
    let id = &reply["msg_id"];
    if reply["success"] == true
        || reply["status"] == true
        || matches!(status.as_str(), "success" | "queued" | "accepted")
        || id.is_number()
        || !s(reply, "msg_id").is_empty()
    {
        return Ok(if id.is_number() {
            id.to_string()
        } else if !s(reply, "msg_id").is_empty() {
            s(reply, "msg_id").to_owned()
        } else {
            "WhatsApp API accepted".into()
        });
    }
    Err(("unknown", "Check WhatsApp API before retrying".into()))
}

async fn submit(
    client: &Client,
    token: &str,
    phone: &str,
    text: &str,
    file: Option<Part>,
) -> Outcome {
    let action = match (&file, text.is_empty()) {
        (None, _) => "sendText",
        (Some(_), true) => "sendFiles",
        (Some(_), false) => "sendFileWithCaption",
    };
    let mut req = client
        .post(format!("https://wts.vision360solutions.co.in/api/{action}"))
        .query(&[("token", token), ("phone", phone)]);
    if !text.is_empty() {
        req = req.query(&[("message", text)])
    }
    if let Some(part) = file {
        req = req.multipart(reqwest::multipart::Form::new().part("file", part))
    }
    accepted(&request(req).await?)
}

pub(super) async fn deliver(
    client: &Client,
    db: &mut sqlx::SqliteConnection,
    account: &Value,
    job: &Value,
) -> Outcome {
    let phone = s(job, "phone")
        .strip_prefix("+91")
        .filter(|p| p.len() == 10 && p.bytes().all(|b| b.is_ascii_digit()))
        .ok_or(("failed", "Check Indian contact number".into()))?;
    let phone = format!("91{phone}");
    let token = s(account, "token");
    let raw: String = sqlx::query_scalar("SELECT payload FROM Company LIMIT 1")
        .fetch_one(&mut *db)
        .await
        .map_err(|_| ("failed", "Cannot load WhatsApp templates".to_string()))?;
    let company: Value =
        serde_json::from_str(&raw).map_err(|_| ("failed", "Invalid company record".to_string()))?;
    let (key, text) = render(&company, job)?;
    let data = s(&company["waImages"], &key);
    let file = if data.is_empty() {
        None
    } else {
        Some(attachment(data)?)
    };
    if key == "welcome" {
        let id = job["id"].as_i64().unwrap_or_default();
        let bundle: Option<(Vec<u8>,i64,bool)> = sqlx::query_as(
            "SELECT f.docs,f.sent,EXISTS(SELECT 1 FROM Receipts r WHERE r.id=f.enrollment
             AND r.mid=? AND NOT coalesce(r.payload->>'cancel',0)) FROM registration_files f WHERE f.job=?")
            .bind(s(job,"mid")).bind(id).fetch_optional(&mut *db).await
            .map_err(|_| ("retry","Cannot load registration documents".to_owned()))?;
        let later = s(job, "receipt").starts_with("DOC:");
        if let Some((encrypted, sent, valid)) = bundle {
            if !valid {
                return Err(("skipped", "Enrollment cancelled or removed".into()));
            }
            let docs = decode_pair(&encrypted)?;
            let mut parts = Vec::from(docs);
            if !later {
                parts.extend(file);
            }
            let mut result = String::from("Documents accepted");
            for (index, part) in parts.into_iter().enumerate().skip(sent as usize) {
                let caption = if index == 0 && !later {
                    text.as_str()
                } else {
                    ""
                };
                result = submit(client, token, &phone, caption, Some(part)).await?;
                sqlx::query("UPDATE registration_files SET sent=? WHERE job=?")
                    .bind(index as i64 + 1)
                    .bind(id)
                    .execute(&mut *db)
                    .await
                    .map_err(|_| {
                        (
                            "unknown",
                            "File accepted. Check delivery before retrying.".to_owned(),
                        )
                    })?;
            }
            return Ok(result);
        }
        if later {
            return Err(("failed", "Registration documents unavailable".into()));
        }
    }
    if key == "staff" {
        let code = format!("VA-ST-{}", s(job, "receipt").trim_start_matches("ST:"));
        let qr = Part::bytes(card(&code).map_err(|e| ("failed", e))?)
            .file_name("attendance.png")
            .mime_str("image/png")
            .unwrap();
        if file.is_none() {
            return submit(client, token, &phone, &text, Some(qr)).await;
        }
        let id = submit(client, token, &phone, &text, file).await?;
        let qr_id = submit(client, token, &phone, "", Some(qr))
            .await
            .map_err(|_| {
                (
                    "unknown",
                    "Attachment accepted. Check staff QR separately before retrying.".to_owned(),
                )
            })?;
        return Ok(format!("{id} / {qr_id}"));
    }
    submit(client, token, &phone, &text, file).await
}

#[test]
fn registration_attachments() {
    let company = json!({"name":"Academy","waTemplates":{"welcome":"Hi {name} from {academy}","staff":"Welcome {id}"}});
    assert_eq!(
        render(&company, &json!({"kind":"welcome","name":"A"}))
            .unwrap()
            .1,
        "Hi A from Academy"
    );
    assert_eq!(
        render(&company, &json!({"kind":"staff","mid":"ST1"}))
            .unwrap()
            .1,
        "Welcome ST1"
    );
    assert!(attachment("data:application/pdf;base64,JVBERi0xLjQ=").is_ok());
    assert!(attachment("data:application/pdf;base64,SGVsbG8=").is_err());
    assert!(accepted(&json!({"success":false})).is_err());
    assert!(accepted(&json!({"status":"success","msg_id":42})).is_ok());
    assert_eq!(
        render(&company, &json!({"kind":"finished","remaining":0}))
            .unwrap()
            .0,
        "end0"
    );
}

fn decode_pair(encrypted: &[u8]) -> Result<[Part; 2], Failure> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let invalid = || {
        (
            "failed",
            "Cannot read registration PDFs on this Windows profile".to_owned(),
        )
    };
    let plain = protect(encrypted, false).map_err(|_| invalid())?;
    let [receipt, card]: [String; 2] = serde_json::from_slice(&plain).map_err(|_| invalid())?;
    let pdf = |data: String, name: &'static str| {
        let bytes = STANDARD.decode(data).map_err(|_| invalid())?;
        if !bytes.starts_with(b"%PDF-") {
            return Err(invalid());
        }
        Part::bytes(bytes)
            .file_name(name)
            .mime_str("application/pdf")
            .map_err(|_| invalid())
    };
    Ok([
        pdf(receipt, "Receipt.pdf")?,
        pdf(card, "Membership-Card.pdf")?,
    ])
}

#[test]
#[cfg(windows)]
fn enrollment_documents_are_private_and_released() {
    tauri::async_runtime::block_on(async {
        let mut db = super::open(std::path::Path::new(":memory:")).await.unwrap();
        sqlx::raw_sql(r#"
            INSERT INTO automatic_channels VALUES('WhatsApp');
            INSERT INTO Members(payload) VALUES('{"id":"1000","name":"Test","phone":"+919876543210","welcomeOnRegistration":true}');
            INSERT INTO Courses(payload) VALUES('{"id":"1","name":"Swim"}');
            INSERT INTO Receipts(payload) VALUES('{"id":"42","mid":"1000","course":"1","sessions":6}');
        "#).execute(&mut db).await.unwrap();
        super::queue_documents(&mut db,&json!({"mid":"1000","receipt":"42","newMember":true,
            "files":["JVBERi0xLjQ=","JVBERi0xLjU="]})).await.unwrap();
        let job=super::claim(&mut db).await.unwrap().unwrap();
        assert_eq!(job["kind"],"welcome");
        let data: Vec<u8>=sqlx::query_scalar("SELECT docs FROM registration_files WHERE job=?")
            .bind(job["id"].as_i64()).fetch_one(&mut db).await.unwrap();
        assert!(!data.starts_with(b"["));
        assert!(decode_pair(&data).is_ok());
        super::finish(&mut db,&job,Ok("accepted".into())).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM registration_files").fetch_one(&mut db).await.unwrap(),0);
    });
}
