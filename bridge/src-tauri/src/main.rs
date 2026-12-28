#![windows_subsystem = "windows"]

// What each system does its own way.
#[cfg_attr(windows, path = "windows.rs")]
#[cfg_attr(target_os = "macos", path = "macos.rs")]
mod platform;
mod cloudflare;
mod runtime;
mod settings;
mod supervisor;

use cloudflare::Setup;
use settings::{Provider, Settings};
use supervisor::{Report, State as ProviderState};
use std::{
    path::PathBuf,
    sync::{mpsc, Mutex},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{TrayIconBuilder, TrayIconEvent},
    webview::NewWindowResponse,
    AppHandle, Manager, RunEvent, State, WebviewWindowBuilder,
};

struct Bridge {
    home: PathBuf,
    settings: Mutex<Settings>,
    updates: mpsc::Sender<Settings>,
    status: supervisor::Status,
    setup: Setup,
}

impl Bridge {
    fn apply(&self, change: impl FnOnce(&mut Settings)) -> Result<(), String> {
        let mut current = self.settings.lock().unwrap();
        let mut next = current.clone();
        change(&mut next);
        platform::startup(next.startup).map_err(|e| e.to_string())?;
        if let Err(e) = next.save(&self.home) {
            let _ = platform::startup(current.startup);
            return Err(e.to_string());
        }
        self.updates
            .send(next.clone())
            .map_err(|_| "Restart Bridge to apply these settings")?;
        *current = next;
        Ok(())
    }
}

#[tauri::command]
fn settings(bridge: State<'_, Bridge>) -> serde_json::Value {
    let current = bridge.settings.lock().unwrap();
    serde_json::json!({
        "startup": current.startup,
        "ollama": current.ollama.provider,
        "comfyui": current.comfyui.provider
    })
}

