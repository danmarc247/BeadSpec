//! Windows Subsystem for Linux (WSL) workspaces reached through `wsl.exe`.
//!
//! Normalizes WSL UNC paths (`\\wsl.localhost\<distro>\...`, `\\wsl$\<distro>\...`,
//! forward-slash variants, extended-length `\\?\UNC\...` paths returned by
//! `std::fs::canonicalize` on Windows, and `wsl://<distro>/...`) into a
//! `(distro, linux_path)` pair and routes CLI invocations through the shared
//! managed subprocess runner without shell injection or console window flashes.

use crate::bd::runner::{spawn_managed_full, ManagedOutput};
use crate::commands::project::{project_id_from_path, ProjectMeta};
use std::collections::HashSet;
use std::fmt;
use std::time::Duration;

/// Exit code emitted by the WSL shell wrapper when `cd <linux_path>` fails.
pub(crate) const EXIT_MISSING_DIR: i32 = 96;

/// Default Linux tool install directories appended alongside the distro's
/// probed login `PATH`, so tools like `bd`, `openspec`, `gc`, `gitnexus`,
/// and `ruflo` are found even when `wsl.exe --exec` starts with a minimal PATH.
const LINUX_FALLBACK_PATH: &str =
    "$HOME/.bd/bin:$HOME/.local/bin:$HOME/.cargo/bin:/home/linuxbrew/.linuxbrew/bin:/usr/local/bin";

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct WslWorkspace {
    pub(crate) distro: String,
    pub(crate) linux_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WslDistro {
    pub(crate) name: String,
    pub(crate) state: String,
    pub(crate) version: u8,
    pub(crate) is_default: bool,
}

impl WslDistro {
    pub(crate) fn is_running(&self) -> bool {
        self.state.eq_ignore_ascii_case("running")
    }
}

pub(crate) fn is_user_distro_name(name: &str) -> bool {
    !matches!(
        name.to_ascii_lowercase().as_str(),
        "docker-desktop" | "docker-desktop-data"
    )
}

impl WslWorkspace {
    /// Parse a WSL UNC path or `wsl://` URI into `(distro, linux_path)`.
    ///
    /// Returns `Ok(None)` for non-WSL paths (local Windows/Unix paths, `ssh://`,
    /// or unrelated SMB UNC paths), and `Err(...)` for malformed WSL paths.
    pub(crate) fn parse(raw: &str) -> Result<Option<Self>, String> {
        let Some(after_host) = strip_wsl_host_prefix(raw) else {
            return Ok(None);
        };
        if after_host.is_empty() {
            return Err(
                r"Enter a WSL distribution and path, such as \\wsl.localhost\Ubuntu\home\user\project"
                    .into(),
            );
        }
        let (distro, rest) = match after_host.find(['\\', '/']) {
            Some(idx) => (&after_host[..idx], &after_host[idx + 1..]),
            None => (after_host, ""),
        };
        validate_distro(distro)?;
        let linux_path = normalize_linux_path(&format!("/{}", rest.replace('\\', "/")))?;
        Ok(Some(Self {
            distro: distro.to_owned(),
            linux_path,
        }))
    }

    pub(crate) fn is_wsl_path(raw: &str) -> bool {
        matches!(Self::parse(raw), Ok(Some(_)))
    }

    pub(crate) fn with_path(&self, linux_path: &str) -> Result<Self, String> {
        Ok(Self {
            distro: self.distro.clone(),
            linux_path: normalize_linux_path(linux_path)?,
        })
    }

    /// Canonical Windows UNC representation (`\\wsl.localhost\<distro>\...`).
    pub(crate) fn to_unc_path(&self) -> String {
        let trimmed = self.linux_path.trim_start_matches('/');
        if trimmed.is_empty() {
            format!(r"\\wsl.localhost\{}", self.distro)
        } else {
            format!(
                r"\\wsl.localhost\{}\{}",
                self.distro,
                trimmed.replace('/', r"\")
            )
        }
    }

    /// Last non-empty path segment of `linux_path`.
    pub(crate) fn file_name(&self) -> Option<&str> {
        self.linux_path.rsplit('/').find(|part| !part.is_empty())
    }

    pub(crate) async fn run(&self, args: &[&str]) -> Result<ManagedOutput, String> {
        self.run_with_options(args, &[], Duration::from_secs(30), 32 * 1024 * 1024)
            .await
    }

    pub(crate) async fn run_with_options(
        &self,
        args: &[&str],
        env: &[(&str, &str)],
        timeout: Duration,
        limit: usize,
    ) -> Result<ManagedOutput, String> {
        let login_path = resolve_distro_path(&self.distro).await;
        let script = wsl_shell_script(&self.linux_path, env, args, login_path.as_deref())?;
        self.run_script_bytes(script.as_bytes(), timeout, limit)
            .await
    }

    pub(crate) async fn run_via_tempfile(
        &self,
        args: &[&str],
        env: &[(&str, &str)],
        timeout: Duration,
        limit: usize,
    ) -> Result<ManagedOutput, String> {
        let login_path = resolve_distro_path(&self.distro).await;
        let script = wsl_capture_stdout_script(&self.linux_path, env, args, login_path.as_deref())?;
        self.run_script_bytes(script.as_bytes(), timeout, limit)
            .await
    }

    /// Like `run_with_options`, but keeps the first `limit` bytes of a longer output and
    /// marks it `truncated`.
    pub(crate) async fn run_truncating(
        &self,
        args: &[&str],
        env: &[(&str, &str)],
        timeout: Duration,
        limit: usize,
    ) -> Result<ManagedOutput, String> {
        let login_path = resolve_distro_path(&self.distro).await;
        let script = wsl_shell_script(&self.linux_path, env, args, login_path.as_deref())?;
        self.run_script_truncating(script.as_bytes(), timeout, limit)
            .await
    }

    pub(crate) async fn run_script_bytes(
        &self,
        script: &[u8],
        timeout: Duration,
        limit: usize,
    ) -> Result<ManagedOutput, String> {
        let output = self.run_script_truncating(script, timeout, limit).await?;
        if output.truncated {
            return Err(format!(
                "WSL command output exceeded {} MiB",
                limit / (1024 * 1024)
            ));
        }
        Ok(output)
    }

    async fn run_script_truncating(
        &self,
        script: &[u8],
        timeout: Duration,
        limit: usize,
    ) -> Result<ManagedOutput, String> {
        // The shell reads the script from its input and ends in WSL when the time is over.
        let shell = crate::process::time_limited(&["/bin/sh"], timeout);
        let shell: Vec<&str> = shell.iter().map(String::as_str).collect();
        let argv = wsl_exec_argv(&self.distro, "/bin/sh", &shell[1..])?;
        if !cfg!(windows) {
            return Err("WSL workspaces require Windows with wsl.exe installed".into());
        }
        // Bound concurrent wsl.exe spawns so bursts do not saturate the WSL relay.
        static WSL_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(8);
        let _slot = tokio::time::timeout(Duration::from_secs(30), WSL_SLOTS.acquire())
            .await
            .map_err(|_| "Timed out waiting for a WSL execution slot")?
            .map_err(|_| "WSL runner is shutting down")?;

        let arg_refs: Vec<&str> = argv.iter().map(String::as_str).collect();
        let cwd = std::env::temp_dir();
        let output = spawn_managed_full(
            "wsl.exe",
            &arg_refs,
            &cwd,
            timeout,
            &[("WSL_UTF8", "1")],
            limit,
            Some(script),
        )
        .await
        .map_err(|error| format!("WSL command in {} failed: {error}", self.distro))?;

        if output.exit_code == Some(EXIT_MISSING_DIR) {
            return Err(format!(
                "WSL directory not found in {}: {}",
                self.distro, self.linux_path
            ));
        }
        if output.exit_code == Some(-1) {
            let detail = decode_wsl_output(&output.stdout);
            let err_detail = decode_wsl_output(&output.stderr);
            let combined = format!("{detail}\n{err_detail}");
            if combined.contains("WSL_E_DISTRO_NOT_FOUND") {
                return Err(format!("WSL distribution '{}' was not found", self.distro));
            }
            if !combined.trim().is_empty() {
                return Err(format!(
                    "WSL command in {} failed: {}",
                    self.distro,
                    combined.trim()
                ));
            }
        }
        Ok(output)
    }

    pub(crate) async fn text(&self, args: &[&str]) -> Result<String, String> {
        self.text_within(args, &[], Duration::from_secs(30)).await
    }

    pub(crate) async fn text_within(
        &self,
        args: &[&str],
        env: &[(&str, &str)],
        timeout: Duration,
    ) -> Result<String, String> {
        self.text_with_input(args, env, None, timeout).await
    }

    /// `input` is what the command reads from its standard input.
    pub(crate) async fn text_with_input(
        &self,
        args: &[&str],
        env: &[(&str, &str)],
        input: Option<&str>,
        timeout: Duration,
    ) -> Result<String, String> {
        let login_path = resolve_distro_path(&self.distro).await;
        let mut script = wsl_shell_script(&self.linux_path, env, args, login_path.as_deref())?;
        if let Some(input) = input {
            script = with_input(&script, input)?;
        }
        let output = self
            .run_script_bytes(script.as_bytes(), timeout, 32 * 1024 * 1024)
            .await?;
        if output.exit_code != Some(0) {
            return Err(format!(
                "WSL command failed: {}\n{}",
                decode_wsl_output(&output.stderr).trim(),
                decode_wsl_output(&output.stdout).trim(),
            ));
        }
        String::from_utf8(output.stdout).map_err(|_| "WSL command returned invalid UTF-8".into())
    }

    /// Atomically write UTF-8 text to a relative path inside this WSL workspace
    /// by writing to `<relative_path>.tmp` and renaming over `<relative_path>`.
    pub(crate) async fn write_relative_file_atomic(
        &self,
        relative_path: &str,
        content: &str,
    ) -> Result<(), String> {
        let script = wsl_atomic_write_script(&self.linux_path, relative_path, content)?;
        let output = self
            .run_script_bytes(script.as_bytes(), Duration::from_secs(15), 256 * 1024)
            .await?;
        if output.exit_code != Some(0) {
            return Err(format!(
                "WSL file write failed: {}",
                decode_wsl_output(&output.stderr).trim()
            ));
        }
        Ok(())
    }

    /// Shell lines that set the same `PATH` as the other commands in this distribution get.
    pub(crate) async fn path_script(&self) -> String {
        let login_path = resolve_distro_path(&self.distro).await;
        let path = login_path.map_or_else(String::new, |path| format!("{}:", quote_posix(&path)));
        format!("PATH={path}\"{LINUX_FALLBACK_PATH}:$PATH\"\nexport PATH\n")
    }

    /// Spawn a tethered `bd serve` inside WSL whose lifetime is tied to stdin EOF.
    /// Dropping the returned stdin handle signals `bd serve` to shut down cleanly.
    pub(crate) async fn spawn_tethered_bd_serve(
        &self,
    ) -> Result<(tokio::process::Child, tokio::process::ChildStdin), String> {
        if !cfg!(windows) {
            return Err("WSL workspaces require Windows with wsl.exe installed".into());
        }
        let login_path = resolve_distro_path(&self.distro).await;
        let script = wsl_tethered_serve_script(&self.linux_path, login_path.as_deref())?;
        let argv = wsl_exec_argv(&self.distro, "/bin/sh", &["-c", &script])?;

        let mut command = tokio::process::Command::new("wsl.exe");
        crate::bd::runner::apply_no_window(&mut command);
        let mut child = command
            .args(&argv)
            .env("WSL_UTF8", "1")
            .current_dir(std::env::temp_dir())
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|error| format!("Cannot start Beads HTTP server in WSL: {error}"))?;
        let tether = child
            .stdin
            .take()
            .ok_or("Cannot open stdin tether for WSL Beads server")?;
        Ok((child, tether))
    }

    /// Spawn a tethered watcher inside WSL that prints `changed\n` when
    /// `openspec/changes` files or directories change, and exits on stdin EOF.
    pub(crate) fn spawn_tethered_openspec_watcher(
        &self,
    ) -> Result<(std::process::Child, std::process::ChildStdin), String> {
        if !cfg!(windows) {
            return Err("WSL workspaces require Windows with wsl.exe installed".into());
        }
        let script = wsl_watch_script(&self.linux_path)?;
        let argv = wsl_exec_argv(&self.distro, "/bin/sh", &["-c", &script])?;

        let mut command = std::process::Command::new("wsl.exe");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        let mut child = command
            .args(&argv)
            .env("WSL_UTF8", "1")
            .current_dir(std::env::temp_dir())
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|error| format!("Cannot start WSL OpenSpec watcher: {error}"))?;
        let tether = child
            .stdin
            .take()
            .ok_or("Cannot open stdin tether for WSL OpenSpec watcher")?;
        Ok((child, tether))
    }
}

