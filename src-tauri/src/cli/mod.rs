//! Runs any command of the [`catalogue`], after the user has seen it.
//!
//! The window asks for a preview and gets a token for exactly these arguments. Only a request
//! with that token runs, once.
pub mod catalogue;
pub mod packs;
mod terminal;

use crate::actions::{shown, Questions};
use crate::gascity::model::CityState;
use crate::gascity::GasCity;
use crate::tools::exec::{run_chosen, ChosenCommand, ExecEnd};
use crate::tools::probe::{local_os, TargetEnvironment, ThisComputer};
use catalogue::{Checked, CliCommand, CliMode, CliProgram, CliRequest, CliRisk, CliScope};
use serde::Serialize;
use specta::Type;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;
use tokio::sync::watch;

#[derive(Debug, Clone, Serialize, Type)]
pub struct CliPreview {
    /// The complete command, to read and to copy.
    pub command: String,
    pub folder: String,
    /// The computer or distribution, or nothing for this computer.
    pub host: Option<String>,
    pub risk: CliRisk,
    pub mode: CliMode,
    /// Whether the user has to agree before it runs.
    pub asks: bool,
    /// What else has to be known, each a sentence or two.
    pub notes: Vec<String>,
    pub token: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CliEnd {
    Finished,
    Stopped,
    TimedOut,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct CliOutcome {
    pub end: CliEnd,
    pub exit_code: Option<i32>,
    /// Without colours and without values that look like secrets.
    pub output: String,
    /// Only the end of the output is kept.
    pub truncated: bool,
}

/// Help and version of the program that is installed where the command would run.
#[derive(Debug, Clone, Serialize, Type)]
pub struct CliHelp {
    pub version: Option<String>,
    pub help: String,
}

/// Previews that wait for an answer, and the commands that run.
#[derive(Default)]
pub struct Cli {
    questions: Mutex<Questions>,
    running: Mutex<HashMap<String, watch::Sender<bool>>>,
}

/// Forgets a command when it has ended in any way.
struct Running<'a> {
    cli: &'a Cli,
    token: String,
    stop: watch::Receiver<bool>,
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        locked(&self.cli.running).remove(&self.token);
    }
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

/// What the commands of this module need from the app.
pub struct Programs<'a> {
    pub gas: &'a GasCity,
    pub here: ThisComputer,
    pub openspec: Option<PathBuf>,
    pub bd: Option<PathBuf>,
    pub gitnexus: Option<PathBuf>,
    pub ruflo: Option<PathBuf>,
    pub cass: Option<PathBuf>,
    /// Whether the project or city of the request may be changed, or why not.
    pub may_write: Result<(), String>,
}

/// A checked command and where it runs.
struct Prepared {
    checked: Checked,
    target: TargetEnvironment,
    folder: String,
    /// The resolved program on this computer, or its name elsewhere.
    program: String,
    notes: Vec<String>,
    asks: bool,
    /// It can change the project or city it runs in.
    writes: bool,
}

fn resolve_override_or_path(override_path: &str, fallbacks: &[&str]) -> Option<PathBuf> {
    let trimmed = override_path.trim();
    if !trimmed.is_empty() {
        let candidate = PathBuf::from(trimmed);
        if crate::agent_env::find::is_program(&candidate) {
            return Some(candidate);
        }
        return None;
    }
    fallbacks.iter().find_map(|name| find_program(name))
}

impl<'a> Programs<'a> {
    pub fn from_binary_paths(gas: &'a GasCity, paths: crate::settings::BinaryPaths) -> Self {
        let openspec = crate::commands::spec_review::workflow::find_openspec(&paths.openspec);
        let bd = crate::bd::runner::find_bd(&paths.bd);
        let gitnexus = resolve_override_or_path(&paths.gitnexus, &["gitnexus"]);
        let ruflo = resolve_override_or_path(&paths.ruflo, &["ruflo", "claude-flow"]);
        let cass = resolve_override_or_path(&paths.cass, &["cass"]);
        Self {
            gas,
            openspec,
            bd,
            gitnexus,
            ruflo,
            cass,
            may_write: Ok(()),
            here: ThisComputer::new(paths),
        }
    }

