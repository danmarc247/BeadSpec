use super::*;
use std::time::{Duration, Instant};

const TITLES: &[&str] = &[
    "Overlapping reservations: reject them",
    "Reservation page is slow on tablets in the harbour office",
    "Paint the office",
    "Berth conflict report",
    "Synchronise the calendar with the tide table",
    "Reservierungsseite lädt auf Tablets zu langsam",
    "Überprüfen der Liegeplätze nach einem Sturm",
    "Corriger l'affichage des réservations annulées",
    "Исправить отображение отмененных бронирований",
    "予約の重複を拒否する",
    "修复预订页面加载缓慢的问题",
    "Phase 3: move the mooring data",
    "Phase 4: train the harbour staff",
    "Bug",
];

fn found(title: &str) -> Vec<&'static str> {
    let index = TitleIndex::new(TITLES.iter().copied());
    let matches = index.similar(title);
    matches.iter().map(|found| TITLES[found.title]).collect()
}

#[test]
fn word_order_and_forms_do_not_matter() {
    assert_eq!(found("Reject overlapping reservation"), [TITLES[0]]);
    assert_eq!(found("Report conflicting berths"), [TITLES[3]]);
}

#[test]
fn spelling_mistakes_are_forgiven() {
    for title in [
        "Reject overlaping reservatoins",
        "Reject overlapping resevrations",
        "Rejcet overlapping reservations",
    ] {
        assert_eq!(found(title), [TITLES[0]], "{title}");
    }
}

#[test]
fn finds_titles_in_other_languages() {
    assert_eq!(found("Reservierungsseite langsam"), [TITLES[5]]);
    // Without the accents, as on another keyboard.
    assert_eq!(found("Liegeplatze uberprufen"), [TITLES[6]]);
    assert_eq!(found("Affichage d'une réservation annulée"), [TITLES[7]]);
    assert_eq!(found("отображение отмененного бронирования"), [TITLES[8]]);
    // No spaces between words.
    assert_eq!(found("重複した予約を拒否"), [TITLES[9]]);
    assert_eq!(found("预订页面加载很慢"), [TITLES[10]]);
}

#[test]
fn a_word_that_is_still_being_typed_counts() {
    assert_eq!(found("Berth conflict rep"), [TITLES[3]]);
    assert_eq!(found("Conflict ber"), [TITLES[3]]);
}

#[test]
fn stays_quiet_for_titles_that_say_too_little() {
    for title in ["", "  ", "Bug", "The office", "for the with", "…", "Paint"] {
        assert_eq!(found(title), [""; 0], "{title:?}");
    }
}

#[test]
fn different_numbers_are_different_things() {
    assert_eq!(found("Phase 5: count the visitors"), [""; 0]);
    assert_eq!(found("Phase 3: move data"), [TITLES[11]]);
}

#[test]
fn common_words_do_not_make_titles_similar() {
    let many: Vec<String> = (0..200)
        .map(|i| format!("Add page for subject{}", char::from(b'a' + (i % 26) as u8)))
        .chain(["Add page for lighthouse keepers".into()])
        .collect();
    let index = TitleIndex::new(many.iter().map(String::as_str));
    assert_eq!(index.similar("Add page for invoices"), []);
    let found = index.similar("Page for the lighthouse keepers");
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].title, 200);
}

#[test]
fn a_pasted_log_is_no_problem() {
    let log = "error at reservation ".repeat(5_000);
    assert_eq!(found(&log), [""; 0]);
    TitleIndex::new([log.as_str()]);
}

/// Measured in a debug build on a busy machine: 10,000 titles in about half a second, once
/// per change, and a search in a few milliseconds. The limits only catch another algorithm.
#[test]
fn is_fast_with_ten_thousand_issues() {
    let part = |i: usize, seed: usize| {
        let mut n = i.wrapping_mul(seed) % 7_919;
        let mut word = String::new();
        for _ in 0..4 {
            word.push(char::from(b"bdfgklmnprst"[n % 12]));
            word.push(char::from(b"aeiou"[n / 12 % 5]));
            n = n / 7 + seed;
        }
        word
    };
    let titles: Vec<String> = (0..10_000)
        .map(|i| {
            format!(
                "Fix {} {} of the {} page",
                part(i, 31),
                part(i, 97),
                part(i, 7)
            )
        })
        .collect();
    let start = Instant::now();
    let index = TitleIndex::new(titles.iter().map(String::as_str));
    let built = start.elapsed();
    let start = Instant::now();
    for title in titles.iter().step_by(500) {
        let found = index.similar(title);
        assert!(found.iter().any(|found| titles[found.title] == *title));
    }
    let each = start.elapsed() / 20;
    println!("built in {built:?}, each search {each:?}");
    assert!(built < Duration::from_secs(10), "{built:?}");
    assert!(each < Duration::from_millis(500), "{each:?}");
}
