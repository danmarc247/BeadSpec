//! Headless CLI server mode (`beadspec --server`).
//!
//! Starts the strictly loopback (`127.0.0.1`) Web View companion server without
//! initializing the Tauri GUI window, allowing headless or multi-project
//! observation over Tailscale Serve or SSH local port forwarding.

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::commands::project::{detect_local_capabilities, discover_projects_in_dirs};
use crate::db::pool::ProjectRegistry;
use crate::web_companion::{discover_static_dist, generate_session_token, Editor, WebCompanion};

pub const DEFAULT_SERVER_PORT: u16 = 43173;
const LOOK_AGAIN: std::time::Duration = std::time::Duration::from_secs(60);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerCliOptions {
    pub port: u16,
    pub dist_dir: Option<PathBuf>,
    pub projects: Vec<String>,
    /// Folders whose projects are found by themselves.
    pub projects_in: Vec<PathBuf>,
    pub idle_timeout_secs: u64,
    /// Keeps the token between starts, so that a saved link goes on working.
    pub token_file: Option<PathBuf>,
    pub write_token_file: Option<PathBuf>,
    pub write_projects: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ServerCliAction {
    /// No `--server` / `--serve` flag was passed; launch normal desktop GUI.
    LaunchGui,
    /// Print CLI server usage and exit with code 0.
    ShowHelp,
    /// Run the headless loopback companion server.
    RunServer(ServerCliOptions),
    /// Print the link to a server with a token file.
    PrintLink { port: u16, token_file: PathBuf },
}

pub fn usage_text() -> &'static str {
    "BeadSpec+ headless loopback web server\n\
\n\
Usage:\n\
  beadspec --server [OPTIONS]\n\
  beadspec --serve  [OPTIONS]\n\
\n\
Options:\n\
  --port <PORT>        Loopback port on 127.0.0.1 (default: 43173; 0 = random free port)\n\
  --project <PATH>     Observe a project directory (may be repeated for multiple projects)\n\
  --projects-in <DIR>  Find the projects directly inside DIR that use Beads, OpenSpec, Gas City or\n\
                       GitNexus, now and once a minute (may be repeated)\n\
  -p <PATH>            Short alias for --project\n\
  --dist <DIR>         Optional static web UI directory (falls back to built-in multi-project observer)\n\
  --token-file <FILE>  Keep the token in this file, so that the link stays the same. Creates it\n\
                       for you alone. The port must be free then, and the token is not printed\n\
  --write-project <PATH>  Observe and allow scoped edits in this local project (repeatable)\n\
  --write-token-file <FILE>  Separate editor token, required with --write-project. To get its\n\
                       private link use --link --token-file <FILE> with the same port\n\
  --link               Print the link for --token-file and --port, and exit\n\
  --idle-timeout <SEC> Stop after SEC seconds without a request or an open page (default: 0 = never)\n\
  --help, -h           Show this help message\n\
\n\
Security:\n\
  Binds strictly to 127.0.0.1 and requires the printed bearer token\n\
  in the Authorization or X-BeadSpec-Token header. Expose remotely only via\n\
  Tailscale Serve or an SSH local port forward.\n"
}

