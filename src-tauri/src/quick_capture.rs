//! The shortcut that opens the Quick Capture window from any program.

use crate::ShortcutStatus;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

/// The global shortcuts of this app.
pub(crate) trait GlobalKeys {
    /// Fails if the shortcut is taken, also by this app.
    fn register(&self, shortcut: &str) -> Result<(), String>;
    fn unregister(&self, shortcut: &str) -> Result<(), String>;
}

impl GlobalKeys for AppHandle {
    fn register(&self, shortcut: &str) -> Result<(), String> {
        self.global_shortcut()
            .on_shortcut(shortcut, |app, _shortcut, event| {
                if event.state() == ShortcutState::Pressed {
                    toggle_window(app);
                }
            })
            .map_err(|error| error.to_string())
    }
    fn unregister(&self, shortcut: &str) -> Result<(), String> {
        self.global_shortcut()
            .unregister(shortcut)
            .map_err(|error| error.to_string())
    }
}

fn toggle_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("quick-capture") else {
        return;
    };
    if window.is_visible().unwrap_or(false) {
        window.hide().ok();
    } else {
        window.show().ok();
        window.set_focus().ok();
    }
}

/// Use `wanted` instead of `current`. When that fails, `current` still works.
pub(crate) fn replace(
    keys: &impl GlobalKeys,
    current: &ShortcutStatus,
    wanted: &str,
) -> Result<(), String> {
    let id = |shortcut: &str| shortcut.parse::<Shortcut>().map(|parsed| parsed.id());
    let wanted_id = id(wanted).map_err(|_| {
        format!(
            "“{wanted}” is not a valid shortcut. Enter the modifiers first and then one key, for example CmdOrCtrl+Shift+N."
        )
    })?;
    // Registering it a second time would fail. "Ctrl+N" and "ctrl+n" are the same.
    if current.available && id(&current.shortcut).is_ok_and(|current| current == wanted_id) {
        return Ok(());
    }
    keys.register(wanted).map_err(|error| {
        crate::app_log::warn(&format!("quick-capture shortcut {wanted}: {error}"));
        format!("“{wanted}” could not be registered. Another program may use it.")
    })?;
    if current.available {
        if let Err(error) = keys.unregister(&current.shortcut) {
            crate::app_log::warn(&format!(
                "the old quick-capture shortcut is still registered: {error}"
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashSet;

    /// Behaves like the plugin: a shortcut can be registered once, whichever way it is written.
    #[derive(Default)]
    struct FakeKeys {
        ours: RefCell<HashSet<u32>>,
        of_other_programs: HashSet<u32>,
    }

    fn id(shortcut: &str) -> Result<u32, String> {
        let parsed: Result<Shortcut, _> = shortcut.parse();
        parsed.map(|s| s.id()).map_err(|error| error.to_string())
    }

    impl FakeKeys {
        fn with(shortcut: &str) -> Self {
            let keys = Self::default();
            keys.register(shortcut).unwrap();
            keys
        }
        fn has_only(&self, shortcut: &str) -> bool {
            *self.ours.borrow() == HashSet::from([id(shortcut).unwrap()])
        }
    }

    impl GlobalKeys for FakeKeys {
        fn register(&self, shortcut: &str) -> Result<(), String> {
            let id = id(shortcut)?;
            if self.of_other_programs.contains(&id) || !self.ours.borrow_mut().insert(id) {
                return Err("HotKey already registered".into());
            }
            Ok(())
        }
        fn unregister(&self, shortcut: &str) -> Result<(), String> {
            let was_ours = self.ours.borrow_mut().remove(&id(shortcut)?);
            was_ours.then_some(()).ok_or("not registered".into())
        }
    }

    fn status(shortcut: &str, available: bool) -> ShortcutStatus {
        ShortcutStatus {
            shortcut: shortcut.into(),
            available,
        }
    }

    const OLD: &str = "CmdOrCtrl+Shift+N";
    const NEW: &str = "Alt+Shift+K";

    #[test]
    fn a_new_shortcut_takes_the_place_of_the_old_one() {
        let keys = FakeKeys::with(OLD);
        replace(&keys, &status(OLD, true), NEW).unwrap();
        assert!(keys.has_only(NEW));
    }

    #[test]
    fn the_old_shortcut_keeps_working_when_the_new_one_is_invalid_or_taken() {
        let mut keys = FakeKeys::with(OLD);
        keys.of_other_programs.insert(id(NEW).unwrap());
        for wanted in ["", "Shift+", "Ctrl+Nonsense", NEW] {
            let error = replace(&keys, &status(OLD, true), wanted).unwrap_err();
            assert!(error.contains(&format!("“{wanted}”")), "{error}");
            assert!(keys.has_only(OLD), "{wanted}");
        }
    }

    #[test]
    fn the_same_shortcut_can_be_set_again_in_any_spelling() {
        let keys = FakeKeys::with(OLD);
        for wanted in [OLD, "cmdorctrl+shift+n"] {
            replace(&keys, &status(OLD, true), wanted).unwrap();
            assert!(keys.has_only(OLD), "{wanted}");
        }
    }

    #[test]
    fn a_shortcut_that_was_taken_at_the_start_can_be_tried_again() {
        let keys = FakeKeys::default();
        replace(&keys, &status(OLD, false), OLD).unwrap();
        assert!(keys.has_only(OLD));
    }
}
