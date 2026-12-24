//! Workflow formulas visible to one city or rig. The supervisor resolves pack overrides.
use super::model::{CityRuns, SectionInfo};
use super::{
    bounded, count, detect, flag, list, number, text, Answer, City, GasCity, Gather, MAX_ROWS,
};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use specta::Type;
use std::collections::{BTreeMap, HashSet};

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
    /// A file of the city itself. Formulas of packs and rigs cannot be edited.
    pub local: bool,
}

#[derive(Debug, Serialize, Type)]
pub struct CityFormulaVariable {
    pub name: String,
    pub description: Option<String>,
    pub required: bool,
    pub default_value: Option<String>,
    pub choices: Vec<String>,
}

/// The steps that a formula would create with the given values.
#[derive(Debug, Serialize, Type)]
pub struct CityFormulaPreview {
    pub description: Option<String>,
    pub steps: Vec<CityFormulaStep>,
    /// Its first format. Gas City refuses to give such a formula to a pool of agents.
    pub is_old_format: bool,
}

#[derive(Debug, Serialize, Type)]
pub struct CityFormulaStep {
    pub id: String,
    pub title: String,
    pub kind: Option<String>,
    /// Titles of the steps that have to be done first.
    pub after: Vec<String>,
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
        local: false,
    })
}

