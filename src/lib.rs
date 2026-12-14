use base64::Engine as _;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tokio::io::AsyncWriteExt;

const KEYRING_SERVICE: &str = "dev.balzar.app";
const STATE_FILE: &str = "balzar.json";
const SCREENSHOT_DEADLINE: Duration = Duration::from_secs(90);

struct LaunchOptions {
    screenshot: Option<PathBuf>,
    open: Option<PathBuf>,
}

#[derive(Serialize)]
struct LaunchOptionsDto {
    screenshot: Option<String>,
    open: Option<String>,
}

type CommandResult<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PlatformInfo {
    os: &'static str,
    home: String,
    app_data: String,
    local_app_data: Option<String>,
}

#[derive(Serialize)]
struct ProcessOutput {
    code: i32,
    stdout: String,
    stderr: String,
}

#[derive(Serialize)]
struct HttpResult {
    status: u16,
    body: String,
}

/// `BALZAR_DATA_DIR` allows a portable install or an isolated profile.
fn app_data_dir(app: &AppHandle) -> CommandResult<PathBuf> {
    let dir = match std::env::var_os("BALZAR_DATA_DIR") {
        Some(custom) => PathBuf::from(custom),
        None => app.path().app_data_dir().map_err(err)?,
    };
    std::fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir)
}

#[tauri::command]
fn platform_info(app: AppHandle) -> CommandResult<PlatformInfo> {
    let os = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };
    Ok(PlatformInfo {
        os,
        home: app.path().home_dir().map_err(err)?.display().to_string(),
        app_data: app_data_dir(&app)?.display().to_string(),
        local_app_data: std::env::var("LOCALAPPDATA").ok(),
    })
}

#[tauri::command]
async fn run_process(
    program: String,
    args: Vec<String>,
    cwd: Option<String>,
    env: HashMap<String, String>,
    stdin: Option<String>,
    timeout_ms: Option<u64>,
) -> CommandResult<ProcessOutput> {
    let mut command = tokio::process::Command::new(&program);
    command
        .args(&args)
        .envs(&env)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    if let Some(dir) = cwd {
        command.current_dir(dir);
    }
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW

    let mut child = command
        .spawn()
        .map_err(|e| format!("Cannot start {program}: {e}"))?;
    if let Some(mut pipe) = child.stdin.take() {
        if let Some(input) = stdin {
            pipe.write_all(input.as_bytes()).await.map_err(err)?;
        }
    }
    let wait = child.wait_with_output();
    let output = match timeout_ms {
        Some(ms) => tokio::time::timeout(Duration::from_millis(ms), wait)
            .await
            .map_err(|_| format!("{program} did not finish within {} s", ms / 1000))?,
        None => wait.await,
    }
    .map_err(err)?;

    Ok(ProcessOutput {
        code: output.status.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

#[tauri::command]
async fn http_get(
    url: String,
    headers: HashMap<String, String>,
    accept_invalid_certs: bool,
) -> CommandResult<HttpResult> {
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(accept_invalid_certs)
        .redirect(reqwest::redirect::Policy::limited(3))
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(err)?;
    let mut request = client.get(&url);
    for (name, value) in headers {
        request = request.header(name, value);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("Cannot reach {url}: {e}"))?;
    let status = response.status().as_u16();
    let body = response.text().await.map_err(err)?;
    Ok(HttpResult { status, body })
}

#[tauri::command]
fn state_load(app: AppHandle, backup: bool) -> CommandResult<Option<String>> {
    let name = if backup {
        format!("{STATE_FILE}.bck")
    } else {
        STATE_FILE.to_string()
    };
    match std::fs::read_to_string(app_data_dir(&app)?.join(name)) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err(e)),
    }
}

#[tauri::command]
fn state_save(app: AppHandle, contents: String) -> CommandResult<()> {
    let dir = app_data_dir(&app)?;
    let file = dir.join(STATE_FILE);
    let tmp = dir.join(format!("{STATE_FILE}.tmp"));
    std::fs::write(&tmp, contents).map_err(err)?;
    if file.exists() {
        std::fs::copy(&file, dir.join(format!("{STATE_FILE}.bck"))).map_err(err)?;
    }
    std::fs::rename(tmp, file).map_err(err)
}

fn keyring_entry(key: &str) -> CommandResult<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, key).map_err(err)
}

#[tauri::command]
fn secret_get(key: String) -> CommandResult<Option<String>> {
    match keyring_entry(&key)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(err(e)),
    }
}

#[tauri::command]
fn secret_set(key: String, value: String) -> CommandResult<()> {
    keyring_entry(&key)?.set_password(&value).map_err(err)
}

#[tauri::command]
fn secret_delete(key: String) -> CommandResult<()> {
    match keyring_entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(err(e)),
    }
}

/// Writes below the app data folder only; returns the absolute path.
#[tauri::command]
fn write_app_file(
    app: AppHandle,
    relative_path: String,
    contents: String,
) -> CommandResult<String> {
    let relative = Path::new(&relative_path);
    if relative
        .components()
        .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err("Invalid path".into());
    }
    let path = app_data_dir(&app)?.join(relative);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(err)?;
    }
    std::fs::write(&path, contents).map_err(err)?;
    Ok(path.display().to_string())
}

#[tauri::command]
fn path_exists(path: String) -> bool {
    Path::new(&path).exists()
}

