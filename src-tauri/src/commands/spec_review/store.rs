//! Stores reviews of OpenSpec changes in the app's data folder, one file per change.
//!
//! Every update is applied to the file as it is on disk under a lock, so two windows (or
//! two copies of the app) cannot overwrite each other's work.
use std::collections::BTreeMap;
use std::fs::File;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, Manager};

use super::{blocking, check_change_name, hex_hash, write_atomically};
use crate::openspec_home;

/// The text of a requirement at the moment someone accepted it.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct Acceptance {
    /// Hash of the reviewed text, computed by the frontend.
    pub hash: String,
    pub text: String,
    /// Seconds since 1970.
    pub at: u32,
}

/// Exact text selection anchor inside an OpenSpec artifact, used for inline
/// comments and stale/re-anchor detection when an agent revises the file.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SelectionAnchor {
    pub path: String,
    pub quote: String,
    #[serde(default)]
    pub prefix: String,
    #[serde(default)]
    pub suffix: String,
    pub line_start: u32,
    pub line_end: u32,
}

#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type,
)]
#[serde(rename_all = "snake_case")]
pub enum ReviewLoopState {
    #[default]
    Open,
    Approved,
    Ended,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ReviewBatch {
    pub id: u32,
    pub submitted_at: u32,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub comment_ids: Vec<String>,
    #[serde(default)]
    pub end_after: bool,
    /// `"pending"` | `"working"` | `"replied"`
    #[serde(default = "default_batch_status")]
    pub agent_status: String,
    #[serde(default)]
    pub agent_reply: Option<String>,
    #[serde(default)]
    pub replied_at: Option<u32>,
}

fn default_batch_status() -> String {
    "pending".to_string()
}

fn default_next_batch_id() -> u32 {
    1
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ReviewComment {
    pub id: String,
    /// Key of the requirement, chosen by the frontend.
    pub requirement: String,
    /// Name of the example the comment is about. `None` for the whole requirement.
    pub scenario: Option<String>,
    pub body: String,
    pub created_at: u32,
    pub resolved: bool,
    /// Optional inline text selection anchor inside a Markdown artifact.
    #[serde(default)]
    pub anchor: Option<SelectionAnchor>,
    /// Batch id this comment was submitted in (`None` while still editable/drafted).
    #[serde(default)]
    pub batch_id: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SpecReview {
    /// Accepted requirements by key.
    #[serde(default)]
    pub accepted: BTreeMap<String, Acceptance>,
    #[serde(default)]
    pub comments: Vec<ReviewComment>,
    #[serde(default)]
    pub review_state: ReviewLoopState,
    #[serde(default = "default_next_batch_id")]
    pub next_batch_id: u32,
    #[serde(default)]
    pub batches: Vec<ReviewBatch>,
    /// Artifact path -> text captured when the latest batch was submitted,
    /// powering "What changed" revision diffs after an agent revises the change.
    #[serde(default)]
    pub artifact_snapshots: BTreeMap<String, String>,
}

impl Default for SpecReview {
    fn default() -> Self {
        Self {
            accepted: BTreeMap::new(),
            comments: Vec::new(),
            review_state: ReviewLoopState::Open,
            next_batch_id: 1,
            batches: Vec::new(),
            artifact_snapshots: BTreeMap::new(),
        }
    }
}

/// One change to a review.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum ReviewUpdate {
    /// Accept a requirement, restore an earlier acceptance, or withdraw it with `None`.
    SetAcceptance {
        requirement: String,
        acceptance: Option<Acceptance>,
    },
    AddComment {
        requirement: String,
        scenario: Option<String>,
        body: String,
    },
    AddSelectionComment {
        requirement: String,
        anchor: SelectionAnchor,
        body: String,
    },
    ReanchorComment {
        id: String,
        anchor: SelectionAnchor,
    },
    EditComment {
        id: String,
        body: String,
    },
    ResolveComment {
        id: String,
        resolved: bool,
    },
    DeleteComment {
        id: String,
    },
    /// Submit all unbatched comments (and optional general summary) to the agent loop.
    SubmitReviewBatch {
        summary: Option<String>,
        end_after: bool,
        snapshots: BTreeMap<String, String>,
    },
    SetReviewState {
        state: ReviewLoopState,
    },
    RecordAgentReply {
        batch_id: u32,
        status: String,
        reply: Option<String>,
    },
    /// A requirement got a new name in the app. Its review moves along.
    RenameRequirement {
        from: String,
        to: String,
    },
}

/// A review, and what went wrong reading it.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct StoredReview {
    pub review: SpecReview,
    /// Set when the stored file was damaged. It names the copy that was kept.
    pub damaged_copy: Option<String>,
}

const FORMAT: u32 = 1;

#[derive(serde::Serialize, serde::Deserialize)]
struct ReviewFile {
    format: u32,
    project: String,
    change: String,
    #[serde(flatten)]
    review: SpecReview,
}

/// Payload of `spec_review_changed`.
#[derive(Debug, Clone, serde::Serialize)]
struct ReviewChanged<'a> {
    project: &'a str,
    change: &'a str,
}

