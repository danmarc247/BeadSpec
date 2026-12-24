//! Publishing packs: the request, the account at the registry, and what became of older requests.
//! Submission requires a matching preview.
use super::registry::safe_source;
use super::{GasCity, GcFailure, Host, GC_TIMEOUT};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::path::Path;

const LONGEST: usize = 65536;

/// What Gas City would otherwise take from `pack.toml`, the branch and its own settings.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PublishOptions {
    /// The folder with the `pack.toml`.
    pub path: String,
    pub name: Option<String>,
    pub version: Option<String>,
    /// The label of the release, such as a tag.
    pub revision: Option<String>,
    pub description: Option<String>,
    pub registry_url: Option<String>,
    pub allow_unscoped_name: bool,
    /// The registry checks the request at once.
    pub validate: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct RegistryAccount {
    /// `None` without a sign-in.
    pub handle: Option<String>,
    pub requests: Vec<PublishRequest>,
    pub unread: u32,
    /// Why the account or its requests could not be read.
    pub problem: Option<String>,
}

/// A request to publish one version of a pack.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PublishRequest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub status: String,
    /// Such as `await_validation` or `respond_to_feedback`.
    pub next_step: String,
    pub repository: Option<String>,
    pub commit: Option<String>,
    pub reason: Option<String>,
    pub validation_error: Option<String>,
    pub unread: bool,
    pub updated_at: Option<String>,
    /// Only in the answer about one request.
    pub comments: Vec<PublishComment>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct PublishComment {
    pub author: String,
    pub text: String,
    pub at: Option<String>,
}

impl PublishOptions {
    fn check(&self) -> Result<(), String> {
        let path = self.path.as_str();
        let root = Path::new(path);
        if !root.is_absolute()
            || path.starts_with('\\')
            || path.starts_with("//")
            || path.chars().any(char::is_control)
            || !root.join("pack.toml").is_file()
        {
            return Err("Choose the absolute path of a local folder containing pack.toml.".into());
        }
        let texts = [&self.name, &self.version, &self.revision, &self.description];
        let is_wrong = |text: &String| text.len() > 2048 || text.chars().any(char::is_control);
        if texts.into_iter().flatten().any(is_wrong) {
            return Err("Each field takes one line of text.".into());
        }
        let is_safe = |url: &String| url.starts_with("https://") && safe_source(url);
        if self.registry_url.as_ref().is_some_and(|url| !is_safe(url)) {
            return Err(
                "The registry needs an HTTPS address without credentials or parameters.".into(),
            );
        }
        Ok(())
    }

    fn args(&self) -> Vec<String> {
        let options = [
            ("name", &self.name),
            ("version", &self.version),
            ("ref", &self.revision),
            ("description", &self.description),
            ("registry-url", &self.registry_url),
        ];
        let filled = options.into_iter().filter_map(|(name, value)| {
            let value = value.as_deref().map(str::trim)?;
            (!value.is_empty()).then(|| format!("--{name}={value}"))
        });
        let mut args: Vec<_> = filled.collect();
        if self.allow_unscoped_name {
            args.push("--allow-unscoped-name".into());
        }
        if !self.validate {
            args.push("--validate=false".into());
        }
        args
    }
}

/// The last words of gc, unless they contain an address with access data.
fn reason(stderr: &str) -> Option<String> {
    let mut lines = stderr.lines().map(str::trim);
    let line = lines.rfind(|line| !line.is_empty() && !line.contains(": warning: "))?;
    let has_access = |word: &str| word.contains("://") && word.contains('@');
    if line.split_whitespace().any(has_access) {
        return None;
    }
    let line = line.strip_prefix("gc pack registry ").unwrap_or(line);
    let text = line.split_once(": ").map_or(line, |(_, text)| text);
    Some(text.chars().take(1000).collect())
}

struct Answer {
    is_done: bool,
    text: String,
    reason: Option<String>,
}

impl GasCity {
    async fn publish(&self, args: &[&str]) -> Result<Answer, String> {
        let gc = self.install().await.path;
        let gc = gc.ok_or("Gas City is not installed.")?;
        let output = Host::Local(self.tools.clone())
            .gc_output(Some(Path::new(&gc)), None, args, GC_TIMEOUT)
            .await
            .map_err(|_| "Gas City gave no answer.")?;
        Ok(Answer {
            is_done: output.exit_code == Some(0),
            text: String::from_utf8_lossy(&output.stdout).into_owned(),
            reason: reason(&String::from_utf8_lossy(&output.stderr)),
        })
    }