/// `recipe` is what `gc formula show` prints. Only there, the root of the steps has a type.
fn preview(value: &Value, recipe: &Value) -> CityFormulaPreview {
    let steps = list(value, "steps");
    let title = |id: &str| {
        let step = steps
            .iter()
            .find(|step| text(step, "id").as_deref() == Some(id));
        step.and_then(|step| text(step, "title"))
    };
    CityFormulaPreview {
        description: text(value, "description"),
        steps: steps
            .iter()
            .filter_map(|step| {
                let id = text(step, "id")?;
                Some(CityFormulaStep {
                    title: text(step, "title").unwrap_or_else(|| id.clone()),
                    kind: text(step, "kind"),
                    after: list(value, "deps")
                        .iter()
                        .filter(|dep| text(dep, "to").as_deref() == Some(&id))
                        .filter_map(|dep| title(&text(dep, "from")?))
                        .collect(),
                    id,
                })
            })
            .collect(),
        is_old_format: list(recipe, "steps")
            .iter()
            .any(|step| flag(step, "is_root") && text(step, "type").as_deref() == Some("molecule")),
    }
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
    fn formula_scope<'a>(
        &'a self,
        rig: Option<&'a str>,
    ) -> Result<(&'static str, &'a str), String> {
        let (_, name) = self
            .api
            .as_ref()
            .ok_or("Formulas need a running local city.")?;
        Ok(rig.map_or(("city", name.as_str()), |rig| ("rig", rig)))
    }

    /// Those of `names` that the city has a file of its own for.
    async fn own_formulas(&self, names: &[String]) -> HashSet<String> {
        let names: Vec<_> = names
            .iter()
            .filter(|name| check_local_name(name).is_ok())
            .collect();
        let files: Vec<_> = names
            .iter()
            .flat_map(|name| [format!("{name}.toml"), format!("{name}.formula.toml")])
            .map(|file| detect::join(&self.files.path, &format!("formulas/{file}")))
            .collect();
        let found = self.host.read_files(&files).await.unwrap_or_default();
        names
            .into_iter()
            .zip(found.chunks(2))
            .filter(|(_, files)| files.iter().any(Option::is_some))
            .map(|(name, _)| name.clone())
            .collect()
    }

    pub(super) async fn formula_catalogue(
        &self,
        rig: Option<&str>,
    ) -> Result<CityFormulas, String> {
        let (kind, reference) = self.formula_scope(rig)?;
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
        let mut formulas: Vec<_> = rows.iter().take(MAX_ROWS).filter_map(formula).collect();
        if formulas.len() != rows.len().min(MAX_ROWS) {
            gather.fail("Some formula definitions could not be read.".into());
        }
        if rig.is_none() {
            let names: Vec<_> = formulas.iter().map(|f| f.name.clone()).collect();
            let own = self.own_formulas(&names).await;
            for formula in &mut formulas {
                formula.local = own.contains(&formula.name);
            }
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

fn check_source(source: &str) -> Result<(), String> {
    if source.trim().is_empty() || source.len() > MAX_SOURCE {
        return Err("Provide a non-empty formula up to 1 MiB.".into());
    }
    Ok(())
}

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

    /// Creates a formula of the city when `original` is missing, else replaces that text.
    pub async fn save_formula(
        &self,
        path: &str,
        name: &str,
        original: Option<&str>,
        source: String,
    ) -> Result<(), String> {
        check_source(&source)?;
        check_local_name(name)?;
        let city = self.open(path).await?;
        let (api, city_name) = city.writable()?;
        // PUT also creates and replaces, so what is there has to be compared first.
        if let Some(original) = original {
            if city.local_formula(name).await? != original {
                return Err("The formula changed since you opened it. Copy your draft and reopen it to compare.".into());
            }
        } else if !city.own_formulas(&[name.to_owned()]).await.is_empty() {
            return Err(format!("The city already has a formula named {name}."));
        }
        api.save_formula_source(city_name, name, source).await
    }

    /// The errors that gc finds in a formula. Nothing is written.
    pub async fn validate_formula(
        &self,
        path: &str,
        name: &str,
        source: String,
    ) -> Result<Vec<String>, String> {
        check_source(&source)?;
        check_local_name(name)?;
        let city = self.open(path).await?;
        let (api, city_name) = city.writable()?;
        let reply = api.validate_formula_source(city_name, name, source).await?;
        let errors: Vec<_> = list(&reply, "errors")
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect();
        if errors.is_empty() && !flag(&reply, "valid") {
            return Err("Gas City did not say whether the formula is valid.".into());
        }
        Ok(errors)
    }

    pub async fn delete_formula(&self, path: &str, name: &str) -> Result<(), String> {
        check_local_name(name)?;
        let city = self.open(path).await?;
        let (api, city_name) = city.writable()?;
        api.change(Method::DELETE, city_name, &["formulas", name], &[], None)
            .await
            .map(drop)
            .map_err(|error| error.message)
    }

    /// The steps with these values filled in. Creates nothing.
    pub async fn preview_formula(
        &self,
        path: &str,
        rig: Option<&str>,
        target: &str,
        selection: &CityFormulaSelection,
    ) -> Result<CityFormulaPreview, String> {
        let city = self.open(path).await?;
        let (api, city_name) = city.writable()?;
        let (kind, reference) = city.formula_scope(rig)?;
        let body = json!({"scope_kind": kind, "scope_ref": reference, "target": target, "vars": selection.vars});
        let route = ["formulas", selection.name.as_str(), "preview"];
        let mut show = vec!["formula", "show", "--json", selection.name.as_str()];
        show.extend(rig.iter().flat_map(|rig| ["--rig", *rig]));
        let (answer, recipe) = tokio::join!(
            api.change(Method::POST, city_name, &route, &[], Some(&body)),
            city.quiet(&show),
        );
        let answer = answer.map_err(|error| match error.status {
            Some(_) => error.message,
            None => "The supervisor did not answer.".into(),
        })?;
        // Without the recipe the preview is still complete, and gc says itself what it refuses.
        let recipe = match recipe {
            Answer::Cli(recipe) => recipe,
            _ => Value::Null,
        };
        Ok(preview(&answer, &recipe))
    }

    /// The latest runs of one formula, as far as the service lists them.
    pub async fn formula_runs(
        &self,
        path: &str,
        rig: Option<&str>,
        name: &str,
    ) -> Result<CityRuns, String> {
        let city = self.open(path).await?;
        let (kind, reference) = city.formula_scope(rig)?;
        let mut gather = Gather::new(&city);
        let answer = city
            .api(
                &["formulas", name, "runs"],
                &[("scope_kind", kind), ("scope_ref", reference)],
            )
            .await;
        let answer = gather.take(answer);
        let available = answer.is_some();
        let answer = answer.unwrap_or_default();
        let rows: Vec<_> = list(&answer, "recent_runs")
            .iter()
            .filter(|run| run.is_object())
            .cloned()
            .map(|mut run| {
                run["run_id"] = run["workflow_id"].take();
                run["formula"] = json!(name);
                run
            })
            .collect();
        let runs = city.reader().runs(&rows);
        let (runs, total, truncated) = bounded(runs, number(&answer, "run_count"), MAX_ROWS);
        Ok(CityRuns {
            available,
            runs,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }

    pub async fn formulas(&self, path: &str, rig: Option<&str>) -> Result<CityFormulas, String> {
        self.open(path).await?.formula_catalogue(rig).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_preview_names_the_steps_before_each_step() {
        let steps = preview(&json!({"description":"Check all","steps":[
            {"id":"c.look","title":"Look","kind":"task"},{"id":"c.write","title":"Write","kind":"task"}],
            "deps":[{"from":"c.look","to":"c.write","kind":"blocks"}]}), &Value::Null)
        .steps;
        assert_eq!(steps[1].after, ["Look"]);
        assert!(steps[0].after.is_empty());
    }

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
