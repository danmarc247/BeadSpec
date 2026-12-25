//! Reads city files and runs `gc`, locally, in WSL or over SSH.
use crate::bd::runner::{spawn_managed_keeping, ManagedOutput};
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Enough for any configuration file; larger files are cut off, not refused.
const MAX_FILE_BYTES: usize = 512 * 1024;
const MAX_GC_OUTPUT: usize = 8 * 1024 * 1024;
pub(crate) const GC_TIMEOUT: Duration = Duration::from_secs(40);
const GC_POWER_TIMEOUT: Duration = Duration::from_secs(240);
/// gc stops a script after five minutes, unless the order says otherwise.
const GC_ORDER_TIMEOUT: Duration = Duration::from_secs(310);
/// `gc metrics` is about these reports, so it sees the real setting instead of the switches
/// that keep BeadSpec+'s own calls out of the statistics.
fn is_metrics_command(args: &[&str]) -> bool {
    args.first() == Some(&"metrics")
}

/// Builds the `gc` command argv for a remote POSIX host (WSL or SSH).
fn remote_gc_command<'a>(args: &[&'a str]) -> Vec<&'a str> {
    let mut command = Vec::new();
    if is_metrics_command(args) {
        command.push("env");
        for name in crate::tool_privacy::GC_METRICS_VARS {
            command.extend(["-u", name]);
        }
    }
    command.push("gc");
    command.extend(args);
    command
}

/// Builds the POSIX shell script executed inside a WSL distribution to run `gc`.
#[cfg(test)]
fn wsl_gc_script(
    wsl: &WslWorkspace,
    city: Option<&str>,
    args: &[&str],
    login_path: Option<&str>,
) -> Result<String, String> {
    let command = remote_gc_command(args);
    let target = wsl.with_path(city.unwrap_or("/"))?;
    crate::wsl::wsl_shell_script(&target.linux_path, &[], &command, login_path)
}

const READ_SCRIPT: &str = r#"for f do
  if [ -f "$f" ] && [ -r "$f" ]; then
    printf 'F %s\n' "$(head -c 524288 "$f" | wc -c | tr -d ' ')"
    head -c 524288 "$f"
    printf '\n'
  else
    printf 'M\n'
  fi
done"#;
const TAIL_SCRIPT: &str = r#"[ ! -f "$1" ] || tail -c "$2" "$1""#;
const CANONICAL_SCRIPT: &str = r#"for d do (cd "$d" 2>/dev/null && pwd -P) || echo; done"#;
const HOME_SCRIPT: &str = r#"printf '%s\n' "${GC_HOME:-$HOME/.gc}""#;

#[derive(Debug, Clone)]
pub(crate) enum Host {
    Local(LocalTools),
    Ssh(SshWorkspace),
    Wsl(WslWorkspace),
    /// Runs the remote scripts through a local shell.
    #[cfg(all(test, unix))]
    TestShell,
}

/// Overrides are for tests; the app uses the environment.
#[derive(Debug, Clone, Default)]
pub struct LocalTools {
    pub gc_home: Option<PathBuf>,
    pub gc: Option<PathBuf>,
}

impl LocalTools {
    pub(crate) fn home(&self) -> Option<PathBuf> {
        self.gc_home
            .clone()
            .or_else(|| {
                std::env::var_os("GC_HOME")
                    .filter(|value| !value.is_empty())
                    .map(PathBuf::from)
            })
            .or_else(|| {
                std::env::var_os("HOME")
                    .or_else(|| std::env::var_os("USERPROFILE"))
                    .map(|home| PathBuf::from(home).join(".gc"))
            })
    }

    /// Every `gc` on PATH, in order. Graphviz ships a tool with the same name.
    pub(crate) fn candidates(&self) -> Vec<PathBuf> {
        if let Some(gc) = &self.gc {
            return vec![gc.clone()];
        }
        let name = if cfg!(windows) { "gc.exe" } else { "gc" };
        let path = std::env::var_os("PATH").unwrap_or_default();
        let mut found: Vec<PathBuf> = std::env::split_paths(&path)
            .map(|dir| dir.join(name))
            .filter(|path| path.is_file())
            .collect();
        found.dedup();
        found
    }
}

