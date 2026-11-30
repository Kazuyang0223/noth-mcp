mod commands;
mod watcher;

use noth_core::store::Store;

pub fn run() {
    let store = Store::open_default().expect("cannot open NOTH data folder");
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(store.clone())
        .setup(move |app| {
            watcher::start(app.handle().clone(), store.root.join("projects"));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_projects,
            commands::create_project,
            commands::load,
            commands::put,
            commands::set,
            commands::pick,
            commands::start,
            commands::stop,
            commands::answer,
            commands::commit,
            commands::history,
            commands::graph_at,
            commands::export,
            commands::import,
            commands::mcp_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NOTH");
}
