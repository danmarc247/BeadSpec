//! Prices of models in USD per million tokens. A model without a row has no price:
//! a similar name says nothing about the price, so names are compared in full.
//!
//! Read on 2026-12-26 from the price pages of the makers:
//! - platform.claude.com/docs/en/about-claude/pricing
//! - developers.openai.com/api/docs/pricing and the pages of the single models
//! - cloud.google.com/vertex-ai/generative-ai/pricing and aistudio.google.com/docs/pricing
//!
//! Models that these pages no longer list keep the price they had in earlier versions.

use regex::Regex;
use std::sync::OnceLock;

/// Tokens of one model call. No token is in two fields.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub(super) struct TokenCounts {
    /// Input that was neither read from nor written to a cache.
    pub input: f64,
    /// Output with reasoning.
    pub output: f64,
    pub cache_read: f64,
    /// Written to the cache for the shortest time, 5 minutes for Claude.
    pub cache_write: f64,
    /// Written to the cache for one hour.
    pub cache_write_1h: f64,
}

impl TokenCounts {
    pub fn cache(&self) -> f64 {
        self.cache_read + self.cache_write + self.cache_write_1h
    }

    pub fn is_empty(&self) -> bool {
        self.input + self.output + self.cache() <= 0.0
    }
}

#[derive(Debug, Clone, Copy)]
struct Rates {
    input: f64,
    output: f64,
    cache_read: f64,
}

#[derive(Debug, Clone, Copy)]
struct ModelPrice {
    base: Rates,
    /// Rates for the whole call when its prompt has more tokens than this.
    long: Option<(f64, Rates)>,
    /// A cache write costs 1.25 times the input price, or twice for one hour.
    /// The other models bill it as normal input.
    charges_cache_writes: bool,
}

const fn flat(input: f64, output: f64, cache_read: f64) -> ModelPrice {
    ModelPrice {
        base: Rates {
            input,
            output,
            cache_read,
        },
        long: None,
        charges_cache_writes: false,
    }
}

impl ModelPrice {
    const fn with_cache_writes(mut self) -> Self {
        self.charges_cache_writes = true;
        self
    }

    const fn above(mut self, prompt: f64, input: f64, output: f64, cache_read: f64) -> Self {
        let rates = Rates {
            input,
            output,
            cache_read,
        };
        self.long = Some((prompt, rates));
        self
    }
}

const fn claude(input: f64, output: f64, cache_read: f64) -> ModelPrice {
    flat(input, output, cache_read).with_cache_writes()
}

/// OpenAI models with a higher price for the whole call above 272,000 input tokens.
const fn gpt(input: f64, output: f64, cache_read: f64) -> ModelPrice {
    let long = (input * 2.0, output * 1.5, cache_read * 2.0);
    flat(input, output, cache_read).above(272_000.0, long.0, long.1, long.2)
}