#[derive(Debug, Clone)]
pub(crate) struct GcFailure {
    pub message: String,
}

impl Host {
    /// Resolves an address from the UI to a host and a path on it.
    pub(crate) fn resolve(address: &str, tools: &LocalTools) -> Result<(Self, String), String> {
        if let Some(wsl) = WslWorkspace::parse(address)? {
            let path = wsl.linux_path.clone();
            return Ok((Self::Wsl(wsl), path));
        }
        match SshWorkspace::parse(address)? {
            Some(remote) => {
                let path = remote.path.clone();
                Ok((Self::Ssh(remote), path))
            }
            None => Ok((Self::Local(tools.clone()), address.to_owned())),
        }
    }

    pub(crate) fn is_remote(&self) -> bool {
        !matches!(self, Self::Local(_))
    }

    /// The address BeadSpec+ uses to open a folder on this host as a project.
    pub(crate) fn address(&self, path: &str) -> String {
        match self {
            Self::Wsl(wsl) => wsl
                .with_path(path)
                .unwrap_or_else(|_| wsl.clone())
                .to_unc_path(),
            Self::Ssh(remote) => remote
                .with_path(path)
                .map_or_else(|_| path.to_owned(), |remote| remote.to_string()),
            _ => path.to_owned(),
        }
    }

    pub(crate) async fn gc_home(&self) -> Result<String, String> {
        if let Self::Local(tools) = self {
            return tools
                .home()
                .map(|home| home.to_string_lossy().into_owned())
                .ok_or_else(|| "No home folder for Gas City settings".into());
        }
        let output = self.script(HOME_SCRIPT, &[]).await?;
        let text = String::from_utf8_lossy(&output);
        text.lines()
            .map(str::trim)
            .find(|line| line.starts_with('/'))
            .map(str::to_owned)
            .ok_or_else(|| "The remote environment did not report a home folder".into())
    }

    /// Contents of each file, or `None` where it cannot be read.
    pub(crate) async fn read_files(&self, paths: &[String]) -> Result<Vec<Option<String>>, String> {
        if paths.is_empty() {
            return Ok(Vec::new());
        }
        if let Self::Local(_) = self {
            let paths = paths.to_vec();
            return tokio::task::spawn_blocking(move || {
                paths
                    .iter()
                    .map(|path| read_head(Path::new(path)))
                    .collect()
            })
            .await
            .map_err(|error| error.to_string());
        }
        parse_framed(&self.script(READ_SCRIPT, paths).await?, paths.len())
    }

    /// The last whole lines of a log file. Empty when there is no such file.
    pub(crate) async fn read_tail(&self, path: &str, bytes: u64) -> Result<String, String> {
        let tail = if let Self::Local(_) = self {
            let path = path.to_owned();
            tokio::task::spawn_blocking(move || match tail_of(Path::new(&path), bytes) {
                Ok(tail) => Ok(tail),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
                Err(error) => Err(format!("Could not read {path}: {error}")),
            })
            .await
            .map_err(|error| error.to_string())??
        } else {
            let arguments = [path.to_owned(), bytes.to_string()];
            self.script(TAIL_SCRIPT, &arguments).await?
        };
        let cut = if tail.len() as u64 >= bytes {
            tail.iter().position(|b| *b == b'\n').map_or(0, |at| at + 1)
        } else {
            0
        };
        Ok(String::from_utf8_lossy(&tail[cut..]).into_owned())
    }

    /// The real path of each folder, or `None` where it does not exist. On
    /// Windows it has no `\\?\` prefix: gc, shells and people do not expect one.
    pub(crate) async fn canonical(&self, paths: &[String]) -> Result<Vec<Option<String>>, String> {
        if paths.is_empty() {
            return Ok(Vec::new());
        }
        if let Self::Local(_) = self {
            let paths = paths.to_vec();
            return tokio::task::spawn_blocking(move || {
                paths
                    .iter()
                    .map(|path| {
                        dunce::canonicalize(path)
                            .ok()
                            .filter(|path| path.is_dir())
                            .map(|path| path.to_string_lossy().into_owned())
                    })
                    .collect()
            })
            .await
            .map_err(|error| error.to_string());
        }
        let output = self.script(CANONICAL_SCRIPT, paths).await?;
        let text = String::from_utf8_lossy(&output);
        let found: Vec<_> = text
            .lines()
            .map(|line| (!line.is_empty()).then(|| line.to_owned()))
            .collect();
        if found.len() == paths.len() {
            Ok(found)
        } else {
            Err("The remote environment returned an unexpected folder list".into())
        }
    }

