mod accounts;
mod visits;
mod receipts;
mod backups;
mod storage;
mod documents;
mod members;
mod messaging;

fn title_icon(theme: tauri::Theme) -> tauri::image::Image<'static> {
    match theme {
        tauri::Theme::Dark => tauri::include_image!("./icons/dark.png"),
        _ => tauri::include_image!("./icons/light.png"),
    }
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            storage::load_local,
            storage::collection_totals,
            visits::check_in,
            visits::history,
            visits::member_photo,
            visits::remove_visit,
            backups::manage_backups,
            documents::export_documents,
            documents::save_excel,
            members::delete_member,
            receipts::delete_receipt_entry,
            storage::save_local,
            messaging::messaging,
            messaging::registration_qr,
            messaging::save_qr
        ])
        .setup(|app| {
            use tauri::Manager;
            if let Some(window) = app.get_webview_window("main") {
                window.set_icon(title_icon(window.theme().unwrap_or(tauri::Theme::Light)))?;
            }
            tauri::async_runtime::spawn(messaging::run(app.handle().clone()));
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::ThemeChanged(theme) = event {
                let _ = window.set_icon(title_icon(*theme));
            }
        })
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running Vardhana Academy");
}
