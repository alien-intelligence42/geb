//! Every region level: structure, solvability through the public action
//! space, and the boundary between public and private data.
use geb_challenge::{packs, quest_chain, Challenge, NativeChallenge};
use geb_protocol::Action;
use serde_json::{json, Value};

/// Kinds whose actions or submissions run code and so need the sandbox.
fn runs_code(c: &NativeChallenge, action: &Action) -> bool {
    match action {
        Action::TaskAction { name, args } => c.execution(Some(name), args),
        Action::SubmitAnswer { answer } => c.execution(None, answer),
        _ => Ok(None),
    }
    .unwrap()
    .is_some()
}
/// Replay the scripted reference. `None` when the level needs the sandbox.
fn replay(c: &mut NativeChallenge) -> Option<bool> {
    let mut solved = false;
    for _ in 0..200 {
        let Some(action) = c.reference_action() else {
            break;
        };
        if runs_code(c, &action) {
            return None;
        }
        match action {
            Action::TaskAction { name, args } => {
                c.step(&name, &args)
                    .unwrap_or_else(|e| panic!("{} rejected {name} {args}: {e}", c.observe().id));
                if c.accept_state() {
                    return Some(true);
                }
            }
            Action::SubmitAnswer { answer } => solved = c.evaluate(&answer).unwrap(),
            _ => unreachable!(),
        }
    }
    Some(solved)
}
#[test]
fn ten_regions_have_three_documented_stages_each() {
    let packs = packs();
    assert_eq!(packs.len(), 10);
    let mut ids = std::collections::HashSet::new();
    for pack in packs {
        let chain = quest_chain(&pack.id);
        assert_eq!(chain.len(), 3, "{}", pack.id);
        assert_eq!(pack.challenge.id, chain[0].id);
        assert!(pack.protocol["real"].is_string() && pack.protocol["differs"].is_string());
        assert_eq!(
            pack.protocol["tiers"].as_array().unwrap().len(),
            3,
            "{}",
            pack.id
        );
        for level in chain {
            assert!(ids.insert(level.id.clone()), "duplicate id {}", level.id);
            assert_eq!(level.pack, pack.id);
            assert!(!level.external);
            let data = &level.data;
            for key in ["tier", "scoring"] {
                assert!(
                    data[key].as_str().is_some_and(|s| !s.is_empty()),
                    "{} {key}",
                    level.id
                );
            }
            for key in ["from", "role", "text"] {
                assert!(data["brief"][key].is_string(), "{} brief.{key}", level.id);
            }
            assert!(data["actions"].is_array(), "{} actions", level.id);
            let origin = data["source"]["origin"].as_str().unwrap_or("");
            assert!(["upstream", "geb"].contains(&origin), "{} origin", level.id);
            // Real instances carry where they came from; originals never claim to.
            if origin == "upstream" {
                for key in ["task_id", "url", "license", "version"] {
                    assert!(data["source"][key].is_string(), "{} source.{key}", level.id);
                }
                assert_eq!(level.evaluation_label(), "UNVERIFIED");
            } else {
                assert!(
                    data["source"]["note"].is_string(),
                    "{} source.note",
                    level.id
                );
                assert_eq!(level.evaluation_label(), "GEB_NATIVE");
            }
            assert!(
                !level.reference.is_empty(),
                "{} has no reference solution",
                level.id
            );
            assert!(!level.hints.is_empty(), "{} has no hints", level.id);
        }
    }
}
#[test]
fn every_reference_solution_solves_its_level() {
    for pack in packs() {
        for level in quest_chain(&pack.id) {
            let mut c = NativeChallenge::new(level.clone(), 42);
            match replay(&mut c) {
                Some(solved) => assert!(solved, "{} reference does not solve the level", level.id),
                None => assert!(
                    ["code", "repo"].contains(&level.kind.as_str()),
                    "{} unexpectedly needs the sandbox",
                    level.id
                ),
            }
        }
    }
}
#[test]
fn resets_are_deterministic_and_leave_no_state_behind() {
    for pack in packs() {
        for level in quest_chain(&pack.id) {
            let mut c = NativeChallenge::new(level.clone(), 42);
            let fresh = json!(c.observe());
            let _ = replay(&mut c);
            assert_eq!(json!(c.reset(42).unwrap()), fresh, "{}", level.id);
            assert_eq!(json!(NativeChallenge::new(level, 7).observe()), fresh);
        }
    }
}
/// Strings from the private side of a definition that are long enough to be
/// identifying. Anything the level deliberately shows must be looked up by acting.
fn secrets(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::String(s) if s.chars().count() >= 24 => out.push(s.clone()),
        Value::Array(items) => items.iter().for_each(|v| secrets(v, out)),
        Value::Object(map) => map.values().for_each(|v| secrets(v, out)),
        _ => {}
    }
}
#[test]
fn a_fresh_observation_reveals_no_evaluator_data() {
    for pack in packs() {
        for level in quest_chain(&pack.id) {
            let c = NativeChallenge::new(level.clone(), 42);
            let seen = serde_json::to_string(&c.observe()).unwrap();
            let mut hidden = vec![];
            // Evaluator inputs: references, hidden tests, test patches, corpora.
            for key in [
                "eval",
                "evaluator",
                "tests",
                "test_patch",
                "pages",
                "levels",
                "FAIL_TO_PASS",
            ] {
                secrets(&level.private[key], &mut hidden);
            }
            secrets(&level.answer, &mut hidden);
            secrets(&json!(level.reference), &mut hidden);
            for secret in hidden {
                let encoded = serde_json::to_string(&secret).unwrap();
                let encoded = &encoded[1..encoded.len() - 1];
                // The buggy starter program and the question itself are public by design.
                if level.prompt.contains(&secret)
                    || level.data.to_string().contains(encoded)
                    || level.private["files"].to_string().contains(encoded)
                {
                    continue;
                }
                assert!(!seen.contains(encoded), "{} leaks {secret:?}", level.id);
            }
            assert!(!seen.contains("\"private\"") && !seen.contains("\"reference\""));
        }
    }
}
#[test]
fn wrong_submissions_fail_with_feedback_and_never_reveal_the_reference() {
    let wrong = |id: &str| -> Value {
        match id.split('-').next().unwrap() {
            "gsm8k" => json!("17"),
            "math" => json!("\\frac{2}{7}"),
            "arc12" => json!([[[0]]]),
            "bfcl" => json!([{"name":"nope","arguments":{}}]),
            "gaia" => json!("不知道"),
            "livecodebench" => json!("[1, 2, 3]"),
            "webarena" => json!("I could not find it"),
            _ => Value::Null,
        }
    };
    for pack in ["gsm8k", "math", "arc12", "bfcl", "gaia", "webarena"] {
        for level in quest_chain(pack) {
            let mut c = NativeChallenge::new(level.clone(), 42);
            assert!(!c.evaluate(&wrong(&level.id)).unwrap(), "{}", level.id);
            let view = c.observe();
            assert_eq!(view.attempts, 1);
            assert_eq!(view.state["verdict"]["success"], false);
            let feedback = c.feedback().unwrap().to_owned();
            assert!(!feedback.is_empty());
            if let Some(answer) = level.answer.as_str().filter(|a| a.len() > 3) {
                assert!(
                    !feedback.contains(answer),
                    "{} feedback leaks the answer",
                    level.id
                );
            }
        }
    }
    let mut execution = NativeChallenge::new(quest_chain("livecodebench").remove(0), 42);
    assert!(!execution.evaluate(&json!("[1, 2, 3]")).unwrap());
}
#[test]
fn gsm8k_ledger_records_calculator_steps_like_the_dataset() {
    let mut c = NativeChallenge::new(quest_chain("gsm8k").remove(0), 42);
    assert_eq!(
        c.step("calc", &json!({"expr":"16-3-4"})).unwrap(),
        "<<16-3-4=9>>"
    );
    assert!(c.step("calc", &json!({"expr":"import os"})).is_err());
    assert!(c.step("navigate", &json!({})).is_err());
    assert_eq!(
        c.observe().state["tape"],
        json!([{"expr":"16-3-4","value":"9"}])
    );
    assert!(!c.evaluate(&json!("18.0")).unwrap());
    assert!(c.evaluate(&json!("18")).unwrap());
    assert!(
        c.evaluate(&json!("18")).is_err(),
        "a solved level is closed"
    );
}
#[test]
fn math_answers_use_the_upstream_normalisation() {
    let mut c = NativeChallenge::new(quest_chain("math").remove(2), 42);
    assert!(!c.evaluate(&json!("\\frac{74}{100}")).unwrap());
    assert!(!c.evaluate(&json!("0.74")).unwrap());
    assert!(c.evaluate(&json!("\\boxed{\\frac{37}{50}}")).unwrap());
    let mut c = NativeChallenge::new(quest_chain("math").remove(1), 42);
    assert!(c.evaluate(&json!("12/13")).unwrap());
}
#[test]
fn arc_allows_two_attempts_per_test_input() {
    let level = quest_chain("arc12").remove(0);
    let mut c = NativeChallenge::new(level.clone(), 42);
    assert!(c.evaluate(&json!([])).is_err(), "one grid per test input");
    assert!(c.evaluate(&json!([[[0, 10]]])).is_err(), "colours are 0-9");
    assert_eq!(c.observe().attempts, 0);
    assert!(!c
        .evaluate(&json!([[[0, 0, 0], [0, 0, 0], [0, 0, 0]]]))
        .unwrap());
    assert!(!c.evaluate(&json!([[[1]]])).unwrap());
    assert_eq!(
        c.observe().state["tests"][0],
        json!({"attempts":2,"solved":false})
    );
    assert!(
        c.evaluate(&level.answer).is_err(),
        "both attempts are spent"
    );
    let mut c = NativeChallenge::new(level.clone(), 42);
    assert!(!c.evaluate(&json!([[[1]]])).unwrap());
    assert!(c.evaluate(&level.answer).unwrap());
}
#[test]
fn bfcl_levels_are_judged_by_the_ast_checker() {
    let chain = quest_chain("bfcl");
    let mut simple = NativeChallenge::new(chain[0].clone(), 42);
    assert!(
        simple.evaluate(&json!({"name":"math.hypot"})).is_err(),
        "a list of calls is required"
    );
    assert!(!simple.evaluate(&json!([])).unwrap());
    assert!(!simple
        .evaluate(&json!([{"name":"math.hypot","arguments":{"x":4,"y":"5"}}]))
        .unwrap());
    assert!(simple
        .evaluate(&json!([{"name":"math.hypot","arguments":{"x":4,"y":5,"z":0}}]))
        .unwrap());
    let mut multiple = NativeChallenge::new(chain[1].clone(), 42);
    assert!(!multiple
        .evaluate(&json!([{"name":"european_history.war_details","arguments":{"war":"Battle of Stalingrad"}}]))
        .unwrap());
    assert!(multiple
        .evaluate(
            &json!([{"name":"european_history.battle_details","arguments":{"battle":"stalingrad"}}])
        )
        .unwrap());
    let mut parallel = NativeChallenge::new(chain[2].clone(), 42);
    let train = json!({"name":"train_ticket.buy","arguments":{"origin":"New York","destination":"Chicago","date":"2023-06-30"}});
    let musical =
        json!({"name":"musical_ticket.buy","arguments":{"show":"Mamma Mia","date":"2023-06-30"}});
    assert!(!parallel.evaluate(&json!([train])).unwrap());
    assert!(
        parallel.evaluate(&json!([train, musical])).unwrap(),
        "order is free"
    );
}
#[test]
fn research_tools_search_open_read_and_calculate() {
    let level = quest_chain("gaia").remove(1);
    let mut c = NativeChallenge::new(level, 42);
    c.step("search", &json!({"query":"银帆号 载重"})).unwrap();
    let hit = c.observe().state["trace"][0]["output"]["results"][0].clone();
    assert_eq!(hit["url"], "archive://ships/silver-sail");
    assert!(c
        .step("open", &json!({"url":"archive://ships/ghost"}))
        .is_err());
    assert!(
        c.step("read_file", &json!({"name":"beacon_log.csv"}))
            .is_err(),
        "not attached here"
    );
    c.step("read_file", &json!({"name":"manifest_seventh.csv"}))
        .unwrap();
    assert_eq!(
        c.step("calc", &json!({"expr":"40 - 31500/1000"})).unwrap(),
        "40 - 31500/1000 = 8.5"
    );
    assert_eq!(c.observe().state["steps"], 3);
    assert!(!c.evaluate(&json!("8.5 吨")).unwrap());
    assert!(c.evaluate(&json!(" 8.50 ")).unwrap());
    let mut list = NativeChallenge::new(quest_chain("gaia").remove(2), 42);
    assert!(
        !list.evaluate(&json!("听潮信标, 回声信标")).unwrap(),
        "order matters"
    );
    assert!(list.evaluate(&json!("回声信标，听潮信标")).unwrap());
}
#[test]
fn probe_environments_state_no_rules_and_report_their_own_outcome() {
    for level in quest_chain("arc3") {
        let public = format!(
            "{}{}{}",
            level.prompt, level.data["actions"], level.data["brief"]["text"]
        );
        for word in [
            "钥匙", "key", "door", "出口", "能量", "滑", "镜", "同时", "方向", "上下", "左右",
        ] {
            assert!(
                !public.contains(word),
                "{} must not explain itself: {word}",
                level.id
            );
        }
    }
    let level = quest_chain("arc3").remove(0);
    let mut c = NativeChallenge::new(level, 42);
    let start = c.observe().state;
    assert_eq!(start["state"], "NOT_FINISHED");
    assert_eq!(start["win_levels"], 2);
    assert!(c.step("ACTION9", &json!({})).is_err());
    assert!(
        !c.evaluate(&Value::Null).unwrap(),
        "there is no answer to submit"
    );
    // Bumping into the wall still costs one action, as every ARC-AGI-3 action does.
    c.step("ACTION1", &json!({})).unwrap();
    assert_eq!(c.observe().state["action_count"], 1);
    for _ in 0..40 {
        if c.observe().state["state"] == "GAME_OVER" {
            break;
        }
        c.step("ACTION1", &json!({})).unwrap();
    }
    let over = c.observe().state;
    assert_eq!(over["state"], "GAME_OVER");
    assert_eq!(over["available_actions"], json!(["RESET"]));
    assert!(c.step("ACTION4", &json!({})).is_err());
    c.step("RESET", &json!({})).unwrap();
    assert_eq!(c.observe().state["frame"], start["frame"]);
    assert!(!c.solved_by_state());
}
