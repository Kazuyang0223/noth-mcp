mod attach;
mod commands;
mod model;
mod watcher;

use std::sync::Arc;
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(commands::Home(noth_core::file::home()))
        .manage(model::server::Model::new(noth_core::file::home()))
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
            commands::wf_check,
            model::model_status,
            model::model_install,
            model::model_cancel,
            model::model_remove,
            model::model_set_on,
            model::model_decide,
            model::sys_info,
            model::llm_catalog,
            model::llm_status,
            model::llm_install,
            model::llm_remove,
            model::llm_set_on,
            model::runtime_set,
            model::llm_chat,
            model::read_attachment,
        ])
        .build(tauri::generate_context!())
        .expect("error while running NOTH")
        .run(|app, ev| {
            if let tauri::RunEvent::Exit = ev {
                // NOTH is closed: MCP goes back to working on files, and the model process ends.
                noth_core::live::clear_live(&noth_core::file::home());
                app.state::<Arc<model::server::Model>>().stop();
            }
        });
}
