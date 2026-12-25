//! Finds issues whose title is about the same thing, for the forms that create one.
//!
//! A project can have more than 10,000 issues and the search runs while somebody types, so
//! titles are not compared one by one. The index maps each word to the issues that have it,
//! and each group of three letters to the words that contain it. That second step finds other
//! forms of a word and spelling mistakes.
use std::collections::HashMap;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

/// Titles scoring less have too little in common to be worth a look.
const ENOUGH: f32 = 0.5;
/// One shared word says too little, whatever its weight.
const MIN_SHARED: usize = 2;
/// Words such as "the" are in the index because they are the only difference between some
/// titles, but they hardly count.
const FILLER_WEIGHT: f32 = 0.1;
/// Longer texts are pasted logs, and their first words say what they are about.
const MAX_WORDS: usize = 40;

/// Words without a subject of their own in the languages most titles are written in, after
/// `fold`. In a large project their number gives them away; this list is for small ones.
const FILLERS: &[&str] = &[
    // English
    "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for", "from", "has",
    "have", "in", "into", "is", "it", "not", "of", "on", "or", "should", "that", "the", "this",
    "to", "was", "when", "with", // German
    "auf", "aus", "bei", "beim", "das", "dem", "den", "der", "die", "ein", "eine", "einen", "fur",
    "im", "ist", "mit", "nach", "nicht", "oder", "sich", "sind", "und", "von", "wenn", "wird",
    "zu", "zum", "zur", // French
    "au", "aux", "avec", "ce", "dans", "de", "des", "du", "est", "et", "la", "le", "les", "ne",
    "ou", "par", "pas", "pour", "que", "qui", "sur", "un", "une", // Spanish and Portuguese
    "al", "com", "como", "con", "cuando", "da", "del", "dos", "e", "el", "em", "en", "es", "las",
    "los", "na", "nao", "no", "o", "os", "para", "por", "se", "sin", "um", "uma", "y",
    // Italian
    "che", "di", "gli", "i", "il", "nel", "non", "per", "quando", "si", // Dutch
    "bij", "een", "het", "met", "naar", "niet", "op", "van", "voor", "zijn", // Russian
    "в", "для", "и", "из", "к", "на", "не", "по", "при", "с",
];

/// Lower case without accents, so that "Überprüfen" and "uberprufen" are the same word.
fn fold(text: &str) -> String {
    if text.is_ascii() {
        return text.to_ascii_lowercase();
    }
    let mut folded = String::with_capacity(text.len());
    for c in text.nfkd().filter(|c| !is_combining_mark(*c)) {
        for c in c.to_lowercase() {
            match c {
                'ß' => folded.push_str("ss"),
                'æ' => folded.push_str("ae"),
                'œ' => folded.push_str("oe"),
                'ø' => folded.push('o'),
                'đ' | 'ð' => folded.push('d'),
                'ł' => folded.push('l'),
                'ı' => folded.push('i'),
                c => folded.push(c),
            }
        }
    }
    folded
}

#[derive(PartialEq, Clone, Copy)]
enum Script {
    /// Words have spaces between them, or are apart in another way.
    Spaced,
    Chinese,
    Hiragana,
    Katakana,
    /// Thai, Lao, Myanmar, Khmer
    SouthEastAsian,
}

fn script(c: char) -> Script {
    match c {
        '\u{0E00}'..='\u{0EFF}' | '\u{1000}'..='\u{109F}' | '\u{1780}'..='\u{17FF}' => {
            Script::SouthEastAsian
        }
        '\u{3040}'..='\u{309F}' => Script::Hiragana,
        '\u{30A0}'..='\u{30FF}' => Script::Katakana,
        '\u{3400}'..='\u{4DBF}'
        | '\u{4E00}'..='\u{9FFF}'
        | '\u{F900}'..='\u{FAFF}'
        | '\u{20000}'..='\u{3FFFF}' => Script::Chinese,
        _ => Script::Spaced,
    }
}

/// The words of a title, each one once. Text without spaces gives its pairs of characters.
fn words(title: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let mut add = |word: String| {
        if found.len() < MAX_WORDS && !found.contains(&word) {
            found.push(word);
        }
    };
    for run in fold(title).split(|c: char| !c.is_alphanumeric()) {
        let characters: Vec<char> = run.chars().collect();
        for part in characters.chunk_by(|a, b| script(*a) == script(*b)) {
            // Katakana spells whole words from other languages.
            let is_word = matches!(script(part[0]), Script::Spaced | Script::Katakana);
            if is_word || part.len() == 1 {
                add(part.iter().collect());
            } else {
                part.windows(2).for_each(|pair| add(pair.iter().collect()));
            }
        }
    }
    found
}

/// Groups of three letters, with a mark at both ends so that the start of a word counts too.
fn trigrams(word: &[char]) -> impl Iterator<Item = [char; 3]> + '_ {
    let at = move |i: usize| match i {
        0 => ' ',
        i => word.get(i - 1).copied().unwrap_or(' '),
    };
    (0..word.len()).map(move |i| [at(i), at(i + 1), at(i + 2)])
}