    async fn script(&self, script: &str, arguments: &[String]) -> Result<Vec<u8>, String> {
        let mut args = vec!["sh", "-c", script, "beadspec"];
        args.extend(arguments.iter().map(String::as_str));
        let output = match self {
            Self::Local(_) => return Err("Local files are read directly".into()),
            Self::Wsl(wsl) => wsl.with_path("/")?.run(&args).await?,
            Self::Ssh(remote) => remote.with_path("/")?.run(&args).await?,
            #[cfg(all(test, unix))]
            Self::TestShell => crate::bd::runner::spawn_managed_with_limit(
                "sh",
                &args[1..],
                Path::new("/"),
                Duration::from_secs(10),
                &[],
                MAX_GC_OUTPUT,
            )
            .await
            .map_err(|error| error.to_string())?,
        };
        if output.exit_code == Some(0) && !output.truncated {
            Ok(output.stdout)
        } else {
            Err(format!(
                "Could not read files in the remote environment: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ))
        }
    }

    /// Runs `gc` against a city folder. The caller must have confirmed that
    /// `city.toml` exists: gc also accepts a rig that has a `.gc/` folder, and
    /// then writes into it or reports a false empty list.
    pub(crate) async fn gc_json(
        &self,
        gc: Option<&Path>,
        city: Option<&str>,
        args: &[&str],
    ) -> Result<Value, GcFailure> {
        let mut full = Vec::new();
        if let Some(city) = city {
            full.extend(["--city", city]);
        }
        full.extend(args);
        let output = self.gc_output(gc, city, &full, GC_TIMEOUT).await?;
        parse_gc_output(&output, args)
    }

    /// Starts or stops a city in its folder. `gc start` waits until the city is ready, which
    /// took 43 seconds for a small one.
    pub(crate) async fn gc_power(
        &self,
        gc: Option<&Path>,
        city: &str,
        command: &str,
    ) -> Result<Value, GcFailure> {
        let args = [command, "--json"];
        let output = self
            .gc_output(gc, Some(city), &args, GC_POWER_TIMEOUT)
            .await?;
        parse_gc_output(&output, &args)
    }

    /// Runs an order and returns what it wrote. A script may take as long as gc allows it.
    pub(crate) async fn gc_order(
        &self,
        gc: Option<&Path>,
        city: &str,
        args: &[&str],
    ) -> Result<String, GcFailure> {
        let mut full = vec!["--city", city];
        full.extend(args);
        let output = self
            .gc_output(gc, Some(city), &full, GC_ORDER_TIMEOUT)
            .await?;
        if output.exit_code == Some(0) {
            return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
        }
        let message = String::from_utf8_lossy(&output.stderr);
        let message = message.trim();
        Err(GcFailure {
            message: if message.is_empty() {
                "gc order run failed without a message".into()
            } else {
                message.to_owned()
            },
        })
    }

    /// Runs `gc` with these arguments in the folder of the city.
    pub(crate) async fn gc_output(
        &self,
        gc: Option<&Path>,
        city: Option<&str>,
        args: &[&str],
        timeout: Duration,
    ) -> Result<ManagedOutput, GcFailure> {
        self.gc_output_up_to(MAX_GC_OUTPUT, gc, city, args, timeout)
            .await
    }

    /// The same for an answer that can be longer or has to be shorter.
    pub(crate) async fn gc_output_up_to(
        &self,
        limit: usize,
        gc: Option<&Path>,
        city: Option<&str>,
        args: &[&str],
        timeout: Duration,
    ) -> Result<ManagedOutput, GcFailure> {
        let failure = |message: String| GcFailure { message };
        match self {
            Self::Local(tools) => {
                let gc = gc.ok_or_else(|| failure("Gas City (gc) is not installed".into()))?;
                let home = tools
                    .gc_home
                    .as_ref()
                    .map(|home| home.to_string_lossy().into_owned());
                let mut env: Vec<(&str, &str)> = Vec::new();
                if let Some(home) = &home {
                    env.push(("GC_HOME", home));
                }
                let keep: &[&str] = if is_metrics_command(args) {
                    &crate::tool_privacy::GC_METRICS_VARS
                } else {
                    &[]
                };
                let folder = city.map_or_else(std::env::temp_dir, PathBuf::from);
                spawn_managed_keeping(
                    &gc.to_string_lossy(),
                    args,
                    &folder,
                    timeout,
                    &env,
                    keep,
                    limit,
                )
                .await
                .map_err(|error| failure(error.to_string()))
            }
            Self::Wsl(wsl) => {
                let command = remote_gc_command(args);
                let output = wsl
                    .with_path(city.unwrap_or("/"))
                    .map_err(failure)?
                    .run_with_options(&command, &[], timeout, limit)
                    .await
                    .map_err(failure)?;
                if output.exit_code == Some(127) {
                    return Err(failure(format!(
                        "Gas City (gc) was not found on the PATH in WSL ({})",
                        wsl.distro
                    )));
                }
                Ok(output)
            }
            Self::Ssh(remote) => {
                let full = remote_gc_command(args);
                let output = remote
                    .with_path(city.unwrap_or("/"))
                    .map_err(failure)?
                    .run_with_timeout(&full, timeout)
                    .await
                    .map_err(failure)?;
                if output.exit_code == Some(127) {
                    return Err(failure(
                        "Gas City (gc) was not found on the SSH host's PATH".into(),
                    ));
                }
                Ok(output)
            }
            #[cfg(all(test, unix))]
            Self::TestShell => Err(failure("no gc in tests".into())),
        }
    }
}

fn read_head(path: &Path) -> Option<String> {
    use std::io::Read;
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .ok()?
        .take(MAX_FILE_BYTES as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn tail_of(path: &Path, bytes: u64) -> std::io::Result<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    let mut file = std::fs::File::open(path)?;
    let length = file.metadata()?.len();
    file.seek(SeekFrom::Start(length.saturating_sub(bytes)))?;
    let mut tail = Vec::new();
    file.take(bytes).read_to_end(&mut tail)?;
    Ok(tail)
}

fn parse_framed(bytes: &[u8], count: usize) -> Result<Vec<Option<String>>, String> {
    let error = || "The remote environment returned an unexpected file list".to_string();
    let mut rest = bytes;
    let mut files = Vec::with_capacity(count);
    while files.len() < count {
        let end = rest.iter().position(|b| *b == b'\n').ok_or_else(error)?;
        let (header, tail) = (&rest[..end], &rest[end + 1..]);
        if header == b"M" {
            files.push(None);
            rest = tail;
            continue;
        }
        let size: usize = std::str::from_utf8(header)
            .ok()
            .and_then(|header| header.strip_prefix("F "))
            .and_then(|size| size.trim().parse().ok())
            .ok_or_else(error)?;
        if tail.len() <= size {
            return Err(error());
        }
        files.push(Some(String::from_utf8_lossy(&tail[..size]).into_owned()));
        rest = &tail[size + 1..];
    }
    Ok(files)
}

/// `gc` reports usable data with exit 1 in some cases, prints noise on stderr,
/// and wraps failures in JSON. Judge by stdout first.
fn parse_gc_output(output: &ManagedOutput, args: &[&str]) -> Result<Value, GcFailure> {
    let command = format!("gc {}", args.join(" "));
    let parsed: Option<Value> = serde_json::from_slice(&output.stdout).ok();
    match parsed {
        Some(value) if value.get("ok").and_then(Value::as_bool) != Some(false) => Ok(value),
        parsed => {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let reason = parsed
                .as_ref()
                .and_then(|value| value.pointer("/error/message"))
                .and_then(Value::as_str)
                .filter(|message| !message.contains("see stderr"))
                .map(str::to_owned)
                .or_else(|| {
                    stderr
                        .lines()
                        .map(str::trim)
                        .rfind(|line| !line.is_empty() && !line.contains("tmux state cache"))
                        .map(str::to_owned)
                })
                .unwrap_or_else(|| "no readable output".into());
            Err(GcFailure {
                message: if reason.starts_with("gc ") {
                    reason
                } else {
                    format!("{command}: {reason}")
                },
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn output(stdout: &str, stderr: &str, code: i32) -> ManagedOutput {
        ManagedOutput {
            stdout: stdout.into(),
            stderr: stderr.into(),
            exit_code: Some(code),
            truncated: false,
        }
    }

    #[test]
    fn wsl_city_and_rigs_remain_in_the_selected_distribution() {
        let (host, path) =
            Host::resolve(r"\\wsl$\Ubuntu\home\dev\city", &LocalTools::default()).unwrap();
        assert!(host.is_remote());
        assert_eq!(path, "/home/dev/city");
        assert_eq!(
            host.address("/home/dev/rig"),
            r"\\wsl.localhost\Ubuntu\home\dev\rig"
        );
        assert!(Host::resolve(r"\\wsl$\Ubuntu\..\city", &LocalTools::default()).is_err());

        for address in [
            r"\\wsl.localhost\Debian\srv\city",
            "//wsl.localhost/Debian/srv/city",
            "wsl://Debian/srv/city",
            r"\\?\UNC\wsl.localhost\Debian\srv\city",
        ] {
            let (host, path) = Host::resolve(address, &LocalTools::default()).unwrap();
            assert!(matches!(host, Host::Wsl(ref wsl) if wsl.distro == "Debian"));
            assert_eq!(path, "/srv/city");
            assert_eq!(
                host.address("/srv/city"),
                r"\\wsl.localhost\Debian\srv\city"
            );
        }
        assert!(Host::resolve(
            r"\\wsl.localhost\bad distro\home\dev",
            &LocalTools::default()
        )
        .is_err());
    }

    #[test]
    fn wsl_gc_command_and_script_construction_never_spawns_wsl() {
        let wsl = WslWorkspace::parse(r"\\wsl.localhost\Ubuntu-24.04\home\dev\city")
            .unwrap()
            .unwrap();

        // Supervisor probe runs from `/` with `gc supervisor status --json`.
        let probe = remote_gc_command(&["supervisor", "status", "--json"]);
        assert_eq!(probe, vec!["gc", "supervisor", "status", "--json"]);
        let probe_script =
            wsl_gc_script(&wsl, None, &["supervisor", "status", "--json"], None).unwrap();
        assert!(probe_script.contains("cd '/' 2>/dev/null"));
        assert!(probe_script.contains("exec 'gc' 'supervisor' 'status' '--json' </dev/null"));

        // City command runs in the city's Linux directory with `--city`.
        let city_script = wsl_gc_script(
            &wsl,
            Some("/home/dev/my city"),
            &["--city", "/home/dev/my city", "status", "--json"],
            Some("/home/dev/.local/bin:/usr/bin"),
        )
        .unwrap();
        assert!(city_script.contains("cd '/home/dev/my city' 2>/dev/null"));
        assert!(city_script.contains("PATH='/home/dev/.local/bin:/usr/bin':"));
        assert!(city_script
            .contains("exec 'gc' '--city' '/home/dev/my city' 'status' '--json' </dev/null"));

        // `gc metrics` unsets privacy vars via `env -u ... gc metrics ...`.
        let metrics_cmd = remote_gc_command(&["metrics", "status", "--json"]);
        assert_eq!(metrics_cmd[0], "env");
        assert!(metrics_cmd.contains(&"gc"));
        for var in crate::tool_privacy::GC_METRICS_VARS {
            assert!(metrics_cmd.contains(&var), "missing unset for {var}");
        }
        let metrics_script =
            wsl_gc_script(&wsl, None, &["metrics", "status", "--json"], None).unwrap();
        assert!(metrics_script.contains("exec 'env' '-u' "));
        assert!(metrics_script.contains("'gc' 'metrics' 'status' '--json' </dev/null"));

        // Verify `wsl.exe` argv construction uses `--exec /usr/bin/env`, never `--`.
        let argv = crate::wsl::wsl_exec_argv(&wsl.distro, "/bin/sh", &[]).unwrap();
        assert_eq!(
            &argv[..4],
            &["-d", "Ubuntu-24.04", "--exec", "/usr/bin/env"]
        );
        assert_eq!(argv.last().map(String::as_str), Some("/bin/sh"));
    }

    #[test]
    fn noisy_stderr_and_exit_one_do_not_hide_usable_output() {
        let status = include_str!("../../tests/fixtures/gascity/cli/status.json");
        let noise = include_str!("../../tests/fixtures/gascity/cli/status.stderr");
        let value = parse_gc_output(&output(status, noise, 0), &["status"]).unwrap();
        assert_eq!(value["city_name"], "demo-city");
        let due = r#"{"ok":true,"any_due":false,"orders":[]}"#;
        assert!(parse_gc_output(&output(due, "", 1), &["order", "check"]).is_ok());
    }

    #[test]
    fn failures_keep_the_readable_reason() {
        let failed = include_str!("../../tests/fixtures/gascity/cli/not-a-city.json");
        let error = parse_gc_output(&output(failed, "", 1), &["status"]).unwrap_err();
        assert!(
            error.message.contains("not in a city directory"),
            "{error:?}"
        );
        let generic =
            r#"{"ok":false,"error":{"message":"command failed; see stderr for diagnostics"}}"#;
        let noise =
            "2026/12/23 07:56:44 tmux state cache: refresh failed\ngc mail: store is locked\n";
        let error = parse_gc_output(&output(generic, noise, 1), &["mail"]).unwrap_err();
        assert_eq!(error.message, "gc mail: store is locked");
    }

    #[test]
    fn framed_files_reject_short_or_unexpected_output() {
        let files = parse_framed(b"F 3\na\nb\nM\nF 0\n\n", 3).unwrap();
        assert_eq!(files, vec![Some("a\nb".into()), None, Some(String::new())]);
        assert!(parse_framed(b"F 30\nshort\n", 1).is_err());
        assert!(parse_framed(b"Welcome to my-host\n", 1).is_err());
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn windows_folders_have_no_verbatim_prefix() {
        let temp = tempfile::tempdir().unwrap();
        let verbatim = std::fs::canonicalize(temp.path()).unwrap();
        let path = verbatim.to_string_lossy().into_owned();
        let found = Host::Local(LocalTools::default())
            .canonical(&[path])
            .await
            .unwrap();
        let found = found[0].as_deref().unwrap();
        assert!(!found.starts_with(r"\\?\"), "{found}");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn remote_scripts_match_direct_reads() {
        let temp = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(temp.path()).unwrap();
        let folder = root.join("a space 'and quote'");
        std::fs::create_dir(&folder).unwrap();
        std::fs::write(folder.join("one.toml"), "name = \"é\"\n").unwrap();
        let path = |suffix: &str| folder.join(suffix).to_string_lossy().into_owned();
        let files = vec![path("one.toml"), path("missing"), path("")];
        let folders = vec![path(""), path("missing")];
        let local = Host::Local(LocalTools::default());
        assert_eq!(
            Host::TestShell.read_files(&files).await.unwrap(),
            local.read_files(&files).await.unwrap()
        );
        assert_eq!(
            Host::TestShell.canonical(&folders).await.unwrap(),
            vec![Some(folder.to_string_lossy().into_owned()), None]
        );
        std::fs::write(folder.join("log"), "first\nsecond\nthird\n").unwrap();
        for host in [&Host::TestShell, &local] {
            assert_eq!(host.read_tail(&path("log"), 10).await.unwrap(), "third\n");
            assert_eq!(host.read_tail(&path("nope"), 10).await.unwrap(), "");
        }
        assert!(Host::TestShell.gc_home().await.unwrap().starts_with('/'));
    }
}