    pub async fn publish_preview(&self, options: &PublishOptions) -> Result<String, String> {
        options.check()?;
        let own = options.args();
        let mut args = vec!["pack", "registry", "publish", "--dry-run"];
        args.extend(own.iter().map(String::as_str));
        args.extend(["--", &options.path]);
        let answer = self.publish(&args).await?;
        if !answer.is_done {
            let general = "Check pack.toml, the GitHub owner, and that your Git checkout is clean and pushed.";
            return Err(match answer.reason {
                Some(reason) => format!("Preview failed: {reason}"),
                None => format!("Preview failed. {general}"),
            });
        }
        let preview = answer.text;
        if !registry_of(&preview).is_some_and(|url| url.starts_with("https://") && safe_source(url))
        {
            return Err("Gas City did not report a safe HTTPS registry address.".into());
        }
        let is_dry = preview
            .trim_end()
            .ends_with("Dry run: publish request was not submitted.");
        if !is_dry || preview.len() > LONGEST {
            return Err("Unexpected publish preview from gc.".into());
        }
        Ok(preview)
    }

    pub async fn submit_publish(
        &self,
        options: &PublishOptions,
        reviewed: &str,
    ) -> Result<String, String> {
        let current = self.publish_preview(options).await?;
        if current != reviewed {
            return Err("The request changed. Preview the pack again before submitting.".into());
        }
        // The registry of the preview, also when the settings of Gas City change now.
        let registry = registry_of(&current).ok_or("Missing registry.")?;
        let options = PublishOptions {
            registry_url: Some(registry.to_owned()),
            ..options.clone()
        };
        let own = options.args();
        let mut args = vec!["pack", "registry", "publish"];
        args.extend(own.iter().map(String::as_str));
        args.extend(["--", &options.path]);
        let uncertain =
            "Submission could not be confirmed. Check your requests before trying again.";
        let answer = self.publish(&args).await.map_err(|_| uncertain)?;
        if answer.text.starts_with("Submitted publish request ") && answer.text.len() <= LONGEST {
            // The request also exists when its first check failed.
            return Ok(match answer.reason.filter(|_| !answer.is_done) {
                Some(reason) => format!("{}\n{reason}", answer.text.trim_end()),
                None => answer.text,
            });
        }
        let refused = [
            "authentication required",
            "minting credential",
            "registry rejected publish request",
        ];
        Err(match answer.reason {
            Some(reason) if refused.iter().any(|start| reason.starts_with(start)) => {
                format!("Nothing was submitted: {reason}")
            }
            _ => uncertain.into(),
        })
    }

    /// Asks the registry who is signed in, and for the requests of this account.
    pub async fn registry_account(
        &self,
        registry: Option<&str>,
    ) -> Result<RegistryAccount, String> {
        let url = registry_option(registry)?;
        let url = url.as_deref();
        let args: Vec<_> = ["pack", "registry", "whoami"]
            .into_iter()
            .chain(url)
            .collect();
        let answer = self.publish(&args).await?;
        let mut account = RegistryAccount {
            handle: None,
            requests: Vec::new(),
            unread: 0,
            problem: None,
        };
        let handle = answer.text.trim().strip_prefix('@');
        let handle = handle.and_then(|text| text.split_whitespace().next());
        let Some(handle) = handle.filter(|_| answer.is_done) else {
            let general = "Gas City could not read the account.";
            account.problem = Some(answer.reason.unwrap_or_else(|| general.into()));
            return Ok(account);
        };
        account.handle = Some(handle.to_owned());
        match self.registry_requests(None, url).await {
            Ok(json) => {
                let all = json["publishRequests"].as_array();
                account.requests = all.into_iter().flatten().filter_map(request).collect();
                let unread = json["unreadCount"].as_u64().unwrap_or_default();
                account.unread = u32::try_from(unread).unwrap_or(u32::MAX);
            }
            Err(problem) => account.problem = Some(problem),
        }
        Ok(account)
    }

    /// One request with the answers of the registry.
    pub async fn publish_request(
        &self,
        id: &str,
        registry: Option<&str>,
    ) -> Result<PublishRequest, String> {
        let is_plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_');
        if id.is_empty() || id.starts_with('-') || !id.chars().all(is_plain) {
            return Err("This is not the ID of a request.".into());
        }
        let url = registry_option(registry)?;
        let json = self.registry_requests(Some(id), url.as_deref()).await?;
        request(&json["publishRequest"]).ok_or_else(|| "The registry gave no request.".into())
    }

