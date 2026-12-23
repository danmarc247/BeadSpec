use crate::ruflo::{key_part, Ruflo};
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::State;

const MAX_REVIEWS: usize = 200;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub enum ReviewKind {
    PrReview,
    CodeReview,
    SecurityReview,
    Unknown,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ReviewEntry {
    pub key: String,
    pub kind: ReviewKind,
    pub kind_raw: String,
    pub branch: Option<String>,
    pub pr: Option<String>,
    pub task_id: Option<String>,
    pub title: String,
    pub ts_epoch: Option<f64>,
    pub body: String,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "scope", content = "value")]
pub enum ReviewScope {
    Branch(String),
    Pr(String),
    TaskId(String),
    All,
}

fn review_kind(raw: &str) -> ReviewKind {
    match raw {
        "pr-review" => ReviewKind::PrReview,
        "code-review" => ReviewKind::CodeReview,
        "security-review" => ReviewKind::SecurityReview,
        _ => ReviewKind::Unknown,
    }
}

pub(crate) fn parse_review_key(key: &str, body: String) -> Option<ReviewEntry> {
    let part = |name| key_part(key, name).map(ToOwned::to_owned);
    let kind_raw = part("review")?;
    let title = part("title")
        .map(|title| title.replace('_', " "))
        .unwrap_or_else(|| {
            body.lines()
                .next()
                .unwrap_or("Review")
                .chars()
                .take(80)
                .collect()
        });
    Some(ReviewEntry {
        key: key.to_string(),
        kind: review_kind(&kind_raw),
        kind_raw,
        branch: part("branch"),
        pr: part("pr"),
        task_id: part("issue").or_else(|| part("task")),
        title,
        ts_epoch: key_part(key, "ts").and_then(|ts| ts.parse().ok()),
        body,
    })
}

fn matches_scope(entry: &ReviewEntry, scope: &ReviewScope) -> bool {
    match scope {
        ReviewScope::Branch(branch) => entry.branch.as_deref() == Some(branch.as_str()),
        ReviewScope::Pr(pr) => entry.pr.as_deref() == Some(pr.as_str()),
        ReviewScope::TaskId(task_id) => entry.task_id.as_deref() == Some(task_id.as_str()),
        ReviewScope::All => true,
    }
}

/// The newest reviews among the notes of a project.
async fn read_reviews(
    ruflo: &Ruflo,
    wanted: impl Fn(&ReviewEntry) -> bool,
) -> Result<Vec<ReviewEntry>, String> {
    let is_wanted = |key: &str| parse_review_key(key, String::new()).is_some_and(|r| wanted(&r));
    let notes = ruflo
        .notes_with_text(MAX_REVIEWS, |entry| is_wanted(&entry.key))
        .await?;
    let mut reviews: Vec<ReviewEntry> = notes
        .into_iter()
        .filter_map(|(entry, text)| {
            let mut review = parse_review_key(&entry.key, text)?;
            review.ts_epoch = review
                .ts_epoch
                .or_else(|| entry.updated_at.map(|ms| ms / 1000.0));
            Some(review)
        })
        .collect();
    reviews.sort_by(|a, b| {
        b.ts_epoch
            .unwrap_or(0.0)
            .total_cmp(&a.ts_epoch.unwrap_or(0.0))
    });
    Ok(reviews)
}

#[tauri::command]
#[specta::specta]
pub async fn list_reviews(
    project_path: String,
    scope: ReviewScope,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<Vec<ReviewEntry>, String> {
    let ruflo = Ruflo::for_project(&project_path, &settings)?;
    read_reviews(&ruflo, |review| matches_scope(review, &scope)).await
}

#[tauri::command]
#[specta::specta]
pub async fn get_review(
    project_path: String,
    key: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ReviewEntry, String> {
    let ruflo = Ruflo::for_project(&project_path, &settings)?;
    let found = read_reviews(&ruflo, |review| review.key == key).await?;
    found
        .into_iter()
        .next()
        .ok_or_else(|| format!("Review not found: {key}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn review_key_parses() {
        let entry = parse_review_key(
            "branch:feat|review:code-review|branch:feat/x|pr:42|ts:10",
            "Body".into(),
        )
        .unwrap();
        assert_eq!(entry.kind, ReviewKind::CodeReview);
        assert_eq!(entry.branch.as_deref(), Some("feat/x"));
        assert_eq!(entry.pr.as_deref(), Some("42"));
    }

    #[test]
    fn review_key_requires_review_segment() {
        assert!(parse_review_key("branch:x|ts:1", "Body".into()).is_none());
    }

    #[test]
    fn branch_scope_filters() {
        let entry = parse_review_key("review:code-review|branch:a|ts:1", "Body".into()).unwrap();
        assert!(matches_scope(&entry, &ReviewScope::Branch("a".into())));
        assert!(!matches_scope(&entry, &ReviewScope::Branch("b".into())));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn reads_reviews_with_old_and_new_keys_from_the_project() {
        let fake = crate::ruflo::fake::FakeRuflo::new();
        fake.notes(&[
            ("branch:main,review:code-review,branch:a,ts:20", "New"),
            ("branch:a,type:note", "No review"),
            ("branch:main|review:pr-review|branch:a|pr:4|ts:30", "Old"),
            ("review:code-review,branch:b", "Other branch"),
        ]);
        let scope = ReviewScope::Branch("a".into());
        let reviews = read_reviews(&fake.ruflo, |r| matches_scope(r, &scope))
            .await
            .unwrap();
        let bodies: Vec<_> = reviews.iter().map(|r| r.body.as_str()).collect();
        assert_eq!(bodies, ["Old", "New"]);

        // Without a time in the key, the time of the note counts.
        let other = read_reviews(&fake.ruflo, |r| r.branch.as_deref() == Some("b"))
            .await
            .unwrap();
        assert_eq!(other[0].ts_epoch, Some(1_798_046_856.99));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_failing_ruflo_is_not_an_empty_list() {
        let fake = crate::ruflo::fake::FakeRuflo::new();
        fake.answer("list.error", "[ERROR] database is locked");
        let error = read_reviews(&fake.ruflo, |_| true).await.unwrap_err();
        assert!(error.contains("database is locked"));
    }
}
