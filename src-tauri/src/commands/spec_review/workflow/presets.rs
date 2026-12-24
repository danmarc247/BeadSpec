//! The presets that a project links in `openspec/config.yaml`.
use std::path::Path;

/// The full path of a linked folder. A relative one starts at the folder of `config.yaml`.
/// `~` and the path of another platform stay as they are, as OpenSpec leaves them.
pub(super) fn absolute(folder: &Path, path: &str) -> String {
    let bytes = path.as_bytes();
    let has_drive = bytes.len() > 1 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
    if path.starts_with(['/', '\\', '~']) || has_drive {
        return path.to_owned();
    }
    folder
        .join(path.replace('\\', "/"))
        .to_string_lossy()
        .into_owned()
}