    async fn program(
        &self,
        program: CliProgram,
        target: &TargetEnvironment,
    ) -> Result<String, String> {
        if !matches!(target, TargetEnvironment::Local) {
            return Ok(program.name().into());
        }
        match program {
            CliProgram::Gc => self.gas.program().await,
            CliProgram::Openspec => self
                .openspec
                .as_ref()
                .map(|path| path.to_string_lossy().into_owned()),
            CliProgram::Bd => self
                .bd
                .as_ref()
                .map(|path| path.to_string_lossy().into_owned()),
            CliProgram::Gitnexus => self
                .gitnexus
                .as_ref()
                .map(|path| path.to_string_lossy().into_owned()),
            CliProgram::Ruflo => self
                .ruflo
                .as_ref()
                .map(|path| path.to_string_lossy().into_owned()),
            CliProgram::Cass => self
                .cass
                .as_ref()
                .map(|path| path.to_string_lossy().into_owned()),
        }
        .ok_or_else(|| {
            format!(
                "{} was not found. Install it in Settings, under Tools & Updates.",
                program.name()
            )
        })
    }

    async fn command(&self, request: &CliRequest) -> Result<CliCommand, String> {
        if let Some(command) = request.known() {
            return Ok(command.clone());
        }
        let found = match (request.program, &request.context, &request.city_path) {
            (CliProgram::Gc, None, Some(city)) => packs::find(self, city, &request.command).await?,
            _ => None,
        };
        found.ok_or_else(|| request.unknown())
    }

    async fn prepare(&self, request: &CliRequest) -> Result<Prepared, String> {
        let is_machine = request
            .known()
            .is_some_and(|command| command.scope == CliScope::Machine);
        let (city, project) = (
            request.city_path.as_deref(),
            request.project_path.as_deref(),
        );
        let address = match &request.context {
            // Saved remote cities belong to the settings of gc on this computer.
            Some(_) => None,
            // The city only says which computer is meant. Its folder can be gone.
            None if is_machine => project.or(city),
            None => city.or(project),
        };
        let target = TargetEnvironment::resolve(address)?;
        let mut state = None;
        let mut place = None;
        if let (CliProgram::Gc, None, Some(path), false) =
            (request.program, &request.context, city, is_machine)
        {
            let (folder, found) = self.gas.command_place(path).await?;
            place = Some(folder);
            state = Some(found);
        }
        let command = self.command(request).await?;
        let mut checked = request.check(&command, place.as_deref())?;
        // With arguments, a script of a pack can do something else.
        if request.known().is_none() && request.args.iter().any(|values| !values.is_empty()) {
            checked.risk = CliRisk::Destructive;
        }
        let is_quiet = checked.risk == CliRisk::Read && command.files_only;
        let mut notes: Vec<String> = match state {
            None | Some(CityState::Running | CityState::Starting) => None,
            _ if is_quiet => None,
            Some(CityState::Remote) => Some("BeadSpec+ cannot tell whether this city runs. If it does not, the command can start its databases, which then keep running."),
            Some(_) => Some("This city does not run. The command can start its databases, which then keep running."),
        }
        .map(str::to_owned)
        .into_iter()
        .collect();
        let writes = checked.risk != CliRisk::Read
            && !is_machine
            // Saved remote cities have no permission in BeadSpec+.
            && !(request.program == CliProgram::Gc && request.context.is_some());
        let asks = checked.risk != CliRisk::Read || !notes.is_empty();
        let mut folder = place.unwrap_or_else(|| folder_of(&target, address));
        if matches!(target, TargetEnvironment::Local) && !Path::new(&folder).is_dir() {
            if !is_machine {
                return Err(format!("{folder} is not a folder on this computer"));
            }
            folder = folder_of(&target, None);
        }
        notes.extend(command.note.clone());
        for name in &command.secret_flags {
            notes.push(format!("--{name} takes a secret, so it is not offered here. Other programs on the computer can read the arguments of a command. Enter it in a terminal."));
        }
        let program = self.program(request.program, &target).await?;
        Ok(Prepared {
            checked,
            target,
            folder,
            program,
            notes,
            asks,
            writes,
        })
    }
}

fn folder_of(target: &TargetEnvironment, address: Option<&str>) -> String {
    match (target, address) {
        (TargetEnvironment::Ssh(ssh), _) => ssh.path.clone(),
        (TargetEnvironment::Wsl(wsl), _) => wsl.linux_path.clone(),
        (TargetEnvironment::Local, Some(path)) => path.to_owned(),
        (TargetEnvironment::Local, None) => crate::paths::home_dir()
            .unwrap_or_else(std::env::temp_dir)
            .to_string_lossy()
            .into_owned(),
    }
}

impl Prepared {
    fn line(&self, program: CliProgram) -> String {
        std::iter::once(program.name().to_owned())
            .chain(self.checked.args.iter().map(|arg| self.quoted(arg)))
            .collect::<Vec<_>>()
            .join(" ")
    }

