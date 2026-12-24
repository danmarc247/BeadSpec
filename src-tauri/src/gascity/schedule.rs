//! Orders that are switched off or run by hand, and the steps of a workflow run.
use super::host::GcFailure;
use super::model::*;
use super::needs_you::check;
use super::read::{list, text};
use super::{detect, Answer, City, GasCity};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};

/// Each one that gc leaves out of its list costs a request.
const MAX_LOOKUPS: usize = 20;
const MAX_ORDER_OUTPUT: usize = 20_000;
const MAX_ARGUMENT: usize = 16_384;

/// Orders that `city.toml` switches off. gc leaves them out of its list.
fn switched_off(config: &str) -> Vec<String> {
    let table: toml::Table = config.parse().unwrap_or_default();
    let overrides = table
        .get("orders")
        .and_then(|orders| orders.get("overrides"))
        .and_then(toml::Value::as_array);
    overrides
        .into_iter()
        .flatten()
        .filter(|entry| entry.get("enabled").and_then(toml::Value::as_bool) == Some(false))
        .filter_map(|entry| Some(entry.get("name")?.as_str()?.to_owned()))
        .collect()
}

/// The end of what a script wrote: that is where it says how it went.
fn last_part(output: &str) -> String {
    let output = output.trim();
    let excess = output.len().saturating_sub(MAX_ORDER_OUTPUT);
    if excess == 0 {
        return output.to_owned();
    }
    let start = (excess..output.len())
        .find(|at| output.is_char_boundary(*at))
        .unwrap_or(output.len());
    format!("…{}", &output[start..])
}

/// Arguments that an order declares as `[order.params]`, required ones first. gc uses only the
/// name and `required`: a default in the file has no effect.
fn declared_arguments(source: &str) -> Result<Vec<OrderArgument>, String> {
    let file: toml::Table = source
        .parse()
        .map_err(|_| "The file of this order could not be read.")?;
    let params = file
        .get("order")
        .and_then(|order| order.get("params"))
        .and_then(toml::Value::as_table);
    let mut arguments: Vec<_> = params
        .into_iter()
        .flatten()
        .map(|(name, param)| OrderArgument {
            name: name.clone(),
            description: param
                .get("description")
                .and_then(toml::Value::as_str)
                .map(str::to_owned),
            required: param.get("required").and_then(toml::Value::as_bool) == Some(true),
        })
        .collect();
    arguments.sort_by_key(|argument| !argument.required);
    Ok(arguments)
}

/// gc would read a name that starts with a dash as an option.
fn check_order(name: &str, rig: Option<&str>) -> Result<(), String> {
    for part in [Some(name), rig].into_iter().flatten() {
        check(part)?;
        if part.starts_with('-') {
            return Err(format!("invalid name '{part}'"));
        }
    }
    Ok(())
}

fn as_vars(arguments: &BTreeMap<String, String>) -> Result<Vec<String>, String> {
    let is_name =
        |name: &str| !name.is_empty() && !name.contains('=') && !name.contains(char::is_whitespace);
    arguments
        .iter()
        .map(|(name, value)| {
            if !is_name(name) || value.contains('\0') || value.len() > MAX_ARGUMENT {
                return Err(format!(
                    "The argument '{name}' cannot be passed to an order."
                ));
            }
            Ok(format!("{name}={value}"))
        })
        .collect()
}

impl City {
    /// Adds the orders that are switched off to `orders`, so that they can be switched on again.
    pub(super) async fn with_switched_off(&self, orders: &[Value]) -> Vec<Value> {
        let mut all = orders.to_vec();
        let known: HashSet<_> = orders
            .iter()
            .filter_map(|order| text(order, "name"))
            .collect();
        let path = detect::join(&self.files.path, "city.toml");
        let config = self
            .host
            .read_files(&[path])
            .await
            .ok()
            .and_then(|files| files.into_iter().next().flatten())
            .unwrap_or_default();
        let missing = switched_off(&config)
            .into_iter()
            .filter(|name| !known.contains(name));
        for name in missing.take(MAX_LOOKUPS) {
            let found = match &self.api {
                Some(_) if check(&name).is_ok() => match self.api(&["order", &name], &[]).await {
                    Answer::Api(order) => Some(order),
                    _ => None,
                },
                _ => None,
            };
            let mut order = found
                .filter(Value::is_object)
                .unwrap_or_else(|| json!({ "name": name }));
            order["enabled"] = json!(false);
            all.push(order);
        }
        all
    }
}

