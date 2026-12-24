//! The coding agents that gc can start, and the settings they start with.
use super::operations::target;
use super::*;
use reqwest::Method;
use serde_json::json;
use std::collections::BTreeMap;

fn provider(row: &Value) -> Option<CityProvider> {
    let name = text(row, "name")?;
    let defaults = row.get("effective_defaults").unwrap_or(&Value::Null);
    let options = list(row, "options_schema").iter().filter_map(|option| {
        let key = text(option, "key")?;
        let choices: Vec<_> = list(option, "choices")
            .iter()
            .filter_map(|choice| {
                // An empty value means that the provider decides.
                let value = choice.get("value")?.as_str()?.to_owned();
                Some(ProviderChoice {
                    label: text(choice, "label").unwrap_or_else(|| value.clone()),
                    value,
                })
            })
            .collect();
        (!choices.is_empty()).then(|| ProviderOption {
            label: text(option, "label").unwrap_or_else(|| key.clone()),
            // The city can choose the empty value, which replaces the default of the provider.
            value: defaults
                .get(&key)
                .or_else(|| option.get("default"))
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            choices,
            key,
        })
    });
    Some(CityProvider {
        display_name: text(row, "display_name").unwrap_or_else(|| name.clone()),
        builtin: flag(row, "builtin"),
        in_city: flag(row, "city_level"),
        options: options.collect(),
        name,
    })
}

/// The providers that gc 1.5.3 can check, and how each one signs in. Without arguments, the
/// program asks when it starts.
const SIGN_IN: [(&str, &[&str]); 7] = [
    ("claude", &["claude", "auth", "login"]),
    ("codex", &["codex", "login"]),
    ("gemini", &["gemini"]),
    ("antigravity", &["agy"]),
    ("mimocode", &["mimo", "providers", "login"]),
    ("pi", &["pi"]),
    ("zcode", &[]),
];

/// The command of a provider to sign in.
pub fn sign_in(provider: &str) -> Option<&'static [&'static str]> {
    SIGN_IN
        .iter()
        .find(|(name, command)| *name == provider && !command.is_empty())
        .map(|(_, command)| *command)
}

fn provider_check(name: &str, row: &Value) -> ProviderCheck {
    let state = match text(row, "status").as_deref() {
        Some("configured") => ProviderState::Ready,
        Some("needs_auth") => ProviderState::NeedsSignIn,
        Some("not_installed") => ProviderState::NotInstalled,
        Some("invalid_configuration") => ProviderState::BadSettings,
        _ => ProviderState::Unknown,
    };
    ProviderCheck {
        name: name.to_owned(),
        display_name: text(row, "display_name").unwrap_or_else(|| name.to_owned()),
        state,
        detail: text(row, "detail"),
        sign_in: sign_in(name).map(|command| command.join(" ")),
    }
}

/// Values for settings that this provider has, from the choices it offers. gc itself accepts
/// any value and the provider then fails when it starts.
fn check_defaults(
    provider: &CityProvider,
    values: &BTreeMap<String, String>,
) -> Result<(), String> {
    for (key, value) in values {
        let known = provider.options.iter().any(|option| {
            option.key == *key && option.choices.iter().any(|choice| choice.value == *value)
        });
        if !known {
            return Err(format!(
                "{} has no choice “{value}” for {key}.",
                provider.display_name
            ));
        }
    }
    Ok(())
}

impl GasCity {
    /// The coding agents that this city can use, with what they start with.
    pub async fn providers(&self, city_path: &str) -> Result<CityProviders, String> {
        let city = self.open(city_path).await?;
        city.writable()?;
        let mut gather = Gather::new(&city);
        let answer = city.api(&["providers", "public"], &[]).await;
        let providers = gather
            .take(answer)
            .map(|value| list(&value, "items").iter().filter_map(provider).collect())
            .unwrap_or_default();
        Ok(CityProviders {
            info: gather.finish(&city),
            providers,
        })
    }

    /// Whether each provider is installed and signed in. gc keeps an answer for a while; `fresh`
    /// makes it look again.
    pub async fn check_providers(
        &self,
        city_path: &str,
        fresh: bool,
    ) -> Result<Vec<ProviderCheck>, String> {
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let names = SIGN_IN.map(|(name, _)| name).join(",");
        let fresh = if fresh { "true" } else { "false" };
        let query = [("providers", names.as_str()), ("fresh", fresh)];
        let answer = api.city(name, &["provider-readiness"], &query).await?;
        let found = answer
            .get("providers")
            .and_then(Value::as_object)
            .ok_or("Gas City sent an answer that BeadSpec+ cannot read.")?;
        let mut checks: Vec<_> = found
            .iter()
            .map(|(name, row)| provider_check(name, row))
            .collect();
        checks.sort_by_key(|check| SIGN_IN.iter().position(|(name, _)| *name == check.name));
        Ok(checks)
    }

    /// What the sessions of a provider start with from now on. Other defaults stay.
    pub async fn set_provider_defaults(
        &self,
        city_path: &str,
        provider: &str,
        values: &BTreeMap<String, String>,
    ) -> Result<(), String> {
        let wanted = target(provider)?;
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let answer = api.city(name, &["providers", "public"], &[]).await?;
        let known = list(&answer, "items")
            .iter()
            .filter_map(self::provider)
            .find(|known| known.name == wanted)
            .ok_or_else(|| format!("This city has no provider named {wanted}."))?;
        check_defaults(&known, values)?;
        let path = ["provider", wanted];
        let change = json!({ "option_defaults": values });
        let mut result = api
            .change(Method::PATCH, name, &path, &[], Some(&change))
            .await;
        // gc changes only providers that the city has in its own settings.
        if known.builtin && matches!(&result, Err(error) if error.status == Some(409)) {
            let entry = json!({
                "name": wanted,
                "base": format!("builtin:{wanted}"),
                "option_defaults": values,
            });
            result = api.post(name, &["providers"], &[], Some(&entry)).await;
        }
        result.map(drop).map_err(|error| error.message)
    }
}
