//! What each workflow run has used, from the table of `gc costs`. gc has no JSON for it.
use super::model::*;
use super::{GasCity, Gather};

/// Run, calls, tokens in and out, cache read and written, seconds, dollars, calls without a price.
const COLUMNS: usize = 9;

/// Lines without a run belong to work outside of runs and are left out, like the total.
fn run_costs(table: &str) -> Vec<RunCost> {
    let lines = table.lines().skip_while(|line| !line.starts_with("RUN "));
    lines
        .skip(1)
        .take_while(|line| !line.trim().is_empty())
        .filter_map(|line| {
            let cells: Vec<&str> = line.split_whitespace().collect();
            if cells.len() != COLUMNS || cells[0] == "TOTAL" {
                return None;
            }
            let number = |at: usize| cells[at].replace(',', "").parse::<f64>().ok();
            let whole = |at: usize| cells[at].parse::<u32>().ok();
            Some(RunCost {
                run_id: cells[0].to_owned(),
                usage: UsageWindow {
                    model_calls: whole(1)?,
                    input_tokens: number(2)?,
                    output_tokens: number(3)?,
                    cache_tokens: number(4)? + number(5)?,
                    compute_seconds: number(6)?,
                    cost_usd: number(7)?,
                    unpriced: whole(8)?,
                },
            })
        })
        .collect()
}

impl GasCity {
    pub async fn run_costs(&self, city_path: &str) -> Result<CityRunCosts, String> {
        let city = self.open(city_path).await?;
        city.writable()?;
        let mut gather = Gather::new(&city);
        let runs = match city.gc_text(&["costs"]).await {
            Ok(output) if output.exit_code == Some(0) => {
                gather.source = CitySource::Cli;
                run_costs(&String::from_utf8_lossy(&output.stdout))
            }
            Ok(output) => {
                gather.fail(String::from_utf8_lossy(&output.stderr).trim().to_owned());
                Vec::new()
            }
            Err(failure) => {
                gather.fail(failure.message);
                Vec::new()
            }
        };
        Ok(CityRunCosts {
            runs,
            info: gather.finish(&city),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_table_and_leaves_out_what_belongs_to_no_run() {
        // Written by gc 1.5.3.
        let table = "\
RUN     INVOCATIONS  IN    OUT  CACHE_R  CACHE_C  WALL_S  EST_USD  UNPRICED
        1            7     3    0        0        0.0     0.0100   0
po-ux1  2            1210  303  5000     100      12.5    0.4200   1
TOTAL   3            1217  306  5000     100      12.5    0.4300   1

Note: 1 invocation(s) had no pricing and are excluded from EST_USD.
";
        let costs = run_costs(table);
        assert_eq!(costs.len(), 1);
        let RunCost { run_id, usage } = &costs[0];
        assert_eq!((run_id.as_str(), usage.model_calls), ("po-ux1", 2));
        assert_eq!((usage.input_tokens, usage.cache_tokens), (1210.0, 5100.0));
        assert_eq!((usage.cost_usd, usage.unpriced), (0.42, 1));
        assert!(run_costs("No usage facts recorded yet (/x/.gc/usage.jsonl).").is_empty());
    }
}
