//! Reads the TODO and FIXME comments of a project with `git grep`. That leaves out files that
//! git ignores, and works in WSL and over SSH like the other uses of git.
use super::{one_line, CodeFinding, Findings, FindingLevel, Found, MAX_FINDINGS, MAX_LINE};
use crate::traceability::{TraceError, TraceErrorKind, Workspace};

pub(crate) const TOOL: &str = "Comments";
const OUTPUT_LIMIT: usize = 32 * 1024 * 1024;
/// Longer lines are generated code.
const MAX_CODE_LINE: usize = 1_000;
const TAGS: [&str; 2] = ["TODO", "FIXME"];

pub(crate) async fn read(workspace: &Workspace) -> Result<Findings, TraceError> {
    // -w leaves out names such as TODO_LIST, -I binary files.
    let search = |place: &'static [&'static str]| {
        let mut args = vec!["grep", "-n", "-z", "-I", "-w", "--no-color"];
        args.extend_from_slice(place);
        args.extend(["-e", TAGS[0], "-e", TAGS[1]]);
        args
    };
    let output = match workspace
        .git_search(&search(&["--untracked"]), OUTPUT_LIMIT)
        .await
    {
        Err(error) if error.kind == TraceErrorKind::NotARepository => {
            let args = search(&["--no-index", "--exclude-standard"]);
            workspace.git_search(&args, OUTPUT_LIMIT).await?
        }
        output => output?,
    };
    Ok(parse(&output.text(), output.truncated))
}

/// From lines as `git grep -n -z` prints them: file, line number and text between zeros.
pub(super) fn parse(output: &str, is_cut: bool) -> Findings {
    let mut lines: Vec<&str> = output.split_terminator('\n').collect();
    if is_cut {
        lines.pop();
    }
    let mut findings = Findings {
        tools: vec![TOOL.into()],
        ..Findings::default()
    };
    for line in lines {
        let mut fields = line.splitn(3, '\0');
        let (Some(file), Some(number), Some(code)) = (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        if code.len() > MAX_CODE_LINE {
            continue;
        }
        let Some((tag, text)) = comment(file, code) else {
            continue;
        };
        findings.total += 1;
        if findings.found.len() < MAX_FINDINGS {
            findings.found.push(found(file, number, code, tag, text));
        }
    }
    findings
}

fn found(file: &str, line: &str, code: &str, tag: &str, text: &str) -> Found {
    let is_todo = tag == TAGS[0];
    let text = one_line(text, MAX_LINE);
    Found {
        identity: text.clone(),
        finding: CodeFinding {
            key: String::new(),
            tool: TOOL.into(),
            rule: tag.into(),
            rule_text: Some(
                if is_todo {
                    "Work that was left for later"
                } else {
                    "Code that is known to be wrong"
                }
                .into(),
            ),
            help_url: None,
            level: if is_todo {
                FindingLevel::Note
            } else {
                FindingLevel::Warning
            },
            priority: if is_todo { 3 } else { 2 },
            message: if text.is_empty() {
                format!("{tag} without a text")
            } else {
                text
            },
            file: Some(file.to_owned()),
            line: line.parse().ok(),
            code: Some(one_line(code, MAX_LINE)),
        },
    }
}

/// What starts a comment in a file, or nothing for files without comments.
fn comment_marks(file: &str) -> &'static [&'static str] {
    let name = file.rsplit('/').next().unwrap_or(file).to_lowercase();
    let ending = name.rsplit_once('.').map_or(name.as_str(), |(_, end)| end);
    match ending {
        "json" | "jsonl" | "ndjson" | "txt" | "csv" | "tsv" | "lock" | "log" | "patch" | "diff"
        | "sarif" => &[],
        "md" | "mdx" | "markdown" | "html" | "htm" | "xml" | "svg" | "xaml" | "csproj" => &["<!--"],
        "vue" | "svelte" | "astro" => &["//", "/*", "*", "<!--"],
        "py" | "rb" | "sh" | "bash" | "zsh" | "fish" | "pl" | "r" | "yml" | "yaml" | "toml"
        | "tf" | "nix" | "ex" | "exs" | "cr" | "jl" | "cmake" | "dockerfile" | "makefile"
        | "mk" | "gemfile" | "rakefile" | "justfile" | "gitignore" | "env" | "properties" => &["#"],
        "php" => &["//", "/*", "*", "#"],
        "sql" | "lua" | "hs" | "elm" | "ada" | "adb" | "ads" | "vhd" | "vhdl" => {
            &["--", "/*", "*", "{-"]
        }
        "clj" | "cljs" | "edn" | "lisp" | "el" | "scm" | "rkt" | "asm" | "s" | "ini" => &[";", "#"],
        "tex" | "erl" | "hrl" | "m" | "pro" => &["%", "//", "/*", "*"],
        "vb" | "vbs" | "bas" => &["'"],
        "ps1" | "psm1" => &["#", "<#"],
        "ml" | "mli" | "fs" | "fsx" | "pas" => &["(*", "//", "*"],
        "bat" | "cmd" => &["rem ", "REM ", "::"],
        "css" => &["/*", "*"],
        _ => &["//", "/*", "*", "#"],
    }
}

