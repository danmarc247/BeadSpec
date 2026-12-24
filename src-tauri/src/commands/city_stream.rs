//! An invisible view must not keep a supervisor connection open.
use crate::gascity::GasCity;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Listener, State};
use tokio::sync::oneshot;

/// One subscription per visible Activity tab or session. Only a refresh signal
/// crosses IPC, never raw transcripts or event payloads.
#[tauri::command]
pub async fn watch_city_stream(
    city_path: String,
    session_id: Option<String>,
    subscription: String,
    gas: State<'_, Arc<GasCity>>,
    app: AppHandle,
) -> Result<(), String> {
    if subscription.len() != 36
        || !subscription
            .bytes()
            .all(|c| c.is_ascii_hexdigit() || c == b'-')
    {
        return Err("Invalid city subscription".into());
    }
    let event = format!("city-stream-{subscription}");
    let (stop, stopped) = oneshot::channel();
    let listener = app.once(format!("{event}-stop"), move |_| {
        let _ = stop.send(());
    });
    let watch = gas.watch_stream(&city_path, session_id.as_deref(), || {
        app.emit(&event, ()).map_err(|error| error.to_string())
    });
    // Bound lifetime even if a webview reloads without sending the stop signal.
    let result = tokio::select! {
        _ = stopped => Ok(()),
        _ = tokio::time::sleep(Duration::from_secs(600)) => Ok(()),
        result = watch => result,
    };
    app.unlisten(listener);
    result
}
