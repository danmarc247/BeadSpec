//! Counts the checkboxes of a `tasks.md` the way OpenSpec does.
//!
//! OpenSpec 2.4 counts every list item with a checkbox, numbered or not, and only `x`
//! means done. Reading fewer lines than OpenSpec would make unfinished plans look
//! complete.

use crate::commands::openspec::ChangeProgress;

/// `Some(done)` for a line that OpenSpec counts as a step.
pub fn step(line: &str) -> Option<bool> {
    let line = line.trim_start();
    let after_marker = line.strip_prefix(['-', '*', '+']).or_else(|| {
        let digits = line.bytes().take_while(u8::is_ascii_digit).count();
        (1..=9)
            .contains(&digits)
            .then(|| line[digits..].strip_prefix(['.', ')']))
            .flatten()
    })?;
    let (inside, after) = after_marker
        .trim_start()
        .strip_prefix('[')?
        .split_once(']')?;
    let mark = inside.trim();
    // `- [A](url)` is a link, but a box that holds only spaces is a step even then.
    let is_blank_box = mark.is_empty() && !inside.is_empty();
    let is_link = after.starts_with(['(', '[']) && !is_blank_box;
    if is_link || mark.chars().count() > 1 {
        return None;
    }
    Some(mark.eq_ignore_ascii_case("x"))
}

pub fn count(tasks_md: &str) -> ChangeProgress {
    let mut progress = ChangeProgress { done: 0, total: 0 };
    for done in tasks_md.lines().filter_map(step) {
        progress.total += 1;
        progress.done += u32::from(done);
    }
    progress
}
