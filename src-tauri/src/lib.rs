mod storage;
mod documents;
mod members;
mod messaging;
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            storage::load_local,
            documents::export_documents,
            members::delete_member,
            storage::save_local,
            messaging::messaging,
            messaging::save_qr
        ])
        .setup(|app| {
            tauri::async_runtime::spawn(messaging::run(app.handle().clone()));
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running Vardhana Academy");
}