    /// Ready to paste into a shell on the computer where it belongs.
    fn quoted(&self, arg: &str) -> String {
        let is_plain = !arg.is_empty()
            && arg
                .chars()
                .all(|c| c.is_alphanumeric() || "-_./:=,@+".contains(c));
        let is_windows = cfg!(windows) && matches!(self.target, TargetEnvironment::Local);
        match (is_plain, is_windows) {
            (true, _) => arg.to_owned(),
            (_, true) => shown(arg),
            (_, false) => crate::wsl::quote_posix(arg),
        }
    }

    fn host(&self) -> Option<String> {
        match &self.target {
            TargetEnvironment::Local => None,
            TargetEnvironment::Ssh(ssh) => Some(ssh.destination.clone()),
            TargetEnvironment::Wsl(wsl) => Some(format!("WSL: {}", wsl.distro)),
        }
    }

    /// Everything that the user has agreed to.
    fn about(&self) -> String {
        format!(
            "{:?}\n{}\n{}\n{:?}",
            self.host(),
            self.folder,
            self.program,
            self.checked.args
        )
    }
}

/// `gc metrics` is about the usage reports themselves, so it sees the real setting.
fn keep_user_env(request: &CliRequest) -> &'static [&'static str] {
    if request.program == CliProgram::Gc
        && request.command.first().map(String::as_str) == Some("metrics")
    {
        &crate::tool_privacy::GC_METRICS_VARS
    } else {
        &[]
    }
}

fn environment<'a>(request: &CliRequest, folder: &'a str) -> Vec<(&'static str, &'a str)> {
    let mut env = vec![("NO_COLOR", "1"), ("TERM", "dumb")];
    // The command of a pack does not name the city, and `gc` prefers this to the folder.
    if request.program == CliProgram::Gc && request.known().is_none() {
        env.push(("GC_CITY", folder));
    }
    env
}

/// Opens the program of a provider in the terminal of the user, where it asks for the account.
/// Only commands of `gascity::providers::sign_in` can be opened this way.
pub async fn open_sign_in(address: &str, folder: &str, provider: &str) -> Result<(), String> {
    let command = crate::gascity::providers::sign_in(provider)
        .ok_or("BeadSpec+ does not know how this provider signs in.")?;
    let target = TargetEnvironment::resolve(Some(address))?;
    let args: Vec<String> = command[1..].iter().map(|arg| (*arg).to_owned()).collect();
    let wanted = terminal::Wanted {
        target: &target,
        folder,
        line: &command.join(" "),
        program: command[0],
        args: &args,
    };
    open_window(&wanted).await
}

async fn open_window(wanted: &terminal::Wanted<'_>) -> Result<(), String> {
    let opening = terminal::opening(local_os(), wanted, &find_program)?;
    let folder = match wanted.target {
        TargetEnvironment::Local => PathBuf::from(wanted.folder),
        _ => std::env::temp_dir(),
    };
    terminal::open(opening, &folder).await
}

impl Cli {
    pub async fn preview(
        &self,
        programs: &Programs<'_>,
        request: &CliRequest,
    ) -> Result<CliPreview, String> {
        let prepared = programs.prepare(request).await?;
        Ok(CliPreview {
            command: prepared.line(request.program),
            host: prepared.host(),
            risk: prepared.checked.risk,
            mode: prepared.checked.mode,
            asks: prepared.asks,
            token: locked(&self.questions).ask(prepared.about()),
            folder: prepared.folder,
            notes: prepared.notes,
        })
    }

    async fn agreed(
        &self,
        programs: &Programs<'_>,
        request: &CliRequest,
        token: &str,
    ) -> Result<Prepared, String> {
        let prepared = programs.prepare(request).await?;
        if prepared.writes {
            programs.may_write.clone()?;
        }
        if locked(&self.questions).is_answer(Some(token), &prepared.about()) {
            Ok(prepared)
        } else {
            Err("The command has changed or was left open for too long. Look at it again.".into())
        }
    }

