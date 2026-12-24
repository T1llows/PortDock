pub mod archive;
pub mod commands;
pub mod downloader;
pub mod providers;
pub mod storage;

use std::collections::HashMap;
use std::sync::Mutex;
use tauri::Manager;

use crate::commands::AppState;
use crate::providers::ProviderRegistry;
use crate::storage::Storage;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");

            let storage = Storage::new(data_dir);
            let initial_store = storage.load().unwrap_or_default();

            app.manage(AppState {
                storage,
                providers: ProviderRegistry::new(),
                store: Mutex::new(initial_store),
                active_downloads: Mutex::new(HashMap::new()),
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_repositories,
            commands::add_repository,
            commands::remove_repository,
            commands::check_repo_updates,
            commands::check_all_updates,
            commands::set_installed_version,
            commands::fetch_repo_readme,
            commands::open_external_url,
            commands::get_settings,
            commands::save_settings,
            commands::get_data_dir_path,
            commands::get_default_install_dir,
            commands::check_existing_installation,
            commands::download_and_install_asset,
            commands::cancel_download,
            commands::open_repo_folder,
            commands::list_repo_executables,
            commands::set_repo_executable,
            commands::launch_repo_port,
            commands::pick_directory,
            commands::pick_executable_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PortDock");
}