const PRICES: &[(&str, ModelPrice)] = &[
    ("claude-fable-5-2", claude(8.0, 40.0, 0.2)),
    ("claude-mythos-5-2", claude(8.0, 40.0, 0.2)),
    ("claude-fable-5-1", claude(10.0, 50.0, 0.25)),
    ("claude-mythos-5-1", claude(10.0, 50.0, 0.25)),
    ("claude-fable-5", claude(10.0, 50.0, 1.0)),
    ("claude-mythos-5", claude(10.0, 50.0, 1.0)),
    ("claude-opus-5-6", claude(4.0, 20.0, 0.2)),
    ("claude-opus-5-5", claude(4.0, 20.0, 0.2)),
    ("claude-opus-5", claude(5.0, 25.0, 0.5)),
    ("claude-opus-4-8", claude(5.0, 25.0, 0.5)),
    ("claude-opus-4-7", claude(5.0, 25.0, 0.5)),
    ("claude-opus-4-6", claude(5.0, 25.0, 0.5)),
    ("claude-opus-4-5", claude(5.0, 25.0, 0.5)),
    ("claude-opus-4-1", claude(15.0, 75.0, 1.5)),
    ("claude-opus-4-0", claude(15.0, 75.0, 1.5)),
    ("claude-opus-4", claude(15.0, 75.0, 1.5)),
    ("claude-3-opus", claude(15.0, 75.0, 1.5)),
    ("claude-sonnet-5-6", claude(2.0, 10.0, 0.1)),
    ("claude-sonnet-5-5", claude(2.0, 10.0, 0.1)),
    ("claude-sonnet-5", claude(2.0, 10.0, 0.2)),
    ("claude-sonnet-4-6", claude(3.0, 15.0, 0.3)),
    ("claude-sonnet-4-5", claude(3.0, 15.0, 0.3)),
    ("claude-sonnet-4-0", claude(3.0, 15.0, 0.3)),
    ("claude-sonnet-4", claude(3.0, 15.0, 0.3)),
    ("claude-3-7-sonnet", claude(3.0, 15.0, 0.3)),
    ("claude-3-5-sonnet", claude(3.0, 15.0, 0.3)),
    ("claude-3-sonnet", claude(3.0, 15.0, 0.3)),
    (
        "claude-haiku-5-5",
        claude(0.1, 0.5, 0.01).above(100_000.0, 0.5, 2.5, 0.05),
    ),
    ("claude-haiku-4-5", claude(1.0, 5.0, 0.1)),
    ("claude-3-5-haiku", claude(0.8, 4.0, 0.08)),
    ("claude-3-haiku", claude(0.25, 1.25, 0.03)),
    ("gpt-6.3-astra", gpt(8.0, 40.0, 0.4).with_cache_writes()),
    ("gpt-6.2-astra", gpt(8.0, 40.0, 0.4).with_cache_writes()),
    ("gpt-6-astra", gpt(10.0, 50.0, 1.0).with_cache_writes()),
    ("gpt-6.2-sol", gpt(2.0, 10.0, 0.1).with_cache_writes()),
    ("gpt-6.1-sol", gpt(2.0, 10.0, 0.1).with_cache_writes()),
    ("gpt-6-sol", gpt(2.0, 10.0, 0.2).with_cache_writes()),
    ("gpt-6.1-terra", gpt(1.0, 5.0, 0.05).with_cache_writes()),
    ("gpt-6-luna", gpt(0.1, 0.5, 0.01).with_cache_writes()),
    ("gpt-5.6-sol", gpt(5.0, 30.0, 0.5).with_cache_writes()),
    ("gpt-5.6-terra", gpt(2.0, 12.0, 0.2).with_cache_writes()),
    ("gpt-5.6-luna", gpt(0.2, 1.2, 0.02).with_cache_writes()),
    ("gpt-5.5", gpt(5.0, 30.0, 0.5)),
    // The pro models have no price for cached input, so it counts as input.
    ("gpt-5.5-pro", gpt(30.0, 180.0, 30.0)),
    ("gpt-5.4", gpt(2.5, 15.0, 0.25)),
    ("gpt-5.4-pro", gpt(30.0, 180.0, 30.0)),
    ("gpt-5.4-mini", flat(0.75, 4.5, 0.075)),
    ("gpt-5.4-nano", flat(0.2, 1.25, 0.02)),
    ("gpt-5.3-codex", flat(1.75, 14.0, 0.175)),
    ("gpt-5.2", flat(1.75, 14.0, 0.175)),
    ("gpt-5.2-codex", flat(1.75, 14.0, 0.175)),
    ("gpt-5.2-pro", flat(21.0, 168.0, 21.0)),
    ("gpt-5.1", flat(1.25, 10.0, 0.125)),
    ("gpt-5.1-codex", flat(1.25, 10.0, 0.125)),
    ("gpt-5.1-codex-max", flat(1.25, 10.0, 0.125)),
    ("gpt-5.1-codex-mini", flat(0.25, 2.0, 0.025)),
    ("gpt-5", flat(1.25, 10.0, 0.125)),
    ("gpt-5-codex", flat(1.25, 10.0, 0.125)),
    ("gpt-5-mini", flat(0.25, 2.0, 0.025)),
    ("gpt-5-nano", flat(0.05, 0.4, 0.005)),
    ("gpt-4.1", flat(2.0, 8.0, 0.5)),
    ("gpt-4.1-mini", flat(0.4, 1.6, 0.1)),
    ("gpt-4.1-nano", flat(0.1, 0.4, 0.025)),
    ("gpt-4o", flat(2.5, 10.0, 1.25)),
    ("gpt-4o-mini", flat(0.15, 0.6, 0.075)),
    ("o3", flat(2.0, 8.0, 0.5)),
    ("o3-mini", flat(1.1, 4.4, 0.55)),
    ("o3-pro", flat(20.0, 80.0, 20.0)),
    ("o4-mini", flat(1.1, 4.4, 0.275)),
    (
        "gemini-3.1-pro-preview",
        flat(2.0, 12.0, 0.2).above(200_000.0, 4.0, 18.0, 0.4),
    ),
    (
        "gemini-2.5-pro",
        flat(1.25, 10.0, 0.125).above(200_000.0, 2.5, 15.0, 0.25),
    ),
    ("gemini-2.5-flash", flat(0.3, 2.5, 0.03)),
    ("gemini-2.0-flash", flat(0.1, 0.4, 0.025)),
    ("gemini-1.5-flash", flat(0.075, 0.3, 0.01875)),
    ("gemini-1.5-pro", flat(1.25, 5.0, 0.3125)),
];

