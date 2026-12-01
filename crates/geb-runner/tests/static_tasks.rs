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

#[test]
fn catalog_only_tasks_preserve_source_questions_without_claiming_evaluation() {
    for pack in [
        "gsm8k",
        "math",
        "arc12",
        "arc3",
        "bfcl",
        "gaia",
        "swebench",
        "osworld",
        "webarena",
        "livecodebench",
    ] {
        let mut task = gsm();
        task.pack = pack.into();
        task.kind = "catalog".into();
        task.expected = serde_json::Value::Null;
        task.public_data = json!({"context":"Public environment description", "requirements":"Native environment required"});
        task.validate().unwrap();
        assert!(!task.is_playable());
        assert_eq!(task.summary()["playable"], false);
        assert_eq!(task.summary()["availability"], "CATALOG_ONLY");
        assert_eq!(
            task.summary()["availability_reason"],
            "Native environment required"
        );
        assert_eq!(
            task.public_definition().data["evaluator"],
            serde_json::Value::Null
        );
        assert!(evaluate(WorkerRequest {
            protocol_version: "1".into(),
            task: task.clone(),
            answer: json!("anything")
        })
        .is_err());
        task.expected = json!("private expected answer");
        assert!(task.validate().is_err());
        task.expected = serde_json::Value::Null;
        task.public_data["patch"] = json!("private reference patch");
        assert!(task.validate().is_err());
    }
}

#[test]
fn math_import_extracts_final_nested_box_and_compares_with_the_upstream_normalisation() {
    let task = import_math(
        br#"{"problem":"Synthetic fraction problem", "solution":"Private reasoning. First \\boxed{4}, finally \\boxed{\\frac{1}{2}}."}"#,
        "algebra-1", source(),
    ).unwrap();
    assert_eq!(task.expected, json!("\\frac{1}{2}"));
    assert!(grade(task.clone(), json!("  \\frac{1}{2}  ")).success);
    assert!(grade(task.clone(), json!("\\boxed{\\frac{1}{2}}")).success);
    // hendrycks/math `is_equiv`: a string normalisation, not symbolic equality.
    assert!(grade(task.clone(), json!("0.5")).success);
    assert!(grade(task.clone(), json!("\\dfrac12")).success);
    assert!(grade(task.clone(), json!("1/2")).success);
    assert!(!grade(task.clone(), json!("\\frac{2}{4}")).success);
    assert!(!grade(task.clone(), json!("0.50")).success);
    assert!(!grade(task.clone(), json!(null)).success);
    assert_eq!(task.public_definition().kind, "math");
    assert!(!serde_json::to_string(&task.public_definition())
        .unwrap()
        .contains("Private reasoning"));
    assert!(task.public_definition().data["scoring"].is_string());
    assert_eq!(task.public_definition().data["source"]["task_id"], "algebra-1");
    assert_eq!(
        extract_math_answer(r"\boxed{\left\{1,2\right.}"),
        Some(r"\left\{1,2\right.")
    );
    assert_eq!(extract_math_answer(r"\boxed{incomplete"), None);
    assert!(import_math(
        br#"{"problem":"bad", "solution":"No final answer"}"#,
        "bad",
        source()
    )
    .is_err());
}

#[test]
fn full_catalog_and_jsonl_import_do_not_stop_at_ten_thousand() {
    let dir = std::env::temp_dir().join(format!("geb-full-catalog-{}", std::process::id()));
    let tasks_dir = dir.join("tasks");
    std::fs::create_dir_all(&tasks_dir).unwrap();
    let mut lines = String::new();
    for index in 0..10001 {
        let mut task = gsm();
        task.id = format!("full-{index:05}");
        let encoded = serde_json::to_string(&task).unwrap();
        std::fs::write(tasks_dir.join(format!("{}.json", task.id)), &encoded).unwrap();
        lines.push_str(&encoded);
        lines.push('\n');
    }
    let jsonl = dir.join("bundle.jsonl");
    std::fs::write(&jsonl, lines).unwrap();
    let catalog = Catalog::load(&tasks_dir);
    assert!(catalog.errors.is_empty());
    assert_eq!(catalog.tasks.len(), 10001);
    assert!(catalog.tasks.contains_key("full-10000"));
    let imported = import_bundle(&jsonl, usize::MAX).unwrap();
    assert_eq!(imported.len(), 10001);
    assert_eq!(imported.last().unwrap().id, "full-10000");
    assert_eq!(import_bundle(&tasks_dir, 2).unwrap().len(), 2);
    assert_eq!(import_bundle(&jsonl, 2).unwrap().len(), 2);
    assert!(import_bundle(&jsonl, 0).is_err());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn nested_source_directories_are_imported_and_malformed_records_fail() {
    let dir = std::env::temp_dir().join(format!("geb-nested-import-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("algebra")).unwrap();
    std::fs::create_dir_all(dir.join("geometry")).unwrap();
    let first = gsm();
    let mut second = first.clone();
    second.id = "another-task".into();
    std::fs::write(
        dir.join("algebra/1.json"),
        serde_json::to_vec(&first).unwrap(),
    )
    .unwrap();
    std::fs::write(
        dir.join("geometry/1.jsonl"),
        serde_json::to_vec(&second).unwrap(),
    )
    .unwrap();
    std::fs::write(dir.join("README.txt"), "not a task").unwrap();
    let tasks = import_bundle(&dir, usize::MAX).unwrap();
    assert_eq!(tasks.len(), 2);
    assert_eq!(tasks[0].id, first.id);
    assert_eq!(tasks[1].id, second.id);
    std::fs::write(dir.join("geometry/2.jsonl"), "{bad JSON}\n").unwrap();
    assert!(import_bundle(&dir, usize::MAX).is_err());
    std::fs::remove_file(dir.join("geometry/2.jsonl")).unwrap();
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&dir, dir.join("loop")).unwrap();
        assert!(import_bundle(&dir, usize::MAX).is_err());
    }
    std::fs::remove_dir_all(dir).unwrap();
}