pub fn parse_server_args<I, S>(args: I) -> Result<ServerCliAction, String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let items: Vec<String> = args.into_iter().map(|s| s.as_ref().to_string()).collect();

    let mut server_mode = false;
    let mut show_help = false;
    let mut port = DEFAULT_SERVER_PORT;
    let mut dist_dir: Option<PathBuf> = None;
    let mut projects: Vec<String> = Vec::new();
    let mut projects_in: Vec<PathBuf> = Vec::new();
    let mut idle_timeout_secs: u64 = 0;
    let mut token_file: Option<PathBuf> = None;
    let mut write_projects = Vec::new();
    let mut write_token_file = None;
    let mut wants_link = false;

    let mut i = 0;
    while i < items.len() {
        let arg = items[i].as_str();
        match arg {
            "--server" | "--serve" => {
                server_mode = true;
            }
            "--server-help" => {
                return Ok(ServerCliAction::ShowHelp);
            }
            "--help" | "-h" => {
                show_help = true;
            }
            "--port" => {
                i += 1;
                let value = items
                    .get(i)
                    .ok_or_else(|| "Missing value for --port".to_string())?;
                port = value
                    .parse::<u16>()
                    .map_err(|_| format!("Invalid port '{value}': expected 0..=65535"))?;
            }
            "--project" | "-p" | "--write-project" => {
                i += 1;
                let value = items
                    .get(i)
                    .ok_or_else(|| format!("Missing path for {arg}"))?;
                let trimmed = value.trim();
                if trimmed.is_empty() {
                    return Err(format!("Empty path passed to {arg}"));
                }
                if arg == "--write-project" {
                    write_projects.push(trimmed.to_string());
                } else {
                    projects.push(trimmed.to_string());
                }
            }
            "--projects-in" => {
                i += 1;
                let value = items
                    .get(i)
                    .filter(|value| !value.trim().is_empty())
                    .ok_or_else(|| "Missing folder for --projects-in".to_string())?;
                projects_in.push(PathBuf::from(value));
            }
            "--dist" => {
                i += 1;
                let value = items
                    .get(i)
                    .ok_or_else(|| "Missing directory for --dist".to_string())?;
                dist_dir = Some(PathBuf::from(value));
            }
            "--token-file" | "--write-token-file" => {
                i += 1;
                let value = items
                    .get(i)
                    .filter(|value| !value.trim().is_empty())
                    .ok_or_else(|| format!("Missing file for {arg}"))?;
                if arg == "--write-token-file" {
                    write_token_file = Some(PathBuf::from(value));
                } else {
                    token_file = Some(PathBuf::from(value));
                }
            }
            "--link" => wants_link = true,
            "--idle-timeout" => {
                i += 1;
                let value = items
                    .get(i)
                    .ok_or_else(|| "Missing seconds for --idle-timeout".to_string())?;
                idle_timeout_secs = value.parse::<u64>().map_err(|_| {
                    format!("Invalid --idle-timeout '{value}': expected non-negative seconds")
                })?;
            }
            "--bind" => {
                i += 1;
                let value = items
                    .get(i)
                    .ok_or_else(|| "Missing value for --bind".to_string())?;
                if value != "127.0.0.1" {
                    return Err(format!(
                        "Refused --bind '{value}': BeadSpec+ server binds strictly to 127.0.0.1"
                    ));
                }
            }
            other if other.starts_with("--port=") => {
                let value = &other["--port=".len()..];
                port = value
                    .parse::<u16>()
                    .map_err(|_| format!("Invalid port '{value}': expected 0..=65535"))?;
            }
            other if other.starts_with("--project=") => {
                let value = other["--project=".len()..].trim();
                if value.is_empty() {
                    return Err("Empty path passed to --project=".to_string());
                }
                projects.push(value.to_string());
            }
            other
                if other.starts_with("--projects-in=") && other.len() > "--projects-in=".len() =>
            {
                projects_in.push(PathBuf::from(&other["--projects-in=".len()..]));
            }
            other if other.starts_with("--dist=") => {
                dist_dir = Some(PathBuf::from(&other["--dist=".len()..]));
            }
            other if other.starts_with("--token-file=") && other.len() > "--token-file=".len() => {
                token_file = Some(PathBuf::from(&other["--token-file=".len()..]));
            }
            other if other.starts_with("--idle-timeout=") => {
                let value = &other["--idle-timeout=".len()..];
                idle_timeout_secs = value.parse::<u64>().map_err(|_| {
                    format!("Invalid --idle-timeout '{value}': expected non-negative seconds")
                })?;
            }
            other if server_mode => {
                return Err(format!("Unknown --server option: '{other}'"));
            }
            _ => {}
        }
        i += 1;
    }

    if !server_mode {
        return Ok(ServerCliAction::LaunchGui);
    }
    if show_help {
        return Ok(ServerCliAction::ShowHelp);
    }
    if write_token_file.is_some() == write_projects.is_empty() {
        return Err("--write-project and --write-token-file must be used together".into());
    }
    if write_token_file.is_some() && write_token_file == token_file {
        return Err("The editor token must have its own file".into());
    }
    if (token_file.is_some() || write_token_file.is_some()) && port == 0 {
        return Err("--token-file needs a fixed --port, so that the link stays the same".into());
    }
    if wants_link {
        let token_file = token_file.ok_or("--link needs --token-file")?;
        return Ok(ServerCliAction::PrintLink { port, token_file });
    }

    Ok(ServerCliAction::RunServer(ServerCliOptions {
        port,
        dist_dir,
        projects,
        projects_in,
        write_projects,
        write_token_file,
        idle_timeout_secs,
        token_file,
    }))
}

