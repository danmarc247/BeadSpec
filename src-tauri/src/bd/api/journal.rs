//! Reading the Beads journal the same way over HTTP and through the CLI.
use super::*;

const PAGE: u32 = 1000;

/// A position in the journal. The record there is kept to notice a journal that was reset:
/// reading past the end of a shorter one returns nothing instead of an error.
#[derive(Debug, Clone, Default)]
pub(crate) struct JournalCursor {
    pub seq: i64,
    pub last: Option<JournalRecord>,
}
impl JournalCursor {
    pub fn advance(&mut self, records: &[JournalRecord]) {
        if let Some(last) = records.last().filter(|last| last.seq > self.seq) {
            self.seq = last.seq;
            self.last = Some(last.clone());
        }
    }
}

impl BeadsDataSource {
    /// Up to `limit` records after `since`, oldest first.
    pub(crate) async fn journal_page(
        &self,
        since: i64,
        limit: u32,
    ) -> Result<Vec<JournalRecord>, FeedError> {
        if self.is_http() {
            let page = self.events_page(since, limit).await?;
            if page.head < since {
                return Err(FeedError::Truncated {
                    floor: 0,
                    head: page.head,
                });
            }
            return Ok(page.records);
        }
        let (since, limit) = (since.to_string(), limit.to_string());
        let output = self
            .run_cli(&[
                "events", "tail", "--since", &since, "--limit", &limit, "--json",
            ])
            .await
            .map_err(|error| truncated(&error).unwrap_or(FeedError::Other(error)))?;
        output
            .lines()
            .filter(|line| !line.trim().is_empty())
            .map(|line| {
                serde_json::from_str(line)
                    .map_err(|e| FeedError::Other(format!("Invalid journal record: {e}")))
            })
            .collect()
    }

    /// Every record after `cursor`. Fails as truncated when records in between are gone or
    /// the journal started over, because then the cursor means nothing any more.
    pub(crate) async fn journal_since(
        &self,
        cursor: &JournalCursor,
    ) -> Result<Vec<JournalRecord>, FeedError> {
        let mut records: Vec<JournalRecord> = Vec::new();
        let mut expected = cursor.last.as_ref();
        let mut since = cursor.seq - i64::from(expected.is_some());
        loop {
            let page = self.journal_page(since, PAGE).await?;
            let more = page.len() == PAGE as usize;
            let mut page = page.into_iter();
            if let Some(last) = expected.take() {
                if page.next().as_ref() != Some(last) {
                    return Err(FeedError::Truncated { floor: 0, head: 0 });
                }
                since = last.seq;
            }
            for record in page {
                if record.seq != since + 1 {
                    return Err(FeedError::Truncated {
                        floor: record.seq,
                        head: record.seq,
                    });
                }
                since = record.seq;
                records.push(record);
            }
            if !more {
                return Ok(records);
            }
        }
    }
}

fn truncated(error: &str) -> Option<FeedError> {
    let start = error.find('{')?;
    let end = error[start..].rfind('}')? + start;
    let value: Value = serde_json::from_str(&error[start..=end]).ok()?;
    if value["code"] != "events_journal_truncated" {
        return None;
    }
    Some(FeedError::Truncated {
        floor: value["floor"].as_i64()?,
        head: value["head"].as_i64()?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_truncation_envelope_retains_window() {
        assert!(matches!(
            truncated("bd failed: {\"code\":\"events_journal_truncated\",\"floor\":5,\"head\":20}"),
            Some(FeedError::Truncated { floor: 5, head: 20 })
        ));
        assert!(truncated("invalid journal").is_none());
    }
}