impl fmt::Display for WslWorkspace {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_unc_path())
    }
}

/// Strip any supported WSL UNC or URI host prefix, returning the remainder
/// starting with `<distro>...` (or `""` for bare host prefixes like `\\wsl.localhost`).
fn strip_wsl_host_prefix(raw: &str) -> Option<&str> {
    let lower = raw.to_ascii_lowercase();
    // Order longer prefixes first so `\\?\unc\wsl.localhost\` matches before shorter forms.
    const PREFIXES: &[&str] = &[
        r"\\?\unc\wsl.localhost\",
        r"\\?\unc\wsl$\",
        r"\\wsl.localhost\",
        r"\\wsl$\",
        "//wsl.localhost/",
        "//wsl$/",
        "wsl://",
    ];
    for prefix in PREFIXES {
        if lower.starts_with(prefix) {
            return Some(&raw[prefix.len()..]);
        }
    }
    const BARE_HOSTS: &[&str] = &[
        r"\\?\unc\wsl.localhost",
        r"\\?\unc\wsl$",
        r"\\wsl.localhost",
        r"\\wsl$",
        "//wsl.localhost",
        "//wsl$",
        "wsl:/",
    ];
    if BARE_HOSTS.iter().any(|bare| lower == *bare) {
        return Some("");
    }
    None
}

