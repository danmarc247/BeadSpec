//! Exact matching of names in text, and checks of names before they reach a command line.

/// Whether `text` contains `name` as a whole. Ids are made of letters, digits, `-`, `_` and
/// `.`, so `x.1` is neither in `x.10` nor in `x.1.2`, `my-x.1` or `x.1-draft`. A full stop,
/// dash or slash next to it that does not continue the word is punctuation.
pub(super) fn mentions(text: &str, name: &str) -> bool {
    find(text, name, |after| {
        let mut after = after.chars().skip_while(|c| is_joint(*c)).peekable();
        !after.peek().is_some_and(|c| c.is_alphanumeric())
    })
}

/// Like `mentions`, but a branch may go on after a dash: `fix/x.1-login` is about `x.1`.
pub(super) fn branch_mentions(branch: &str, id: &str) -> bool {
    find(branch, id, |after| {
        let mut after = after.chars();
        match after.next() {
            Some('.') => !after.next().is_some_and(char::is_alphanumeric),
            Some(c) => !c.is_alphanumeric(),
            None => true,
        }
    })
}

fn is_joint(c: char) -> bool {
    matches!(c, '-' | '_' | '.')
}

fn find(text: &str, name: &str, ends: impl Fn(&str) -> bool) -> bool {
    !name.is_empty()
        && text.match_indices(name).any(|(start, _)| {
            let mut before = text[..start].chars().rev().skip_while(|c| is_joint(*c));
            !before.next().is_some_and(char::is_alphanumeric) && ends(&text[start + name.len()..])
        })
}

/// A branch name git accepts, without characters that are patterns or options.
pub(super) fn is_branch_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 250
        && !name.starts_with(['-', '/', '.'])
        && !name.ends_with(['/', '.'])
        && !name.contains("..")
        && !name.contains("//")
        && !name.contains("@{")
        && !name
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || "~^:?*[]\\\"'".contains(c))
}

/// A full commit hash, SHA-1 or SHA-256.
pub(super) fn is_commit_hash(hash: &str) -> bool {
    matches!(hash.len(), 40 | 64) && is_hex(hash)
}

/// A commit hash as people and programs write it, with 7 characters or more.
pub(super) fn is_short_hash(hash: &str) -> bool {
    (7..=64).contains(&hash.len()) && is_hex(hash)
}

fn is_hex(text: &str) -> bool {
    text.bytes().all(|c| c.is_ascii_hexdigit())
}

pub(super) fn is_repository_part(part: &str) -> bool {
    !part.is_empty()
        && part.len() <= 100
        && !part.starts_with(['-', '.'])
        && part
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
}

/// Unlike an owner, a repository can start with a dot or dash, such as `.github`.
pub(super) fn is_repository_name(name: &str) -> bool {
    !matches!(name, "." | "..") && is_repository_part(name.trim_start_matches(['.', '-']))
}

/// What an issue's `external_ref` points at.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum ExternalRef<'a> {
    PullRequest {
        host: &'a str,
        owner: &'a str,
        name: &'a str,
        number: u32,
    },
    /// `gh-12`, which Beads uses for both issues and pull requests of the own repository.
    Number(u32),
    Commit(&'a str),
    /// A key such as `ABC-12`, or another address, that messages may name.
    Name(&'a str),
}

pub(super) fn external_ref(reference: &str) -> Option<ExternalRef<'_>> {
    let reference = reference.trim();
    if let Some(number) = reference
        .strip_prefix("gh-")
        .and_then(|number| number.parse().ok())
    {
        return Some(ExternalRef::Number(number));
    }
    if let Some(address) = reference.strip_prefix("https://") {
        let path = address.split(['?', '#']).next().unwrap_or_default();
        let parts: Vec<&str> = path.split('/').collect();
        if let [host, owner, name, kind, id, ..] = parts[..] {
            let is_repository = is_repository_part(owner) && is_repository_name(name);
            if kind == "pull" && is_repository {
                if let Ok(number) = id.parse() {
                    return Some(ExternalRef::PullRequest {
                        host,
                        owner,
                        name,
                        number,
                    });
                }
            }
            if kind == "commit" && (7..=64).contains(&id.len()) && is_hex(id) {
                return Some(ExternalRef::Commit(id));
            }
        }
    }
    // Something like "12" or "later" is in many messages that have nothing to do with it.
    let is_distinct = (4..=200).contains(&reference.len())
        && reference.chars().any(char::is_alphabetic)
        && reference.chars().any(char::is_numeric)
        && !reference
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '"' || c == '\\');
    is_distinct.then_some(ExternalRef::Name(reference))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_match_only_as_a_whole() {
        for text in [
            "x.1",
            "Fix login (x.1)",
            "Closes x.1.",
            "x.1: fix",
            "refs #x.1, x.2",
            "Merge branch 'feat/x.1'",
            "- x.1 - done",
            "x.10 and x.1",
            "(x.1)...",
        ] {
            assert!(mentions(text, "x.1"), "{text}");
        }
        for text in [
            "x.10",
            "x.1.2",
            "ax.1",
            "my-x.1",
            "a.x.1",
            "x.1-draft",
            "x.1_b",
            "x.1é",
            "X.1",
            "",
        ] {
            assert!(!mentions(text, "x.1"), "{text}");
        }
        assert!(!mentions("anything", ""));
    }

    #[test]
    fn branches_may_describe_the_work_after_the_id() {
        assert!(branch_mentions("fix/x.1-login", "x.1"));
        assert!(branch_mentions("x.1", "x.1"));
        assert!(!branch_mentions("fix/x.10-login", "x.1"));
        assert!(!branch_mentions("fix/x.1.2", "x.1"));
        assert!(!branch_mentions("fix/max.1", "x.1"));
    }

    #[test]
    fn branch_names_cannot_be_options_or_patterns() {
        for name in ["main", "feat/git-traceability", "user/ü", "v1.2"] {
            assert!(is_branch_name(name), "{name}");
        }
        for name in [
            "",
            "-x",
            "--output=x",
            "a..b",
            "a b",
            "a*",
            "a^",
            "HEAD@{1}",
            "a:b",
            "a\nb",
            "a/",
        ] {
            assert!(!is_branch_name(name), "{name}");
        }
    }

    #[test]
    fn hashes_are_complete() {
        assert!(is_commit_hash(&"a1".repeat(20)));
        assert!(is_commit_hash(&"a1".repeat(32)));
        for hash in ["", "a1b2c3d", "HEAD", &"g1".repeat(20), &"-".repeat(40)] {
            assert!(!is_commit_hash(hash), "{hash}");
        }
    }

    #[test]
    fn external_references_say_what_they_point_at() {
        assert_eq!(external_ref("gh-12"), Some(ExternalRef::Number(12)));
        assert_eq!(
            external_ref("https://github.com/acme/harbor/pull/7/files#x"),
            Some(ExternalRef::PullRequest {
                host: "github.com",
                owner: "acme",
                name: "harbor",
                number: 7
            })
        );
        assert_eq!(
            external_ref("https://github.com/acme/harbor/commit/a1b2c3d"),
            Some(ExternalRef::Commit("a1b2c3d"))
        );
        assert_eq!(external_ref("ABC-12"), Some(ExternalRef::Name("ABC-12")));
        let issue = "https://github.com/acme/harbor/issues/7";
        assert_eq!(external_ref(issue), Some(ExternalRef::Name(issue)));
        for vague in ["", "12", "later", "a b 1", "x\"1234"] {
            assert_eq!(external_ref(vague), None, "{vague}");
        }
    }
}
