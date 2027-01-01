pub mod archive;
pub mod background;
pub mod checksum;
pub mod commands;
pub mod downloader;
pub mod providers;
pub mod search;
pub mod storage;
pub mod sync;
pub mod virustotal;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::Manager;
#[cfg(desktop)]
use tauri::RunEvent;
#[cfg(desktop)]
use tauri_plugin_autostart::MacosLauncher;

use crate::commands::AppState;
use crate::providers::ProviderRegistry;
use crate::storage::Storage;

/// CLI flag passed by the autostart entry so the app boots straight into the tray.
#[cfg(desktop)]
const START_HIDDEN_ARG: &str = "--minimized";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg_attr(mobile, allow(unused_mut))]
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                background::show_main_window(app);
            }))
            .plugin(tauri_plugin_autostart::init(
                MacosLauncher::LaunchAgent,
                Some(vec![START_HIDDEN_ARG]),
            ))
            .on_window_event(background::handle_window_event);
    }

    let app = builder
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .or_else(|_| app.path().app_local_data_dir())
                .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;

            let storage = Storage::new(data_dir);
            let initial_store = storage.load().unwrap_or_default();
            let vt_cache = virustotal::VirusTotalCache::load(storage.data_dir());

            app.manage(AppState {
                storage,
                providers: ProviderRegistry::new(),
                store: Mutex::new(initial_store),
                active_downloads: Mutex::new(HashMap::new()),
                pending_checksum_installs: Mutex::new(HashMap::new()),
                settings_changed: Arc::new(tokio::sync::Notify::new()),
                vt_cache: Mutex::new(vt_cache),
                search_cache: Mutex::new(search::SearchCache::new()),
                sync_lock: Arc::new(tokio::sync::Mutex::new(())),
                active_device_poll: Mutex::new(None),
            });

            #[cfg(desktop)]
            {
                background::setup_tray(app.handle())?;
            }
            background::spawn_background_checker(app.handle().clone());

            // The window is created hidden (tauri.conf.json) to avoid a white flash.
            #[cfg(desktop)]
            {
                let start_hidden = std::env::args().any(|arg| arg == START_HIDDEN_ARG);
                if !start_hidden {
                    background::show_main_window(app.handle());
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_platform_info,
            commands::list_repositories,
            commands::add_repository,
            commands::update_repository,
            commands::remove_repository,
            commands::reorder_repositories,
            commands::check_repo_updates,
            commands::check_all_updates,
            commands::set_installed_version,
            commands::set_repo_mod_filters,
            commands::fetch_repo_readme,
            commands::open_external_url,
            commands::search_online_projects,
            commands::scan_asset_virustotal,
            commands::get_settings,
            commands::save_settings,
            commands::set_language,
            commands::save_appearance,
            commands::get_autostart,
            commands::set_autostart,
            commands::run_background_check_now,
            commands::get_data_dir_path,
            commands::open_data_dir,
            commands::clear_virustotal_cache,
            commands::get_default_install_dir,
            commands::get_default_minecraft_dirs,
            commands::resolve_repo_download_dir,
            commands::open_downloaded_file,
            commands::check_existing_installation,
            commands::download_and_install_asset,
            commands::confirm_pending_download,
            commands::discard_pending_download,
            commands::cancel_download,
            commands::open_repo_folder,
            commands::list_repo_executables,
            commands::set_repo_custom_install_dir,
            commands::set_repo_executable,
            commands::launch_repo_port,
            commands::pick_directory,
            commands::pick_executable_file,
            commands::sync_start_device_login,
            commands::sync_check_device_login,
            commands::sync_poll_device_login,
            commands::sync_disconnect,
            commands::sync_get_status,
            commands::sync_set_auto_sync,
            commands::sync_now,
        ])
        .build(tauri::generate_context!())
        .expect("error while building PortDock");

    app.run(|_app_handle, _event| {
        #[cfg(desktop)]
        {
            // Keep the Rust backend alive in the tray even if every window gets closed.
            // `app.exit(..)` ("Salir por completo") carries an exit code and still quits.
            if let RunEvent::ExitRequested { api, code, .. } = _event {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        }
    });
}