fn validate_distro(distro: &str) -> Result<(), String> {
    if distro.is_empty()
        || !distro.as_bytes()[0].is_ascii_alphanumeric()
        || distro.ends_with('.')
        || !distro
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
    {
        return Err(format!("Invalid WSL distribution name '{distro}'"));
    }
    Ok(())
}

pub(crate) fn normalize_linux_path(path: &str) -> Result<String, String> {
    if !path.starts_with('/')
        || path.chars().any(char::is_control)
        || path.split('/').any(|part| matches!(part, "." | ".."))
    {
        return Err("Enter an absolute WSL path without dot segments or control characters".into());
    }
    Ok(format!(
        "/{}",
        path.split('/')
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("/")
    ))
}

/// Strict POSIX single-quote escaping: `'value'` with internal `'` as `'\''`.
pub(crate) fn quote_posix(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn is_valid_env_key(key: &str) -> bool {
    let mut bytes = key.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    (first.is_ascii_alphabetic() || first == b'_')
        && bytes.all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

/// Build the exact argv passed to `wsl.exe` for `--exec` invocation.
/// Never uses `--` (which invokes an intermediate bash shell and breaks on quotes).
pub(crate) fn wsl_exec_argv(
    distro: &str,
    program: &str,
    args: &[&str],
) -> Result<Vec<String>, String> {
    validate_distro(distro)?;
    if program.is_empty() || program.contains('\0') {
        return Err("Invalid WSL command program".into());
    }
    if args.iter().any(|arg| arg.contains('\0')) {
        return Err("Invalid WSL command arguments".into());
    }
    let mut argv = Vec::with_capacity(args.len() + 4);
    argv.push("-d".into());
    argv.push(distro.into());
    argv.push("--exec".into());
    argv.push(program.into());
    argv.extend(args.iter().map(|arg| (*arg).to_owned()));
    Ok(argv)
}

/// Build a braced POSIX `/bin/sh` script passed over stdin to `wsl.exe -d <distro> --exec /bin/sh`.
///
/// Using stdin avoids Windows' 32 KiB `CreateProcessW` command-line limit,
/// preserves every argument byte-for-byte via single-quoting, reports missing
/// working directories with exit code 96 instead of silently running in `/`,
/// and ensures truncated input fails with a syntax error rather than partial execution.
pub(crate) fn wsl_shell_script(
    linux_path: &str,
    env: &[(&str, &str)],
    args: &[&str],
    login_path: Option<&str>,
) -> Result<String, String> {
    let normalized = normalize_linux_path(linux_path)?;
    if args.is_empty()
        || args[0].is_empty()
        || args[0].starts_with('-')
        || args.iter().any(|arg| arg.contains('\0'))
    {
        return Err("Invalid WSL command arguments".into());
    }
    let mut script = String::from("{\n");
    script.push_str(&format!(
        "cd {} 2>/dev/null || {{ printf 'WSL directory not found: %s\\n' {} >&2; exit {EXIT_MISSING_DIR}; }}\n",
        quote_posix(&normalized),
        quote_posix(&normalized),
    ));
    match login_path.filter(|path| !path.is_empty() && !path.contains('\0')) {
        Some(path) => {
            script.push_str(&format!(
                "PATH={}:\"{LINUX_FALLBACK_PATH}:$PATH\"\nexport PATH\n",
                quote_posix(path)
            ));
        }
        None => {
            script.push_str(&format!(
                "PATH=\"{LINUX_FALLBACK_PATH}:$PATH\"\nexport PATH\n"
            ));
        }
    }
    for (key, value) in env {
        if !is_valid_env_key(key) || value.contains('\0') {
            return Err(format!("Invalid WSL environment variable '{key}'"));
        }
        script.push_str(&format!("{key}={}\nexport {key}\n", quote_posix(value)));
    }
    let quoted_args = args
        .iter()
        .map(|arg| quote_posix(arg))
        .collect::<Vec<_>>()
        .join(" ");
    script.push_str(&format!("exec {quoted_args} </dev/null\n}}\n"));
    Ok(script)
}

/// Let the command of a [`wsl_shell_script`] read `input`. It becomes part of the script, whose
/// own input is the only way into the distribution. A missing line break at the end is added.
fn with_input(script: &str, input: &str) -> Result<String, String> {
    const END: &str = "BEADSPEC_END_OF_INPUT";
    let command = script
        .strip_suffix(" </dev/null\n}\n")
        .ok_or("Invalid WSL command")?;
    if input.contains('\0') || input.lines().any(|line| line == END) {
        return Err("This text cannot be sent to a WSL distribution".into());
    }
    let input = input.strip_suffix('\n').unwrap_or(input);
    Ok(format!("{command} <<'{END}'\n{input}\n{END}\n}}\n"))
}

/// Build a braced POSIX `/bin/sh` script that captures stdout into a temporary
/// file inside WSL before streaming it back via `cat`. This avoids 64 KiB pipe
/// truncation from CLIs (like Node's `gitnexus`) that emit large JSON payloads
/// with a single `writeSync`.
pub(crate) fn wsl_capture_stdout_script(
    linux_path: &str,
    env: &[(&str, &str)],
    args: &[&str],
    login_path: Option<&str>,
) -> Result<String, String> {
    let normalized = normalize_linux_path(linux_path)?;
    if args.is_empty()
        || args[0].is_empty()
        || args[0].starts_with('-')
        || args.iter().any(|arg| arg.contains('\0'))
    {
        return Err("Invalid WSL command arguments".into());
    }
    let mut script = String::from("{\n");
    script.push_str(&format!(
        "cd {} 2>/dev/null || {{ printf 'WSL directory not found: %s\\n' {} >&2; exit {EXIT_MISSING_DIR}; }}\n",
        quote_posix(&normalized),
        quote_posix(&normalized),
    ));
    match login_path.filter(|path| !path.is_empty() && !path.contains('\0')) {
        Some(path) => {
            script.push_str(&format!(
                "PATH={}:\"{LINUX_FALLBACK_PATH}:$PATH\"\nexport PATH\n",
                quote_posix(path)
            ));
        }
        None => {
            script.push_str(&format!(
                "PATH=\"{LINUX_FALLBACK_PATH}:$PATH\"\nexport PATH\n"
            ));
        }
    }
    for (key, value) in env {
        if !is_valid_env_key(key) || value.contains('\0') {
            return Err(format!("Invalid WSL environment variable '{key}'"));
        }
        script.push_str(&format!("{key}={}\nexport {key}\n", quote_posix(value)));
    }
    let quoted_args = args
        .iter()
        .map(|arg| quote_posix(arg))
        .collect::<Vec<_>>()
        .join(" ");
    script.push_str(
        "tmp=$(mktemp) || exit 1\n\
         trap 'rm -f -- \"$tmp\"' EXIT TERM INT\n",
    );
    script.push_str(&format!("{quoted_args} </dev/null >\"$tmp\"\n"));
    script.push_str(
        "st=$?\n\
         cat -- \"$tmp\"\n\
         exit \"$st\"\n\
         }\n",
    );
    Ok(script)
}

pub(crate) fn wsl_tethered_serve_script(
    linux_path: &str,
    login_path: Option<&str>,
) -> Result<String, String> {
    let normalized = normalize_linux_path(linux_path)?;
    let path_line = match login_path.filter(|path| !path.is_empty() && !path.contains('\0')) {
        Some(path) => format!(
            "PATH={}:\"{LINUX_FALLBACK_PATH}:$PATH\"; export PATH",
            quote_posix(path)
        ),
        None => format!("PATH=\"{LINUX_FALLBACK_PATH}:$PATH\"; export PATH"),
    };
    Ok(format!(
        "cd {} 2>/dev/null || {{ printf 'WSL directory not found: %s\\n' {} >&2; exit {EXIT_MISSING_DIR}; }}; \
         {path_line}; BD_NON_INTERACTIVE=1; export BD_NON_INTERACTIVE; \
         {}",
        quote_posix(&normalized),
        quote_posix(&normalized),
        crate::process::tethered_script("bd serve --addr 127.0.0.1:0"),
    ))
}

pub(crate) fn wsl_watch_script(linux_path: &str) -> Result<String, String> {
    let normalized = normalize_linux_path(linux_path)?;
    Ok(format!(
        "cd {} 2>/dev/null || exit {EXIT_MISSING_DIR}; \
         (old=; s=; trap 'kill \"$s\" 2>/dev/null || true; exit 0' TERM INT; while :; do \
           if [ -d openspec/changes ]; then \
             new=$(find openspec/changes -maxdepth 4 \\( -type d -o -name '*.md' \\) -exec stat -c '%n %s %Y %i' {{}} + 2>/dev/null | sort | cksum); \
           else \
             new=missing; \
           fi; \
           if [ -n \"$old\" ] && [ \"$new\" != \"$old\" ]; then printf 'changed\\n'; fi; \
           old=$new; sleep 2 & s=$!; wait \"$s\" 2>/dev/null || true; \
         done) & p=$!; \
         cat >/dev/null; kill \"$p\" 2>/dev/null || true; wait \"$p\" 2>/dev/null || true",
        quote_posix(&normalized),
    ))
}

pub(crate) fn wsl_atomic_write_script(
    linux_path: &str,
    relative_path: &str,
    content: &str,
) -> Result<String, String> {
    let normalized = normalize_linux_path(linux_path)?;
    if relative_path.is_empty()
        || relative_path.starts_with('/')
        || relative_path.contains('\\')
        || relative_path.chars().any(char::is_control)
        || relative_path
            .split('/')
            .any(|part| part.is_empty() || matches!(part, "." | ".."))
    {
        return Err("Invalid relative WSL file path".into());
    }
    if content.contains('\0') {
        return Err("WSL text file content cannot contain NUL bytes".into());
    }
    let tmp_path = format!("{relative_path}.tmp");
    Ok(format!(
        "{{\ncd {} 2>/dev/null || {{ printf 'WSL directory not found: %s\\n' {} >&2; exit {EXIT_MISSING_DIR}; }}\n\
         if printf '%s' {} > {} && mv -f -- {} {}; then :; else rm -f -- {}; exit 1; fi\n}}\n",
        quote_posix(&normalized),
        quote_posix(&normalized),
        quote_posix(content),
        quote_posix(&tmp_path),
        quote_posix(&tmp_path),
        quote_posix(relative_path),
        quote_posix(&tmp_path),
    ))
}

/// Decode `wsl.exe` output, handling both UTF-8 (`WSL_UTF8=1`) and legacy UTF-16LE.
pub(crate) fn decode_wsl_output(bytes: &[u8]) -> String {
    let is_utf16_bom = bytes.starts_with(&[0xFF, 0xFE]);
    let looks_utf16_le = is_utf16_bom
        || (bytes.len() >= 2 && bytes.len().is_multiple_of(2) && {
            let units = bytes.len() / 2;
            let odd_nuls = bytes.iter().skip(1).step_by(2).filter(|&&b| b == 0).count();
            let even_nuls = bytes.iter().step_by(2).filter(|&&b| b == 0).count();
            odd_nuls > even_nuls && odd_nuls * 4 >= units
        });
    if looks_utf16_le {
        let slice = if is_utf16_bom { &bytes[2..] } else { bytes };
        let units: Vec<u16> = slice
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_le_bytes(*pair))
            .collect();
        return String::from_utf16_lossy(&units)
            .trim_matches('\0')
            .to_owned();
    }
    let text = String::from_utf8_lossy(bytes);
    text.strip_prefix('\u{feff}').unwrap_or(&text).to_owned()
}

/// Parse `wsl.exe --list --verbose` output.
pub(crate) fn parse_distro_list_verbose(text: &str) -> Vec<WslDistro> {
    let mut distros = Vec::new();
    for raw_line in text.lines() {
        let line = raw_line.trim_end_matches('\r').trim();
        if line.is_empty() {
            continue;
        }
        let (is_default, rest) = match line.strip_prefix('*') {
            Some(after) => (true, after.trim_start()),
            None => (false, line),
        };
        let tokens: Vec<&str> = rest.split_whitespace().collect();
        if tokens.len() < 3 {
            continue;
        }
        let Ok(version) = tokens[tokens.len() - 1].parse::<u8>() else {
            // Skips header line (`NAME STATE VERSION`).
            continue;
        };
        let state = tokens[tokens.len() - 2].to_owned();
        let name = tokens[..tokens.len() - 2].join(" ");
        if validate_distro(&name).is_err() {
            continue;
        }
        distros.push(WslDistro {
            name,
            state,
            version,
            is_default,
        });
    }
    distros
}

/// Parse `wsl.exe --list --quiet` output.
pub(crate) fn parse_distro_list_quiet(text: &str) -> Vec<String> {
    text.lines()
        .map(|line| line.trim_end_matches('\r').trim())
        .filter(|line| !line.is_empty() && validate_distro(line).is_ok())
        .map(str::to_owned)
        .collect()
}

/// Extract the substring enclosed between the first pair of NUL markers.
/// Used to ignore shell startup banners/MOTD when probing a distro's login PATH.
pub(crate) fn extract_delimited_path(bytes: &[u8]) -> Option<String> {
    let start = bytes.iter().position(|b| *b == 0)? + 1;
    let rest = bytes.get(start..)?;
    let end = rest.iter().position(|b| *b == 0)?;
    let path = std::str::from_utf8(&rest[..end]).ok()?.trim();
    (!path.is_empty()).then(|| path.to_owned())
}

/// List currently running WSL distributions using locale-independent
/// `wsl.exe --list --running --quiet`. Returns empty on non-Windows.
pub(crate) async fn list_running_distros() -> Result<Vec<String>, String> {
    if !cfg!(windows) {
        return Ok(Vec::new());
    }
    let output = spawn_managed_full(
        "wsl.exe",
        &["--list", "--running", "--quiet"],
        &std::env::temp_dir(),
        Duration::from_secs(5),
        &[("WSL_UTF8", "1")],
        256 * 1024,
        None,
    )
    .await
    .map_err(|error| format!("Cannot list running WSL distributions: {error}"))?;
    if output.exit_code != Some(0) {
        return Err("wsl.exe --list --running --quiet failed".into());
    }
    Ok(parse_distro_list_quiet(&decode_wsl_output(&output.stdout)))
}

/// List installed WSL distributions on Windows. Returns empty on non-Windows.
pub(crate) async fn list_distros() -> Result<Vec<WslDistro>, String> {
    if !cfg!(windows) {
        return Ok(Vec::new());
    }
    let output = spawn_managed_full(
        "wsl.exe",
        &["--list", "--verbose"],
        &std::env::temp_dir(),
        Duration::from_secs(5),
        &[("WSL_UTF8", "1")],
        256 * 1024,
        None,
    )
    .await
    .map_err(|error| format!("Cannot list WSL distributions: {error}"))?;
    if output.exit_code != Some(0) {
        return Ok(Vec::new());
    }
    Ok(parse_distro_list_verbose(&decode_wsl_output(
        &output.stdout,
    )))
}

async fn resolve_distro_path(distro: &str) -> Option<String> {
    if !cfg!(windows) {
        return None;
    }
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};

    static CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
    let key = distro.to_ascii_lowercase();
    if let Some(cached) = CACHE
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .ok()
        .and_then(|map| map.get(&key).cloned())
    {
        return cached;
    }

    let probe_cmd = r#"exec "${SHELL:-/bin/sh}" -lc 'printf "\0%s\0" "$PATH"' </dev/null"#;
    let Ok(argv) = wsl_exec_argv(distro, "/bin/sh", &["-c", probe_cmd]) else {
        return None;
    };
    let arg_refs: Vec<&str> = argv.iter().map(String::as_str).collect();
    let probed = spawn_managed_full(
        "wsl.exe",
        &arg_refs,
        &std::env::temp_dir(),
        Duration::from_secs(5),
        &[("WSL_UTF8", "1")],
        256 * 1024,
        None,
    )
    .await
    .ok()
    .and_then(|output| extract_delimited_path(&output.stdout));

    if let Ok(mut map) = CACHE.get_or_init(|| Mutex::new(HashMap::new())).lock() {
        map.insert(key, probed.clone());
    }
    probed
}

