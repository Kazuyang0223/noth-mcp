mod commands;
mod model;
mod watcher;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(commands::Home(noth_core::file::home()))
        .setup(|app| {
            app.manage(watcher::FileWatch::start(app.handle().clone()));
            watcher::start_inbox(app.handle().clone(), noth_core::file::home());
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
            commands::wf_live,
            commands::wf_apply,
            commands::wf_reply,
        ])
        .build(tauri::generate_context!())
        .expect("error while running NOTH")
        .run(|_, ev| {
            // NOTH is closed: MCP goes back to working on files.
            if let tauri::RunEvent::Exit = ev {
                noth_core::live::clear_live(&noth_core::file::home());
            }
        });
}
