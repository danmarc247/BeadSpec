//! Short answers with a cursor for the rest.
use super::reply::Problem;
use sha2::{Digest, Sha256};

pub const DEFAULT_LIMIT: usize = 25;
pub const MAX_LIMIT: usize = 100;
/// Characters of a document in one answer.
const TEXT_LIMIT: usize = 12_000;

pub struct Page<T> {
    pub rows: Vec<T>,
    pub total: usize,
    pub next_cursor: Option<String>,
}

fn invalid_cursor(message: &str) -> Problem {
    Problem::new("invalid_cursor", message)
        .hint("Repeat the call without `cursor` to start at the beginning.")
}

/// Ties a cursor to the question or text it belongs to.
fn stamp(subject: &str) -> [u8; 4] {
    let hash = Sha256::digest(subject.as_bytes());
    [hash[0], hash[1], hash[2], hash[3]]
}

fn encode(subject: &str, position: &str) -> String {
    let bytes = stamp(subject);
    let bytes = bytes.iter().chain(position.as_bytes());
    bytes.map(|byte| format!("{byte:02x}")).collect()
}

fn decode(subject: &str, cursor: &str) -> Result<String, Problem> {
    let malformed = || invalid_cursor("This is not a cursor from an earlier answer.");
    if !cursor.is_ascii() || !cursor.len().is_multiple_of(2) || cursor.len() > 4096 {
        return Err(malformed());
    }
    let bytes = (0..cursor.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&cursor[at..at + 2], 16))
        .collect::<Result<Vec<u8>, _>>()
        .map_err(|_| malformed())?;
    let (found, position) = bytes.split_at_checked(4).ok_or_else(malformed)?;
    if found != stamp(subject) {
        return Err(invalid_cursor(
            "This cursor belongs to other arguments, or the text changed since.",
        ));
    }
    String::from_utf8(position.to_vec()).map_err(|_| malformed())
}

/// The rows after the cursor, in the order of their keys. Keys must be unique. The position
/// is a key and not a number, so rows that appear or vanish in between shift nothing.
pub fn page<T>(
    mut rows: Vec<(String, T)>,
    query: &str,
    limit: Option<u32>,
    cursor: Option<&str>,
) -> Result<Page<T>, Problem> {
    let limit = limit.map_or(DEFAULT_LIMIT, |limit| {
        usize::try_from(limit)
            .unwrap_or(MAX_LIMIT)
            .clamp(1, MAX_LIMIT)
    });
    rows.sort_by(|a, b| a.0.cmp(&b.0));
    let total = rows.len();
    let start = match cursor {
        Some(cursor) => {
            let last = decode(query, cursor)?;
            rows.partition_point(|(key, _)| *key <= last)
        }
        None => 0,
    };
    let more = total > start + limit;
    let rows: Vec<_> = rows.into_iter().skip(start).take(limit).collect();
    let next_cursor = rows
        .last()
        .filter(|_| more)
        .map(|(key, _)| encode(query, key));
    Ok(Page {
        rows: rows.into_iter().map(|(_, row)| row).collect(),
        total,
        next_cursor,
    })
}

pub struct TextPage<'a> {
    pub text: &'a str,
    pub next_cursor: Option<String>,
}

/// The next part of a long text, cut at a line end when there is one.
pub fn text_page<'a>(text: &'a str, cursor: Option<&str>) -> Result<TextPage<'a>, Problem> {
    let start = match cursor {
        Some(cursor) => decode(text, cursor)?
            .parse()
            .ok()
            .filter(|start| text.is_char_boundary(*start))
            .ok_or_else(|| invalid_cursor("This is not a cursor from an earlier answer."))?,
        None => 0,
    };
    let rest = &text[start..];
    let Some((limit, _)) = rest.char_indices().nth(TEXT_LIMIT) else {
        return Ok(TextPage {
            text: rest,
            next_cursor: None,
        });
    };
    let end = rest[..limit].rfind('\n').map_or(limit, |line| line + 1);
    Ok(TextPage {
        text: &rest[..end],
        next_cursor: Some(encode(text, &(start + end).to_string())),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows(names: &[&str]) -> Vec<(String, String)> {
        names
            .iter()
            .map(|name| (name.to_string(), name.to_string()))
            .collect()
    }

    #[test]
    fn pages_continue_after_the_last_row_even_when_the_list_changed() {
        let first = page(rows(&["d", "b", "a", "c"]), "q", Some(2), None).unwrap();
        assert_eq!((first.rows.join(""), first.total), ("ab".into(), 4));
        let cursor = first.next_cursor.unwrap();
        // "b" was removed and "aa" is new: neither repeats or hides a later row.
        let next = page(rows(&["a", "aa", "c", "d"]), "q", Some(2), Some(&cursor)).unwrap();
        assert_eq!(next.rows, ["c", "d"]);
        assert!(next.next_cursor.is_none());
    }

    #[test]
    fn a_cursor_fits_only_its_own_question() {
        let cursor = page(rows(&["a", "b"]), "open", Some(1), None)
            .unwrap()
            .next_cursor
            .unwrap();
        for (query, cursor) in [
            ("closed", cursor.as_str()),
            ("open", "xx"),
            ("open", "ä"),
            ("open", ""),
        ] {
            let error = page(rows(&["a"]), query, None, Some(cursor)).err().unwrap();
            assert_eq!(error.code, "invalid_cursor", "{cursor}");
        }
    }

    #[test]
    fn limits_stay_in_bounds() {
        let many: Vec<_> = (0..300).map(|n| (format!("{n:03}"), n)).collect();
        let count = |limit| page(many.clone(), "", limit, None).unwrap().rows.len();
        assert_eq!(count(None), DEFAULT_LIMIT);
        assert_eq!(count(Some(0)), 1);
        assert_eq!(count(Some(u32::MAX)), MAX_LIMIT);
    }

    #[test]
    fn a_long_text_comes_back_complete() {
        let text = "Größe und Länge\n".repeat(3000);
        let (mut whole, mut cursor) = (String::new(), None);
        loop {
            let part = text_page(&text, cursor.as_deref()).unwrap();
            assert!(part.text.chars().count() <= TEXT_LIMIT);
            whole.push_str(part.text);
            cursor = part.next_cursor;
            if cursor.is_none() {
                break;
            }
        }
        assert_eq!(whole, text);

        let cursor = text_page(&text, None).unwrap().next_cursor;
        assert!(text_page(&format!("{text}x"), cursor.as_deref()).is_err());
        let line = "ä".repeat(TEXT_LIMIT + 5);
        assert_eq!(
            text_page(&line, None).unwrap().text.chars().count(),
            TEXT_LIMIT
        );
    }
}
