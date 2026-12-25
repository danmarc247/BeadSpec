use crate::ruflo::{MemoryEntry, MemoryHit, MemoryLine, NotesPlace, Ruflo};
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::State;

const MAX_VALUE_BYTES: usize = 65_536;

/// Whether Ruflo is there, and its version. A WSL project uses the Ruflo inside WSL.
#[tauri::command]
pub async fn ruflo_version_probe(
    project_path: Option<String>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<String, String> {
    let wsl = project_path.filter(|path| crate::wsl::WslWorkspace::is_wsl_path(path));
    let ruflo = match wsl {
        Some(project) => Ruflo::for_project(&project, &settings)?,
        None => Ruflo::for_home(&settings)?,
    };
    ruflo.run(&["--version"]).await
}

/// The newest `limit` notes, without their texts.
#[tauri::command]
pub async fn ruflo_memory_list(
    project_path: String,
    place: NotesPlace,
    limit: u32,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<Vec<MemoryEntry>, String> {
    let ruflo = Ruflo::for_place(place, &project_path, &settings)?;
    ruflo.list(limit.min(5000) as usize).await
}

/// The first lines of the newest notes. Slower than the list, so it is asked for separately.
#[tauri::command]
pub async fn ruflo_memory_first_lines(
    project_path: String,
    place: NotesPlace,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<Vec<MemoryLine>, String> {
    Ruflo::for_place(place, &project_path, &settings)?
        .first_lines()
        .await
}

/// The text of one note.
#[tauri::command]
pub async fn ruflo_memory_text(
    project_path: String,
    place: NotesPlace,
    key: String,
    namespace: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<String, String> {
    let ruflo = Ruflo::for_place(place, &project_path, &settings)?;
    ruflo.text(&key, &namespace).await
}

/// Search the notes of a project by meaning.
#[tauri::command]
pub async fn ruflo_memory_search(
    project_path: String,
    query: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<Vec<MemoryHit>, String> {
    if query.is_empty() {
        return Err("query must not be empty".to_string());
    }
    let ruflo = Ruflo::for_project(&project_path, &settings)?;
    ruflo.search(&query).await
}

/// New notes always belong to the project.
#[tauri::command]
pub async fn ruflo_memory_store(
    project_path: String,
    key: String,
    value: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<(), String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    check_value(&value)?;
    let ruflo = Ruflo::for_project(&project_path, &settings)?;
    ruflo.store(&key, &value).await
}

#[tauri::command]
pub async fn ruflo_memory_delete(
    project_path: String,
    place: NotesPlace,
    key: String,
    namespace: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<(), String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    let ruflo = Ruflo::for_place(place, &project_path, &settings)?;
    ruflo.delete(&key, &namespace).await
}

fn check_value(value: &str) -> Result<(), String> {
    if value.is_empty() {
        return Err("Enter a text for the note.".into());
    }
    if value.len() > MAX_VALUE_BYTES {
        return Err("The text is longer than 64 KiB.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_note_needs_a_text_of_reasonable_size() {
        assert!(check_value("body").is_ok());
        assert!(check_value(&"x".repeat(MAX_VALUE_BYTES)).is_ok());
        assert!(check_value("").is_err());
        assert!(check_value(&"x".repeat(MAX_VALUE_BYTES + 1)).is_err());
    }
}