    async fn registry_requests(
        &self,
        id: Option<&str>,
        url: Option<&str>,
    ) -> Result<Value, String> {
        let args: Vec<_> = ["pack", "registry", "requests", "--json"]
            .into_iter()
            .chain(url)
            .chain(id)
            .collect();
        let failure = |GcFailure { message }| {
            reason(&message).unwrap_or_else(|| "Gas City could not read the requests.".into())
        };
        self.registry_json(&args).await.map_err(failure)
    }
}

fn registry_of(preview: &str) -> Option<&str> {
    preview.lines().next()?.strip_prefix("Registry: ")
}

fn registry_option(registry: Option<&str>) -> Result<Option<String>, String> {
    let url = registry.map(str::trim).filter(|url| !url.is_empty());
    match url {
        Some(url) if !url.starts_with("https://") || !safe_source(url) => {
            Err("The registry needs an HTTPS address without credentials or parameters.".into())
        }
        url => Ok(url.map(|url| format!("--registry-url={url}"))),
    }
}

fn request(json: &Value) -> Option<PublishRequest> {
    let text = |value: &Value| {
        let text = value.as_str().filter(|text| !text.is_empty());
        text.map(str::to_owned)
    };
    let comments = json["comments"].as_array().into_iter().flatten();
    Some(PublishRequest {
        id: text(&json["id"])?,
        name: text(&json["requestedName"])?,
        version: text(&json["requestedVersion"]).unwrap_or_default(),
        status: text(&json["status"]).unwrap_or_default(),
        next_step: text(&json["nextStep"]).unwrap_or_default(),
        repository: text(&json["repository"]["fullName"]),
        commit: text(&json["commit"]),
        reason: text(&json["statusReason"]),
        validation_error: text(&json["validationError"]),
        unread: json["unread"] == true,
        updated_at: text(&json["updatedAt"]),
        comments: comments
            .filter_map(|comment| {
                Some(PublishComment {
                    author: text(&comment["authorHandle"])?,
                    text: text(&comment["body"])?,
                    at: text(&comment["createdAt"]),
                })
            })
            .collect(),
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::gascity::LocalTools;

    const PROGRAM: &str = r#"#!/bin/sh
echo "$*" >> "$GC_HOME/calls"
request='{"id":"r1","requestedName":"me/tool","requestedVersion":"1.0.0","status":"pending","nextStep":"respond_to_feedback","repository":{"fullName":"me/tools"},"packPath":"tool","commit":"abc","statusReason":"","unread":true,"createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-02T00:00:00Z"'
case "$*" in
  "version --json") echo '{"version":"1.5.3"}' ;;
  "pack registry whoami --registry-url=https://off.example.org") echo 'gc pack registry whoami: not logged in; run `gc pack registry login`' >&2; exit 1 ;;
  "pack registry whoami --registry-url=https://odd.example.org") echo 'gc pack registry whoami: checking https://me:secret@odd.example.org' >&2; exit 1 ;;
  "pack registry whoami") echo '@me (u1)' ;;
  "pack registry requests --json") echo "{\"publishRequests\":[$request}],\"unreadCount\":1}" ;;
  "pack registry requests --json r1") echo "{\"publishRequest\":$request,\"validationError\":\"no license\",\"comments\":[{\"id\":\"c1\",\"authorHandle\":\"registry\",\"authorRole\":\"registry\",\"body\":\"Add a license\",\"createdAt\":\"2026-01-02T00:00:00Z\"}]}}" ;;
  *"--name=dirty"*) echo 'gc pack registry publish: working tree has uncommitted or untracked changes' >&2; exit 1 ;;
  *"publish --dry-run "*) echo 'Registry: https://registry.example.org'; echo "Pack: $*"; echo 'Dry run: publish request was not submitted.' ;;
  *"--name=login"*) echo 'gc pack registry publish: authentication required; run `gc pack registry login`' >&2; exit 1 ;;
  *"--name=lost"*) echo 'gc pack registry publish: submitting publish request: timeout' >&2; exit 1 ;;
  *"--name=unlicensed"*) echo 'Submitted publish request r2 to x'; echo 'gc pack registry publish: validation failed: no license' >&2; exit 1 ;;
  *) echo 'Submitted publish request r1 to https://registry.example.org' ;;
