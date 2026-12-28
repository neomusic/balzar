use crate::gate::ProcessGate;
use crate::{err, CommandResult, LaunchOptions};
use serde::Serialize;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::utils::platform::bundle_type;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Default)]
struct Pending {
    update: Option<Update>,
    bytes: Option<Arc<Vec<u8>>>,
}

/// The update last found, kept here so the webview can only ask for it, never supply one.
#[derive(Default)]
pub struct Updates(Mutex<Pending>);

#[derive(Serialize)]
pub struct Available {
    version: String,
    downloaded: bool,
}

fn in_app_bundle(exe: &Path) -> bool {
    exe.ancestors()
        .nth(3)
        .and_then(Path::extension)
        .is_some_and(|extension| extension == "app")
}

fn is_installed() -> bool {
    // `bundle_type` answers `App` for any macOS binary, bundled or not.
    if cfg!(target_os = "macos") {
        std::env::current_exe().is_ok_and(|exe| in_app_bundle(&exe))
    } else {
        bundle_type().is_some()
    }
}

#[tauri::command]
pub fn update_supported(options: State<'_, LaunchOptions>) -> bool {
    !cfg!(debug_assertions) && options.screenshot.is_none() && is_installed()
}

#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    updates: State<'_, Updates>,
) -> CommandResult<Option<Available>> {
    let updater = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .build()
        .map_err(err)?;
    let found = updater.check().await.map_err(err)?;
    let mut pending = updates.0.lock().map_err(err)?;
    let Some(update) = found else {
        *pending = Pending::default();
        return Ok(None);
    };
    let version = update.version.clone();
    let downloaded = pending.bytes.is_some()
        && pending
            .update
            .as_ref()
            .is_some_and(|known| known.version == version);
    if !downloaded {
        *pending = Pending {
            update: Some(update),
            bytes: None,
        };
    }
    Ok(Some(Available {
        version,
        downloaded,
    }))
}

/// Reports whole percentages, and nothing at all when the server does not say how much there is.
#[tauri::command]
pub async fn update_download(
    updates: State<'_, Updates>,
    on_progress: Channel<u8>,
) -> CommandResult<()> {
    let update = updates
        .0
        .lock()
        .map_err(err)?
        .update
        .clone()
        .ok_or("There is no update to download")?;
    let mut received = 0u64;
    let mut reported = None;
    let bytes = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                let percent = total
                    .filter(|total| *total > 0)
                    .map(|total| (received * 100 / total).min(100) as u8);
                if percent != reported {
                    reported = percent;
                    if let Some(percent) = percent {
                        let _ = on_progress.send(percent);
                    }
                }
            },
            || {},
        )
        .await
        .map_err(err)?;
    *updates.0.lock().map_err(err)? = Pending {
        update: Some(update),
        bytes: Some(Arc::new(bytes)),
    };
    Ok(())
}

/// Ends in a restart. Returns without an error only when a running process kept it from starting.
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    updates: State<'_, Updates>,
    gate: State<'_, ProcessGate>,
) -> CommandResult<()> {
    let (update, bytes) = {
        let pending = updates.0.lock().map_err(err)?;
        pending
            .update
            .clone()
            .zip(pending.bytes.clone())
            .ok_or("There is no downloaded update")?
    };
    if !gate.close() {
        return Ok(());
    }
    let installed =
        tauri::async_runtime::spawn_blocking(move || update.install(bytes.as_slice()).map_err(err))
            .await
            .map_err(err)
            .and_then(|result| result);
    if let Err(problem) = installed {
        gate.reopen();
        return Err(problem);
    }
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_an_installed_mac_app_from_a_loose_binary() {
        assert!(in_app_bundle(Path::new(
            "/Applications/Balzar.app/Contents/MacOS/balzar"
        )));
        assert!(!in_app_bundle(Path::new("/src/target/release/balzar")));
        assert!(!in_app_bundle(Path::new("balzar")));
    }
}