fn now() -> u32 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_secs().min(u32::MAX.into()) as u32)
}

/// Reviews of one project below the app's data folder.
struct ReviewStore {
    dir: PathBuf,
    project: String,
}

impl ReviewStore {
    fn new(app_data: &Path, project: &str) -> Self {
        let project = project.trim_end_matches(['/', '\\']);
        Self {
            dir: app_data
                .join("spec-reviews")
                .join(&hex_hash(project.as_bytes())[..16]),
            project: project.into(),
        }
    }

    /// Hashed, because a change name may be too long or reserved on some systems.
    fn path(&self, change: &str) -> PathBuf {
        self.dir
            .join(format!("{}.json", &hex_hash(change.as_bytes())[..16]))
    }

    /// Hold the returned file while reading and writing. Dropping it releases the lock.
    fn lock(&self) -> Result<File, String> {
        let open = || {
            std::fs::create_dir_all(&self.dir)?;
            let file = std::fs::OpenOptions::new()
                .read(true)
                .write(true)
                .create(true)
                .truncate(false)
                .open(self.dir.join(".lock"))?;
            file.lock()?;
            Ok(file)
        };
        open().map_err(|error: std::io::Error| format!("Cannot open the stored reviews: {error}"))
    }

    /// Call with the lock held: a damaged file is moved aside.
    fn load(&self, change: &str) -> Result<StoredReview, String> {
        let path = self.path(change);
        let bytes = match std::fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(StoredReview {
                    review: SpecReview::default(),
                    damaged_copy: None,
                })
            }
            Err(error) => return Err(format!("Cannot read the stored review: {error}")),
        };
        let format = serde_json::from_slice::<serde_json::Value>(&bytes)
            .ok()
            .and_then(|value| value["format"].as_u64());
        if format.is_some_and(|format| format > u64::from(FORMAT)) {
            return Err(
                "This review was saved by a newer version of BeadSpec+. Update the app to open it."
                    .into(),
            );
        }
        match serde_json::from_slice::<ReviewFile>(&bytes) {
            Ok(file) => Ok(StoredReview {
                review: file.review,
                damaged_copy: None,
            }),
            Err(_) => {
                let copy = path.with_extension(format!("damaged-{}.json", now()));
                std::fs::rename(&path, &copy)
                    .map_err(|error| format!("The stored review is damaged: {error}"))?;
                Ok(StoredReview {
                    review: SpecReview::default(),
                    damaged_copy: Some(copy.to_string_lossy().into_owned()),
                })
            }
        }
    }

    fn save(&self, change: &str, review: SpecReview) -> Result<(), String> {
        let file = ReviewFile {
            format: FORMAT,
            project: self.project.clone(),
            change: change.into(),
            review,
        };
        let json = serde_json::to_vec_pretty(&file).map_err(|error| error.to_string())?;
        write_atomically(&self.path(change), &json)
            .map_err(|error| format!("Cannot store the review: {error}"))
    }

    fn get(&self, change: &str) -> Result<StoredReview, String> {
        if !self.path(change).exists() {
            return Ok(StoredReview {
                review: SpecReview::default(),
                damaged_copy: None,
            });
        }
        let _lock = self.lock()?;
        self.load(change)
    }

    fn update(&self, change: &str, update: ReviewUpdate) -> Result<StoredReview, String> {
        let _lock = self.lock()?;
        let mut stored = self.load(change)?;
        apply(&mut stored.review, update)?;
        self.save(change, stored.review.clone())?;
        Ok(stored)
    }

    /// Keep the review when a change gets another folder name, as archiving does.
    fn rename(&self, from: &str, to: &str) -> Result<(), String> {
        if from == to || !self.path(from).exists() {
            return Ok(());
        }
        let _lock = self.lock()?;
        let review = self.load(from)?.review;
        self.save(to, review)?;
        if self.path(from) != self.path(to) {
            match std::fs::remove_file(self.path(from)) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.to_string()),
            }
        }
        Ok(())
    }
}