/// Files Balzar may read from a git dir. Deny by default: nothing outside this list is ever opened.
/// Mirrored in tests/integration/harness.ts — keep the two lists in sync.
const GIT_STATE_FILES: &[&str] = &[
    "MERGE_HEAD",
    "MERGE_MSG",
    "MERGE_MODE",
    "SQUASH_MSG",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "REBASE_HEAD",
    "BISECT_LOG",
    "ORIG_HEAD",
    "rebase-merge/head-name",
    "rebase-merge/onto",
    "rebase-merge/msgnum",
    "rebase-merge/end",
    "rebase-merge/stopped-sha",
    "rebase-merge/interactive",
    "rebase-apply/head-name",
    "rebase-apply/onto",
    "rebase-apply/next",
    "rebase-apply/last",
    "rebase-apply/applying",
    "rebase-apply/rebasing",
    "sequencer/todo",
];
const GIT_STATE_MAX_BYTES: u64 = 256 * 1024;

#[tauri::command]
fn read_git_state(git_dir: String) -> CommandResult<HashMap<String, String>> {
    let dir = std::fs::canonicalize(&git_dir).map_err(err)?;
    if !dir.join("HEAD").is_file() {
        return Err("Not a git directory".into());
    }
    let mut found = HashMap::new();
    for name in GIT_STATE_FILES {
        let path = dir.join(name);
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() || meta.len() > GIT_STATE_MAX_BYTES {
            continue;
        }
        found.insert((*name).to_string(), std::fs::read_to_string(&path).unwrap_or_default());
    }
    Ok(found)
}

/// Appends one line to `.gitignore` or `info/exclude`; `git_path` may be relative to `cwd` or
/// already absolute (as `git rev-parse --git-path` prints it for a linked worktree), and only
/// those two file names are ever written.
#[tauri::command]
fn append_ignore_rule(cwd: String, git_path: String, rule: String) -> CommandResult<()> {
    let rule = rule.trim();
    if rule.is_empty() || rule.contains('\n') || rule.contains('\r') {
        return Err("Invalid ignore rule".into());
    }
    let joined = Path::new(&cwd).join(&git_path);
    let name = joined.file_name().ok_or("Invalid ignore file path")?;
    if name != "exclude" && name != ".gitignore" {
        return Err("Invalid ignore file path".into());
    }
    let parent = joined.parent().ok_or("Invalid ignore file path")?;
    std::fs::create_dir_all(parent).map_err(err)?;
    let canonical_parent = std::fs::canonicalize(parent).map_err(err)?;

    // `exclude` must sit in a real `<git-dir>/info`; `.gitignore` must sit in a real repository root.
    let in_a_repo = if name == "exclude" {
        canonical_parent.parent().is_some_and(|git_dir| git_dir.join("HEAD").is_file())
    } else {
        canonical_parent.join(".git").exists()
    };
    if !in_a_repo {
        return Err("Not a git repository".into());
    }
    let file = canonical_parent.join(name);

    let existing = std::fs::read_to_string(&file).unwrap_or_default();
    if existing.lines().any(|line| line.trim() == rule) {
        return Ok(());
    }
    let separator = if existing.is_empty() || existing.ends_with('\n') { "" } else { "\n" };
    use std::io::Write;
    std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&file)
        .map_err(err)?
        .write_all(format!("{separator}{rule}\n").as_bytes())
        .map_err(err)
}

#[tauri::command]
fn launch_options(options: State<'_, LaunchOptions>) -> LaunchOptionsDto {
    LaunchOptionsDto {
        screenshot: options.screenshot.as_ref().map(|p| p.display().to_string()),
        open: options.open.as_ref().map(|p| p.display().to_string()),
    }
}

#[tauri::command]
fn save_screenshot(app: AppHandle, path: String, png_base64: String) -> CommandResult<()> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64)
        .map_err(err)?;
    let path = PathBuf::from(path);
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent).map_err(err)?;
    }
    std::fs::write(&path, bytes).map_err(err)?;
    app.exit(0);
    Ok(())
}

fn absolute(path: String) -> PathBuf {
    std::env::current_dir()
        .map(|cwd| cwd.join(&path))
        .unwrap_or_else(|_| PathBuf::from(path))
}

/// `balzar [repository] [--screenshot <file.png>]`
fn parse_launch_options() -> LaunchOptions {
    let mut args = std::env::args().skip(1);
    let mut options = LaunchOptions {
        screenshot: None,
        open: None,
    };
    while let Some(arg) = args.next() {
        if arg == "--screenshot" {
            options.screenshot = args.next().map(absolute);
        } else if !arg.starts_with('-') && options.open.is_none() {
            options.open = Some(absolute(arg));
        }
    }
    options
}

fn create_main_window(app: &tauri::App, screenshot: bool) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Balzar")
        .inner_size(1320.0, 840.0)
        .min_inner_size(960.0, 600.0);
    if screenshot {
        builder = builder.focused(false);
        #[cfg(target_os = "windows")]
        {
            builder = builder.always_on_bottom(true);
        }
    }
    builder.build()?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let options = parse_launch_options();
    let screenshot = options.screenshot.is_some();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(options)
        .setup(move |app| {
            create_main_window(app, screenshot)?;
            if screenshot {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(SCREENSHOT_DEADLINE);
                    eprintln!("screenshot was not taken in time");
                    handle.exit(2);
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            platform_info,
            run_process,
            http_get,
            state_load,
            state_save,
            secret_get,
            secret_set,
            secret_delete,
            write_app_file,
            path_exists,
            read_git_state,
            append_ignore_rule,
            launch_options,
            save_screenshot
        ])
        .run(tauri::generate_context!())
        .expect("error while running Balzar");
}