/// Insertions, deletions, changed letters and swapped neighbours between two words, or `None`
/// when there are more than `most`. Uses stack-allocated row buffers for typical words (<= 63 chars)
/// for zero heap allocations on the hot typing path.
fn typing_errors(a: &[char], b: &[char], most: usize) -> Option<usize> {
    if a.len().abs_diff(b.len()) > most {
        return None;
    }
    let cols = b.len() + 1;
    if cols <= 64 {
        let mut r0 = [0usize; 64];
        let mut r1 = [0usize; 64];
        let mut r2 = [0usize; 64];
        for (j, slot) in r1.iter_mut().take(cols).enumerate() {
            *slot = j;
        }
        return typing_errors_in_buffers(
            a,
            b,
            most,
            &mut r0[..cols],
            &mut r1[..cols],
            &mut r2[..cols],
        );
    }
    let mut r0 = vec![0usize; cols];
    let mut r1: Vec<usize> = (0..cols).collect();
    let mut r2 = vec![0usize; cols];
    typing_errors_in_buffers(a, b, most, &mut r0, &mut r1, &mut r2)
}

#[inline]
fn typing_errors_in_buffers<'a>(
    a: &[char],
    b: &[char],
    most: usize,
    mut before_last: &'a mut [usize],
    mut last: &'a mut [usize],
    mut curr: &'a mut [usize],
) -> Option<usize> {
    for i in 1..=a.len() {
        curr[0] = i;
        let mut row_min = i;
        let ai = a[i - 1];
        for j in 1..=b.len() {
            let changed = last[j - 1] + usize::from(ai != b[j - 1]);
            let mut errors = changed.min(last[j] + 1).min(curr[j - 1] + 1);
            if i > 1 && j > 1 && ai == b[j - 2] && a[i - 2] == b[j - 1] {
                errors = errors.min(before_last[j - 2] + 1);
            }
            curr[j] = errors;
            if errors < row_min {
                row_min = errors;
            }
        }
        if row_min > most {
            return None;
        }
        std::mem::swap(&mut before_last, &mut last);
        std::mem::swap(&mut last, &mut curr);
    }
    let final_err = last[b.len()];
    (final_err <= most).then_some(final_err)
}

/// How much two words mean the same, from 0 to 1.
fn alike(a: &[char], b: &[char]) -> f32 {
    if a == b {
        return 1.0;
    }
    // "Phase 3" and "Phase 4" differ on purpose.
    if [a, b]
        .iter()
        .any(|word| word.iter().any(|c| c.is_numeric()))
    {
        return 0.0;
    }
    let (short, long) = if a.len() <= b.len() { (a, b) } else { (b, a) };
    if short.len() < 4 {
        return 0.0;
    }
    let length = |word: &[char]| word.len() as f32;
    let ratio = length(short) / length(long);
    // "reservation" and "reservations"
    if long.starts_with(short) {
        return 0.6 + 0.4 * ratio;
    }
    // "Seite" in "Reservierungsseite"
    if short.len() >= 5 && long.ends_with(short) {
        return 0.5 + 0.4 * ratio;
    }
    let most = match short.len() {
        4 => 0,
        5..=7 => 1,
        _ => 2,
    };
    if let Some(errors) = typing_errors(a, b, most) {
        return 1.0 - 1.5 * errors as f32 / length(short);
    }
    // "deletes" and "deleting"
    let same_start = a.iter().zip(b).take_while(|(a, b)| a == b).count();
    let share = 2.0 * same_start as f32 / (length(a) + length(b));
    if same_start >= 5 && share >= 0.65 {
        return share.min(0.8);
    }
    0.0
}

#[derive(Debug)]
struct Word {
    letters: Vec<char>,
    /// The titles that have it, in rising order.
    titles: Vec<u32>,
    weight: f32,
}

/// The words of all titles. Built once for a list of titles that does not change.
#[derive(Debug)]
pub struct TitleIndex {
    words: Vec<Word>,
    by_text: HashMap<String, u32>,
    by_trigram: HashMap<[char; 3], Vec<u32>>,
    /// The weight of all words of each title together.
    weights: Vec<f32>,
}

/// A title that resembles the one that was asked for. `title` is its place in the list.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Match {
    pub title: usize,
    pub score: f32,
}