esac
"#;

    fn setup() -> (tempfile::TempDir, GasCity, PublishOptions) {
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(temp.path().join("pack.toml"), "[pack]").unwrap();
        let program = temp.path().join("gc");
        crate::test_programs::write_program(&program, PROGRAM);
        let gas = GasCity::new(LocalTools {
            gc_home: Some(temp.path().to_owned()),
            gc: Some(program),
        });
        let options = PublishOptions {
            path: temp.path().to_string_lossy().into_owned(),
            validate: true,
            ..PublishOptions::default()
        };
        (temp, gas, options)
    }

    #[tokio::test]
    async fn every_option_is_part_of_the_preview_and_of_the_submission() {
        let (temp, gas, options) = setup();
        let options = PublishOptions {
            name: Some("me/tool".into()),
            version: Some("1.0.0".into()),
            revision: Some("v1".into()),
            description: Some("--dry-run=false".into()),
            registry_url: Some("https://registry.example.org".into()),
            allow_unscoped_name: true,
            validate: false,
            ..options
        };
        let own = "--name=me/tool --version=1.0.0 --ref=v1 --description=--dry-run=false \
                   --registry-url=https://registry.example.org --allow-unscoped-name --validate=false";
        let preview = gas.publish_preview(&options).await.unwrap();
        assert!(preview.contains(&format!("publish --dry-run {own} -- {}", options.path)));
        let changed = gas.submit_publish(&options, "other").await;
        assert!(changed.unwrap_err().contains("changed"));
        let done = gas.submit_publish(&options, &preview).await.unwrap();
        assert!(done.starts_with("Submitted publish request r1"));
        let calls = std::fs::read_to_string(temp.path().join("calls")).unwrap();
        let submitted = calls.lines().filter(|line| {
            line.starts_with("pack registry publish") && !line.contains("publish --dry-run")
        });
        let line = format!("pack registry publish {own} -- {}", options.path);
        assert_eq!(submitted.collect::<Vec<_>>(), [line]);
    }

    #[tokio::test]
    async fn unsafe_values_never_reach_gas_city() {
        let (temp, gas, options) = setup();
        let with = |change: fn(&mut PublishOptions)| {
            let mut options = options.clone();
            change(&mut options);
            options
        };
        for wrong in [
            with(|one| one.path = "--help".into()),
            with(|one| one.name = Some("a\nb".into())),
            with(|one| one.registry_url = Some("http://registry.example.org".into())),
            with(|one| one.registry_url = Some("https://a:b@registry.example.org".into())),
        ] {
            assert!(gas.publish_preview(&wrong).await.is_err());
        }
        assert!(gas.publish_request("--help", None).await.is_err());
        assert!(gas
            .registry_account(Some("http://a.example"))
            .await
            .is_err());
        assert!(!temp.path().join("calls").exists());
    }

    #[tokio::test]
    async fn a_failure_says_whether_something_was_submitted() {
        let (_temp, gas, options) = setup();
        let named = |name: &str| PublishOptions {
            name: Some(name.into()),
            ..options.clone()
        };
        let dirty = gas.publish_preview(&named("dirty")).await.unwrap_err();
        assert_eq!(
            dirty,
            "Preview failed: working tree has uncommitted or untracked changes"
        );
        let submit = |name: &'static str| {
            let (gas, options) = (&gas, named(name));
            async move {
                let preview = gas.publish_preview(&options).await.unwrap();
                gas.submit_publish(&options, &preview).await
            }
        };
        let login = submit("login").await.unwrap_err();
        assert!(login.starts_with("Nothing was submitted: authentication required"));
        assert!(submit("lost")
            .await
            .unwrap_err()
            .contains("not be confirmed"));
        assert!(submit("unlicensed").await.unwrap().ends_with("no license"));
    }

    #[tokio::test]
    async fn the_account_and_its_requests_are_read() {
        let (_temp, gas, _) = setup();
        let account = gas.registry_account(None).await.unwrap();
        assert_eq!((account.handle.as_deref(), account.unread), (Some("me"), 1));
        assert_eq!(account.requests[0].next_step, "respond_to_feedback");
        assert_eq!(account.requests[0].reason, None);
        let one = gas.publish_request("r1", None).await.unwrap();
        assert_eq!(one.validation_error.as_deref(), Some("no license"));
        assert_eq!(one.comments[0].text, "Add a license");
        let off = gas.registry_account(Some("https://off.example.org")).await;
        let off = off.unwrap();
        assert_eq!(off.handle, None);
        assert!(off.problem.unwrap().starts_with("not logged in"));
        let odd = gas.registry_account(Some("https://odd.example.org")).await;
        assert!(!odd.unwrap().problem.unwrap().contains("secret"));
    }
}