/// The name without the date, provider and variant that tools add, for example
/// `us.anthropic.claude-opus-4-5-20251101-v1:0` or `claude-sonnet-4.5[1m]`.
fn plain_name(model: &str) -> String {
    static EXTRA: OnceLock<Regex> = OnceLock::new();
    let extra = EXTRA.get_or_init(|| {
        Regex::new(r"(?:-latest|-\d{8}|-\d{4}-\d{2}-\d{2})?(?:-v\d+)?(?:[@:\[].*)?$")
            .expect("valid model name regex")
    });
    let lower = model.trim().to_ascii_lowercase();
    let bare = lower.rsplit('/').next().unwrap_or(&lower);
    let bare = bare.find("claude").map_or(bare, |start| &bare[start..]);
    let name = extra.replace(bare, "");
    if name.starts_with("claude") {
        // Some gateways write the version of Claude with a dot.
        name.replace('.', "-")
    } else {
        name.into_owned()
    }
}

/// Estimates the cost of one call. `None` when the price of the model is unknown.
pub(super) fn estimate_call_cost_usd(model: Option<&str>, tokens: &TokenCounts) -> Option<f64> {
    let name = plain_name(model?);
    let (_, price) = PRICES.iter().find(|(known, _)| *known == name)?;
    let rates = match price.long {
        Some((limit, rates)) if tokens.input + tokens.cache() > limit => rates,
        _ => price.base,
    };
    let (write, write_1h) = if price.charges_cache_writes {
        (rates.input * 1.25, rates.input * 2.0)
    } else {
        (rates.input, rates.input)
    };
    let total = tokens.input * rates.input
        + tokens.output * rates.output
        + tokens.cache_read * rates.cache_read
        + tokens.cache_write * write
        + tokens.cache_write_1h * write_1h;
    Some(total / 1_000_000.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MILLION: f64 = 1_000_000.0;

    fn cost(model: &str, tokens: TokenCounts) -> Option<f64> {
        estimate_call_cost_usd(Some(model), &tokens)
    }

    fn assert_cost(model: &str, tokens: TokenCounts, expected: f64) {
        let actual = cost(model, tokens).unwrap_or_else(|| panic!("no price for {model}"));
        assert!((actual - expected).abs() < 1e-9, "{model}: {actual}");
    }

    #[test]
    fn each_model_has_its_own_price() {
        let output = TokenCounts {
            output: MILLION,
            ..Default::default()
        };
        for (model, expected) in [
            ("claude-opus-4-20250514", 75.0),
            ("claude-opus-4-1-20250805", 75.0),
            ("claude-opus-4-5-20251101", 25.0),
            ("claude-opus-4-8", 25.0),
            ("claude-opus-5-6[1m]", 20.0),
            ("claude-sonnet-5", 10.0),
            ("anthropic/claude-sonnet-4.5", 15.0),
            ("us.anthropic.claude-haiku-4-5-20251001-v1:0", 5.0),
            ("claude-opus-4-5@20251101", 25.0),
            ("claude-3-5-haiku-latest", 4.0),
            ("gpt-5-2025-08-07", 10.0),
            ("openai/gpt-5.5", 30.0),
            ("gpt-5.1-codex-mini", 2.0),
            ("gemini-2.5-pro", 10.0),
        ] {
            assert_cost(model, output, expected);
        }
    }

    #[test]
    fn a_model_that_only_looks_similar_has_no_price() {
        for model in [
            "claude-opus-4-9",
            "claude-opus-7",
            "gpt-5.9",
            "gpt-5-turbo",
            "o4",
            "gemini-3-flash",
            "my-gpt-4o-copy",
            "mystery-local-llm-7b",
            "",
        ] {
            assert_eq!(cost(model, TokenCounts::default()), None, "{model}");
        }
        assert_eq!(estimate_call_cost_usd(None, &TokenCounts::default()), None);
    }

    #[test]
    fn cache_writes_cost_more_than_input_and_reads_less() {
        let read = TokenCounts {
            cache_read: MILLION,
            ..Default::default()
        };
        let write = TokenCounts {
            cache_write: MILLION,
            ..Default::default()
        };
        let write_1h = TokenCounts {
            cache_write_1h: MILLION,
            ..Default::default()
        };
        assert_cost("claude-opus-4-5", read, 0.5);
        assert_cost("claude-opus-4-5", write, 6.25);
        assert_cost("claude-opus-4-5", write_1h, 10.0);
        assert_cost("gpt-5", write, 1.25);
    }

    #[test]
    fn a_long_prompt_has_the_long_price_for_the_whole_call() {
        let tokens = |cache_read| TokenCounts {
            input: 10_000.0,
            output: 10_000.0,
            cache_read,
            ..Default::default()
        };
        assert_cost("claude-haiku-5-5", tokens(90_000.0), 0.0069);
        assert_cost("claude-haiku-5-5", tokens(100_000.0), 0.035);
        assert_cost("gpt-5.5", tokens(300_000.0), 0.1 + 0.45 + 0.3);
    }
}