/// The program `beadspec-server`, which has no window and needs no `--server`.
pub fn run_headless_program() -> i32 {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--version") {
        println!("beadspec-server {}", env!("CARGO_PKG_VERSION"));
        return 0;
    }
    // With `--server` in front, the arguments never ask for the window.
    run(parse_server_args(
        std::iter::once("--server".to_string()).chain(args),
    ))
    .unwrap_or(2)
}

/// Finds the projects that were not there before. One that the user removed stays away.
async fn observe_new_projects(
    companion: &WebCompanion,
    folders: &[PathBuf],
    known: &mut HashSet<String>,
) {
    let folders = folders.to_vec();
    let found = tokio::task::spawn_blocking(move || {
        let mut found = discover_projects_in_dirs(&folders);
        found.retain(|project| {
            let tools = detect_local_capabilities(Path::new(&project.project_path));
            tools.has_beads || tools.has_openspec || tools.has_gas_city || tools.has_gitnexus
        });
        found
    })
    .await
    .unwrap_or_default();
    for project in found {
        if known.contains(&project.project_path) {
            continue;
        }
        match companion.add_observed_project(&project.project_path).await {
            Ok(_) => {
                println!("Found project:     {}", project.project_path);
                known.insert(project.project_path);
            }
            Err(error) => eprintln!("warning: skipping '{}': {error}", project.project_path),
        }
    }
}

async fn keep_looking(companion: &WebCompanion, folders: &[PathBuf], mut known: HashSet<String>) {
    if folders.is_empty() {
        return std::future::pending().await;
    }
    loop {
        tokio::time::sleep(LOOK_AGAIN).await;
        observe_new_projects(companion, folders, &mut known).await;
    }
}

/// Reads the token, or makes one in a new file that only the user can read.
fn kept_token(path: &Path) -> Result<String, String> {
    let problem = |error: io::Error| format!("Token file {}: {error}", path.display());
    match std::fs::read_to_string(path) {
        Ok(text) => {
            let token = text.trim();
            if token.len() < 64 || !token.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                return Err(format!(
                    "{} holds no token of BeadSpec+. Delete the file to get a new one",
                    path.display()
                ));
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let mode = std::fs::metadata(path)
                    .map_err(problem)?
                    .permissions()
                    .mode();
                if mode & 0o077 != 0 {
                    return Err(format!(
                        "Other users can read {}. Run: chmod 600 '{}'",
                        path.display(),
                        path.display()
                    ));
                }
            }
            Ok(token.to_owned())
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            let folder = path
                .parent()
                .filter(|folder| !folder.as_os_str().is_empty());
            let folder = folder.unwrap_or(Path::new("."));
            std::fs::create_dir_all(folder).map_err(problem)?;
            let token = generate_session_token()?;
            // A temporary file is for its owner alone, and appears under its name when complete.
            let mut file = tempfile::NamedTempFile::new_in(folder).map_err(problem)?;
            io::Write::write_all(&mut file, format!("{token}\n").as_bytes()).map_err(problem)?;
            match file.persist_noclobber(path) {
                Ok(_) => Ok(token),
                // Another start was faster.
                Err(error) if error.error.kind() == io::ErrorKind::AlreadyExists => {
                    kept_token(path)
                }
                Err(error) => Err(problem(error.error)),
            }
        }
        Err(error) => Err(problem(error)),
    }
}

