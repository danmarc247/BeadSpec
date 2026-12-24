//! Workflow formulas visible to one city or rig. The supervisor resolves pack overrides.
use super::model::SectionInfo;
use super::{count, flag, list, number, text, City, GasCity, Gather, MAX_ROWS};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::collections::BTreeMap;

#[derive(Debug, Serialize, Type)]
pub struct CityFormulas {
    pub info: SectionInfo,
    pub total: u32,
    pub formulas: Vec<CityFormula>,
}

#[derive(Debug, Serialize, Type)]
pub struct CityFormula {
    pub name: String,
    pub description: Option<String>,
    pub variables: Vec<CityFormulaVariable>,
}

#[derive(Debug, Serialize, Type)]
pub struct CityFormulaVariable {
    pub name: String,
    pub description: Option<String>,
    pub required: bool,
    pub default_value: Option<String>,
    pub choices: Vec<String>,
}

#[derive(Debug, Deserialize, Type)]
pub struct CityFormulaSelection {
    pub name: String,
    pub vars: BTreeMap<String, String>,
}

fn variable(value: &Value) -> Option<CityFormulaVariable> {
    let default_value = match value.get("default") {
        Some(Value::String(s)) => Some(s.clone()),
        Some(v @ (Value::Bool(_) | Value::Number(_))) => Some(v.to_string()),
        _ => None,
    };
    Some(CityFormulaVariable {
        name: text(value, "name")?,
        description: text(value, "description"),
        required: flag(value, "required"),
        default_value,
        choices: list(value, "enum")
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect(),
    })
}

fn formula(value: &Value) -> Option<CityFormula> {
    let vars = list(value, "var_defs");
    if vars.len() > MAX_ROWS {
        return None;
    }
    Some(CityFormula {
        name: text(value, "name")?,
        description: text(value, "description"),
        variables: vars.iter().map(variable).collect::<Option<_>>()?,
    })
}

impl CityFormula {
    pub(super) fn validate(&self, selection: &CityFormulaSelection) -> Result<(), String> {
        for (key, value) in &selection.vars {
            let Some(var) = self.variables.iter().find(|var| &var.name == key) else {
                return Err(format!("Unknown variable {key}"));
            };
            if key.contains('=')
                || value.len() > 16_384
                || (!var.choices.is_empty() && !var.choices.contains(value))
            {
                return Err(format!("Invalid value for {key}"));
            }
        }
        for var in &self.variables {
            if var.required
                && var.default_value.is_none()
                && selection
                    .vars
                    .get(&var.name)
                    .is_none_or(|v| v.trim().is_empty())
            {
                return Err(format!("Supply a value for {}", var.name));
            }
        }
        Ok(())
    }
}

impl City {
    pub(super) async fn formula_catalogue(
        &self,
        rig: Option<&str>,
    ) -> Result<CityFormulas, String> {
        let (_, name) = self
            .api
            .as_ref()
            .ok_or("Formulas need a running local city.")?;
        let (kind, reference) = match rig {
            Some(rig) => ("rig", rig),
            None => ("city", name.as_str()),
        };
        let mut gather = Gather::new(self);
        let answer = self
            .api(
                &["formulas"],
                &[("scope_kind", kind), ("scope_ref", reference)],
            )
            .await;
        let value = match answer {
            super::Answer::Failed(problem) => return Err(problem),
            other => gather.take(other).ok_or("Formula catalogue unavailable")?,
        };
        let rows = value
            .get("items")
            .and_then(Value::as_array)
            .ok_or("Invalid formula catalogue")?;
        let formulas: Vec<_> = rows.iter().take(MAX_ROWS).filter_map(formula).collect();
        if formulas.len() != rows.len().min(MAX_ROWS) {
            gather.fail("Some formula definitions could not be read.".into());
        }
        Ok(CityFormulas {
            info: gather.finish(self),
            total: number(&value, "total").unwrap_or_else(|| count(rows.len())),
            formulas,
        })
    }
}

// This is Gas City's city-local slug rule. Pack paths and rig overrides are never editable.
fn check_local_name(name: &str) -> Result<(), String> {
    let bytes = name.as_bytes();
    if name == "feed"
        || bytes.len() > 64
        || !bytes.first().is_some_and(u8::is_ascii_alphanumeric)
        || !bytes.last().is_some_and(u8::is_ascii_alphanumeric)
        || !bytes
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return Err("Choose a city-local formula with a valid name.".into());
    }
    Ok(())
}

const MAX_SOURCE: usize = 1024 * 1024;

impl City {
    async fn local_formula(&self, name: &str) -> Result<String, String> {
        check_local_name(name)?;
        let (api, city) = self.writable()?;
        let answer = api.city(city, &["formulas", name, "source"], &[]).await?;
        if answer.get("name").and_then(Value::as_str) != Some(name) {
            return Err("The supervisor returned a different formula.".into());
        }
        // Do not trim source or apply the ordinary display-text limit.
        let source = answer
            .get("source")
            .and_then(Value::as_str)
            .ok_or("Formula source unavailable.")?;
        if source.len() > MAX_SOURCE {
            return Err("Formula source exceeds the 1 MiB editor limit.".into());
        }
        Ok(source.to_owned())
    }
}

impl GasCity {
    pub async fn read_formula_source(&self, path: &str, name: &str) -> Result<String, String> {
        self.open(path).await?.local_formula(name).await
    }

    pub async fn save_formula(
        &self,
        path: &str,
        name: &str,
        original: &str,
        source: String,
    ) -> Result<(), String> {
        if source.trim().is_empty() || source.len() > MAX_SOURCE {
            return Err("Provide a non-empty formula up to 1 MiB.".into());
        }
        let city = self.open(path).await?;
        // PUT is an upsert. Require a matching existing city-local source before sending it.
        if city.local_formula(name).await? != original {
            return Err("The formula changed since you opened it. Copy your draft and reopen it to compare.".into());
        }
        let (api, city_name) = city.writable()?;
        api.save_formula_source(city_name, name, source).await
    }

    pub async fn formulas(&self, path: &str, rig: Option<&str>) -> Result<CityFormulas, String> {
        self.open(path).await?.formula_catalogue(rig).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_flat_local_slugs_can_be_edited() {
        for invalid in [
            "", "feed", ".", "..", "a/b", "-local", "foo.", "foo_", "a%2fb",
        ] {
            assert!(check_local_name(invalid).is_err());
        }
        assert!(check_local_name(&"a".repeat(65)).is_err());
        assert!(check_local_name("check-ui_1").is_ok());
    }

    #[test]
    fn checks_inputs_against_current_definition_and_keeps_false_defaults() {
        let review = formula(&json!({"name":"review","var_defs":[
            {"name":"scope","required":true,"enum":["all","changed"]},
            {"name":"verbose","required":true,"default":false}
        ]}))
        .unwrap();
        assert_eq!(review.variables[1].default_value.as_deref(), Some("false"));
        let mut selected = CityFormulaSelection {
            name: "review".into(),
            vars: BTreeMap::new(),
        };
        assert!(review.validate(&selected).is_err());
        selected.vars.insert("scope".into(), "other".into());
        assert!(review.validate(&selected).is_err());
        selected.vars.insert("scope".into(), "changed".into());
        assert!(review.validate(&selected).is_ok());
        selected.vars.insert("unknown".into(), "hidden".into());
        assert!(review.validate(&selected).is_err());
    }
}
