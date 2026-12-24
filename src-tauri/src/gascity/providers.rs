//! The coding agents that gc can start, and the settings they start with.
use super::*;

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
}
