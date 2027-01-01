//! Lightweight background mode: system tray, hide-to-tray window behavior and the
//! periodic (ETag-based) release checker that raises native desktop notifications.

use std::time::Duration;

use serde::Serialize;
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
#[cfg(desktop)]
use tauri::{Window, WindowEvent};
use tauri_plugin_notification::NotificationExt;
use tokio::time::{interval, MissedTickBehavior};

use crate::commands::{check_single_repo, AppState};
use crate::storage::{effective_language, AppSettings};

#[cfg(desktop)]
pub const MAIN_WINDOW: &str = "main";
/// Emitted with a `bool` payload (`true` = window visible) whenever the window is shown/hidden.
#[cfg(desktop)]
pub const EVENT_VISIBILITY: &str = "app-visibility";
/// Emitted for every repository where a new release was detected by a background check.
pub const EVENT_UPDATE_FOUND: &str = "update-found";
/// Emitted after a background check modified the local cache (UI should reload the list).
pub const EVENT_REPOS_REFRESHED: &str = "repos-refreshed";

#[cfg(desktop)]
const TRAY_ID: &str = "portdock-tray";
#[cfg(desktop)]
const MENU_SHOW: &str = "tray-show";
#[cfg(desktop)]
const MENU_CHECK: &str = "tray-check";
#[cfg(desktop)]
const MENU_QUIT: &str = "tray-quit";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFoundPayload {
    pub repo_id: String,
    pub alias: String,
    pub version: String,
}

fn current_settings(app: &AppHandle) -> Option<AppSettings> {
    let state = app.try_state::<AppState>()?;
    let store = state.store.lock().ok()?;
    Some(store.settings.clone())
}

#[cfg(desktop)]
pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    let _ = app.emit(EVENT_VISIBILITY, true);
}

#[cfg(desktop)]
pub fn hide_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.hide();
    }
    let _ = app.emit(EVENT_VISIBILITY, false);
}

#[cfg(desktop)]
fn tray_labels(lang: &str) -> (&'static str, &'static str, &'static str) {
    if lang == "en" {
        ("Open PortDock", "Check for updates", "Quit")
    } else {
        ("Abrir PortDock", "Buscar actualizaciones", "Salir")
    }
}

#[cfg(desktop)]
fn build_tray_menu(app: &AppHandle, lang: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let (show_label, check_label, quit_label) = tray_labels(lang);
    let show = MenuItem::with_id(app, MENU_SHOW, show_label, true, None::<&str>)?;
    let check = MenuItem::with_id(app, MENU_CHECK, check_label, true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, MENU_QUIT, quit_label, true, None::<&str>)?;
    Menu::with_items(app, &[&show, &check, &separator, &quit])
}

/// Rebuilds the system tray context menu to match the active language (`"es"` | `"en"`).
#[cfg(desktop)]
pub fn update_tray_language(app: &AppHandle, lang: &str) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    match build_tray_menu(app, lang) {
        Ok(menu) => {
            if let Err(err) = tray.set_menu(Some(menu)) {
                eprintln!("[portdock] could not update tray menu: {err}");
            }
        }
        Err(err) => eprintln!("[portdock] could not rebuild tray menu: {err}"),
    }
}

/// Mobile platforms do not have a system tray menu.
#[cfg(mobile)]
pub fn update_tray_language(_app: &AppHandle, _lang: &str) {}

/// Builds the tray icon (notification area) with its context menu.
#[cfg(desktop)]
pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let lang = current_settings(app)
        .map(|s| effective_language(s.language.as_deref()))
        .unwrap_or("es");
    let menu = build_tray_menu(app, lang)?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("PortDock")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            MENU_SHOW => show_main_window(app),
            MENU_CHECK => {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    run_check_cycle(&handle, true).await;
                });
            }
            MENU_QUIT => {
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(active) = state.active_downloads.lock() {
                        for flag in active.values() {
                            flag.store(true, std::sync::atomic::Ordering::Relaxed);
                        }
                    }
                }
                let _ = app.remove_tray_by_id(TRAY_ID);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

/// Applies the "close to tray" / "minimize to tray" preferences.
#[cfg(desktop)]
pub fn handle_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != MAIN_WINDOW {
        return;
    }
    let app = window.app_handle();
    let Some(settings) = current_settings(app) else {
        return;
    };

    match event {
        WindowEvent::CloseRequested { api, .. } if settings.close_to_tray => {
            api.prevent_close();
            hide_main_window(app);
        }
        WindowEvent::Resized(_)
            if settings.minimize_to_tray && window.is_minimized().unwrap_or(false) =>
        {
            hide_main_window(app);
        }
        _ => {}
    }
}

