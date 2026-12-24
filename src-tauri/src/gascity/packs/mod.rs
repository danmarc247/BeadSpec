//! Packs: ready-made agents, orders, formulas and commands for a city.
//!
//! Reading the registry and the public repositories sends nothing but the request, and only
//! while the page is open. Nothing of a pack is run to look at it.
mod catalogue;
mod change;
#[cfg(all(test, unix))]
mod change_tests;
mod city;
mod git;
mod inventory;
pub mod model;
#[cfg(test)]
mod tests;

use catalogue::Catalogue;
pub use change::PackChanges;
use git::{Failure, Files, Git, Place};
use model::*;
use std::collections::BTreeMap;
use std::path::PathBuf;

/// Increase it when `inventory` reads more or something else from the files.
const CONTENTS_FOLDER: &str = "contents-1";

pub struct Packs {
    catalogue: Catalogue,
    git: Git,
    /// Copies of public data, which can be deleted at any time.
    folder: Option<PathBuf>,
}

impl Packs {
    pub fn new(cache: Option<PathBuf>) -> Self {
        let folder = cache.map(|folder| folder.join("packs"));
        Self {
            catalogue: Catalogue {
                url: catalogue::REGISTRY.into(),
                folder: folder.clone(),
            },
            git: Git::default(),
            folder,
        }
    }

    pub async fn catalogue(&self, refresh: bool) -> PackCatalogue {
        self.catalogue.read(refresh).await
    }

    /// What is in each pack. A commit never changes, so it is only read once.
    pub async fn contents(&self, packs: Vec<PackRef>) -> Vec<PackLookup> {
        let mut answers: Vec<Option<PackLookup>> = packs.iter().map(|p| self.saved(p)).collect();
        let mut repositories: BTreeMap<String, Vec<(usize, String)>> = BTreeMap::new();
        for (at, pack) in packs.iter().enumerate() {
            if answers[at].is_some() {
                continue;
            }
            match Place::parse(&pack.source).filter(|_| git::is_commit(&pack.commit)) {
                Some(place) => {
                    let wanted = repositories.entry(place.repository).or_default();
                    wanted.push((at, place.folder));
                }
                None => {
                    let failure = Failure {
                        problem: PackProblem::Unreadable,
                        detail: "BeadSpec+ can only read packs in public repositories".into(),
                    };
                    answers[at] = Some(lookup(pack, Err(failure)));
                }
            }
        }
        for (repository, wanted) in repositories {
            let folders: Vec<_> = wanted
                .iter()
                .map(|(at, folder)| (packs[*at].commit.clone(), folder.clone()))
                .collect();
            let read = self.git.read(&repository, &folders).await;
            let read = read.unwrap_or_else(|failure| vec![Err(failure); wanted.len()]);
            for ((at, _), files) in wanted.iter().zip(read) {
                let answer = lookup(&packs[*at], files);
                self.save(&answer);
                answers[*at] = Some(answer);
            }
        }
        answers.into_iter().flatten().collect()
    }

    fn file(&self, source: &str, commit: &str) -> Option<PathBuf> {
        let name = inventory::hex(format!("{source} {commit}").as_bytes());
        let folder = self.folder.as_ref()?.join(CONTENTS_FOLDER);
        Some(folder.join(format!("{name}.json")))
    }

    fn saved(&self, pack: &PackRef) -> Option<PackLookup> {
        let text = std::fs::read(self.file(&pack.source, &pack.commit)?).ok()?;
        let mut contents: PackContents = serde_json::from_slice(&text).ok()?;
        contents.hash_matches = pack.hash.as_ref().map(|hash| *hash == contents.hash);
        Some(PackLookup {
            source: pack.source.clone(),
            commit: pack.commit.clone(),
            contents: Some(contents),
            problem: None,
            detail: None,
        })
    }

    /// Without the copy, the pack is only read again next time.
    fn save(&self, answer: &PackLookup) {
        let file = self.file(&answer.source, &answer.commit);
        if let (Some(contents), Some(file)) = (&answer.contents, file) {
            let part = file.with_extension("part");
            let _ = serde_json::to_vec(contents)
                .map_err(std::io::Error::other)
                .and_then(|text| {
                    std::fs::create_dir_all(file.parent().unwrap_or(&file))?;
                    std::fs::write(&part, text)?;
                    std::fs::rename(&part, &file)
                });
        }
    }
}

fn lookup(pack: &PackRef, files: Result<Files, Failure>) -> PackLookup {
    let contents = files.and_then(|files| {
        inventory::contents(pack, &files).ok_or_else(|| Failure {
            problem: PackProblem::Unreadable,
            detail: "There is no readable pack.toml".into(),
        })
    });
    let (contents, failure) = match contents {
        Ok(contents) => (Some(contents), None),
        Err(failure) => (None, Some(failure)),
    };
    PackLookup {
        source: pack.source.clone(),
        commit: pack.commit.clone(),
        contents,
        problem: failure.as_ref().map(|failure| failure.problem),
        detail: failure.map(|failure| failure.detail),
    }
}