/// The tag and the text behind it, when they are in a comment and not in the code.
fn comment<'a>(file: &str, line: &'a str) -> Option<(&'static str, &'a str)> {
    let marks = comment_marks(file);
    if marks.is_empty() {
        return None;
    }
    let (tag, at) = TAGS
        .iter()
        .flat_map(|tag| line.match_indices(tag).map(move |(at, _)| (*tag, at)))
        .filter(|(tag, at)| is_whole_word(line, *at, tag.len()))
        .min_by_key(|(_, at)| *at)?;
    let (before, after) = (&line[..at], &line[at + tag.len()..]);
    // "TODO: ..." and "TODO(ann) ..." are meant as a mark wherever they stand in a comment.
    let is_marked = after.starts_with([':', '(']);
    let start = marks
        .iter()
        .filter_map(|mark| Some(comment_start(before, mark)? + mark.len()))
        .min();
    let is_comment = match start {
        Some(start) => is_marked || !before[start..].chars().any(char::is_alphanumeric),
        // The second line of a longer comment.
        None => is_marked && before.trim().is_empty(),
    };
    is_comment.then(|| (tag, comment_text(after)))
}

fn is_whole_word(line: &str, at: usize, length: usize) -> bool {
    let is_part = |c: char| c.is_alphanumeric() || c == '_';
    !line[..at].ends_with(is_part) && !line[at + length..].starts_with(is_part)
}

/// Where `mark` starts a comment in `text`, leaving out addresses and strings.
fn comment_start(text: &str, mark: &str) -> Option<usize> {
    let is_start = |at: usize| {
        let before = &text[..at];
        let quotes = before.matches('"').count();
        if quotes % 2 == 1 {
            return false;
        }
        match mark {
            "//" | "/*" | "<!--" | "<#" | "(*" | "{-" => !before.ends_with(':'),
            "*" | "rem " | "REM " | "::" => before.trim().is_empty(),
            _ => before.is_empty() || before.ends_with(char::is_whitespace),
        }
    };
    text.match_indices(mark)
        .map(|(at, _)| at)
        .find(|at| is_start(*at))
}

/// Without a name in brackets, punctuation at the start and the end of the comment.
fn comment_text(after: &str) -> &str {
    let mut text = after.trim_start();
    if let Some((_, rest)) = text.strip_prefix('(').and_then(|rest| rest.split_once(')')) {
        text = rest;
    }
    let text = text.trim_start_matches(|c: char| c.is_whitespace() || matches!(c, ':' | '-' | ']'));
    let end = ["*/", "-->", "#>", "*)", "-}"]
        .iter()
        .filter_map(|end| text.find(end))
        .min();
    text[..end.unwrap_or(text.len())].trim_end()
}
