//! Access to private repositories of packs. Gas City only stores where a token or key is found.
//! A token that is typed in goes into a file for the user alone, never into an argument.
use super::model::{PackAccess, PackAccessKind};
use crate::actions::undo_store::{new_id, write_private};
use crate::gascity::host::GcFailure;
use crate::gascity::GasCity;
use std::path::{Path, PathBuf};

const FOLDER: &str = "pack-tokens";
const MAX_TOKEN: usize = 16 * 1024;

impl GasCity {
    /// The access entries of a city and of this computer. Secrets are not read.
    pub async fn pack_access(&self, city_path: &str) -> Result<Vec<PackAccess>, String> {
        let city = self.open(city_path).await?;
        let output = city.gc_text(&["import", "credential", "list"]).await;
        let output = output.map_err(|GcFailure { message }| message)?;
        if output.exit_code != Some(0) {
            let text = String::from_utf8_lossy(&output.stderr);
            return Err(format!("gc import credential list: {}", text.trim()));
        }
        let own = Path::new(&city.files.path)
            .join(".gc")
            .join("credentials.toml");
        let tokens = self.token_folder().ok();
        let text = String::from_utf8_lossy(&output.stdout);
        Ok(text
            .lines()
            .filter_map(|line| entry(line, &own, tokens.as_deref()))
            .collect())
    }

    /// Writes a token into a file that only the user can read, and returns the path of the file.
    pub fn save_pack_token(&self, token: &str) -> Result<String, String> {
        let token = token.trim();
        if token.is_empty()
            || token.len() > MAX_TOKEN
            || token.chars().any(|c| c.is_whitespace() || c.is_control())
        {
            return Err("This is not a token. A token is one word".into());
        }
        let folder = self.token_folder()?;
        let file = folder.join(new_id());
        write_private(&folder, &file, token.as_bytes())
            .map_err(|error| format!("Could not save the token: {error}"))?;
        Ok(file.to_string_lossy().into_owned())
    }

    /// Deletes a token file that BeadSpec+ wrote. Other files are left alone.
    pub fn discard_pack_token(&self, file: &str) -> Result<(), String> {
        let file = Path::new(file);
        if file.parent() != Some(&self.token_folder()?) || file.file_name().is_none() {
            return Err("BeadSpec+ did not write this file".into());
        }
        match std::fs::remove_file(file) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                Err(format!("Could not delete the token: {error}"))
            }
            _ => Ok(()),
        }
    }

    fn token_folder(&self) -> Result<PathBuf, String> {
        let home = self.tools.home();
        Ok(home
            .ok_or("No home folder for Gas City settings")?
            .join(FOLDER))
    }
}

/// `<address>` tab `<user>` tab `<type>=<where>` tab `<file or variable it comes from>`.
fn entry(line: &str, own: &Path, tokens: Option<&Path>) -> Option<PackAccess> {
    let mut parts = line.split('\t').map(str::trim);
    let (address, username) = (parts.next()?, parts.next()?);
    let (kind, value) = parts.next()?.split_once('=')?;
    let origin = parts.next()?;
    let from_environment = origin.starts_with('$') || origin == "(env)";
    let kind = match kind {
        "token_file" if tokens.is_some() && Path::new(value).parent() == tokens => {
            PackAccessKind::Token
        }
        "token_file" => PackAccessKind::TokenFile,
        "token_env" => PackAccessKind::Variable,
        "ssh_key_file" => PackAccessKind::SshKey,
        "helper" | "command" => PackAccessKind::Program,
        _ => return None,
    };
    let value = match kind {
        // Its arguments can contain a secret.
        PackAccessKind::Program => value.split_whitespace().next().unwrap_or_default(),
        _ => value,
    };
    let filled = |text: &str| (!text.is_empty()).then(|| text.to_owned());
    Some(PackAccess {
        address: filled(address).filter(|address| address != "(any)"),
        username: filled(username),
        kind,
        value: value.to_owned(),
        everywhere: Path::new(origin) != own,
        from_environment,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gascity::LocalTools;

    #[test]
    fn the_list_of_gas_city_is_read_without_the_arguments_of_programs() {
        let own = Path::new("/town/.gc/credentials.toml");
        let tokens = Path::new("/home/me/.gc/pack-tokens");
        let list = "example.org/team\tbot\ttoken_file=/home/me/.gc/pack-tokens/1\t/town/.gc/credentials.toml
h.example.org\tx-access-token\thelper=/bin/prog --secret abc\t/home/me/.gc/credentials.toml
k.example.org\tx-access-token\tssh_key_file=/home/me/.ssh/key\t/town/.gc/credentials.toml
github.com\tx-access-token\ttoken_env=GH_TOKEN\t$GH_TOKEN
(any)\t\tcommand=prog --token abc\t(env)
No pack credentials configured";
        let found: Vec<_> = list
            .lines()
            .filter_map(|line| entry(line, own, Some(tokens)))
            .collect();
        let short: Vec<_> = found
            .iter()
            .map(|one| {
                let address = one.address.as_deref().unwrap_or("any");
                (address, one.kind, one.value.as_str(), one.everywhere)
            })
            .collect();
        use PackAccessKind::*;
        assert_eq!(
            short,
            [
                (
                    "example.org/team",
                    Token,
                    "/home/me/.gc/pack-tokens/1",
                    false
                ),
                ("h.example.org", Program, "/bin/prog", true),
                ("k.example.org", SshKey, "/home/me/.ssh/key", false),
                ("github.com", Variable, "GH_TOKEN", true),
                ("any", Program, "prog", true),
            ]
        );
        let environment: Vec<_> = found.iter().map(|one| one.from_environment).collect();
        assert_eq!(environment, [false, false, false, true, true]);
    }

    #[test]
    fn a_token_is_kept_in_a_file_for_the_user_alone() {
        let home = tempfile::tempdir().unwrap();
        let gas = GasCity::new(LocalTools {
            gc_home: Some(home.path().to_owned()),
            gc: None,
        });
        for bad in ["", " ", "two words", "a\nb"] {
            assert!(gas.save_pack_token(bad).is_err());
        }
        let file = gas.save_pack_token(" abc \n").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "abc");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode(Path::new(&file)), 0o600);
            assert_eq!(mode(&home.path().join(FOLDER)), 0o700);
        }
        let other = home.path().join("other");
        std::fs::write(&other, "").unwrap();
        assert!(gas.discard_pack_token(&other.to_string_lossy()).is_err());
        assert!(gas
            .discard_pack_token(&home.path().join(FOLDER).join("..").to_string_lossy())
            .is_err());
        gas.discard_pack_token(&file).unwrap();
        assert!(!Path::new(&file).exists());
        assert!(other.exists());
        gas.discard_pack_token(&file).unwrap();
    }
}
