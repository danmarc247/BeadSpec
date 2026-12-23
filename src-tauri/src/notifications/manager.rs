use tauri::{AppHandle, Runtime};
use tauri_plugin_notification::NotificationExt;

use crate::process::HideConsole;

/// User notification preferences — stored via Tauri store (wired in 17.6)
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct NotificationPrefs {
    pub assignment: bool,
    pub unblock: bool,
    pub comment: bool,
    pub global_mute: bool,
}

impl Default for NotificationPrefs {
    fn default() -> Self {
        Self {
            assignment: true,
            unblock: true,
            comment: true,
            global_mute: false,
        }
    }
}

pub struct NotificationManager<R: Runtime> {
    app: AppHandle<R>,
    pub prefs: NotificationPrefs,
}

impl<R: Runtime> NotificationManager<R> {
    pub fn new(app: AppHandle<R>) -> Self {
        Self {
            app,
            prefs: NotificationPrefs::default(),
        }
    }

    pub fn send(&self, title: &str, body: &str) -> Result<(), tauri_plugin_notification::Error> {
        if self.prefs.global_mute {
            return Ok(());
        }
        self.app
            .notification()
            .builder()
            .title(title)
            .body(body)
            .show()
    }

    /// Fire a notification that carries a task ID so the click handler can navigate.
    pub fn send_with_task(
        &self,
        title: &str,
        body: &str,
        task_id: &str,
    ) -> Result<(), tauri_plugin_notification::Error> {
        if self.prefs.global_mute {
            return Ok(());
        }
        self.app
            .notification()
            .builder()
            .title(title)
            .body(body)
            // Store task_id in extra data for click routing
            .extra("task_id", task_id)
            .show()
    }

    pub fn send_if(&self, enabled: bool, title: &str, body: &str) {
        if enabled && !self.prefs.global_mute {
            self.send(title, body).ok();
        }
    }

    /// Fire if the assignee of a task changed to the current user.
    pub fn notify_assignment(&self, task_id: &str, task_title: &str, assigned_by: &str) {
        self.send_if(
            self.prefs.assignment,
            "Task Assigned to You",
            &format!("{assigned_by} assigned \"{task_title}\" (#{task_id}) to you"),
        )
    }

    /// Fire when a blocking dependency for a current-user task is closed.
    pub fn notify_unblocked(&self, task_id: &str, task_title: &str, blocker_title: &str) {
        self.send_if(
            self.prefs.unblock,
            "Task Unblocked",
            &format!("\"{blocker_title}\" was closed — \"{task_title}\" (#{task_id}) is now ready"),
        )
    }

    /// Fire when a comment is added to a task owned/assigned to the current user.
    pub fn notify_comment(&self, _task_id: &str, task_title: &str, commenter: &str, preview: &str) {
        let preview_short = truncate_preview(preview, 80);
        self.send_if(
            self.prefs.comment,
            &format!("{commenter} commented on \"{task_title}\""),
            &preview_short,
        )
    }
}

/// Truncate a notification preview to at most `max_chars` Unicode scalar values
/// on a valid UTF-8 character boundary, appending `…` if truncated.
fn truncate_preview(preview: &str, max_chars: usize) -> String {
    match preview.char_indices().nth(max_chars) {
        Some((idx, _)) => format!("{}…", &preview[..idx]),
        None => preview.to_string(),
    }
}

/// Returns the current Beads actor — mirrors what bd uses for the actor field.
pub fn current_actor() -> String {
    std::env::var("BEADS_ACTOR")
        .ok()
        .filter(|value| !value.is_empty())
        .or_else(|| {
            std::process::Command::new("git")
                .args(["config", "user.name"])
                .hide_console()
                .output()
                .ok()
                .filter(|o| o.status.success())
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                .filter(|value| !value.is_empty())
        })
        .or_else(crate::paths::current_username)
        .unwrap_or_else(|| "unknown".into())
}

#[cfg(test)]
mod tests {
    use super::truncate_preview;

    #[test]
    fn truncate_preview_handles_ascii_and_multibyte_utf8_boundaries() {
        let short_cjk = "あ".repeat(40); // 120 bytes, 40 chars
        assert_eq!(truncate_preview(&short_cjk, 80), short_cjk);

        let exact_umlauts = "ä".repeat(80); // 160 bytes, 80 chars
        assert_eq!(truncate_preview(&exact_umlauts, 80), exact_umlauts);

        // Byte 80 falls inside the 4-byte emoji `🚀` (bytes 78..82), while 80 chars
        // includes `🚀` and `✨`.
        let mixed_emoji = format!("{}🚀✨🎉", "a".repeat(78));
        assert_eq!(
            truncate_preview(&mixed_emoji, 80),
            format!("{}🚀✨…", "a".repeat(78))
        );

        let long_cjk = "漢字".repeat(50); // 100 chars, 300 bytes
        let truncated = truncate_preview(&long_cjk, 80);
        assert_eq!(truncated.chars().count(), 81);
        assert!(truncated.ends_with('…'));
    }
}
