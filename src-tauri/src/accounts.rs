use crate::members::verify_admin;
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::pbkdf2;
use serde_json::Value;
use sqlx::SqliteConnection;
use std::num::NonZeroU32;

fn matches(user: &Value, secret: &str, recovery: bool) -> bool {
    let (salt, hash) = if recovery {
        ("recoverySalt", "recoveryHash")
    } else {
        ("salt", "hash")
    };
    let Some(salt) = user[salt].as_str() else {
        return false;
    };
    let Ok(hash) = STANDARD.decode(user[hash].as_str().unwrap_or_default()) else {
        return false;
    };
    !secret.is_empty()
        && hash.len() == 32
        && pbkdf2::verify(
            pbkdf2::PBKDF2_HMAC_SHA256,
            NonZeroU32::new(600_000).unwrap(),
            salt.as_bytes(),
            secret.as_bytes(),
            &hash,
        )
        .is_ok()
}

// Validate against the current rows inside the same transaction as the version check.
pub async fn authorize(
    db: &mut SqliteConnection,
    users: &Value,
    proof: &Value,
) -> Result<(), String> {
    let denied = "Account change not authorized.";
    let stored: Vec<String> = sqlx::query_scalar("SELECT payload FROM Users")
        .fetch_all(&mut *db)
        .await
        .map_err(|e| e.to_string())?;
    let rows = users.as_array().ok_or(denied)?;
    if stored.is_empty() {
        return if rows.len() == 1 && rows[0]["role"] == "Admin" {
            Ok(())
        } else {
            Err(denied.into())
        };
    }
    let actor = proof["actor"].as_str().ok_or(denied)?;
    let secret = proof["secret"].as_str().ok_or(denied)?;
    let action = proof["action"].as_str().ok_or(denied)?;
    if action == "manage" || action == "reset" {
        verify_admin(db, actor, secret).await?;
    }
    if action == "manage" {
        if !rows
            .iter()
            .any(|r| r["id"] == actor && r["role"] == "Admin")
        {
            return Err(denied.into());
        }
        // Editing account details must not double as a password reset.
        for raw in stored {
            let old: Value = serde_json::from_str(&raw).map_err(|_| denied)?;
            if let Some(new) = rows.iter().find(|r| r["id"] == old["id"]) {
                if new["hash"] != old["hash"] || new["salt"] != old["salt"] {
                    return Err(denied.into());
                }
                if new["role"] == old["role"] {
                    if new["recoveryHash"] != old["recoveryHash"]
                        || new["recoverySalt"] != old["recoverySalt"]
                    {
                        return Err(denied.into());
                    }
                } else if !new["recoveryHash"].is_null() || !new["recoverySalt"].is_null() {
                    return Err(denied.into());
                }
            }
        }
        return Ok(());
    }
    if rows.len() != stored.len() {
        return Err(denied.into());
    }
    let mut changed = false;
    for raw in stored {
        let mut old: Value = serde_json::from_str(&raw).map_err(|_| denied)?;
        let new = rows.iter().find(|r| r["id"] == old["id"]).ok_or(denied)?;
        if old == *new {
            continue;
        }
        if changed || old["id"] != proof["target"] {
            return Err(denied.into());
        }
        changed = true;
        let own = old["id"] == actor;
        let admin = old["role"] == "Admin";
        match action {
            "recover" if own && admin && matches(&old, secret, true) => (),
            "generate" if own && admin && matches(&old, secret, false) => (),
            "change" if own && matches(&old, secret, false) => (),
            "reset" if !own && old["role"] == "User" => (),
            _ => return Err(denied.into()),
        }
        if action != "generate" {
            old["hash"] = new["hash"].clone();
            old["salt"] = new["salt"].clone();
        }
        if action == "recover" || action == "generate" {
            if new["recoveryHash"] == old["recoveryHash"] || !new["recoveryHash"].is_string() {
                return Err(denied.into());
            }
            old["recoveryHash"] = new["recoveryHash"].clone();
            old["recoverySalt"] = new["recoverySalt"].clone();
        }
        if old != *new {
            return Err(denied.into());
        }
    }
    if !changed {
        return Err(denied.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn hash(secret: &str) -> String {
        let mut bytes = [0; 32];
        pbkdf2::derive(
            pbkdf2::PBKDF2_HMAC_SHA256,
            NonZeroU32::new(600_000).unwrap(),
            b"test-salt",
            secret.as_bytes(),
            &mut bytes,
        );
        STANDARD.encode(bytes)
    }
    #[test]
    fn account_permissions() {
        tauri::async_runtime::block_on(async {
            let mut db = crate::storage::open(std::path::Path::new(":memory:"))
                .await
                .unwrap();
            let admin = json!({"id":"1","login":"AD100","role":"Admin","hash":hash("admin-pass"),"salt":"test-salt",
              "recoveryHash":hash("single-use"),"recoverySalt":"test-salt"});
            let staff = json!({"id":"2","login":"US100","role":"User","hash":hash("staff-pass"),"salt":"test-salt"});
            for row in [&admin, &staff] {
                sqlx::query("INSERT INTO Users(payload) VALUES(?)")
                    .bind(row.to_string())
                    .execute(&mut db)
                    .await
                    .unwrap();
            }
            let mut rows = json!([admin, staff]);
            rows[1]["hash"] = json!(hash("replacement"));
            let mut proof = json!({"actor":"1","target":"2","action":"reset","secret":"wrong"});
            assert!(authorize(&mut db, &rows, &proof).await.is_err());
            proof["secret"] = json!("admin-pass");
            authorize(&mut db, &rows, &proof).await.unwrap();
            proof["actor"] = json!("2");
            proof["secret"] = json!("staff-pass");
            assert!(authorize(&mut db, &rows, &proof).await.is_err());
            proof["action"] = json!("change");
            authorize(&mut db, &rows, &proof).await.unwrap();
            rows[1]["role"] = json!("Admin");
            assert!(authorize(&mut db, &rows, &proof).await.is_err());
            rows[1] = staff;
            rows[0]["hash"] = json!(hash("new-admin"));
            let recovery =
                json!({"actor":"1","target":"1","action":"recover","secret":"single-use"});
            assert!(authorize(&mut db, &rows, &recovery).await.is_err());
            rows[0]["recoveryHash"] = json!(hash("next-code"));
            authorize(&mut db, &rows, &recovery).await.unwrap();
            sqlx::query("UPDATE Users SET payload=? WHERE id='1'")
                .bind(rows[0].to_string())
                .execute(&mut db)
                .await
                .unwrap();
            rows[0]["recoveryHash"] = admin["recoveryHash"].clone();
            assert!(authorize(&mut db, &rows, &recovery).await.is_err());
        });
    }
}
