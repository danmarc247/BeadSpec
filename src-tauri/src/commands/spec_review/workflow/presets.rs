//! The presets that a project links in `openspec/config.yaml`.
use std::path::Path;

use super::{cli_problem, CliProblem, OpenSpec, Place};
use crate::openspec_yaml::{self as yaml, Node};

/// Presets from one Git repository or one folder.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct PresetLink {
    /// The address of the repository, or the folder as `config.yaml` names it.
    pub source: String,
    /// The commit of the repository. `None` for a folder.
    pub commit: Option<String>,
    pub presets: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct LinkedPresets {
    /// The first preset is the one that a new change uses.
    pub links: Vec<PresetLink>,
    /// Why OpenSpec cannot use them.
    pub problem: Option<CliProblem>,
}

fn read_links(config: &str) -> Result<Vec<PresetLink>, String> {
    let links = yaml::setting(config, "presets")?;
    let text = |link: &Node, key: &str| link.get(key).and_then(Node::text).map(str::to_owned);
    Ok(links
        .iter()
        .flat_map(Node::list)
        .map(|link| PresetLink {
            source: text(link, "repo")
                .or_else(|| text(link, "path"))
                .unwrap_or_default(),
            commit: text(link, "sha"),
            presets: link
                .get("use")
                .map_or(&[][..], Node::list)
                .iter()
                .filter_map(|name| name.text().map(str::to_owned))
                .collect(),
        })
        .collect())
}

pub(super) async fn list(cli: &OpenSpec, place: &Place) -> Result<LinkedPresets, String> {
    let (path, file) = place.configuration().await?;
    let links = file.map_or(Ok(Vec::new()), |file| read_links(&file.text));
    let links = links.map_err(|error| format!("Cannot read the presets in {path}. {error}"))?;
    let problem = if links.is_empty() {
        None
    } else {
        // This command reads every linked preset and changes nothing.
        cli_problem(&cli.json(&["lifecycle", "actions", "--json"]).await?)
    };
    Ok(LinkedPresets { links, problem })
}

/// The full path of a linked folder. A relative one starts at the folder of `config.yaml`.
/// `~` and the path of another platform stay as they are, as OpenSpec leaves them.
pub(super) fn absolute(folder: &Path, path: &str) -> String {
    let bytes = path.as_bytes();
    let has_drive = bytes.len() > 1 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
    if path.starts_with(['/', '\\', '~']) || has_drive {
        return path.to_owned();
    }
    folder
        .join(path.replace('\\', "/"))
        .to_string_lossy()
        .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_the_links_in_their_order() {
        let config = "schema: spec-driven\npresets:\n  - repo: https://git.example/acme/plans\n    sha: 0123abc\n    use: [quality, security]\n  - path: ../our presets\n    use:\n      - house\n";
        let links = read_links(config).unwrap();
        assert_eq!(links.len(), 2);
        assert_eq!(links[0].source, "https://git.example/acme/plans");
        assert_eq!(links[0].commit.as_deref(), Some("0123abc"));
        assert_eq!(links[0].presets, ["quality", "security"]);
        assert_eq!(links[1].source, "../our presets");
        assert_eq!(
            (links[1].commit.as_ref(), links[1].presets.len()),
            (None, 1)
        );
        assert!(read_links("schema: spec-driven\n").unwrap().is_empty());
        assert!(read_links("").unwrap().is_empty());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn names_what_is_wrong_with_a_link() {
        use crate::test_programs::write_program;
        let folder = tempfile::tempdir().unwrap();
        let config = folder.path().join("openspec/config.yaml");
        std::fs::create_dir_all(config.parent().unwrap()).unwrap();
        let program = folder.path().join("openspec-cli");
        write_program(&program, "#!/bin/sh\necho '{\"status\":[{\"severity\":\"error\",\"code\":\"preset_collection_missing\",\"message\":\"No folder\",\"fix\":\"Link it again\"}]}'\nexit 1\n");
        let cli = OpenSpec::Local {
            program,
            dir: folder.path().into(),
        };
        let place = Place::Here(folder.path().into());
        // Without links there is nothing to ask OpenSpec.
        let none = list(&cli, &place).await.unwrap();
        assert_eq!((none.links.len(), none.problem), (0, None));
        std::fs::write(&config, "presets:\n  - path: ./gone\n    use: [quality]\n").unwrap();
        let problem = list(&cli, &place).await.unwrap().problem.unwrap();
        assert_eq!(problem.code, "preset_collection_missing");
        assert_eq!(problem.fix.as_deref(), Some("Link it again"));
    }
}