/// Runs one update check over every tracked repository (ETag / `If-None-Match` aware).
///
/// `manual` is `true` when triggered from the tray menu, which also reports "nothing new".
pub async fn run_check_cycle(app: &AppHandle, manual: bool) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };

    let (should_auto_sync, ids, notifications_enabled, lang) = {
        let Ok(store) = state.store.lock() else {
            return;
        };
        (
            store.sync.is_connected() && store.sync.auto_sync,
            store
                .repositories
                .iter()
                .map(|r| r.id.clone())
                .collect::<Vec<_>>(),
            store.settings.notifications_enabled,
            effective_language(store.settings.language.as_deref()),
        )
    };

    let mut ids = ids;
    if should_auto_sync {
        if let Err(err) = crate::sync::sync_now_internal(app, &state).await {
            eprintln!("[portdock] background sync failed: {err}");
        } else if let Ok(store) = state.store.lock() {
            ids = store.repositories.iter().map(|r| r.id.clone()).collect();
        }
    }

    let mut found: Vec<UpdateFoundPayload> = Vec::new();
    let mut cache_changed = false;

    for id in ids {
        let previous_latest = state.store.lock().ok().and_then(|store| {
            store
                .repositories
                .iter()
                .find(|r| r.id == id)
                .and_then(|r| r.latest_version.clone())
        });

        match check_single_repo(&state, &id).await {
            Ok(response) => {
                if !response.not_modified {
                    cache_changed = true;
                }
                let repo = response.repo;
                // Only announce genuinely new releases (skip the very first lookup of a repo).
                if repo.has_update
                    && previous_latest.is_some()
                    && repo.latest_version != previous_latest
                {
                    if let Some(version) = repo.latest_version.clone() {
                        found.push(UpdateFoundPayload {
                            repo_id: repo.id.clone(),
                            alias: repo.alias.clone(),
                            version,
                        });
                    }
                }
            }
            Err(err) => eprintln!("[portdock] background check failed for {id}: {err}"),
        }
    }

    if cache_changed {
        let _ = app.emit(EVENT_REPOS_REFRESHED, ());
    }
    for payload in &found {
        let _ = app.emit(EVENT_UPDATE_FOUND, payload);
    }

    if !found.is_empty() && notifications_enabled {
        let (title, body) = if lang == "en" {
            let body = match found.as_slice() {
                [single] => format!("{} {} is now available.", single.alias, single.version),
                many => format!("{} ports have a new version available.", many.len()),
            };
            ("New update", body)
        } else {
            let body = match found.as_slice() {
                [single] => format!("{} {} ya está disponible.", single.alias, single.version),
                many => format!("{} ports tienen una nueva versión disponible.", many.len()),
            };
            ("Nueva actualización", body)
        };
        notify(app, title, &body);
    } else if found.is_empty() && manual {
        let body = if lang == "en" {
            "Everything is up to date: no new versions."
        } else {
            "Todo está al día: no hay nuevas versiones."
        };
        notify(app, "PortDock", body);
    }
}

fn notify(app: &AppHandle, title: &str, body: &str) {
    if let Err(err) = app.notification().builder().title(title).body(body).show() {
        eprintln!("[portdock] could not show notification: {err}");
    }
}

/// Spawns the periodic checker. The interval and on/off switch are re-read whenever
/// the settings change (`AppState::settings_changed`), so no restart is needed.
pub fn spawn_background_checker(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            let Some(changed) = app
                .try_state::<AppState>()
                .map(|state| state.settings_changed.clone())
            else {
                tokio::time::sleep(Duration::from_secs(1)).await;
                continue;
            };
            let (enabled, minutes) = current_settings(&app)
                .map(|s| (s.background_check_enabled, s.check_interval_minutes))
                .unwrap_or((false, 60));

            if !enabled {
                changed.notified().await;
                continue;
            }

            let mut ticker = interval(Duration::from_secs(u64::from(minutes) * 60));
            ticker.set_missed_tick_behavior(MissedTickBehavior::Delay);
            // The first tick completes immediately; skip it so startup stays quiet.
            ticker.tick().await;

            loop {
                tokio::select! {
                    _ = ticker.tick() => run_check_cycle(&app, false).await,
                    _ = changed.notified() => break,
                }
            }
        }
    });
}