/// Ctrl+C, or a service that is stopped.
async fn asked_to_stop() -> io::Result<()> {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut ended = signal(SignalKind::terminate())?;
        tokio::select! {
            result = tokio::signal::ctrl_c() => result,
            _ = ended.recv() => Ok(()),
        }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c().await
}

/// Checks `std::env::args()` for `--server` / `--serve`.
/// Returns `Some(exit_code)` if handled in CLI server mode, or `None` to continue launching the GUI.
pub fn maybe_run_from_env() -> Option<i32> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    run(parse_server_args(&args))
}

fn run(action: Result<ServerCliAction, String>) -> Option<i32> {
    match action {
        Ok(ServerCliAction::LaunchGui) => None,
        Ok(ServerCliAction::PrintLink { port, token_file }) => {
            // Reading only: a link to a token that no server knows would not work.
            let token = match token_file.exists() {
                true => kept_token(&token_file),
                false => Err(format!("{} does not exist yet", token_file.display())),
            };
            match token {
                Ok(token) => {
                    println!("http://localhost:{port}/#token={token}");
                    Some(0)
                }
                Err(error) => {
                    eprintln!("error: {error}");
                    Some(1)
                }
            }
        }
        Ok(ServerCliAction::ShowHelp) => {
            print!("{}", usage_text());
            Some(0)
        }
        Err(err) => {
            eprintln!("error: {err}\n\n{}", usage_text());
            Some(2)
        }
        Ok(ServerCliAction::RunServer(options)) => {
            crate::env_fix::repair_path();
            let runtime = match tokio::runtime::Builder::new_multi_thread()
                .enable_all()
                .build()
            {
                Ok(rt) => rt,
                Err(err) => {
                    eprintln!("error: could not start async runtime: {err}");
                    return Some(1);
                }
            };
            let code = runtime.block_on(run_headless_server(options));
            Some(code)
        }
    }
}

// The whole static directory is public, even before the browser authenticates.
fn server_token(path: &Path, dist: Option<&Path>) -> Result<String, String> {
    if let Some(dist) = dist {
        let root = dunce::canonicalize(dist).map_err(|error| error.to_string())?;
        let file = if path.exists() {
            dunce::canonicalize(path).map_err(|error| error.to_string())?
        } else {
            let folder = path
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .unwrap_or(Path::new("."));
            std::fs::create_dir_all(folder).map_err(|error| error.to_string())?;
            dunce::canonicalize(folder).map_err(|error| error.to_string())?
        };
        if file.starts_with(root) {
            return Err("Keep token files outside the public web directory".into());
        }
    }
    kept_token(path)
}