impl TitleIndex {
    pub fn new<'a>(titles: impl IntoIterator<Item = &'a str>) -> Self {
        let mut index = Self {
            words: Vec::new(),
            by_text: HashMap::new(),
            by_trigram: HashMap::new(),
            weights: Vec::new(),
        };
        let mut words_of: Vec<Vec<u32>> = Vec::new();
        for (title, text) in titles.into_iter().enumerate() {
            let mut own = Vec::new();
            for word in words(text) {
                let number = index.number_of(word);
                index.words[number as usize].titles.push(title as u32);
                own.push(number);
            }
            words_of.push(own);
        }
        let titles = words_of.len();
        for (text, number) in &index.by_text {
            let word = &mut index.words[*number as usize];
            word.weight = weight(text, titles, word.titles.len());
        }
        index.weights = words_of
            .iter()
            .map(|own| own.iter().map(|&word| index.words[word as usize].weight))
            .map(Iterator::sum)
            .collect();
        index
    }

    fn number_of(&mut self, word: String) -> u32 {
        if let Some(number) = self.by_text.get(&word) {
            return *number;
        }
        let number = self.words.len() as u32;
        let letters: Vec<char> = word.chars().collect();
        for trigram in trigrams(&letters) {
            let with = self.by_trigram.entry(trigram).or_default();
            // A word can have the same three letters twice.
            if with.last() != Some(&number) {
                with.push(number);
            }
        }
        self.words.push(Word {
            letters,
            titles: Vec::new(),
            weight: 0.0,
        });
        self.by_text.insert(word, number);
        number
    }

    /// The words of the index that mean the same as `word`, and how much they do. The last
    /// word of a title that is being typed may still miss its end.
    fn alike(&self, word: &[char], is_unfinished: bool) -> Vec<(u32, f32)> {
        let mut candidates: Vec<u32> = trigrams(word)
            .filter_map(|trigram| self.by_trigram.get(&trigram))
            .flatten()
            .copied()
            .collect();
        candidates.sort_unstable();
        candidates.dedup();
        candidates
            .into_iter()
            .filter_map(|candidate| {
                let other = &self.words[candidate as usize].letters;
                let mut likeness = alike(word, other);
                if is_unfinished && word.len() >= 3 && other.starts_with(word) {
                    likeness = likeness.max(0.6 + 0.4 * word.len() as f32 / other.len() as f32);
                }
                (likeness > 0.0).then_some((candidate, likeness))
            })
            .collect()
    }

    /// Titles about the same thing, closest first.
    pub fn similar(&self, title: &str) -> Vec<Match> {
        let wanted = words(title);
        let is_unfinished = title.ends_with(char::is_alphanumeric);
        let mut total = 0.0;
        // One place per title: common words are in thousands of them.
        let mut shared = vec![0.0_f32; self.weights.len()];
        let mut words = vec![0_usize; self.weights.len()];
        let mut best = vec![0.0_f32; self.weights.len()];
        for (i, text) in wanted.iter().enumerate() {
            let letters: Vec<char> = text.chars().collect();
            let found = self.alike(&letters, is_unfinished && i + 1 == wanted.len());
            let heaviest = found
                .iter()
                .map(|(number, _)| self.words[*number as usize].weight)
                .reduce(f32::max);
            total += match self.by_text.get(text) {
                Some(number) => self.words[*number as usize].weight,
                // A spelling mistake weighs as much as the word that was meant.
                None => heaviest.unwrap_or_else(|| weight(text, self.weights.len(), 1)),
            };
            // Each title counts with its best form of the word.
            let mut touched: Vec<u32> = Vec::new();
            for (number, likeness) in found {
                let word = &self.words[number as usize];
                for title in &word.titles {
                    let best = &mut best[*title as usize];
                    if *best == 0.0 {
                        touched.push(*title);
                    }
                    *best = best.max(word.weight * likeness);
                }
            }
            let counts = usize::from(!is_filler(text));
            for title in touched {
                let title = title as usize;
                shared[title] += std::mem::take(&mut best[title]);
                words[title] += counts;
            }
        }
        let mut matches: Vec<Match> = shared
            .into_iter()
            .enumerate()
            .filter(|(title, _)| words[*title] >= MIN_SHARED)
            .map(|(title, shared)| {
                let only = |all: f32| (all - shared).max(0.0);
                // The new title is often shorter, because it is not finished. What only the
                // new one says is a better sign that it is about something else.
                let missing = 0.7 * only(total) + 0.3 * only(self.weights[title]);
                Match {
                    title,
                    score: shared / (shared + missing),
                }
            })
            .filter(|found| found.score >= ENOUGH)
            .collect();
        matches.sort_by(|a, b| b.score.total_cmp(&a.score).then(a.title.cmp(&b.title)));
        matches
    }
}

fn is_filler(word: &str) -> bool {
    // Japanese writes its endings and particles in Hiragana.
    FILLERS.contains(&word) || word.chars().all(|c| script(c) == Script::Hiragana)
}

/// A word that few titles have says most about them.
fn weight(word: &str, titles: usize, with: usize) -> f32 {
    let rarity = (1.0 + titles as f32 / with.max(1) as f32).ln();
    if is_filler(word) {
        rarity * FILLER_WEIGHT
    } else {
        rarity
    }
}

#[cfg(test)]
#[path = "similar_tests.rs"]
mod tests;
