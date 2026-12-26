//! Headless CLI server mode (`beadspec --server`).
//!
//! Starts the strictly loopback (`127.0.0.1`) Web View companion server without
//! initializing the Tauri GUI window, allowing headless or multi-project
//! observation over Tailscale Serve or SSH local port forwarding.

use std::path::PathBuf;
use std::sync::Arc;

use crate::db::pool::ProjectRegistry;
use crate::web_companion::WebCompanion;

pub const DEFAULT_SERVER_PORT: u16 = 43173;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerCliOptions {
    pub port: u16,
    pub dist_dir: Option<PathBuf>,
    pub projects: Vec<String>,
    pub idle_timeout_secs: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ServerCliAction {
    /// No `--server` / `--serve` flag was passed; launch normal desktop GUI.
    LaunchGui,
    /// Print CLI server usage and exit with code 0.
    ShowHelp,
    /// Run the headless loopback companion server.
    RunServer(ServerCliOptions),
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
  -p <PATH>            Short alias for --project\n\
  --dist <DIR>         Optional static web UI directory (falls back to built-in multi-project observer)\n\
  --idle-timeout <SEC> Auto-stop after SEC seconds of inactivity (default: 0 = disabled)\n\
  --help, -h           Show this help message\n\
\n\
Security:\n\
  Binds strictly to 127.0.0.1 and requires the printed per-session bearer token\n\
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
    let mut idle_timeout_secs: u64 = 0;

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
            "--project" | "-p" => {
                i += 1;
                let value = items
                    .get(i)
                    .ok_or_else(|| format!("Missing path for {arg}"))?;
                let trimmed = value.trim();
                if trimmed.is_empty() {
                    return Err(format!("Empty path passed to {arg}"));
                }
                projects.push(trimmed.to_string());
            }
            "--dist" => {
                i += 1;
                let value = items
                    .get(i)
                    .ok_or_else(|| "Missing directory for --dist".to_string())?;
                dist_dir = Some(PathBuf::from(value));
            }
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
            other if other.starts_with("--dist=") => {
                dist_dir = Some(PathBuf::from(&other["--dist=".len()..]));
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

    Ok(ServerCliAction::RunServer(ServerCliOptions {
        port,
        dist_dir,
        projects,
        idle_timeout_secs,
    }))
}

fn auto_detect_dist_dir(explicit: Option<PathBuf>) -> Option<PathBuf> {
    if let Some(dir) = explicit {
        return Some(dir);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            let sibling = parent.join("dist");
            if sibling.join("index.html").is_file() {
                return Some(sibling);
            }
        }
    }
    let cwd_dist = PathBuf::from("dist");
    if cwd_dist.join("index.html").is_file() {
        return Some(cwd_dist);
    }
    None
}

/// Checks `std::env::args()` for `--server` / `--serve`.
/// Returns `Some(exit_code)` if handled in CLI server mode, or `None` to continue launching the GUI.
pub fn maybe_run_from_env() -> Option<i32> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match parse_server_args(&args) {
        Ok(ServerCliAction::LaunchGui) => None,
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

async fn run_headless_server(options: ServerCliOptions) -> i32 {
    let registry = Arc::new(ProjectRegistry::new());
    let companion = WebCompanion::with_registry(registry.clone());

    let mut initial_projects = options.projects;
    if initial_projects.is_empty() {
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

    let dist_dir = auto_detect_dist_dir(options.dist_dir);
    let status = match companion
        .start(Some("127.0.0.1"), Some(options.port), dist_dir.clone())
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
    if let Some(frag) = &status.url_with_fragment {
        println!("One-click URL:     {frag}");
    }
    if let Some(dir) = &dist_dir {
        println!("Static UI root:    {}", dir.display());
    }
    println!("Session token:     {token}");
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

    if options.idle_timeout_secs > 0 {
        let idle = std::time::Duration::from_secs(options.idle_timeout_secs);
        tokio::select! {
            res = tokio::signal::ctrl_c() => {
                if let Err(err) = res {
                    eprintln!("warning: ctrl-c handler failed: {err}");
                }
            }
            _ = tokio::time::sleep(idle) => {
                println!("\nIdle timeout reached ({}s); shutting down BeadSpec+ server...", options.idle_timeout_secs);
            }
        }
    } else if let Err(err) = tokio::signal::ctrl_c().await {
        eprintln!("warning: ctrl-c handler failed: {err}");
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
                idle_timeout_secs: 900,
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
                idle_timeout_secs: 0,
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
    fn rejects_invalid_port_non_loopback_bind_and_unknown_flags() {
        assert!(parse_server_args(["--server", "--port", "abc"]).is_err());
        assert!(parse_server_args(["--server", "--bind", "0.0.0.0"]).is_err());
        assert!(parse_server_args(["--server", "--unknown"]).is_err());
        assert!(parse_server_args(["--server", "--project", "   "]).is_err());
    }
}
