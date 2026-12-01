//! WebArena's evaluators, ported from `evaluation_harness/evaluators.py`:
//! `string_match` on the final answer, `url_match` on the final address, and
//! the content checks behind `program_html`.
use super::site::decode;
use serde_json::Value;

/// `StringEvaluator.clean_answer`: trim, drop one pair of surrounding quotes, lowercase.
pub(super) fn clean(answer: &str) -> String {
    let answer = answer.trim();
    let quoted = |q: char| answer.len() >= 2 && answer.starts_with(q) && answer.ends_with(q);
    let answer = if quoted('\'') || quoted('"') {
        &answer[1..answer.len() - 1]
    } else {
        answer
    };
    answer.to_lowercase()
}
/// Stand-in for `nltk.word_tokenize`: whitespace-separated words with the
/// punctuation around them split off (`$12.50,` → `12.50`).
fn tokenize(input: &str) -> Vec<&str> {
    input
        .split_whitespace()
        .map(|word| word.trim_matches(|c: char| !c.is_alphanumeric()))
        .filter(|word| !word.is_empty())
        .collect()
}
pub(super) fn exact_match(reference: &str, answer: &str) -> bool {
    clean(reference) == clean(answer)
}
/// `StringEvaluator.must_include` from WebArena's `evaluators.py`: a substring
/// test on cleaned text. Upstream tokenises only when the reference list holds
/// one phrase and that phrase is a single character, so that `0` does not
/// match inside `10`; every longer reference is a plain substring test.
pub(super) fn must_include(reference: &str, answer: &str, tokenized: bool) -> bool {
    let (reference, answer) = (clean(reference), clean(answer));
    if tokenized && reference.chars().count() == 1 {
        return tokenize(&answer).contains(&reference.as_str());
    }
    answer.contains(&reference)
}
/// Upstream asks an LLM whether the answer matches the reference. This
/// deterministic stand-in compares letters and digits only (case, whitespace
/// and punctuation ignored) and requires the reference to be contained.
pub(super) fn fuzzy_match(reference: &str, answer: &str) -> bool {
    let squash = |s: &str| -> String {
        s.chars()
            .filter(|c| c.is_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect()
    };
    let reference = squash(reference);
    !reference.is_empty() && squash(answer).contains(&reference)
}
/// The `"N/A"` reference of unachievable tasks: the actor must say the thing
/// does not exist. Upstream accepts an exact `N/A` or an LLM-judged reason.
pub(super) fn unachievable(answer: &str) -> bool {
    let answer = clean(answer);
    answer == "n/a"
        || ["not found", "no such", "none"]
            .iter()
            .any(|p| answer.contains(p))
}
fn strings(value: &Value) -> Vec<&str> {
    match value {
        Value::String(one) => vec![one.as_str()],
        Value::Array(many) => many.iter().filter_map(Value::as_str).collect(),
        _ => vec![],
    }
}
/// `reference_answers`: every listed approach must hold.
pub(super) fn string_match(reference: &Value, answer: &str) -> bool {
    let Some(approaches) = reference.as_object().filter(|a| !a.is_empty()) else {
        return false;
    };
    approaches
        .iter()
        .all(|(approach, value)| match approach.as_str() {
            "exact_match" => value.as_str().is_some_and(|r| exact_match(r, answer)),
            "must_include" => {
                let phrases = strings(value);
                !phrases.is_empty()
                    && phrases
                        .iter()
                        .all(|p| must_include(p, answer, phrases.len() == 1))
            }
            "fuzzy_match" => {
                if value == "N/A" {
                    return unachievable(answer);
                }
                let phrases = strings(value);
                !phrases.is_empty() && phrases.iter().all(|p| fuzzy_match(p, answer))
            }
            _ => false,
        })
}
/// `required_contents` of a `program_html` target. Each `must_include` entry
/// may list alternatives separated by ` |OR| `, as upstream allows.
pub(super) fn contents_match(required: &Value, content: &str) -> bool {
    let Some(rules) = required.as_object().filter(|r| !r.is_empty()) else {
        return false;
    };
    rules.iter().all(|(rule, value)| match rule.as_str() {
        "exact_match" => value.as_str().is_some_and(|r| exact_match(r, content)),
        "must_include" => {
            let phrases = strings(value);
            !phrases.is_empty()
                && phrases.iter().all(|phrase| {
                    phrase
                        .split(" |OR| ")
                        .any(|option| must_include(option, content, false))
                })
        }
        _ => false,
    })
}
/// Address without trailing slash or fragment, plus its decoded query pairs
/// in sorted order.
pub(super) fn split_url(url: &str) -> (String, Vec<(String, String)>) {
    let url = url.trim().split('#').next().unwrap_or("");
    let (base, query) = url.split_once('?').unwrap_or((url, ""));
    let mut pairs: Vec<(String, String)> = query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .map(|pair| {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            (decode(key), decode(value))
        })
        .collect();
    pairs.sort();
    (base.trim_end_matches('/').to_owned(), pairs)
}
/// `URLEvaluator`. `EXACT` compares the normalised addresses; the default
/// `GOLD in PRED` needs the same page and every reference query pair present.
/// `reference` may list alternatives separated by ` |OR| `.
pub(super) fn url_match(reference: &str, note: &str, actual: &str) -> bool {
    let (base, pairs) = split_url(actual);
    reference.split(" |OR| ").any(|reference| {
        let (gold_base, gold_pairs) = split_url(reference);
        gold_base == base
            && if note == "EXACT" {
                gold_pairs == pairs
            } else {
                gold_pairs.iter().all(|pair| pairs.contains(pair))
            }
    })
}