async fn run_headless_server(options: ServerCliOptions) -> i32 {
    let dist_dir = options.dist_dir.or_else(discover_static_dist);
    let load_token = |path: &Path| server_token(path, dist_dir.as_deref());
    let token = match options.token_file.as_deref().map(load_token).transpose() {
        Ok(token) => token,
        Err(error) => {
            eprintln!("error: {error}");
            return 1;
        }
    };
    let registry = Arc::new(ProjectRegistry::new());
    let companion = WebCompanion::with_registry(registry.clone());

    let mut initial_projects = options.projects;
    let editor = if let Some(path) = &options.write_token_file {
        match load_token(path).and_then(|token| Editor::new(token, &options.write_projects)) {
            Ok(editor) => {
                initial_projects.extend(editor.projects().cloned());
                Some(editor)
            }
            Err(error) => {
                eprintln!("error: {error}");
                return 1;
            }
        }
    } else {
        None
    };
    if initial_projects.is_empty() && options.projects_in.is_empty() {
        if let Ok(cwd) = std::env::current_dir() {
            if cwd.join(".beads").is_dir() || cwd.join("openspec").is_dir() {
                initial_projects.push(cwd.to_string_lossy().into_owned());
            }
        }
    }

    for project in &initial_projects {
        if let Err(err) = companion.add_observed_project(project).await {
            eprintln!("warning: skipping project '{project}': {err}");
        }
    }

    for folder in &options.projects_in {
        if let Err(error) = std::fs::read_dir(folder) {
            eprintln!(
                "warning: cannot look for projects in {}: {error}",
                folder.display()
            );
        }
    }
    let mut known = HashSet::new();
    observe_new_projects(&companion, &options.projects_in, &mut known).await;

    let status = match companion
        .start_with_editor(
            Some("127.0.0.1"),
            Some(options.port),
            dist_dir.clone(),
            token,
            editor,
        )
        .await
    {
        Ok(status) => status,
        Err(err) => {
            eprintln!("error: failed to start server: {err}");
            registry.stop_all().await;
            return 1;
        }
    };

    let url = status.url.as_deref().unwrap_or("http://127.0.0.1");
    let token = status.token.as_deref().unwrap_or("");
    println!("BeadSpec+ Web Companion server listening on {url}");
    println!("Observer UI:       {url}/observer");
    // The output of a service is kept in a log, where a lasting token does not belong.
    if options.token_file.is_none() {
        if let Some(frag) = &status.url_with_fragment {
            println!("One-click URL:     {frag}");
        }
    }
    if let Some(dir) = &dist_dir {
        println!("Static UI root:    {}", dir.display());
    }
    match &options.token_file {
        Some(path) => println!("Token file:        {}", path.display()),
        None => println!("Session token:     {token}"),
    }
    if status.observed_projects.is_empty() {
        println!("Observed projects: (none — add via --project <path> or the web observer UI)");
    } else {
        println!("Observed projects ({}):", status.observed_projects.len());
        for p in &status.observed_projects {
            println!("  - {p}");
        }
    }
    if let Some(ts) = &status.tailscale_command {
        println!("Tailscale Serve:   {ts}");
    }
    if let Some(ssh) = &status.ssh_tunnel_command {
        println!("SSH local forward: {ssh}");
    }
    if let Some(cfg) = &status.ssh_config_snippet {
        println!("SSH config line:   {cfg}");
    }
    if options.idle_timeout_secs > 0 {
        println!(
            "Idle timeout:      {}s (auto-stops when idle)",
            options.idle_timeout_secs
        );
    }
    println!("Press Ctrl+C to stop.");

    let idle = async {
        match options.idle_timeout_secs {
            0 => std::future::pending().await,
            seconds => {
                companion
                    .wait_until_idle(std::time::Duration::from_secs(seconds))
                    .await
            }
        }
    };
    tokio::select! {
        result = asked_to_stop() => {
            if let Err(error) = result {
                eprintln!("warning: cannot wait for a signal: {error}");
            }
        }
        _ = idle => println!(
            "\nIdle timeout reached ({}s); shutting down BeadSpec+ server...",
            options.idle_timeout_secs
        ),
        _ = keep_looking(&companion, &options.projects_in, known) => {}
    }

    println!("\nShutting down BeadSpec+ server...");
    companion.stop().await;
    registry.stop_all().await;
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launches_gui_when_no_server_flag_present() {
        assert_eq!(
            parse_server_args(["--foo", "bar"]).unwrap(),
            ServerCliAction::LaunchGui
        );
        assert_eq!(
            parse_server_args(Vec::<&str>::new()).unwrap(),
            ServerCliAction::LaunchGui
        );
    }

    #[test]
    fn parses_server_flags_and_multiple_projects() {
        let action = parse_server_args([
            "--server",
            "--port",
            "45000",
            "--project",
            "/repo/a",
            "-p",
            "/repo/b",
            "--project=/repo/c",
            "--projects-in",
            "/a",
            "--projects-in=/b",
            "--dist=/tmp/dist",
            "--idle-timeout=900",
        ])
        .unwrap();
        assert_eq!(
            action,
            ServerCliAction::RunServer(ServerCliOptions {
                port: 45000,
                dist_dir: Some(PathBuf::from("/tmp/dist")),
                projects: vec![
                    "/repo/a".to_string(),
                    "/repo/b".to_string(),
                    "/repo/c".to_string()
                ],
                projects_in: vec![PathBuf::from("/a"), PathBuf::from("/b")],
                idle_timeout_secs: 900,
                token_file: None,
                write_token_file: None,
                write_projects: Vec::new(),
            })
        );
    }

    #[test]
    fn supports_serve_alias_default_port_and_help() {
        let action = parse_server_args(["--serve"]).unwrap();
        assert_eq!(
            action,
            ServerCliAction::RunServer(ServerCliOptions {
                port: DEFAULT_SERVER_PORT,
                dist_dir: None,
                projects: Vec::new(),
                projects_in: Vec::new(),
                idle_timeout_secs: 0,
                token_file: None,
                write_token_file: None,
                write_projects: Vec::new(),
            })
        );
        assert_eq!(
            parse_server_args(["--server", "--help"]).unwrap(),
            ServerCliAction::ShowHelp
        );
        assert_eq!(
            parse_server_args(["--server-help"]).unwrap(),
            ServerCliAction::ShowHelp
        );
    }

    #[test]
    fn editor_credentials_do_not_belong_inside_the_public_web_directory() {
        let root = tempfile::tempdir().unwrap();
        let dist = root.path().join("dist");
        std::fs::create_dir(&dist).unwrap();
        assert!(server_token(&dist.join("editor"), Some(&dist)).is_err());
        assert!(!dist.join("editor").exists());
        assert!(server_token(&root.path().join("private"), Some(&dist)).is_ok());
    }

    #[test]
    fn editor_needs_both_project_and_separate_token() {
        assert!(parse_server_args(["--server", "--write-project", "a"]).is_err());
        assert!(parse_server_args(["--server", "--write-token-file", "editor"]).is_err());
        assert!(parse_server_args([
            "--server",
            "--token-file",
            "same",
            "--write-project",
            "a",
            "--write-token-file",
            "same"
        ])
        .is_err());
        let ServerCliAction::RunServer(options) = parse_server_args([
            "--server",
            "--write-project",
            "a",
            "--write-project",
            "b",
            "--write-token-file",
            "editor",
        ])
        .unwrap() else {
            panic!("expected server")
        };
        assert_eq!(options.write_projects, ["a", "b"]);
        assert_eq!(options.write_token_file, Some(PathBuf::from("editor")));
    }

    #[test]
    fn rejects_invalid_port_non_loopback_bind_and_unknown_flags() {
        assert!(parse_server_args(["--server", "--port", "abc"]).is_err());
        assert!(parse_server_args(["--server", "--bind", "0.0.0.0"]).is_err());
        assert!(parse_server_args(["--server", "--unknown"]).is_err());
        assert!(parse_server_args(["--server", "--token-file"]).is_err());
        assert!(parse_server_args(["--server", "--token-file", "t", "--port", "0"]).is_err());
        assert!(parse_server_args(["--server", "--link"]).is_err());
        assert!(parse_server_args(["--server", "--project", "   "]).is_err());
    }

    #[tokio::test]
    async fn finds_new_projects_and_leaves_removed_ones_away() {
        let home = tempfile::tempdir().unwrap();
        // The answers of the server name the real folder, on macOS behind a link.
        let home = dunce::canonicalize(home.path()).unwrap();
        for folder in ["specs/openspec", "plain/src", "git/.git", "graph/.gitnexus"] {
            std::fs::create_dir_all(home.join(folder)).unwrap();
        }
        let companion = WebCompanion::with_registry(Arc::new(ProjectRegistry::new()));
        let folders = [home.clone()];
        let mut known = HashSet::new();
        let path = |name: &str| home.join(name).to_string_lossy().into_owned();

        observe_new_projects(&companion, &folders, &mut known).await;
        let expected = [path("graph"), path("specs")];
        assert_eq!(companion.list_observed_projects().await, expected);

        companion
            .remove_observed_project(&path("graph"))
            .await
            .unwrap();
        std::fs::create_dir_all(home.join("new/openspec")).unwrap();
        observe_new_projects(&companion, &folders, &mut known).await;
        let expected = [path("specs"), path("new")];
        assert_eq!(companion.list_observed_projects().await, expected);
    }
}
