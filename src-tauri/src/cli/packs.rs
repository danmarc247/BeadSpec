//! Commands that the packs of a city add to `gc`, such as `gc dolt sync`.
//!
//! No list can hold them: they depend on the city. They are read from the help of `gc` there,
//! which loads the settings of the city and starts nothing. Each runs a script of its pack.
use super::catalogue::{
    catalogue, CliArgument, CliCommand, CliMode, CliProgram, CliRisk, CliScope,
};
use super::Programs;
use crate::tools::exec::{run_chosen, ChosenCommand, ExecEnd};
use crate::tools::probe::TargetEnvironment;
use tokio::sync::watch;

/// More levels or commands than any real pack has. They end a list that never would.
const MAX_LEVELS: usize = 5;
const MAX_COMMANDS: usize = 300;

/// Commands of the pack that Gas City delivers, which only read. Another pack can have the same
/// name, so the description has to be the same too.
const ONLY_READ: [(&str, &str); 5] = [
    ("health", "Check Dolt data-plane health"),
    (
        "health-check",
        "Fail when a Dolt health JSON report contains critical failures",
    ),
    ("list", "List Dolt databases"),
    ("logs", "Tail the Dolt server log file"),
    ("status", "Check if the Dolt server is running"),
];
const SHELL: (&str, &str) = ("sql", "Open an interactive Dolt SQL shell");

/// Names and descriptions below `Available Commands:`, without the ones that cobra adds.
fn rows(help: &str) -> Vec<(String, String)> {
    help.lines()
        .skip_while(|line| line.trim_end() != "Available Commands:")
        .skip(1)
        .take_while(|line| line.starts_with("  "))
        .filter_map(|line| {
            let line = line.trim();
            let (name, about) = line.split_once(' ').unwrap_or((line, ""));
            (name != "help").then(|| (name.to_owned(), about.trim().to_owned()))
        })
        .collect()
}

fn is_group(help: &str) -> bool {
    help.lines()
        .any(|line| line.trim_end() == "Available Commands:")
}

/// The names under which the packs of the city have their commands.
fn bindings(help: &str) -> Vec<String> {
    let own = &catalogue(CliProgram::Gc).commands;
    rows(help)
        .into_iter()
        .filter(|(name, about)| {
            about.starts_with("Commands from the ")
                && about.ends_with(" import")
                && !own.iter().any(|command| command.path[0] == *name)
        })
        .map(|(name, _)| name)
        .collect()
}

fn command(path: Vec<String>, about: &str, help: &str) -> CliCommand {
    let words = path.join(" ");
    let pack = path[0].clone();
    let is = |(name, known): &(&str, &str)| words == format!("dolt {name}") && about == *known;
    let (risk, mode, why) = if ONLY_READ.iter().any(is) {
        (CliRisk::Read, CliMode::Run, "")
    } else if is(&SHELL) {
        (
            CliRisk::Destructive,
            CliMode::Terminal,
            "It is a shell in which you enter commands.",
        )
    } else {
        (CliRisk::Destructive, CliMode::Run, "")
    };
    let description = help
        .split("\nUsage:")
        .next()
        .map(str::trim)
        .filter(|text| !text.is_empty() && !text.starts_with("Usage:"))
        .unwrap_or(about);
    CliCommand {
        group: format!("Pack “{pack}”"),
        title: if about.is_empty() { &words } else { about }.to_owned(),
        description: description.to_owned(),
        usage: format!("gc {words} [arguments]"),
        examples: vec![],
        risk,
        mode,
        why: why.into(),
        scope: CliScope::Project,
        json: false,
        passthrough: true,
        files_only: false,
        view: None,
        note: (risk != CliRisk::Read).then(|| {
            format!("This runs a script of the pack “{pack}”. BeadSpec+ has no information about what the script changes.")
        }),
        args: vec![CliArgument {
            name: "arguments".into(),
            required: false,
            many: true,
        }],
        flags: vec![],
        needs: vec![],
        secret_flags: vec![],
        path,
    }
}

/// Asks the `gc` of one city for help.
struct Asker<'a> {
    programs: &'a Programs<'a>,
    target: TargetEnvironment,
    program: String,
    city: String,
}

impl<'a> Asker<'a> {
    async fn new(programs: &'a Programs<'a>, address: &str) -> Result<Self, String> {
        let (city, _) = programs.gas.command_place(address).await?;
        let target = TargetEnvironment::resolve(Some(address))?;
        let program = programs.program(CliProgram::Gc, &target).await?;
        Ok(Self {
            programs,
            target,
            program,
            city,
        })
    }

    async fn help(&self, path: &[String]) -> Result<String, String> {
        let (_sender, never) = watch::channel(false);
        let mut args = vec![format!("--city={}", self.city)];
        args.extend(path.iter().cloned());
        args.push("--help".into());
        let chosen = ChosenCommand {
            program: self.program.clone(),
            args,
            folder: &self.city,
            env: &[
                ("NO_COLOR", "1"),
                ("DO_NOT_TRACK", "1"),
                ("GC_DISABLE_USAGE_METRICS", "1"),
            ],
        };
        let done = run_chosen(&self.target, &self.programs.here, chosen, &never).await?;
        match done.end {
            ExecEnd::Exited(Some(0)) => Ok(done.output),
            _ => Err(format!(
                "The commands of the packs could not be read: {}",
                done.output.trim()
            )),
        }
    }
}

/// All commands of the packs of one city.
pub async fn list(programs: &Programs<'_>, city: &str) -> Result<Vec<CliCommand>, String> {
    let gc = Asker::new(programs, city).await?;
    let mut found = Vec::new();
    let mut level: Vec<(Vec<String>, String)> = bindings(&gc.help(&[]).await?)
        .into_iter()
        .map(|name| (vec![name], String::new()))
        .collect();
    for _ in 0..MAX_LEVELS {
        let mut below = Vec::new();
        for (path, about) in level {
            // Only a command has a description, so its help is read when it is needed.
            if !about.is_empty() {
                found.push(command(path, &about, ""));
                continue;
            }
            let help = gc.help(&path).await?;
            if is_group(&help) {
                let named = |(name, about)| ([path.as_slice(), &[name]].concat(), about);
                below.extend(rows(&help).into_iter().map(named));
            } else if path.len() > 1 {
                found.push(command(path, &about, &help));
            }
        }
        if found.len() + below.len() > MAX_COMMANDS {
            return Err("The packs of this city have too many commands to list".into());
        }
        level = below;
    }
    found.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(found)
}

/// One command, when a pack of the city really has it.
pub async fn find(
    programs: &Programs<'_>,
    city: &str,
    path: &[String],
) -> Result<Option<CliCommand>, String> {
    let is_word = |word: &String| !word.is_empty() && !word.starts_with('-') && word.len() < 100;
    if !(2..=MAX_LEVELS).contains(&path.len()) || !path.iter().all(is_word) {
        return Ok(None);
    }
    let gc = Asker::new(programs, city).await?;
    if !bindings(&gc.help(&[]).await?).contains(&path[0]) {
        return Ok(None);
    }
    let mut about = String::new();
    for (at, word) in path.iter().enumerate().skip(1) {
        let above = rows(&gc.help(&path[..at]).await?);
        match above.into_iter().find(|(name, _)| name == word) {
            Some((_, text)) => about = text,
            None => return Ok(None),
        }
    }
    let help = gc.help(path).await?;
    Ok((!is_group(&help)).then(|| command(path.to_vec(), &about, &help)))
}
