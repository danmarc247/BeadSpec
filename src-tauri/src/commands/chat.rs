//! Chat with agents from Slack and Discord. Tokens only go in; no command returns one.
use crate::gascity::chat::{model::*, Chat};
use crate::permissions::require_write_state;
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::State;

/// Reads files and asks `gc` about its configuration. Starts and changes nothing.
#[tauri::command]
pub async fn inspect_city_chat(
    city_path: String,
    chat: State<'_, Chat>,
) -> Result<CityChat, String> {
    chat.inspect(&city_path).await
}

/// Asks the GitHub pack of a city for its state. Starts and changes nothing.
#[tauri::command]
pub async fn inspect_city_github(
    city_path: String,
    chat: State<'_, Chat>,
) -> Result<GitHubSetup, String> {
    chat.inspect_github(&city_path).await
}

/// Stores the values on the computer of the city. An empty value keeps the stored one.
#[tauri::command]
pub async fn save_slack_values(
    city_path: String,
    bot_token: String,
    app_token: String,
    workspace: String,
    chat: State<'_, Chat>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<CityChat, String> {
    require_write_state(&settings, &city_path)?;
    chat.save_values(&city_path, &bot_token, &app_token, &workspace)
        .await
}

#[tauri::command]
pub async fn delete_slack_values(
    city_path: String,
    chat: State<'_, Chat>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<CityChat, String> {
    require_write_state(&settings, &city_path)?;
    chat.delete_values(&city_path).await
}

/// The commands and changes of an action, without running anything.
#[tauri::command]
pub async fn preview_chat_action(
    city_path: String,
    action: ChatAction,
    chat: State<'_, Chat>,
) -> Result<ChatPlan, String> {
    chat.preview(&city_path, &action).await
}

/// Runs the commands that `preview_chat_action` showed and the user confirmed. `token` is the bot
/// token of Discord for an action that saves one, and empty otherwise.
#[tauri::command]
pub async fn run_chat_action(
    city_path: String,
    action: ChatAction,
    token: String,
    confirmed_command: String,
    chat: State<'_, Chat>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ChatResult, String> {
    require_write_state(&settings, &city_path)?;
    chat.perform(&city_path, &action, &token, &confirmed_command)
        .await
}
