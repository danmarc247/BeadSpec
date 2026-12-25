//! Every command of `gc` and `openspec`, and how a request becomes arguments.
//!
//! The lists are written by `scripts/cli-catalogue`. The window sends names and values; only what
//! is in the list can run, and a value can never become a flag.
use serde::{Deserialize, Serialize};
use specta::Type;
use std::sync::OnceLock;

/// Less than Windows allows for a whole command line.
const MAX_INPUT: usize = 24_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CliProgram {
    Gc,
    Openspec,
    Bd,
    Gitnexus,
    Ruflo,
    Cass,
}

impl CliProgram {
    pub const ALL: [Self; 6] = [
        Self::Gc,
        Self::Openspec,
        Self::Bd,
        Self::Gitnexus,
        Self::Ruflo,
        Self::Cass,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Gc => "gc",
            Self::Openspec => "openspec",
            Self::Bd => "bd",
            Self::Gitnexus => "gitnexus",
            Self::Ruflo => "ruflo",
            Self::Cass => "cass",
        }
    }
}

/// In the order of how careful one has to be.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CliRisk {
    Read,
    Change,
    /// Agents may work, which can cost money.
    Cost,
    /// Something leaves this computer.
    Publish,
    /// Deletes or stops something for good.
    Destructive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CliMode {
    Run,
    /// Asks questions, opens an editor or never ends.
    Terminal,
    /// Only makes sense inside an agent session or a hook.
    Agent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CliScope {
    Project,
    Machine,
    /// A script of a pack. It runs in the folder of the city, and gets every flag that `gc` gets.
    Pack,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CliFlagKind {
    Switch,
    Text,
    Number,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CliArgument {
    pub name: String,
    pub required: bool,
    pub many: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CliFlag {
    pub name: String,
    pub short: Option<String>,
    pub kind: CliFlagKind,
    pub many: bool,
    pub value_name: Option<String>,
    pub default: Option<String>,
    pub help: String,
    /// The risk of the command with this flag, when it is another one.
    pub risk: Option<CliRisk>,
    /// How the command runs with this flag, when it is another way.
    pub mode: Option<CliMode>,
    pub choices: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CliCommand {
    pub path: Vec<String>,
    pub group: String,
    pub title: String,
    pub description: String,
    pub usage: String,
    pub examples: Vec<String>,
    pub risk: CliRisk,
    pub mode: CliMode,
    /// Why it cannot simply run.
    pub why: String,
    pub scope: CliScope,
    pub json: bool,
    /// The arguments belong to another program and may start with a hyphen.
    pub passthrough: bool,
    /// Only reads files, so a city that is off stays off.
    pub files_only: bool,
    /// The part of the app that offers the same with more help.
    pub view: Option<String>,
    /// What one has to know before it runs.
    pub note: Option<String>,
    pub args: Vec<CliArgument>,
    /// Of each group, at least one has to be there. Flags start with two hyphens. In a terminal
    /// the program can ask for it.
    pub needs: Vec<Vec<String>>,
    pub flags: Vec<CliFlag>,
    /// Flags that take a secret. They are not offered: other programs can read arguments.
    pub secret_flags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CliCatalogue {
    pub program: CliProgram,
    /// The version whose help the list was made from.
    pub version: String,
    pub commands: Vec<CliCommand>,
}

pub fn catalogue(program: CliProgram) -> &'static CliCatalogue {
    static GC: OnceLock<CliCatalogue> = OnceLock::new();
    static OPENSPEC: OnceLock<CliCatalogue> = OnceLock::new();
    static BD: OnceLock<CliCatalogue> = OnceLock::new();
    static GITNEXUS: OnceLock<CliCatalogue> = OnceLock::new();
    static RUFLO: OnceLock<CliCatalogue> = OnceLock::new();
    static CASS: OnceLock<CliCatalogue> = OnceLock::new();
    let (cell, text) = match program {
        CliProgram::Gc => (&GC, include_str!("gc.json")),
        CliProgram::Openspec => (&OPENSPEC, include_str!("openspec.json")),
        CliProgram::Bd => (&BD, include_str!("bd.json")),
        CliProgram::Gitnexus => (&GITNEXUS, include_str!("gitnexus.json")),
        CliProgram::Ruflo => (&RUFLO, include_str!("ruflo.json")),
        CliProgram::Cass => (&CASS, include_str!("cass.json")),
    };
    cell.get_or_init(|| serde_json::from_str(text).expect("the generated list is valid"))
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct CliFlagValue {
    pub name: String,
    /// Empty for a switch that is on.
    pub values: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct CliRequest {
    pub program: CliProgram,
    pub command: Vec<String>,
    /// The values of each argument, in the order of the catalogue.
    pub args: Vec<Vec<String>>,
    pub flags: Vec<CliFlagValue>,
    /// The project it runs in. A command of the whole computer needs none.
    pub project_path: Option<String>,
    pub city_path: Option<String>,
    /// A saved remote city of `gc`, instead of a city folder.
    pub context: Option<String>,
    pub rig: Option<String>,
    /// Opens a terminal, also for a command that does not need one.
    #[serde(default)]
    pub terminal: bool,
}

pub struct Checked {
    pub args: Vec<String>,
    pub risk: CliRisk,
    pub mode: CliMode,
}

fn is_name(value: &str) -> bool {
    !value.is_empty()
        && !value.starts_with('-')
        && value.len() <= 256
        && !value.chars().any(char::is_control)
}

fn check_value(flag: &CliFlag, value: &str) -> Result<(), String> {
    let name = &flag.name;
    match flag.kind {
        CliFlagKind::Switch if !matches!(value, "true" | "false") => {
            Err(format!("--{name} is either on or off"))
        }
        CliFlagKind::Number if value.parse::<f64>().map_or(true, |n| !n.is_finite()) => {
            Err(format!("--{name} needs a number"))
        }
        _ if !flag.choices.is_empty() && !flag.choices.iter().any(|known| known == value) => {
            Err(format!("--{name} can be {}", flag.choices.join(", ")))
        }
        _ => Ok(()),
    }
}

impl CliRequest {
    /// Adds `--store`, unless the command has no such option or already names a store.
    #[must_use]
    pub fn in_store(mut self, store: String) -> Self {
        let has_option =
            |command: &CliCommand| command.flags.iter().any(|flag| flag.name == "store");
        let is_named = self
            .flags
            .iter()
            .any(|flag| flag.name == "store" && flag.values.iter().any(|value| !value.is_empty()));
        if self.known().is_some_and(has_option) && !is_named {
            self.flags.retain(|flag| flag.name != "store");
            self.flags.push(CliFlagValue {
                name: "store".into(),
                values: vec![store],
            });
        }
        self
    }

    /// The command of the list. Commands of packs are not in it.
    pub fn known(&self) -> Option<&'static CliCommand> {
        catalogue(self.program)
            .commands
            .iter()
            .find(|command| command.path == self.command)
    }

    pub fn unknown(&self) -> String {
        format!(
            "BeadSpec+ does not know the command {} {}",
            self.program.name(),
            self.command.join(" ")
        )
    }

    /// Turns the values into arguments. `city` is the folder of the city on the computer where
    /// the command runs.
    pub fn check(&self, command: &CliCommand, city: Option<&str>) -> Result<Checked, String> {
        let mut args = self.place(command, city)?;
        args.extend(command.path.iter().cloned());
        // A flag that makes the command safer never hides one that makes it worse.
        let (mut base, mut worst) = (command.risk, CliRisk::Read);
        let mut mode = command.mode;

        for (at, given) in self.flags.iter().enumerate() {
            let flag = command
                .flags
                .iter()
                .find(|flag| flag.name == given.name)
                .ok_or_else(|| format!("This command has no flag --{}", given.name))?;
            if self.flags[..at]
                .iter()
                .any(|other| other.name == given.name)
            {
                return Err(format!("--{} is there twice", given.name));
            }
            if given.values.len() > 1 && !flag.many {
                return Err(format!("--{} takes one value", flag.name));
            }
            if given.values.is_empty() && flag.kind != CliFlagKind::Switch {
                return Err(format!("--{} needs a value", flag.name));
            }
            for value in &given.values {
                check_value(flag, value)?;
            }
            let is_off = given.values.iter().any(|value| value == "false")
                && flag.kind == CliFlagKind::Switch;
            if !is_off {
                match flag.risk {
                    Some(risk) if risk < command.risk => base = base.min(risk),
                    Some(risk) => worst = worst.max(risk),
                    None => {}
                }
                // One flag that never ends is enough to need a terminal.
                mode = match flag.mode {
                    Some(CliMode::Run) => CliMode::Run,
                    Some(CliMode::Terminal) => CliMode::Terminal,
                    _ => mode,
                };
            }
            if given.values.is_empty() {
                args.push(format!("--{}", flag.name));
            }
            args.extend(given.values.iter().map(|v| format!("--{}={v}", flag.name)));
        }

        if self.args.len() > command.args.len() {
            return Err("This command takes fewer values".into());
        }
        for (at, argument) in command.args.iter().enumerate() {
            let values = self.args.get(at).map_or(&[][..], Vec::as_slice);
            if values.is_empty() && argument.required {
                return Err(format!("Enter a value for “{}”", argument.name));
            }
            if values.len() > 1 && !argument.many {
                return Err(format!("“{}” takes one value", argument.name));
            }
            for value in values {
                if value.is_empty() {
                    return Err(format!("“{}” is empty", argument.name));
                }
                if value.starts_with('-') && !command.passthrough {
                    return Err(format!("“{}” cannot start with a hyphen", argument.name));
                }
                args.push(value.clone());
            }
        }
        if args.iter().any(|arg| arg.contains('\0')) {
            return Err("A value has a character that cannot be sent".into());
        }
        if args.iter().map(String::len).sum::<usize>() > MAX_INPUT {
            return Err("These values are too long for one command".into());
        }
        if self.terminal && mode == CliMode::Run {
            mode = CliMode::Terminal;
        }
        let missing = command
            .needs
            .iter()
            .find(|group| !group.iter().any(|name| self.has(command, name)));
        if let Some(group) = missing.filter(|_| mode != CliMode::Terminal) {
            return Err(format!("This command needs {}", group.join(" or ")));
        }
        Ok(Checked {
            args,
            risk: base.max(worst),
            mode,
        })
    }

    /// Whether an argument or a `--flag` has a value.
    fn has(&self, command: &CliCommand, name: &str) -> bool {
        match name.strip_prefix("--") {
            Some(name) => self.flags.iter().any(|given| {
                given.name == name && !given.values.iter().any(|value| value == "false")
            }),
            None => command
                .args
                .iter()
                .position(|argument| argument.name == name)
                .and_then(|at| self.args.get(at))
                .is_some_and(|values| !values.is_empty()),
        }
    }

    /// The flags of `gc` that say which city and rig a command is for.
    fn place(&self, command: &CliCommand, city: Option<&str>) -> Result<Vec<String>, String> {
        let mut args = Vec::new();
        if self.program != CliProgram::Gc || command.scope != CliScope::Project {
            return Ok(args);
        }
        let is_own = |name: &str| command.flags.iter().any(|flag| flag.name == name);
        if let Some(context) = &self.context {
            if !is_name(context) {
                return Err("Choose a saved remote city".into());
            }
            args.push(format!("--context={context}"));
        } else if let Some(city) = city.filter(|_| !is_own("city")) {
            args.push(format!("--city={city}"));
        }
        if let Some(rig) = self.rig.as_deref().filter(|_| !is_own("rig")) {
            if !is_name(rig) {
                return Err("Choose a rig of the city".into());
            }
            args.push(format!("--rig={rig}"));
        }
        Ok(args)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(program: CliProgram, command: &str, args: &[&[&str]]) -> CliRequest {
        CliRequest {
            program,
            command: command.split(' ').map(str::to_owned).collect(),
            args: args
                .iter()
                .map(|values| values.iter().map(|v| (*v).to_owned()).collect())
                .collect(),
            flags: vec![],
            project_path: None,
            city_path: None,
            context: None,
            rig: None,
            terminal: false,
        }
    }
    fn flag(name: &str, values: &[&str]) -> CliFlagValue {
        CliFlagValue {
            name: name.into(),
            values: values.iter().map(|v| (*v).to_owned()).collect(),
        }
    }
    fn check(request: &CliRequest, city: Option<&str>) -> Result<Checked, String> {
        request.check(request.known().ok_or_else(|| request.unknown())?, city)
    }
    fn error(request: &CliRequest) -> String {
        check(request, None).err().expect("must be refused")
    }

    #[test]
    fn lists_are_complete_enough_to_use() {
        for program in CliProgram::ALL {
            let list = catalogue(program);
            assert_eq!(list.program, program);
            assert!(!list.commands.is_empty(), "{program:?}");
            for command in &list.commands {
                let name = command.path.join(" ");
                assert!(
                    !command.title.is_empty() && !command.group.is_empty(),
                    "{program:?} {name}"
                );
                assert!(
                    command.mode == CliMode::Run || !command.why.is_empty(),
                    "{program:?} {name}"
                );
                for flag in &command.flags {
                    assert!(
                        !command.secret_flags.contains(&flag.name),
                        "{program:?} {name}"
                    );
                    assert!(
                        flag.risk.is_none_or(|risk| risk != command.risk),
                        "{program:?} {name} --{}",
                        flag.name
                    );
                }
            }
        }
        assert!(catalogue(CliProgram::Gc).commands.len() > 200);
        assert!(catalogue(CliProgram::Openspec).commands.len() > 50);
        assert!(catalogue(CliProgram::Bd).commands.len() >= 30);
        assert!(catalogue(CliProgram::Gitnexus).commands.len() >= 10);
        assert!(catalogue(CliProgram::Ruflo).commands.len() >= 12);
        assert!(catalogue(CliProgram::Cass).commands.len() >= 6);
    }

    #[test]
    fn what_deletes_stops_or_costs_is_never_called_harmless() {
        let risk = |program, name: &str| {
            let find = |c: &&CliCommand| c.path.join(" ") == name;
            catalogue(program).commands.iter().find(find).unwrap().risk
        };
        for name in ["mail delete", "rig remove", "stop", "session kill"] {
            assert_eq!(risk(CliProgram::Gc, name), CliRisk::Destructive, "{name}");
        }
        // This only shows what it would do, until it is forced.
        let mut close = request(CliProgram::Gc, "convoy delete", &[&["c-1"]]);
        assert_eq!(check(&close, None).unwrap().risk, CliRisk::Read);
        close.flags = vec![flag("force", &[])];
        assert_eq!(check(&close, None).unwrap().risk, CliRisk::Destructive);
        let mut land = request(CliProgram::Gc, "convoy land", &[&["c-1"]]);
        land.flags = vec![flag("force", &[]), flag("dry-run", &[])];
        assert_eq!(check(&land, None).unwrap().risk, CliRisk::Read);
        land.flags[1] = flag("dry-run", &["false"]);
        assert_eq!(check(&land, None).unwrap().risk, CliRisk::Destructive);
        assert_eq!(
            risk(CliProgram::Openspec, "store remove"),
            CliRisk::Destructive
        );
        for name in ["start", "session new", "sling"] {
            assert!(risk(CliProgram::Gc, name) >= CliRisk::Cost, "{name}");
        }
        assert_eq!(
            risk(CliProgram::Gc, "pack registry publish"),
            CliRisk::Publish
        );
    }

    #[test]
    fn values_stay_values() {
        let mut send = request(
            CliProgram::Gc,
            "mail send",
            &[&["mayor"], &["--all; rm -rf /"]],
        );
        assert!(error(&send).contains("hyphen"));
        send.args[1] = vec!["$(id) `id` \"x\"".into()];
        send.flags = vec![flag("subject", &["--all"])];
        let checked = check(&send, Some("/a city")).unwrap();
        assert_eq!(
            checked.args,
            [
                "--city=/a city",
                "mail",
                "send",
                "--subject=--all",
                "mayor",
                "$(id) `id` \"x\""
            ]
        );
        send.args[1] = vec!["a\0b".into()];
        assert!(check(&send, None).is_err());
        send.args[1] = vec!["x".repeat(MAX_INPUT)];
        assert!(error(&send).contains("too long"));
    }

    #[test]
    fn only_known_commands_flags_and_numbers_run() {
        assert!(error(&request(CliProgram::Gc, "rm -rf", &[])).contains("does not know"));
        assert!(error(&request(CliProgram::Gc, "rig", &[])).contains("does not know"));
        let mut list = request(CliProgram::Openspec, "list", &[]);
        for (given, reason) in [
            (vec![flag("exec", &["x"])], "no flag"),
            (vec![flag("json", &[]), flag("json", &[])], "twice"),
            (vec![flag("json", &["maybe"])], "on or off"),
            (vec![flag("sort", &[])], "needs a value"),
            (vec![flag("sort", &["name", "recent"])], "one value"),
        ] {
            list.flags = given;
            assert!(error(&list).contains(reason), "{reason}");
        }
        let mut archive = request(CliProgram::Gc, "mail archive", &[&["a", "b"]]);
        archive.flags = vec![flag("limit", &["ten"])];
        assert!(error(&archive).contains("number"));
        archive.flags = vec![flag("limit", &["10"])];
        assert_eq!(
            check(&archive, None).unwrap().args,
            ["mail", "archive", "--limit=10", "a", "b"]
        );
        assert!(error(&request(CliProgram::Gc, "rig remove", &[])).contains("Enter a value"));
        assert!(error(&request(CliProgram::Gc, "rig remove", &[&["a"], &["b"]])).contains("fewer"));
    }

    #[test]
    fn what_the_program_insists_on_is_asked_for() {
        let mut ask = request(CliProgram::Gc, "events reemit-execution", &[]);
        assert!(error(&ask).contains("--run"));
        ask.flags = vec![flag("run", &["r1"])];
        assert!(check(&ask, None).is_ok());

        let mut validate = request(CliProgram::Openspec, "validate", &[]);
        assert!(error(&validate).contains("item-name or --all"));
        validate.flags = vec![flag("all", &["false"])];
        assert!(check(&validate, None).is_err());
        validate.flags = vec![flag("all", &[])];
        assert!(check(&validate, None).is_ok());
        validate.flags = vec![];
        validate.args = vec![vec!["core".into()]];
        assert!(check(&validate, None).is_ok());
        // In a terminal it shows a list to choose from.
        validate.args = vec![];
        validate.terminal = true;
        assert!(check(&validate, None).is_ok());
    }

    #[test]
    fn needs_name_what_the_command_has() {
        for program in CliProgram::ALL {
            for command in &catalogue(program).commands {
                for name in command.needs.iter().flatten() {
                    let is_there = match name.strip_prefix("--") {
                        Some(name) => command.flags.iter().any(|flag| flag.name == name),
                        None => command.args.iter().any(|argument| argument.name == *name),
                    };
                    assert!(is_there, "{program:?} {} {name}", command.path.join(" "));
                }
            }
        }
    }

    #[test]
    fn a_flag_can_change_the_risk() {
        for program in CliProgram::ALL {
            for command in &catalogue(program).commands {
                for risky in command.flags.iter().filter(|flag| flag.risk.is_some()) {
                    let value = match (risky.kind, risky.choices.first()) {
                        (CliFlagKind::Switch, _) => vec![],
                        (_, Some(choice)) => vec![choice.as_str()],
                        (CliFlagKind::Number, _) => vec!["1"],
                        _ => vec!["x"],
                    };
                    let mut ask = request(program, &command.path.join(" "), &[]);
                    ask.args = command.args.iter().map(|_| vec!["x".into()]).collect();
                    ask.flags = vec![flag(&risky.name, &value)];
                    for name in command.needs.iter().map(|group| &group[0]) {
                        let other = command
                            .flags
                            .iter()
                            .find(|other| name[2..] == other.name && other.name != risky.name);
                        if let Some(other) = other.filter(|_| name.starts_with("--")) {
                            let value: &[&str] = match other.kind {
                                CliFlagKind::Switch => &[],
                                _ => &["1"],
                            };
                            ask.flags.push(flag(&other.name, value));
                        }
                    }
                    assert_eq!(Some(check(&ask, None).unwrap().risk), risky.risk);
                }
            }
        }
    }

    #[test]
    fn a_soft_reload_is_less_than_a_restart_of_sessions() {
        let mut reload = request(CliProgram::Gc, "reload", &[]);
        assert_eq!(check(&reload, None).unwrap().risk, CliRisk::Destructive);
        reload.flags = vec![flag("soft", &[])];
        assert_eq!(check(&reload, None).unwrap().risk, CliRisk::Change);
        reload.flags = vec![flag("soft", &["false"])];
        assert_eq!(check(&reload, None).unwrap().risk, CliRisk::Destructive);
    }

    #[test]
    fn a_flag_can_need_a_terminal_or_make_it_unnecessary() {
        let mode = |command: &str, args: &[&[&str]], name: &str| {
            let mut ask = request(CliProgram::Gc, command, args);
            ask.flags = vec![flag(name, &[])];
            check(&ask, None).unwrap().mode
        };
        assert_eq!(mode("events", &[], "follow"), CliMode::Terminal);
        assert_eq!(mode("supervisor logs", &[], "follow"), CliMode::Terminal);
        assert_eq!(
            mode("session new", &[&["mayor"]], "no-attach"),
            CliMode::Run
        );
        assert_eq!(mode("dashboard", &[], "no-open"), CliMode::Run);
    }

    #[test]
    fn a_command_goes_to_the_chosen_city_and_rig() {
        let mut ask = request(CliProgram::Gc, "status", &[]);
        ask.rig = Some("app".into());
        assert_eq!(
            check(&ask, Some("/city")).unwrap().args,
            ["--city=/city", "--rig=app", "status"]
        );
        ask.context = Some("prod".into());
        assert_eq!(
            check(&ask, Some("/city")).unwrap().args[0],
            "--context=prod"
        );
        ask.context = Some("--city=/other".into());
        assert!(check(&ask, None).is_err());
        let machine = request(CliProgram::Gc, "supervisor status", &[]);
        assert_eq!(
            check(&machine, Some("/city")).unwrap().args,
            ["supervisor", "status"]
        );
    }

    #[test]
    fn arguments_for_another_program_may_be_flags() {
        let ask = request(CliProgram::Gc, "bd", &[&["list", "--json"]]);
        assert_eq!(check(&ask, None).unwrap().args, ["bd", "list", "--json"]);
    }
}
