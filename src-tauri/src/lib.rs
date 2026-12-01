mod commands;
mod watcher;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(commands::Home(noth_core::file::home()))
        .setup(|app| {
            app.manage(watcher::FileWatch::start(app.handle().clone()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::wf_boot,
            commands::wf_new,
            commands::wf_open,
            commands::wf_save,
            commands::wf_save_as,
            commands::wf_discard,
            commands::mcp_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NOTH");
}
