//! Keep the store plugin's shared cache and change events. Its default file
//! writer truncates the destination, including on exit with auto-save off.
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{ipc::Invoke, plugin::Plugin, AppHandle, Manager, ResourceId, Runtime};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_store::{Store, StoreExt};

type Entries = HashMap<String, Value>;

fn parent_dir(path: &Path) -> io::Result<&Path> {
    path.parent().ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("Store path has no parent directory: {}", path.display()),
        )
    })
}

fn read(path: &Path) -> io::Result<(Entries, Option<PathBuf>)> {
    // Windows calls a bare root "not found", which would pass for a first start.
    let dir = parent_dir(path)?;
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Default::default()),
        Err(e) => return Err(e),
    };
    if let Ok(data) = serde_json::from_slice(&bytes) {
        return Ok((data, None));
    }
    let name = path
        .file_name()
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("Store path has no file name: {}", path.display()),
            )
        })?
        .to_string_lossy();
    // Reserve a unique name. Moving the original also avoids making another
    // backup on every launch if no settings change during this session.
    let backup = tempfile::Builder::new()
        .prefix(&format!("{name}.damaged-"))
        .tempfile_in(dir)?
        .into_temp_path()
        .keep()
        .map_err(|e| e.error)?;
    if let Err(error) = fs::rename(path, &backup) {
        let _ = fs::remove_file(backup);
        return Err(error);
    }
    Ok((Entries::new(), Some(backup)))
}

fn replace(path: &Path, write: impl FnOnce(&mut fs::File) -> io::Result<()>) -> io::Result<()> {
    let mut temp = tempfile::NamedTempFile::new_in(parent_dir(path)?)?;
    write(temp.as_file_mut())?;
    temp.as_file().sync_all()?;
    temp.persist(path).map_err(|e| e.error)?;
    Ok(())
}

struct DesktopStore<R: Runtime> {
    path: PathBuf,
    rid: ResourceId,
    cache: Arc<Store<R>>,
    saved: Mutex<Entries>,
}

impl<R: Runtime> DesktopStore<R> {
    fn save(&self) -> io::Result<()> {
        // Serialize snapshots as well as writes so an earlier save can't finish last.
        let mut saved = self.saved.lock().unwrap_or_else(|e| e.into_inner());
        let data: Entries = self.cache.entries().into_iter().collect();
        if *saved != data {
            replace(&self.path, |file| {
                Ok(serde_json::to_writer_pretty(file, &data)?)
            })?;
            *saved = data;
        }
        Ok(())
    }
}

type Stores<R> = HashMap<String, Arc<DesktopStore<R>>>;

#[tauri::command]
fn load<R: Runtime>(app: AppHandle<R>, path: String) -> Result<ResourceId, String> {
    app.state::<Stores<R>>()
        .get(&path)
        .map(|store| store.rid)
        .ok_or_else(|| format!("Cannot open {path}"))
}