/// Never reused, so an old window cannot edit a different comment by its id.
fn new_comment_id(review: &SpecReview) -> String {
    let mut id = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_nanos());
    loop {
        let text = format!("{id:x}");
        if review.comments.iter().all(|comment| comment.id != text) {
            return text;
        }
        id += 1;
    }
}

fn apply(review: &mut SpecReview, update: ReviewUpdate) -> Result<(), String> {
    fn text(body: String) -> Result<String, String> {
        let body = body.trim();
        if body.is_empty() {
            Err("A comment cannot be empty".into())
        } else {
            Ok(body.into())
        }
    }
    fn comment<'a>(review: &'a mut SpecReview, id: &str) -> Result<&'a mut ReviewComment, String> {
        review
            .comments
            .iter_mut()
            .find(|comment| comment.id == id)
            .ok_or_else(|| "This comment was deleted in another window".into())
    }

    match update {
        ReviewUpdate::SetAcceptance {
            requirement,
            acceptance: Some(acceptance),
        } => {
            review.accepted.insert(requirement, acceptance);
        }
        ReviewUpdate::SetAcceptance {
            requirement,
            acceptance: None,
        } => {
            review.accepted.remove(&requirement);
        }
        ReviewUpdate::AddComment {
            requirement,
            scenario,
            body,
        } => {
            review.comments.push(ReviewComment {
                id: new_comment_id(review),
                requirement,
                scenario,
                body: text(body)?,
                created_at: now(),
                resolved: false,
                anchor: None,
                batch_id: None,
            });
        }
        ReviewUpdate::AddSelectionComment {
            requirement,
            anchor,
            body,
        } => {
            if anchor.quote.trim().is_empty() || anchor.quote.len() > 10_000 {
                return Err("Selection quote must be between 1 and 10,000 characters".into());
            }
            let body = text(body)?;
            if body.len() > 10_000 {
                return Err("Comment exceeds the 10,000-character limit".into());
            }
            review.comments.push(ReviewComment {
                id: new_comment_id(review),
                requirement,
                scenario: None,
                body,
                created_at: now(),
                resolved: false,
                anchor: Some(anchor),
                batch_id: None,
            });
        }
        ReviewUpdate::ReanchorComment { id, anchor } => {
            comment(review, &id)?.anchor = Some(anchor);
        }
        ReviewUpdate::EditComment { id, body } => comment(review, &id)?.body = text(body)?,
        ReviewUpdate::ResolveComment { id, resolved } => comment(review, &id)?.resolved = resolved,
        ReviewUpdate::DeleteComment { id } => review.comments.retain(|comment| comment.id != id),
        ReviewUpdate::SubmitReviewBatch {
            summary,
            end_after,
            snapshots,
        } => {
            let clean_summary = summary
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            if let Some(ref s) = clean_summary {
                if s.len() > 10_000 {
                    return Err("Review summary exceeds the 10,000-character limit".into());
                }
            }
            let batch_id = review.next_batch_id.max(1);
            let mut comment_ids = Vec::new();
            for item in &mut review.comments {
                if item.batch_id.is_none() && !item.resolved {
                    item.batch_id = Some(batch_id);
                    comment_ids.push(item.id.clone());
                }
            }
            if comment_ids.is_empty() && clean_summary.is_none() {
                return Err("Add a comment or message before submitting a batch".into());
            }
            review.next_batch_id = batch_id.saturating_add(1);
            review.batches.push(ReviewBatch {
                id: batch_id,
                submitted_at: now(),
                summary: clean_summary,
                comment_ids,
                end_after,
                agent_status: "pending".into(),
                agent_reply: None,
                replied_at: None,
            });
            if !snapshots.is_empty() {
                review.artifact_snapshots = snapshots;
            }
            if end_after {
                review.review_state = ReviewLoopState::Ended;
            }
        }
        ReviewUpdate::SetReviewState { state } => {
            review.review_state = state;
        }
        ReviewUpdate::RecordAgentReply {
            batch_id,
            status,
            reply,
        } => {
            let batch = review
                .batches
                .iter_mut()
                .find(|b| b.id == batch_id)
                .ok_or_else(|| format!("Review batch #{batch_id} was not found"))?;
            let normalized = match status.as_str() {
                "pending" | "working" | "replied" => status,
                other => return Err(format!("Unsupported agent batch status '{other}'")),
            };
            batch.agent_status = normalized;
            if let Some(reply_text) = reply
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
            {
                batch.agent_reply = Some(reply_text);
                batch.replied_at = Some(now());
            }
        }
        ReviewUpdate::RenameRequirement { from, to } => {
            if let Some(acceptance) = review.accepted.remove(&from) {
                review.accepted.insert(to.clone(), acceptance);
            }
            for comment in &mut review.comments {
                if comment.requirement == from {
                    comment.requirement.clone_from(&to);
                }
            }
        }
    }
    Ok(())
}

