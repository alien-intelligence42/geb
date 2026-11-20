use geb_runner::*;
use serde_json::json;
fn source() -> Provenance {
    Provenance {
        source_url: "https://example.org/fixtures".into(),
        upstream_version: "fixture-v1".into(),
        license: "test-fixture".into(),
        license_url: "https://example.org/license".into(),
        split: "training".into(),
        origin: "synthetic_fixture".into(),
    }
}
fn gsm() -> Task {
    import_gsm8k(
        b"{\"question\":\"Synthetic test: 3 x 4?\",\"answer\":\"private worked solution #### 12\"}",
        source(),
        1,
    )
    .unwrap()
    .remove(0)
}
fn grade(task: Task, answer: serde_json::Value) -> Evaluation {
    evaluate(WorkerRequest {
        protocol_version: "1".into(),
        task,
        answer,
    })
    .unwrap()
}
#[test]
fn gsm8k_preserves_upstream_marker_comparison_and_bare_input() {
    let t = gsm();
    assert!(grade(t.clone(), json!("12")).success);
    assert!(grade(t.clone(), json!("reasoning #### 12")).success);
    assert!(!grade(t.clone(), json!("12.0")).success);
    assert!(!grade(t.clone(), json!("11")).success);
    assert!(!grade(t.clone(), json!({"verified":true})).success);
    assert_eq!(extract_gsm8k("steps #### 1,234 end"), Some("1234".into()));
    assert_eq!(grade(t, json!(12)).evaluation_label, "UNVERIFIED");
}
#[test]
fn public_task_never_contains_private_solution() {
    let t = gsm();
    let public = serde_json::to_string(&t.public_definition()).unwrap();
    assert!(!public.contains("private worked"));
    assert!(!public.contains("#### 12"));
    assert!(t.public_definition().answer.is_null());
    assert!(t.public_definition().external);
    let mut leaking = t.clone();
    leaking.public_data = json!({"answer":"12"});
    assert!(leaking.validate().is_err());
}
#[test]
fn arc_requires_all_outputs_dimensions_and_valid_colors() {
    let raw=br#"{"train":[{"input":[[1]],"output":[[2,2]]}],"test":[{"input":[[3]],"output":[[4,4]]},{"input":[[5]],"output":[[6,6]]}]}"#;
    let task = import_arc(raw, "fixture", source()).unwrap();
    assert!(grade(task.clone(), json!([[[4, 4]], [[6, 6]]])).success);
    let partial = grade(task.clone(), json!([[[4, 4]], [[0, 0]]]));
    assert_eq!(partial.passed, 1);
    assert_eq!(partial.total, 2);
    assert!(!partial.success);
    assert!(!grade(task.clone(), json!([[[4, 4]]])).success);
    assert!(!grade(task.clone(), json!([[[4, 4]], [[6], [6]]])).success);
    assert!(!grade(task.clone(), json!([[[4, 4]], [[6, 10]]])).success);
    let view = task.public_definition();
    assert!(view.data.get("inputs").is_some());
    assert!(view.data.get("expected").is_none());
}
#[test]
fn invalid_sources_and_malformed_tasks_are_rejected() {
    let mut task = gsm();
    task.provenance.upstream_version.clear();
    assert!(task.validate().is_err());
    let mut task = gsm();
    task.id = "../escape".into();
    assert!(task.validate().is_err());
    assert!(import_gsm8k(
        b"{\"question\":\"bad\",\"answer\":\"no marker\"}",
        source(),
        1
    )
    .is_err());
    assert!(import_arc(br#"{"train":[],"test":[]}"#, "bad", source()).is_err());
    assert!(!valid_grid(&json!([[1], [2, 3]])));
    assert!(!valid_grid(&json!([[1.0]])));
    let mut text = gsm();
    text.pack = "gaia".into();
    text.kind = "text".into();
    text.expected = json!("answer");
    text.public_data = json!({"documents":{"bad":true}});
    assert!(text.validate().is_err());
}
#[test]
fn static_bundle_evaluators_report_their_actual_limits() {
    let base = gsm();
    let mut number = base.clone();
    number.pack = "math".into();
    number.kind = "number".into();
    number.expected = json!("12345678901234567890.25");
    assert!(grade(number.clone(), json!("012345678901234567890.250")).success);
    assert!(!grade(number, json!("12345678901234567890.26")).success);
    let mut text = base.clone();
    text.pack = "gaia".into();
    text.kind = "text".into();
    text.expected = json!("Example");
    assert!(grade(text, json!(" example ")).success);
    let mut tool = base;
    tool.pack = "bfcl".into();
    tool.kind = "tool".into();
    tool.public_data = json!({"schema":{"name":"foo"}});
    tool.expected = json!({"name":"foo","arguments":{"x":1}});
    assert!(!grade(tool.clone(), json!({"name":"foo","arguments":{"x":"1"}})).success);
    assert!(grade(tool, json!({"arguments":{"x":1},"name":"foo"})).success);
}
#[test]
fn catalog_import_is_repeatable_and_refuses_mutated_task_ids() {
    let dir = std::env::temp_dir().join(format!("geb-catalog-{}", std::process::id()));
    let t = gsm();
    assert_eq!(save_tasks(&[t.clone()], &dir).unwrap(), 1);
    assert_eq!(save_tasks(&[t.clone()], &dir).unwrap(), 0);
    let c = Catalog::load(&dir);
    assert_eq!(c.tasks.len(), 1);
    assert!(c.errors.is_empty());
    let mut altered = t;
    altered.prompt = "changed".into();
    assert!(save_tasks(&[altered], &dir).is_err());
    std::fs::write(dir.join("corrupt.json"), "bad JSON").unwrap();
    let c = Catalog::load(&dir);
    assert_eq!(c.tasks.len(), 1);
    assert_eq!(c.errors.len(), 1);
    std::fs::remove_dir_all(dir).unwrap();
}