#[tauri::command]
async fn save<R: Runtime>(app: AppHandle<R>, rid: ResourceId) -> Result<(), String> {
    let store = {
        let stores = app.state::<Stores<R>>();
        stores
            .values()
            .find(|store| store.rid == rid)
            .cloned()
            .ok_or("Unknown store")?
    };
    tokio::task::spawn_blocking(move || store.save())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

pub struct DesktopStores<R: Runtime>(tauri::plugin::TauriPlugin<R>);

impl<R: Runtime> Default for DesktopStores<R> {
    fn default() -> Self {
        Self(tauri_plugin_store::Builder::default().build())
    }
}

impl<R: Runtime> Plugin<R> for DesktopStores<R> {
    fn name(&self) -> &'static str {
        self.0.name()
    }

    fn initialize(
        &mut self,
        app: &AppHandle<R>,
        config: Value,
    ) -> Result<(), Box<dyn std::error::Error>> {
        self.0.initialize(app, config)?;
        let dir = app.path().app_data_dir()?;
        let mut stores = Stores::new();
        for name in ["settings.json", "app.json", "layout.json"] {
            let path = dir.join(name);
            let (data, backup) = match read(&path) {
                Ok(data) => data,
                Err(error) => {
                    app.dialog()
                        .message(format!(
                            "Cannot read {}. Changes to this file will not be saved.\n{error}",
                            path.display()
                        ))
                        .show(|_| {});
                    continue;
                }
            };
            if let Some(copy) = backup {
                app.dialog().message(format!("{name} was damaged. BeadSpec+ will use defaults. A copy is available at {}.", copy.display())).show(|_| {});
            }
            let cache = app
                .store_builder(name)
                .disable_auto_save()
                .create_new()
                .defaults(data.clone())
                .build()?;
            // The JS client filters change events by the plugin's original resource ID.
            let resources = app.resources_table();
            let rid = resources
                .names()
                .find_map(|(id, _)| {
                    let resource = resources.get::<Store<R>>(id).ok()?;
                    Arc::ptr_eq(&resource, &cache).then_some(id)
                })
                .ok_or("Missing store resource")?;
            stores.insert(
                name.into(),
                Arc::new(DesktopStore {
                    path,
                    rid,
                    cache,
                    saved: Mutex::new(data),
                }),
            );
        }
        app.manage(stores);
        Ok(())
    }

    fn extend_api(&mut self, invoke: Invoke<R>) -> bool {
        match invoke.message.command() {
            "load" | "save" => {
                let handle: fn(Invoke<R>) -> bool = tauri::generate_handler![load, save];
                handle(invoke)
            }
            _ => self.0.extend_api(invoke),
        }
    }

    fn on_event(&mut self, app: &AppHandle<R>, event: &tauri::RunEvent) {
        if matches!(event, tauri::RunEvent::Exit) {
            // A filter change may still be waiting for its debounced save.
            for store in app.state::<Stores<R>>().values() {
                if let Err(error) = store.save() {
                    crate::app_log::error(&format!(
                        "Cannot save {}: {error}",
                        store.path.display()
                    ));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn plugin_cache_and_disk_keep_existing_keys_after_a_save() {
        use tauri::test::{mock_builder, mock_context, noop_assets};
        use tauri::utils::config::AppDirectoriesOverride;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, br#"{"settings":{"actor":"Rae"}}"#).unwrap();
        let mut context = mock_context(noop_assets());
        context.config_mut().app.app_directories_override =
            Some(AppDirectoriesOverride::Root(dir.path().to_owned()));
        let app = mock_builder()
            .plugin(DesktopStores::default())
            .build(context)
            .unwrap();
        let id = load(app.handle().clone(), "settings.json".into()).unwrap();
        let cache = app
            .resources_table()
            .get::<Store<tauri::test::MockRuntime>>(id)
            .unwrap();
        cache.set("modules", serde_json::json!({"enableGasCity": true}));
        assert!(!read(&path).unwrap().0.contains_key("modules"));
        tauri::async_runtime::block_on(save(app.handle().clone(), id)).unwrap();
        let (file, _) = read(&path).unwrap();
        assert_eq!(file["settings"]["actor"], "Rae");
        assert_eq!(file["modules"]["enableGasCity"], true);
    }

    #[test]
    fn keeps_an_exact_copy_of_truncated_json_before_using_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let truncated = br#"{"settings":{"actor":"K"#;
        fs::write(&path, truncated).unwrap();
        let (data, backup) = read(&path).unwrap();
        assert!(data.is_empty());
        assert!(read(&path).unwrap().1.is_none());
        replace(&path, |file| file.write_all(b"{}")).unwrap();
        assert_eq!(fs::read(backup.unwrap()).unwrap(), truncated);
        assert!(read(&path).unwrap().1.is_none());
    }

    #[test]
    fn full_disk_leaves_the_previous_file_and_no_partial_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.json");
        fs::write(&path, b"{}").unwrap();
        let error = replace(&path, |file| {
            file.write_all(b"{")?;
            Err(io::ErrorKind::StorageFull.into())
        })
        .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::StorageFull);
        assert_eq!(fs::read(path).unwrap(), b"{}");
        assert_eq!(dir.path().read_dir().unwrap().count(), 1);
    }

    #[test]
    fn paths_without_parent_return_error_instead_of_panicking() {
        let root = Path::new("/");
        let err = replace(root, |file| file.write_all(b"{}")).unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::InvalidInput);
        assert!(read(root).is_err());
    }
}