/// The reviews of the changes in a planning home, so that projects share those of a store.
fn store(app: &AppHandle, folder: &str) -> Result<ReviewStore, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Cannot find the app's data folder: {error}"))?;
    Ok(ReviewStore::new(&app_data, folder))
}

/// Move the review of a change that was just archived. `folder` is its planning home.
pub(super) fn follow_archived_change(
    app: &AppHandle,
    folder: &str,
    from: &str,
    to: &str,
) -> Result<(), String> {
    store(app, folder)?.rename(from, to)
}

/// Read the stored review of a change. A change without one has an empty review.
#[tauri::command]
pub async fn get_spec_review(
    app: AppHandle,
    project_path: String,
    change: String,
) -> Result<StoredReview, String> {
    check_change_name(&change)?;
    let store = store(&app, &openspec_home::folder(&project_path).await?)?;
    blocking(move || store.get(&change)).await
}

/// Apply one update to a review and return the result.
#[tauri::command]
pub async fn update_spec_review(
    app: AppHandle,
    project_path: String,
    change: String,
    update: ReviewUpdate,
) -> Result<StoredReview, String> {
    check_change_name(&change)?;
    let store = store(&app, &openspec_home::folder(&project_path).await?)?;
    let name = change.clone();
    let stored = blocking(move || store.update(&name, update)).await?;
    app.emit(
        "spec_review_changed",
        ReviewChanged {
            project: &project_path,
            change: &change,
        },
    )
    .ok();
    Ok(stored)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open(dir: &tempfile::TempDir) -> ReviewStore {
        ReviewStore::new(dir.path(), "/work/harbor")
    }

    fn accept(requirement: &str, text: &str) -> ReviewUpdate {
        ReviewUpdate::SetAcceptance {
            requirement: requirement.into(),
            acceptance: Some(Acceptance {
                hash: format!("hash of {text}"),
                text: text.into(),
                at: 7,
            }),
        }
    }

    fn comment(body: &str) -> ReviewUpdate {
        ReviewUpdate::AddComment {
            requirement: "auth\nLogin".into(),
            scenario: Some("Wrong password".into()),
            body: body.into(),
        }
    }

    #[test]
    fn a_review_survives_reopening_and_is_separate_per_project_and_change() {
        let dir = tempfile::tempdir().unwrap();
        open(&dir)
            .update("add-login", accept("auth\nLogin", "text"))
            .unwrap();
        open(&dir)
            .update("add-login", comment(" Too vague \n"))
            .unwrap();

        let review = open(&dir).get("add-login").unwrap().review;
        assert_eq!(review.accepted["auth\nLogin"].text, "text");
        assert_eq!(review.comments[0].body, "Too vague");
        // A trailing slash is the same project.
        let same = ReviewStore::new(dir.path(), "/work/harbor/");
        assert_eq!(same.get("add-login").unwrap().review, review);
        let other = ReviewStore::new(dir.path(), "ssh://host/work/harbor");
        assert_eq!(
            other.get("add-login").unwrap().review,
            SpecReview::default()
        );
        assert_eq!(
            open(&dir).get("other").unwrap().review,
            SpecReview::default()
        );
    }

    #[test]
    fn acceptances_can_be_withdrawn_and_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let store = open(&dir);
        store.update("c", accept("a", "one")).unwrap();
        store.update("c", accept("a", "two")).unwrap();
        assert_eq!(store.get("c").unwrap().review.accepted["a"].text, "two");
        let withdraw = ReviewUpdate::SetAcceptance {
            requirement: "a".into(),
            acceptance: None,
        };
        assert!(store
            .update("c", withdraw)
            .unwrap()
            .review
            .accepted
            .is_empty());
    }

    #[test]
    fn comments_can_be_edited_resolved_and_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let store = open(&dir);
        for body in ["one", "two", "three"] {
            store.update("c", comment(body)).unwrap();
        }
        let comments = store.get("c").unwrap().review.comments;
        let [one, two, three] = [0, 1, 2].map(|i| comments[i].id.clone());
        store
            .update("c", ReviewUpdate::DeleteComment { id: one.clone() })
            .unwrap();
        let resolve = ReviewUpdate::ResolveComment {
            id: two,
            resolved: true,
        };
        store.update("c", resolve).unwrap();
        let edit = ReviewUpdate::EditComment {
            id: three,
            body: "3".into(),
        };
        let review = store.update("c", edit).unwrap().review;
        let comments: Vec<_> = review
            .comments
            .iter()
            .map(|c| (c.body.as_str(), c.resolved))
            .collect();
        assert_eq!(comments, [("two", true), ("3", false)]);

        assert!(store.update("c", comment(" ")).is_err());
        let gone = ReviewUpdate::EditComment {
            id: one,
            body: "x".into(),
        };
        assert!(store.update("c", gone).is_err());
        assert_eq!(store.get("c").unwrap().review, review);
    }

    #[test]
    fn a_review_follows_renamed_requirements_and_archived_changes() {
        let dir = tempfile::tempdir().unwrap();
        let store = open(&dir);
        store.update("c", accept("auth\nLogin", "text")).unwrap();
        store.update("c", comment("hm")).unwrap();
        let rename = ReviewUpdate::RenameRequirement {
            from: "auth\nLogin".into(),
            to: "auth\nSign in".into(),
        };
        let review = store.update("c", rename).unwrap().review;
        assert_eq!(
            review.accepted.keys().collect::<Vec<_>>(),
            ["auth\nSign in"]
        );
        assert_eq!(review.comments[0].requirement, "auth\nSign in");

        store.rename("c", "2026-12-23-c").unwrap();
        assert_eq!(store.get("2026-12-23-c").unwrap().review, review);
        assert_eq!(store.get("c").unwrap().review, SpecReview::default());
        store.rename("2026-12-23-c", "2026-12-23-c").unwrap();
        assert_eq!(store.get("2026-12-23-c").unwrap().review, review);
        store.rename("never reviewed", "x").unwrap();
    }

    #[test]
    fn a_damaged_file_is_kept_and_the_review_starts_over() {
        let dir = tempfile::tempdir().unwrap();
        let store = open(&dir);
        store.update("c", accept("a", "one")).unwrap();
        std::fs::write(store.path("c"), "{\"format\":1,\"acc").unwrap();

        let stored = store.update("c", accept("b", "two")).unwrap();
        assert_eq!(stored.review.accepted.keys().collect::<Vec<_>>(), ["b"]);
        let copy = std::fs::read_to_string(stored.damaged_copy.unwrap()).unwrap();
        assert_eq!(copy, "{\"format\":1,\"acc");
        assert_eq!(store.get("c").unwrap().damaged_copy, None);
    }

    #[test]
    fn a_file_from_a_newer_version_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let store = open(&dir);
        store.update("c", accept("a", "one")).unwrap();
        std::fs::write(store.path("c"), "{\"format\":2,\"accepted\":[]}").unwrap();
        assert!(store.get("c").unwrap_err().contains("newer version"));
        assert!(store.update("c", accept("a", "two")).is_err());
        assert_eq!(
            std::fs::read_to_string(store.path("c")).unwrap(),
            "{\"format\":2,\"accepted\":[]}"
        );
    }

    #[test]
    fn windows_that_write_at_once_lose_nothing() {
        let dir = tempfile::tempdir().unwrap();
        std::thread::scope(|scope| {
            for window in 0..4 {
                let store = open(&dir);
                scope.spawn(move || {
                    for i in 0..15 {
                        store
                            .update("c", accept(&format!("{window}-{i}"), "text"))
                            .unwrap();
                        store.update("c", comment("note")).unwrap();
                    }
                });
            }
        });
        let review = open(&dir).get("c").unwrap().review;
        assert_eq!(review.accepted.len(), 60);
        let ids: std::collections::HashSet<_> = review.comments.iter().map(|c| &c.id).collect();
        assert_eq!(ids.len(), 60);
    }

    #[test]
    fn selection_comments_batches_reanchor_and_agent_replies_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let store = open(&dir);
        let anchor = SelectionAnchor {
            path: "proposal.md".into(),
            quote: "Must stay local".into(),
            prefix: "## Security\n".into(),
            suffix: " on loopback.".into(),
            line_start: 4,
            line_end: 4,
        };
        let stored = store
            .update(
                "add-loop",
                ReviewUpdate::AddSelectionComment {
                    requirement: "proposal.md".into(),
                    anchor: anchor.clone(),
                    body: "Mention 127.0.0.1 explicitly.".into(),
                },
            )
            .unwrap();
        assert_eq!(stored.review.comments.len(), 1);
        let cid = stored.review.comments[0].id.clone();
        assert_eq!(stored.review.comments[0].anchor, Some(anchor));
        assert_eq!(stored.review.comments[0].batch_id, None);

        let mut snapshots = BTreeMap::new();
        snapshots.insert(
            "proposal.md".into(),
            "## Security\nMust stay local on loopback.\n".into(),
        );
        let stored = store
            .update(
                "add-loop",
                ReviewUpdate::SubmitReviewBatch {
                    summary: Some("Clarify loopback binding".into()),
                    end_after: false,
                    snapshots,
                },
            )
            .unwrap();
        assert_eq!(stored.review.batches.len(), 1);
        assert_eq!(stored.review.batches[0].id, 1);
        assert_eq!(stored.review.batches[0].comment_ids, vec![cid.clone()]);
        assert_eq!(stored.review.batches[0].agent_status, "pending");
        assert_eq!(stored.review.comments[0].batch_id, Some(1));
        assert!(stored.review.artifact_snapshots.contains_key("proposal.md"));

        let stored = store
            .update(
                "add-loop",
                ReviewUpdate::RecordAgentReply {
                    batch_id: 1,
                    status: "replied".into(),
                    reply: Some("Updated proposal.md to specify 127.0.0.1.".into()),
                },
            )
            .unwrap();
        assert_eq!(stored.review.batches[0].agent_status, "replied");
        assert!(stored.review.batches[0].replied_at.is_some());

        let new_anchor = SelectionAnchor {
            path: "proposal.md".into(),
            quote: "Must stay local on 127.0.0.1".into(),
            prefix: "## Security\n".into(),
            suffix: ".".into(),
            line_start: 5,
            line_end: 5,
        };
        let stored = store
            .update(
                "add-loop",
                ReviewUpdate::ReanchorComment {
                    id: cid,
                    anchor: new_anchor.clone(),
                },
            )
            .unwrap();
        assert_eq!(stored.review.comments[0].anchor, Some(new_anchor));

        let stored = store
            .update(
                "add-loop",
                ReviewUpdate::SetReviewState {
                    state: ReviewLoopState::Approved,
                },
            )
            .unwrap();
        assert_eq!(stored.review.review_state, ReviewLoopState::Approved);
    }
}