    pub async fn run(
        &self,
        programs: &Programs<'_>,
        request: &CliRequest,
        token: &str,
    ) -> Result<CliOutcome, String> {
        let prepared = self.agreed(programs, request, token).await?;
        match prepared.checked.mode {
            CliMode::Run => {}
            CliMode::Terminal => return Err("This command needs a terminal".into()),
            CliMode::Agent => return Err("Only agents use this command".into()),
        }
        let (sender, stop) = watch::channel(false);
        locked(&self.running).insert(token.to_owned(), sender);
        let running = Running {
            cli: self,
            token: token.to_owned(),
            stop,
        };
        let chosen = ChosenCommand {
            program: prepared.program,
            args: prepared.checked.args,
            folder: &prepared.folder,
            env: &environment(request, &prepared.folder),
            keep_user_env: keep_user_env(request),
        };
        let done = run_chosen(&prepared.target, &programs.here, chosen, &running.stop).await;
        // The next look has to see a city that was started, stopped or added.
        if request.program == CliProgram::Gc && prepared.checked.risk != CliRisk::Read {
            programs.gas.look_again().await;
        }
        let done = done?;
        let (end, exit_code) = match done.end {
            ExecEnd::Exited(code) => (CliEnd::Finished, code),
            ExecEnd::Cancelled => (CliEnd::Stopped, None),
            ExecEnd::TimedOut => (CliEnd::TimedOut, None),
        };
        Ok(CliOutcome {
            end,
            exit_code,
            output: done.output,
            truncated: done.truncated,
        })
    }

    pub async fn open_terminal(
        &self,
        programs: &Programs<'_>,
        request: &CliRequest,
        token: &str,
    ) -> Result<(), String> {
        let prepared = self.agreed(programs, request, token).await?;
        if prepared.checked.mode == CliMode::Agent {
            return Err("Only agents use this command".into());
        }
        let line = prepared.line(request.program);
        let wanted = terminal::Wanted {
            target: &prepared.target,
            folder: &prepared.folder,
            line: &line,
            program: &prepared.program,
            args: &prepared.checked.args,
        };
        open_window(&wanted).await
    }

    /// Asks a running command to stop. Returns false when it has already ended.
    pub fn stop(&self, token: &str) -> bool {
        locked(&self.running)
            .get(token)
            .is_some_and(|sender| sender.send(true).is_ok())
    }

    /// For closing the app: no command may outlive it.
    pub async fn stop_all(&self) {
        for sender in locked(&self.running).values() {
            let _ = sender.send(true);
        }
        let deadline = tokio::time::Instant::now() + Duration::from_secs(8);
        while !locked(&self.running).is_empty() && tokio::time::Instant::now() < deadline {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

fn find_program(name: &str) -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH")?)
        .map(|dir| dir.join(name))
        .find(|path| crate::agent_env::find::is_program(path))
}

/// The help of the installed program, or what a pack says about its command. A version other than that of the list can differ.
pub async fn help(
    programs: &Programs<'_>,
    program: CliProgram,
    command: &[String],
    address: Option<&str>,
) -> Result<CliHelp, String> {
    let known = &catalogue::catalogue(program).commands;
    let is_known = command.is_empty() || known.iter().any(|known| known.path == command);
    let of_pack = match (program, address) {
        (CliProgram::Gc, Some(city)) if !is_known => packs::find(programs, city, command).await?,
        _ => None,
    };
    if !is_known && of_pack.is_none() {
        return Err("BeadSpec+ does not know this command".into());
    }
    let target = TargetEnvironment::resolve(address)?;
    let folder = folder_of(&target, address);
    let path = programs.program(program, &target).await?;
    let (_sender, never) = watch::channel(false);
    let ask = |args: Vec<String>| {
        let chosen = ChosenCommand {
            program: path.clone(),
            args,
            folder: &folder,
            env: &[("NO_COLOR", "1")],
            keep_user_env: &[],
        };
        run_chosen(&target, &programs.here, chosen, &never)
    };
    let version = match program {
        CliProgram::Gc | CliProgram::Bd => "version",
        CliProgram::Openspec | CliProgram::Gitnexus | CliProgram::Ruflo | CliProgram::Cass => {
            "--version"
        }
    };
    let version = ask(vec![version.into()]).await?;
    let help = if command.is_empty() {
        String::new()
    } else if let Some(command) = of_pack {
        command.description
    } else {
        // `gc bd --help` is passed on to bd.
        let mut args = command.to_vec();
        match program {
            CliProgram::Gc => args.insert(0, "help".into()),
            CliProgram::Openspec
            | CliProgram::Bd
            | CliProgram::Gitnexus
            | CliProgram::Ruflo
            | CliProgram::Cass => args.push("--help".into()),
        }
        ask(args).await?.output
    };
    Ok(CliHelp {
        version: crate::tools::version::parse_version(&version.output).map(|v| v.to_string()),
        help,
    })
}

#[cfg(all(test, unix))]
mod tests;
