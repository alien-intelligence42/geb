use geb_runner::*;
use serde_json::json;
fn task() -> Task {
    import_gsm8k(
        br#"{"question":"Synthetic: 1 + 2?","answer":"private solution #### 3"}"#,
        Provenance {
            source_url: "https://example.org/test".into(),
            upstream_version: "fixture-v1".into(),
            license: "test-fixture".into(),
            license_url: "https://example.org/license".into(),
            split: "training".into(),
            origin: "synthetic_fixture".into(),
        },
        1,
    )
    .unwrap()
    .remove(0)
}
#[tokio::test]
async fn real_worker_round_trip_checks_evidence_and_failure() {
    let worker = WorkerClient::new(env!("CARGO_BIN_EXE_geb-worker").into());
    let t = task();
    let good = worker.evaluate(&t, &json!(3)).await.unwrap();
    assert!(good.success);
    assert_eq!(good.task_sha256, t.sha256());
    let wrong = worker.evaluate(&t, &json!(4)).await.unwrap();
    assert!(!wrong.success);
    assert_ne!(good.submission_sha256, wrong.submission_sha256);
    let missing = WorkerClient::new("/does/not/exist".into());
    assert!(missing
        .evaluate(&t, &json!(3))
        .await
        .unwrap_err()
        .0
        .contains("INFRA_ERROR"));
}
#[cfg(unix)]
#[tokio::test]
async fn timed_out_process_is_killed_and_reaped() {
    use std::os::unix::fs::PermissionsExt;
    let dir = std::env::temp_dir().join(format!("geb-worker-timeout-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let script = dir.join("slow-worker");
    std::fs::write(&script, "#!/bin/sh\nexec /bin/sleep 10\n").unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
    let worker = WorkerClient::new(script).with_timeout(std::time::Duration::from_millis(50));
    let started = std::time::Instant::now();
    assert!(worker
        .evaluate(&task(), &json!(3))
        .await
        .unwrap_err()
        .0
        .contains("超时并已回收"));
    assert!(started.elapsed() < std::time::Duration::from_secs(2));
    std::fs::remove_dir_all(dir).unwrap();
}
#[cfg(unix)]
#[tokio::test]
async fn worker_cannot_return_a_result_for_different_submission() {
    use std::os::unix::fs::PermissionsExt;
    let dir = std::env::temp_dir().join(format!("geb-worker-mismatch-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut result = evaluate(WorkerRequest {
        protocol_version: "1".into(),
        task: task(),
        answer: json!(3),
    })
    .unwrap();
    result.submission_sha256 = "0".repeat(64);
    let script = dir.join("wrong-worker");
    std::fs::write(
        &script,
        format!(
            "#!/bin/sh\n/bin/cat > /dev/null\n/bin/echo '{}'\n",
            serde_json::to_string(&result).unwrap()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
    assert!(WorkerClient::new(script)
        .evaluate(&task(), &json!(3))
        .await
        .unwrap_err()
        .0
        .contains("不匹配"));
    std::fs::remove_dir_all(dir).unwrap();
}