/// Shell script executed once per running WSL distro to discover Beads projects
/// under standard user home directories without slow per-file 9P walks.
const WSL_DISCOVER_PROJECTS_SCRIPT: &str = r#"
for sub in workspaces Projects projects code dev; do
    root="$HOME/$sub"
    [ -d "$root" ] || continue
    for dir in "$root"/*; do
        [ -d "$dir/.beads" ] || [ -d "$dir/openspec" ] || [ -f "$dir/city.toml" ] ||
            [ -d "$dir/.gitnexus" ] || [ -e "$dir/.git" ] || continue
        real=$(cd "$dir" 2>/dev/null && pwd -P) || continue
        meta=""
        if [ -f "$real/.beads/metadata.json" ]; then
            meta=$(cat "$real/.beads/metadata.json" 2>/dev/null)
        fi
        printf '%s\000%s\000' "$real" "$meta"
    done
done
exit 0
"#;

/// Parse NUL-delimited `(linux_path, metadata_json)` pairs produced by
/// [`WSL_DISCOVER_PROJECTS_SCRIPT`] into deduplicated [`ProjectMeta`] records.
pub(crate) fn parse_wsl_discovered_projects(distro: &str, raw: &str) -> Vec<ProjectMeta> {
    if validate_distro(distro).is_err() || raw.is_empty() {
        return Vec::new();
    }
    let mut seen = HashSet::new();
    let mut projects = Vec::new();
    let mut fields = raw.split('\0');
    while let Some(linux_path) = fields.next() {
        if linux_path.is_empty() {
            break;
        }
        let meta_json = fields.next().unwrap_or("");
        let Ok(normalized) = normalize_linux_path(linux_path) else {
            continue;
        };
        if !seen.insert(normalized.clone()) {
            continue;
        }
        let ws = WslWorkspace {
            distro: distro.to_owned(),
            linux_path: normalized,
        };
        let project_path = ws.to_string();
        let name = ws.file_name().unwrap_or("unknown").to_owned();
        let prefix = serde_json::from_str::<serde_json::Value>(meta_json)
            .ok()
            .and_then(|v| {
                v.get("dolt_database")
                    .and_then(|d| d.as_str())
                    .map(str::to_owned)
            })
            .unwrap_or_default();
        projects.push(ProjectMeta {
            project_id: project_id_from_path(&project_path),
            project_path,
            name,
            prefix,
            compatible: false,
            schema_message: format!("WSL ({distro}) — Not connected"),
        });
    }
    projects
}

/// Discover projects inside currently running user WSL distros (Windows only).
/// Never cold-boots stopped distros on startup.
pub(crate) async fn discover_wsl_projects() -> Vec<ProjectMeta> {
    if !cfg!(windows) {
        return Vec::new();
    }
    let running_names = match list_running_distros().await {
        Ok(names) => names,
        Err(_) => list_distros()
            .await
            .unwrap_or_default()
            .into_iter()
            .filter(WslDistro::is_running)
            .map(|d| d.name)
            .collect(),
    };
    let mut discovered = Vec::new();
    for distro_name in running_names
        .into_iter()
        .filter(|name| is_user_distro_name(name))
    {
        let root = WslWorkspace {
            distro: distro_name.clone(),
            linux_path: "/".into(),
        };
        if let Ok(output) = root
            .run_with_options(
                &["/bin/sh", "-c", WSL_DISCOVER_PROJECTS_SCRIPT],
                &[],
                Duration::from_secs(5),
                4 * 1024 * 1024,
            )
            .await
        {
            if output.exit_code == Some(0) {
                let text = String::from_utf8_lossy(&output.stdout);
                discovered.extend(parse_wsl_discovered_projects(&distro_name, &text));
            }
        }
    }
    discovered
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_all_wsl_unc_and_uri_variants_and_round_trips() {
        let variants = [
            r"\\wsl.localhost\Ubuntu\home\alice\projects\harbor",
            r"\\wsl$\Ubuntu\home\alice\projects\harbor",
            r"\\WSL.LOCALHOST\Ubuntu\home\alice\projects\harbor\",
            r"\\WSL$\Ubuntu\home\alice\projects\harbor\\",
            "//wsl.localhost/Ubuntu/home/alice/projects/harbor",
            "//wsl$/Ubuntu/home/alice/projects/harbor/",
            r"\\?\UNC\wsl.localhost\Ubuntu\home\alice\projects\harbor",
            r"\\?\UNC\wsl$\Ubuntu\home\alice\projects\harbor",
            r"\\?\unc\WSL.LOCALHOST\Ubuntu\home\alice\projects\harbor\",
            "wsl://Ubuntu/home/alice/projects/harbor",
            "wsl://Ubuntu/home//alice/projects/harbor/",
        ];
        for raw in variants {
            let parsed = WslWorkspace::parse(raw)
                .unwrap_or_else(|e| panic!("failed to parse {raw}: {e}"))
                .unwrap_or_else(|| panic!("expected WSL path for {raw}"));
            assert_eq!(parsed.distro, "Ubuntu", "raw={raw}");
            assert_eq!(
                parsed.linux_path, "/home/alice/projects/harbor",
                "raw={raw}"
            );
            assert_eq!(
                parsed.to_string(),
                r"\\wsl.localhost\Ubuntu\home\alice\projects\harbor",
                "raw={raw}"
            );
            assert_eq!(parsed.file_name(), Some("harbor"));
            // Round-trip canonical UNC string back through parse.
            assert_eq!(
                WslWorkspace::parse(&parsed.to_string()).unwrap().unwrap(),
                parsed
            );
        }
    }

    #[test]
    fn handles_wsl_root_spaces_unicode_and_case_sensitivity() {
        let root = WslWorkspace::parse(r"\\wsl.localhost\Ubuntu-24.04")
            .unwrap()
            .unwrap();
        assert_eq!(root.distro, "Ubuntu-24.04");
        assert_eq!(root.linux_path, "/");
        assert_eq!(root.to_string(), r"\\wsl.localhost\Ubuntu-24.04");
        assert_eq!(root.file_name(), None);

        let fancy = WslWorkspace::parse(r"\\wsl.localhost\Ubuntu\home\alice\my repo ü\CaseDir")
            .unwrap()
            .unwrap();
        assert_eq!(fancy.linux_path, "/home/alice/my repo ü/CaseDir");
        assert_eq!(
            fancy.to_unc_path(),
            r"\\wsl.localhost\Ubuntu\home\alice\my repo ü\CaseDir"
        );
        assert_eq!(fancy.file_name(), Some("CaseDir"));

        let shifted = fancy.with_path("/srv/other/repo/").unwrap();
        assert_eq!(shifted.distro, "Ubuntu");
        assert_eq!(shifted.linux_path, "/srv/other/repo");
    }

    #[test]
    fn leaves_local_ssh_and_regular_unc_paths_alone() {
        for non_wsl in [
            "/home/alice/project",
            r"C:\Users\alice\project",
            "ssh://dev@host/srv/project",
            r"\\fileserver\share\project",
            r"\\?\C:\Users\alice\project",
            r"\\?\UNC\fileserver\share\project",
            "",
        ] {
            assert_eq!(
                WslWorkspace::parse(non_wsl).unwrap(),
                None,
                "should not classify as WSL: {non_wsl}"
            );
            assert!(!WslWorkspace::is_wsl_path(non_wsl));
        }
    }

    #[test]
    fn rejects_malformed_or_dangerous_wsl_paths() {
        for bad in [
            r"\\wsl.localhost",
            r"\\wsl.localhost\",
            r"\\wsl$",
            r"\\wsl$\",
            r"\\?\UNC\wsl.localhost",
            "wsl://",
            r"\\wsl.localhost\-evil\home\alice",
            r"\\wsl.localhost\.\home\alice",
            r"\\wsl.localhost\..\home\alice",
            r"\\wsl.localhost\...\home\alice",
            r"\\wsl.localhost\.hidden\home\alice",
            r"\\wsl.localhost\Ubuntu.\home\alice",
            r"\\wsl.localhost\Ubuntu;id\home\alice",
            r"\\wsl.localhost\Ubuntu$(id)\home\alice",
            r"\\wsl.localhost\Ubuntu`id`\home\alice",
            r"\\wsl.localhost\Ubuntu bad\home\alice",
            r"\\wsl.localhost\Ubuntu\home\..\etc\passwd",
            r"\\wsl.localhost\Ubuntu\home\.\alice",
            "\\\\wsl.localhost\\Ubuntu\\home\\bad\nline",
            "\\\\wsl.localhost\\Ubuntu\\home\\bad\0nul",
        ] {
            assert!(
                WslWorkspace::parse(bad).is_err(),
                "expected error for {bad:?}"
            );
        }
    }

    #[test]
    fn decodes_utf16le_and_utf8_wsl_output() {
        let utf16_no_bom: Vec<u8> = "Ubuntu\r\ndocker-desktop\r\n"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        assert_eq!(
            decode_wsl_output(&utf16_no_bom),
            "Ubuntu\r\ndocker-desktop\r\n"
        );

        let mut utf16_bom = vec![0xFF, 0xFE];
        utf16_bom.extend_from_slice(&utf16_no_bom);
        assert_eq!(
            decode_wsl_output(&utf16_bom),
            "Ubuntu\r\ndocker-desktop\r\n"
        );

        let utf8_bom = b"\xEF\xBB\xBFUbuntu\r\n";
        assert_eq!(decode_wsl_output(utf8_bom), "Ubuntu\r\n");

        // Even-length UTF-8 containing an embedded NUL must not be misdecoded as UTF-16LE.
        let utf8_with_nul = b"error: bad\0arg\0!";
        assert_eq!(decode_wsl_output(utf8_with_nul), "error: bad\0arg\0!");
    }

    #[test]
    fn parses_wsl_list_verbose_and_filters_docker_distros() {
        // Real recorded format from wsl.exe --list --verbose.
        let output = "  NAME              STATE           VERSION\r\n\
                      * Ubuntu            Running         2\r\n\
                        Debian            Stopped         2\r\n\
                        docker-desktop    Running         2\r\n\
                        docker-desktop-data Stopped       2\r\n";
        let distros = parse_distro_list_verbose(output);
        assert_eq!(distros.len(), 4);
        assert_eq!(distros[0].name, "Ubuntu");
        assert!(distros[0].is_default);
        assert!(distros[0].is_running());
        assert!(is_user_distro_name(&distros[0].name));
        assert_eq!(distros[0].version, 2);

        assert_eq!(distros[1].name, "Debian");
        assert!(!distros[1].is_default);
        assert!(!distros[1].is_running());
        assert!(is_user_distro_name(&distros[1].name));

        assert!(!is_user_distro_name(&distros[2].name));
        assert!(!is_user_distro_name(&distros[3].name));

        let quiet = parse_distro_list_quiet("Ubuntu\r\ndocker-desktop\r\n");
        assert_eq!(quiet, vec!["Ubuntu", "docker-desktop"]);
    }

    #[test]
    fn extracts_delimited_login_path_ignoring_shell_banners() {
        let noisy = b"Welcome to Ubuntu!\n\0/home/alice/.local/bin:/usr/bin\0\ngoodbye\n";
        assert_eq!(
            extract_delimited_path(noisy),
            Some("/home/alice/.local/bin:/usr/bin".into())
        );
        assert_eq!(extract_delimited_path(b"no markers"), None);
        assert_eq!(extract_delimited_path(b"\0\0"), None);
    }

    #[test]
    fn builds_safe_wsl_exec_argv_and_shell_script() {
        let argv = wsl_exec_argv("Ubuntu-24.04", "/bin/sh", &["-c", "echo hi"]).unwrap();
        assert_eq!(
            argv,
            vec!["-d", "Ubuntu-24.04", "--exec", "/bin/sh", "-c", "echo hi"]
        );
        assert!(wsl_exec_argv("-bad", "/bin/sh", &[]).is_err());
        assert!(wsl_exec_argv("Ubuntu", "", &[]).is_err());
        assert!(wsl_exec_argv("Ubuntu", "/bin/sh", &["a\0b"]).is_err());

        let script = wsl_shell_script(
            "/home/alice/a b 'q' $HOME",
            &[("BD_NON_INTERACTIVE", "1"), ("NOTE", "it's $(id)")],
            &["bd", "create", "--title", "a; rm -rf /"],
            Some("/home/linuxbrew/.linuxbrew/bin:/usr/bin"),
        )
        .unwrap();
        assert!(script.starts_with("{\n"));
        assert!(script.ends_with("}\n"));
        assert!(script.contains("cd '/home/alice/a b '\\''q'\\'' $HOME'"));
        assert!(script.contains("exit 96"));
        assert!(script.contains("NOTE='it'\\''s $(id)'"));
        assert!(script.contains("exec 'bd' 'create' '--title' 'a; rm -rf /' </dev/null"));

        // Invalid env keys, leading-dash program names, and NUL bytes must be rejected.
        assert!(wsl_shell_script("/home/alice", &[("BAD=KEY", "1")], &["bd"], None).is_err());
        assert!(wsl_shell_script("/home/alice", &[("1BAD", "1")], &["bd"], None).is_err());
        assert!(wsl_shell_script("/home/alice", &[], &[], None).is_err());
        assert!(wsl_shell_script("/home/alice", &[], &[""], None).is_err());
        assert!(wsl_shell_script("/home/alice", &[], &["-c", "id"], None).is_err());

        let serve_script = wsl_tethered_serve_script(
            "/home/alice/my repo",
            Some("/home/linuxbrew/.linuxbrew/bin:/usr/bin"),
        )
        .unwrap();
        assert!(serve_script.contains("cd '/home/alice/my repo'"));
        assert!(serve_script.contains("bd serve --addr 127.0.0.1:0 </dev/null 3<&- &"));
        assert!(serve_script.contains("cat <&3 >/dev/null"));
        assert!(serve_script.contains("kill \"$p\""));

        let watch_script = wsl_watch_script("/home/alice/my repo").unwrap();
        assert!(watch_script.contains("cd '/home/alice/my repo'"));
        assert!(watch_script.contains("openspec/changes"));
        assert!(watch_script.contains("cat >/dev/null; kill \"$p\""));
    }

    #[cfg(unix)]
    #[test]
    fn a_command_reads_its_input_from_the_script() {
        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().to_str().unwrap();
        let script = wsl_shell_script(folder, &[], &["cat"], None).unwrap();
        // Longer than the block that a shell reads ahead.
        let input = format!("{}\n$(touch pwned) `id` \\ 'x'\n", "ä\n".repeat(20_000));
        let script = with_input(&script, &input).unwrap();
        let mut child = std::process::Command::new("/bin/sh")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let mut stdin = child.stdin.take().unwrap();
        std::thread::spawn(move || {
            use std::io::Write;
            stdin.write_all(script.as_bytes()).unwrap();
        });
        let output = child.wait_with_output().unwrap();
        assert_eq!(String::from_utf8(output.stdout).unwrap(), input);
        assert!(!temp.path().join("pwned").exists());
        let script = wsl_shell_script(folder, &[], &["cat"], None).unwrap();
        assert!(with_input(&script, "a\nBEADSPEC_END_OF_INPUT\nid").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn wsl_shell_script_preserves_nasty_arguments_and_detects_missing_dir() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("space 'quote' $HOME");
        std::fs::create_dir(&dir).unwrap();

        let nasty = [
            "plain",
            "two words",
            "",
            "a\"b",
            "it's",
            "$HOME",
            "$(id -u)",
            "`id`",
            r"back\slash",
            "äöü ß €",
            "line1\nline2",
            "a;b",
            "}",
            "{",
            "--",
            "-d",
        ];
        let mut args = vec!["printf", "%s\\0"];
        args.extend_from_slice(&nasty);

        let script = wsl_shell_script(
            dir.to_str().unwrap(),
            &[("WSL_TEST_VAR", "val ' $HOME")],
            &args,
            None,
        )
        .unwrap();
        let out = std::process::Command::new("/bin/sh")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .and_then(|mut child| {
                use std::io::Write;
                child
                    .stdin
                    .take()
                    .unwrap()
                    .write_all(script.as_bytes())
                    .unwrap();
                child.wait_with_output()
            })
            .unwrap();
        assert!(
            out.status.success(),
            "stderr={}",
            String::from_utf8_lossy(&out.stderr)
        );
        let expected = format!("{}\0", nasty.join("\0"));
        assert_eq!(out.stdout, expected.as_bytes());

        // Missing directory must exit with EXIT_MISSING_DIR (96), never run in `/`.
        let missing = tmp.path().join("does-not-exist");
        let missing_script =
            wsl_shell_script(missing.to_str().unwrap(), &[], &["pwd"], None).unwrap();
        let out = std::process::Command::new("/bin/sh")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .and_then(|mut child| {
                use std::io::Write;
                child
                    .stdin
                    .take()
                    .unwrap()
                    .write_all(missing_script.as_bytes())
                    .unwrap();
                child.wait_with_output()
            })
            .unwrap();
        assert_eq!(out.status.code(), Some(EXIT_MISSING_DIR));
        assert!(out.stdout.is_empty());
    }

    #[test]
    fn parses_discovered_wsl_projects_and_deduplicates_paths() {
        let raw = concat!(
            "/home/alice/projects/harbor\0{\"dolt_database\":\"harbor_db\"}\0",
            "/home/alice/projects/harbor/\0{\"dolt_database\":\"harbor_db\"}\0",
            "/home/alice/code/beacon\0\0",
        );
        let found = parse_wsl_discovered_projects("Ubuntu", raw);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].name, "harbor");
        assert_eq!(found[0].prefix, "harbor_db");
        assert_eq!(
            found[0].project_path,
            r"\\wsl.localhost\Ubuntu\home\alice\projects\harbor"
        );
        assert_eq!(found[1].name, "beacon");
        assert_eq!(found[1].prefix, "");
        assert_eq!(
            found[1].project_path,
            r"\\wsl.localhost\Ubuntu\home\alice\code\beacon"
        );
    }

    #[cfg(unix)]
    #[test]
    fn discovery_script_lists_projects_without_beads_too() {
        let home = tempfile::tempdir().unwrap();
        let code = home.path().join("code");
        for folder in [
            "a/.beads",
            "b/openspec",
            "c/.git",
            "d/.gitnexus",
            "e",
            "f/src",
        ] {
            std::fs::create_dir_all(code.join(folder)).unwrap();
        }
        std::fs::write(code.join("e/city.toml"), "name = 'hq'\n").unwrap();
        let output = std::process::Command::new("sh")
            .args(["-c", WSL_DISCOVER_PROJECTS_SCRIPT])
            .env("HOME", home.path())
            .output()
            .unwrap();
        let found =
            parse_wsl_discovered_projects("Ubuntu", &String::from_utf8_lossy(&output.stdout));
        let names: Vec<_> = found.iter().map(|project| project.name.as_str()).collect();
        assert_eq!(names, ["a", "b", "c", "d", "e"]);
    }

    #[test]
    fn atomic_write_script_rejects_traversal_and_preserves_content() {
        assert!(wsl_atomic_write_script("/home/alice/proj", "../escape.md", "hi").is_err());
        assert!(wsl_atomic_write_script("/home/alice/proj", "/abs/path.md", "hi").is_err());
        assert!(wsl_atomic_write_script("/home/alice/proj", "a\\b.md", "hi").is_err());
        assert!(wsl_atomic_write_script("/home/alice/proj", "tasks.md", "a\0b").is_err());

        #[cfg(unix)]
        {
            let tmp = tempfile::tempdir().unwrap();
            std::fs::create_dir_all(tmp.path().join("openspec/changes/demo")).unwrap();
            let content = "- [x] 1.1 it's $HOME $(false)\n- [ ] 1.2 äöü\n";
            let script = wsl_atomic_write_script(
                tmp.path().to_str().unwrap(),
                "openspec/changes/demo/tasks.md",
                content,
            )
            .unwrap();
            let out = std::process::Command::new("/bin/sh")
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .and_then(|mut child| {
                    use std::io::Write;
                    child
                        .stdin
                        .take()
                        .unwrap()
                        .write_all(script.as_bytes())
                        .unwrap();
                    child.wait_with_output()
                })
                .unwrap();
            assert!(out.status.success());
            let written =
                std::fs::read_to_string(tmp.path().join("openspec/changes/demo/tasks.md")).unwrap();
            assert_eq!(written, content);
            assert!(!tmp
                .path()
                .join("openspec/changes/demo/tasks.md.tmp")
                .exists());

            // Leading dash in relative path must not be parsed as a flag by `mv`.
            let dash_script =
                wsl_atomic_write_script(tmp.path().to_str().unwrap(), "-dash.md", "ok\n").unwrap();
            let dash_out = std::process::Command::new("/bin/sh")
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .and_then(|mut child| {
                    use std::io::Write;
                    child
                        .stdin
                        .take()
                        .unwrap()
                        .write_all(dash_script.as_bytes())
                        .unwrap();
                    child.wait_with_output()
                })
                .unwrap();
            assert!(
                dash_out.status.success(),
                "stderr={}",
                String::from_utf8_lossy(&dash_out.stderr)
            );
            assert_eq!(
                std::fs::read_to_string(tmp.path().join("-dash.md")).unwrap(),
                "ok\n"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn tethered_serve_script_exits_fast_when_bd_fails_even_while_stdin_is_open() {
        let tmp = tempfile::tempdir().unwrap();
        let bin = tmp.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        let fake_bd = bin.join("bd");
        crate::test_programs::write_program(&fake_bd, "#!/bin/sh\necho 'bd boom' >&2\nexit 17\n");
        let script =
            wsl_tethered_serve_script(tmp.path().to_str().unwrap(), Some(bin.to_str().unwrap()))
                .unwrap();
        let mut child = std::process::Command::new("/bin/sh")
            .args(["-c", &script])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        // Keep stdin open to simulate start_server_locked waiting for `bd serve: listening on ...`
        let _keep_stdin_open = child.stdin.take().unwrap();
        let start = std::time::Instant::now();
        let status = loop {
            if let Some(status) = child.try_wait().unwrap() {
                break Some(status);
            }
            if start.elapsed() > Duration::from_secs(30) {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        assert!(
            status.is_some(),
            "tethered serve script hung waiting for stdin EOF after bd exited immediately"
        );
        assert_eq!(status.unwrap().code(), Some(17));
    }

    #[cfg(unix)]
    #[test]
    fn tethered_serve_script_stops_child_cleanly_on_stdin_eof() {
        let tmp = tempfile::tempdir().unwrap();
        let bin = tmp.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        let fake_bd = bin.join("bd");
        let pid_file = tmp.path().join("bd.pid");
        crate::test_programs::write_program(&fake_bd, format!(
                "#!/bin/sh\necho $$ > '{}'\necho 'bd serve: listening on http://127.0.0.1:41234'\nexec sleep 60\n",
                pid_file.display()
            ));
        let script =
            wsl_tethered_serve_script(tmp.path().to_str().unwrap(), Some(bin.to_str().unwrap()))
                .unwrap();
        let mut child = std::process::Command::new("/bin/sh")
            .args(["-c", &script])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let tether = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let mut line = String::new();
        {
            use std::io::BufRead;
            std::io::BufReader::new(stdout)
                .read_line(&mut line)
                .unwrap();
        }
        assert!(line.contains("bd serve: listening on"), "line={line:?}");
        let bd_pid: i32 = std::fs::read_to_string(&pid_file)
            .unwrap()
            .trim()
            .parse()
            .unwrap();

        // Drop tether (stdin EOF): wrapper must terminate bd_pid and exit cleanly.
        drop(tether);
        let start = std::time::Instant::now();
        let exited = loop {
            if child.try_wait().unwrap().is_some() {
                break true;
            }
            if start.elapsed() > Duration::from_secs(30) {
                let _ = child.kill();
                let _ = child.wait();
                break false;
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        assert!(
            exited,
            "tethered serve wrapper did not exit after stdin EOF"
        );
        // Verify bd process is actually gone (no orphan!).
        let alive = unsafe { libc::kill(bd_pid, 0) } == 0;
        assert!(
            !alive,
            "bd process {bd_pid} was left orphaned after tether closed"
        );
    }

    #[cfg(unix)]
    #[test]
    fn capture_stdout_script_preserves_large_output_and_exit_code() {
        let tmp = tempfile::tempdir().unwrap();
        let script = wsl_capture_stdout_script(
            tmp.path().to_str().unwrap(),
            &[("TEST_ENV", "ok")],
            &[
                "/bin/sh",
                "-c",
                "head -c 200000 /dev/zero; echo err >&2; exit 7",
            ],
            None,
        )
        .unwrap();
        let out = std::process::Command::new("/bin/sh")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .and_then(|mut child| {
                use std::io::Write;
                child
                    .stdin
                    .take()
                    .unwrap()
                    .write_all(script.as_bytes())
                    .unwrap();
                child.wait_with_output()
            })
            .unwrap();
        assert_eq!(out.status.code(), Some(7));
        assert_eq!(out.stdout.len(), 200_000);
        assert_eq!(String::from_utf8_lossy(&out.stderr), "err\n");
    }

    #[cfg(unix)]
    #[test]
    fn watch_script_exits_promptly_on_stdin_eof() {
        let tmp = tempfile::tempdir().unwrap();
        let script = wsl_watch_script(tmp.path().to_str().unwrap()).unwrap();
        let mut child = std::process::Command::new("/bin/sh")
            .args(["-c", &script])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let tether = child.stdin.take().unwrap();
        std::thread::sleep(Duration::from_millis(100));
        drop(tether);
        let start = std::time::Instant::now();
        let exited = loop {
            if child.try_wait().unwrap().is_some() {
                break true;
            }
            if start.elapsed() > Duration::from_secs(30) {
                let _ = child.kill();
                let _ = child.wait();
                break false;
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        assert!(exited, "watch script did not exit promptly after stdin EOF");
    }
}