impl GasCity {
    /// What an order can be given when it is run by hand. gc lists no arguments, so they are read
    /// from the file that gc names.
    pub async fn order_arguments(
        &self,
        city_path: &str,
        name: &str,
        rig: Option<&str>,
    ) -> Result<Vec<OrderArgument>, String> {
        check_order(name, rig)?;
        let city = self.open(city_path).await?;
        let mut args = vec!["order", "show", name, "--json"];
        if let Some(rig) = rig {
            args.extend(["--rig", rig]);
        }
        let order = match city.quiet(&args).await {
            Answer::Cli(order) => order,
            Answer::Failed(problem) => return Err(problem),
            _ => Value::Null,
        };
        let path = order
            .get("order")
            .and_then(|order| text(order, "source"))
            .ok_or("Gas City did not name the file of this order.")?;
        let files = city.host.read_files(&[path]).await?;
        let source = files.into_iter().flatten().next();
        declared_arguments(&source.ok_or("The file of this order was not found.")?)
    }

    /// Runs an order now, whatever its schedule says. The API only does that for webhooks.
    pub async fn run_order(
        &self,
        city_path: &str,
        name: &str,
        rig: Option<&str>,
        is_formula: bool,
        arguments: &BTreeMap<String, String>,
    ) -> Result<OrderRun, String> {
        check_order(name, rig)?;
        let vars = as_vars(arguments)?;
        let city = self.open(city_path).await?;
        city.writable()?;
        let mut args = vec!["order", "run", name];
        if let Some(rig) = rig {
            args.extend(["--rig", rig]);
        }
        // gc refuses --json for scripts, because their output is free text.
        if is_formula {
            args.push("--json");
        }
        for var in &vars {
            args.extend(["--var", var]);
        }
        let output = city
            .host
            .gc_order(city.gc.as_deref(), &city.files.path, &args)
            .await
            .map_err(|GcFailure { message }| message)?;
        let started: Value = is_formula
            .then(|| serde_json::from_str(&output).ok())
            .flatten()
            .unwrap_or_default();
        Ok(OrderRun {
            output: (!is_formula)
                .then(|| last_part(&output))
                .filter(|output| !output.is_empty()),
            run: text(&started, "wisp_id").map(|id| city.reader().bead(&id)),
            agent: text(&started, "routed_to"),
        })
    }

    /// One workflow run with its steps, in the order gc lists them.
    pub async fn look_at_run(&self, city_path: &str, run_id: &str) -> Result<RunLook, String> {
        check(run_id)?;
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let path = ["runs", run_id, "steps"];
        let (run, steps) =
            tokio::try_join!(api.city(name, &path[..2], &[]), api.city(name, &path, &[]),)?;
        let reader = city.reader();
        let run = reader
            .runs(std::slice::from_ref(&run))
            .pop()
            .ok_or("The answer of Gas City has no run")?;
        let steps = list(&steps, "steps")
            .iter()
            .filter_map(|step| {
                let mut bead = reader.bead(&text(step, "id")?);
                bead.title = text(step, "title");
                Some(RunStep {
                    bead,
                    status: text(step, "status").unwrap_or_else(|| "unknown".into()),
                    assignee: text(step, "assignee"),
                })
            })
            .collect();
        Ok(RunLook { run, steps })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_orders_that_are_off() {
        let config = r#"
            [[orders.overrides]]
            name = "digest"
            enabled = false
            [[orders.overrides]]
            name = "sweep"
            enabled = true
            [[orders.overrides]]
            name = "check"
            interval = "5m"
        "#;
        assert_eq!(switched_off(config), ["digest"]);
        assert!(switched_off("not toml [").is_empty());
        assert!(switched_off("[workspace]\nname = \"x\"").is_empty());
    }

    #[test]
    fn reads_the_declared_arguments() {
        let source = r#"
            [order]
            exec = "echo $name"
            [order.params.place]
            description = "Where"
            default = "port"
            [order.params.who]
            required = true
        "#;
        let found = declared_arguments(source).unwrap();
        let found: Vec<_> = found
            .iter()
            .map(|a| (a.name.as_str(), a.description.as_deref(), a.required))
            .collect();
        assert_eq!(
            found,
            [("who", None, true), ("place", Some("Where"), false)]
        );
        assert!(declared_arguments("[order]\nexec = 'x'")
            .unwrap()
            .is_empty());
        assert!(declared_arguments("not toml [").is_err());
    }

    #[test]
    fn arguments_need_a_usable_name() {
        let vars =
            |name: &str, value: &str| as_vars(&BTreeMap::from([(name.into(), value.into())]));
        assert_eq!(vars("who", "a = b").unwrap(), ["who=a = b"]);
        for bad in ["", "a=b", "a b"] {
            assert!(vars(bad, "x").is_err());
        }
        assert!(vars("who", "x\0y").is_err());
    }

    #[test]
    fn keeps_the_end_of_a_long_output() {
        assert_eq!(last_part(" done\n"), "done");
        let long = format!("{}ä{}", "x".repeat(10), "y".repeat(MAX_ORDER_OUTPUT - 1));
        let kept = last_part(&long);
        assert!(kept.starts_with("…y") && kept.ends_with('y'));
    }
}
