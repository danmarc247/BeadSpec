//! Creating several issues with their parent and dependencies in one step.
use super::*;

/// bd takes most of a second per issue in a large plan on a busy computer.
pub(super) const LONG: Duration = Duration::from_secs(600);
/// Linux accepts 128 KiB in one argument, and more in several.
const PART: usize = 100_000;

impl BeadsDataSource {
    /// Create the issues of a `bd create --graph` plan: all of them or, after an error, none.
    /// Returns the ID of each key.
    pub async fn create_graph(&self, plan: &Value) -> Result<HashMap<String, String>, String> {
        let plan = plan.to_string();
        let output = if self.inner.target.is_linux_remote() {
            let _turn = self.turn(&["create"]).await?;
            let own = self.inner.store.own_writes.begin(&["create"]);
            let command = remote_command(self.actor(), &plan, self.is_attached());
            let command: Vec<&str> = command.iter().map(String::as_str).collect();
            let output = match &self.inner.target {
                WorkspaceTarget::Ssh(remote) => remote.text_of_script(&command, LONG).await?,
                WorkspaceTarget::Wsl(wsl) => wsl.text_within(&command, &[], LONG).await?,
                WorkspaceTarget::Local => unreachable!("not a remote project"),
            };
            if let Some(own) = own {
                own.done(&output);
            }
            output
        } else {
            // bd reads a plan only from a file.
            let file = tempfile::Builder::new()
                .prefix("beadspec-import-")
                .suffix(".json")
                .tempfile()
                .and_then(|file| std::fs::write(file.path(), &plan).map(|()| file.into_temp_path()))
                .map_err(|error| format!("Cannot prepare the import: {error}"))?;
            let path = file.to_string_lossy().into_owned();
            self.run_cli_with(&["create", "--graph", &path, "--json"], None, LONG)
                .await?
        };
        let value = parse_json(&output)?;
        let ids = value["ids"]
            .as_object()
            .ok_or("Beads did not say which issues it created. Refresh before you import again.")?;
        let id = |(key, id): (&String, &Value)| Some((key.clone(), id.as_str()?.to_owned()));
        Ok(ids.iter().filter_map(id).collect())
    }

    /// Delete issues in one step. The caller has checked that nothing else needs them.
    pub async fn delete_issues(&self, ids: &[&str]) -> Result<(), String> {
        let args = [&["delete"], ids, &["--force", "--json"]].concat();
        self.run_cli_with(&args, None, LONG).await.map(drop)
    }
}

/// The plan travels in arguments, since the input of a remote command carries its script.
fn remote_command(actor: &str, plan: &str, attached: bool) -> Vec<String> {
    let mut command: Vec<String> = vec!["env".into(), "BD_NON_INTERACTIVE=1".into()];
    if attached {
        command.push("BD_EVENTS_JOURNAL=false".into());
    }
    let script = "actor=$1; shift; printf %s \"$@\" | bd --actor \"$actor\" create --graph /dev/stdin --json";
    command.extend(["sh", "-c", script, "sh", actor].map(str::to_owned));
    let mut rest = plan;
    while !rest.is_empty() {
        let (part, next) = rest.split_at(rest.floor_char_boundary(PART));
        command.push(part.to_owned());
        rest = next;
    }
    command
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn a_remote_plan_arrives_whole() {
        let dir = tempfile::tempdir().unwrap();
        let bd = "#!/bin/sh\necho \"$BD_NON_INTERACTIVE $BD_EVENTS_JOURNAL $*\" > args\ncat \"$5\" > plan\n";
        crate::test_programs::write_program(&dir.path().join("bd"), bd);
        let plan = json!({"nodes": [{"title": format!("It's \"$HOME\" 100% \\n {}", "ü€".repeat(60_000))}]});
        let plan = plan.to_string();
        let command = remote_command("O'Neil", &plan, true);
        assert!(command.len() > 9);
        let path = format!("{}:/usr/bin:/bin", dir.path().display());
        let status = std::process::Command::new(&command[0])
            .args(&command[1..])
            .env("PATH", path)
            .current_dir(dir.path())
            .status()
            .unwrap();
        assert!(status.success());
        let read = |name: &str| std::fs::read_to_string(dir.path().join(name)).unwrap();
        assert_eq!(
            read("args").trim(),
            "1 false --actor O'Neil create --graph /dev/stdin --json"
        );
        assert_eq!(read("plan"), plan);
    }
}