#[tauri::command]
async fn status(bridge: State<'_, Bridge>) -> Result<[Report; 2], String> {
    let mut reports = bridge.status.lock().unwrap().clone();
    let servers = {
        let current = bridge.settings.lock().unwrap();
        [
            ("Ollama", current.ollama.provider.port),
            ("ComfyUI", current.comfyui.provider.port),
        ]
    };
    // Only while the window is open. A TCP connection checks the local listener
    // without sending prompts or loading any models.
    tauri::async_runtime::spawn_blocking(move || {
        for (report, (name, port)) in reports.iter_mut().zip(servers) {
            if report.state == ProviderState::Online {
                let local = std::net::SocketAddr::from(([127, 0, 0, 1], port));
                if std::net::TcpStream::connect_timeout(
                    &local,
                    std::time::Duration::from_millis(300),
                )
                .is_err()
                {
                    report.state = ProviderState::Problem;
                    report.message = format!("{name} isn't running on port {port}");
                }
            }
        }
        reports
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn provider_key(bridge: State<'_, Bridge>, name: String) -> Result<String, String> {
    let current = bridge.settings.lock().unwrap();
    match name.as_str() {
        "Ollama" => Ok(current.ollama.key.clone()),
        "ComfyUI" => Ok(current.comfyui.key.clone()),
        _ => Err("Unknown provider".into()),
    }
}

#[tauri::command]
async fn browse() -> Option<String> {
    rfd::AsyncFileDialog::new()
        .add_filter("Cloudflare Tunnel", &["yml", "yaml"])
        .pick_file()
        .await
        .map(|f| f.path().to_string_lossy().into_owned())
}

#[tauri::command]
fn save(
    bridge: State<'_, Bridge>,
    mut ollama: Provider,
    mut comfyui: Provider,
    startup: bool,
) -> Result<(), String> {
    ollama.validate("Ollama")?;
    comfyui.validate("ComfyUI")?;
    bridge.apply(|next| {
        next.ollama.provider = ollama;
        next.comfyui.provider = comfyui;
        next.startup = startup;
    })
}

/// Returns once the person has signed in and the provider is on, or they cancel.
#[tauri::command]
async fn connect_cloudflare(app: AppHandle, name: String, mut config: Provider) -> Result<(), String> {
    config.enabled = true;
    config.tunnel = String::new();
    config.address = String::new();
    // Before signing in, so a wrong port doesn't leave a tunnel behind.
    config.validate(&name)?;
    tauri::async_runtime::spawn_blocking(move || {
        let bridge = app.state::<Bridge>();
        let tunnel = bridge
            .setup
            .connect(&bridge.home, &name)
            .map_err(|e| e.to_string())?;
        config.tunnel = tunnel.token;
        config.address = tunnel.address;
        bridge.apply(|next| match name.as_str() {
            "Ollama" => next.ollama.provider = config,
            _ => next.comfyui.provider = config,
        })?;
        open(&app);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn cancel_cloudflare(bridge: State<'_, Bridge>) {
    bridge.setup.cancel();
}

#[tauri::command]
fn add_to_silkchat(bridge: State<'_, Bridge>, name: String) {
    let current = bridge.settings.lock().unwrap();
    let (id, address) = match name.as_str() {
        "Ollama" => ("ollama", &current.ollama.provider.address),
        _ => ("comfyui", &current.comfyui.provider.address),
    };
    // Cloudflare's own answer, so it's only letters, digits, dots, and dashes.
    platform::open_link(&format!(
        "https://silkchat.dev/settings/ai-setup?tab=providers&connect={id}&address={address}"
    ));
}

fn open(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    // No renderer is needed at sign-in or after closing the window.
    let window =
        WebviewWindowBuilder::from_config(app, &app.config().app.windows[0]).and_then(|builder| {
            builder
                // The window's own address, on macOS and then on Windows.
                .on_navigation(|url| {
                    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
                })
                .on_new_window(|url, _| {
                    // Links open in the browser, never in a window of ours.
                    if url.scheme() == "https" {
                        platform::open_link(url.as_str());
                    }
                    NewWindowResponse::Deny
                })
                .build()
        });
    if let Err(error) = window {
        rfd::MessageDialog::new()
            .set_title("SilkChat Bridge")
            .set_description(error.to_string())
            .show();
    }
}

fn main() {
    #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
    let mut app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if args.iter().any(|arg| arg == "--quit") {
                app.exit(0);
            } else if !args.iter().any(|arg| arg == "--background") {
                open(app);
            }
        }))
        .invoke_handler(tauri::generate_handler![
            settings,
            status,
            provider_key,
            browse,
            save,
            connect_cloudflare,
            cancel_cloudflare,
            add_to_silkchat
        ])
        .setup(|app| {
            if std::env::args().any(|arg| arg == "--quit") {
                app.handle().exit(0);
                return Ok(());
            }
            let home = app.path().local_data_dir()?.join("SilkChat/Bridge");
            platform::create_home(&home)?;
            cloudflare::clean(&home);
            let settings = Settings::load(&home)?;
            let status = supervisor::Status::default();
            let updates = supervisor::launch(home.clone(), settings.clone(), status.clone());
            app.manage(Bridge {
                home,
                settings: Mutex::new(settings),
                updates,
                status,
                setup: Setup::default(),
            });
            let show = MenuItem::with_id(app, "open", "Open SilkChat Bridge", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            // macOS colors the icon to match the menu bar, and a click opens the menu there.
            #[cfg(target_os = "macos")]
            let tray = TrayIconBuilder::new()
                .icon_templated(tauri::include_image!("icons/menu-bar.png"));
            #[cfg(not(target_os = "macos"))]
            let tray = TrayIconBuilder::new().icon(app.default_window_icon().unwrap().clone());
            tray.tooltip("SilkChat Bridge")
                .menu(&Menu::with_items(app, &[&show, &quit])?)
                .show_menu_on_left_click(cfg!(target_os = "macos"))
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => open(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if matches!(event, TrayIconEvent::DoubleClick { .. }) {
                        open(tray.app_handle());
                    }
                })
                .build(app)?;
            if !std::env::args().any(|arg| arg == "--background") {
                open(app.handle());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Unable to initialize SilkChat Bridge");

    // Bridge lives in the menu bar. Any later than this, the Dock already lists it as a recent app.
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Accessory);

    app.run(|_app, event| match event {
        RunEvent::ExitRequested {
            code: None, api, ..
        } => api.prevent_exit(),
        // Opening Bridge again while it's running.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => open(_app),
        _ => {}
    });
}
