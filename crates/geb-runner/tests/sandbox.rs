//! Real code execution. Skipped with a notice when no Python 3.8+ is installed.
use geb_runner::Sandbox;
use serde_json::{json, Value};

fn sandbox() -> Option<Sandbox> {
    let sandbox = Sandbox::discover();
    if !sandbox.ready() {
        eprintln!("SKIPPED: no python3 found; code levels cannot be verified on this machine");
        return None;
    }
    Some(sandbox)
}
fn statuses(report: &Value) -> Vec<&str> {
    report["tests"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["status"].as_str().unwrap())
        .collect()
}
#[tokio::test]
async fn stdin_programs_are_compared_like_livecodebench() {
    let Some(sandbox) = sandbox() else { return };
    let report = sandbox
        .run(&json!({"mode":"stdin","time_limit_ms":2000,
            "source":"n=int(input())\nprint(n*2)\nprint(1/4)\n",
            "tests":[{"name":"a","input":"3\n","output":"6\n0.250\n"},
                     {"name":"b","input":"3\n","output":"7\n0.25\n"},
                     {"name":"c","input":"x\n","output":"0\n"}]}))
        .await
        .unwrap();
    assert_eq!(report["ok"], true, "{report}");
    assert_eq!(statuses(&report), ["pass", "fail", "error"]);
    assert!(report["tests"][2]["message"]
        .as_str()
        .unwrap()
        .contains("ValueError"));
}
#[tokio::test]
async fn functional_solutions_are_called_with_json_arguments() {
    let Some(sandbox) = sandbox() else { return };
    let source = "class Solution:\n    def pairs(self, xs: List[int], k: int) -> List[List[int]]:\n        return [[a, b] for a in xs for b in xs if a < b and a + b == k]\n";
    let report = sandbox
        .run(
            &json!({"mode":"functional","entry":"pairs","time_limit_ms":2000,"source":source,
            "tests":[{"name":"a","args":[[1,2,3,4],5],"output":[[1,4],[2,3]]},
                     {"name":"b","args":[[1,2],9],"output":[[9,9]]}]}),
        )
        .await
        .unwrap();
    assert_eq!(statuses(&report), ["pass", "fail"], "{report}");
}
#[tokio::test]
async fn infinite_loops_time_out_without_hanging_the_caller() {
    let Some(sandbox) = sandbox() else { return };
    let report = sandbox
        .run(
            &json!({"mode":"stdin","time_limit_ms":300,"source":"while True: pass\n",
            "tests":[{"name":"a","input":"","output":""}]}),
        )
        .await
        .unwrap();
    assert_eq!(statuses(&report), ["timeout"]);
}
#[tokio::test]
async fn repository_tests_run_per_function_with_the_overlay_on_top() {
    let Some(sandbox) = sandbox() else { return };
    let files = json!({"pkg/__init__.py":"","pkg/core.py":"def double(x):\n    return x + x\n",
        "tests/test_core.py":"from pkg.core import double\n\ndef test_visible():\n    assert double(2) == 4\n"});
    let visible = sandbox
        .run(&json!({"mode":"repo","files":files,"overlay":{},"tests":null,"target":"","time_limit_ms":3000}))
        .await
        .unwrap();
    assert_eq!(
        visible["tests"][0]["name"],
        "tests/test_core.py::test_visible"
    );
    assert_eq!(statuses(&visible), ["pass"], "{visible}");
    let hidden = sandbox
        .run(&json!({"mode":"repo","files":files,"time_limit_ms":3000,
            "overlay":{"tests/test_core.py":"from pkg.core import double\n\ndef test_text():\n    assert double('a') == 'aa'\n\ndef test_negative():\n    assert double(-1) == -3\n\ndef test_boom():\n    raise RuntimeError('x')\n"},
            "tests":["tests/test_core.py::test_text","tests/test_core.py::test_negative","tests/test_core.py::test_boom","tests/test_gone.py::test_x"]}))
        .await
        .unwrap();
    assert_eq!(
        statuses(&hidden),
        ["pass", "fail", "error", "error"],
        "{hidden}"
    );
}
#[tokio::test]
async fn scripts_run_from_the_repository_root() {
    let Some(sandbox) = sandbox() else { return };
    let report = sandbox
        .run(&json!({"mode":"script","path":"repro.py","time_limit_ms":3000,
            "files":{"pkg/__init__.py":"VALUE = 7\n","repro.py":"import pkg\nprint(pkg.VALUE)\nraise SystemExit(3)\n"}}))
        .await
        .unwrap();
    assert_eq!(report["stdout"], "7\n", "{report}");
    assert_eq!(report["exit"], 3);
}
#[tokio::test]
async fn actor_code_cannot_reach_the_network_or_write_outside_its_directory() {
    let Some(sandbox) = sandbox() else { return };
    if sandbox.isolation() != "sandbox-exec" {
        eprintln!(
            "SKIPPED: confinement test needs macOS sandbox-exec; isolation is {}",
            sandbox.isolation()
        );
        return;
    }
    let home = std::env::var("HOME").unwrap();
    let source = format!(
        "import socket, os\nresults = []\ntry:\n    socket.create_connection(('1.1.1.1', 53), 2)\n    results.append('net-open')\nexcept OSError:\n    results.append('net-denied')\ntry:\n    open('{home}/geb-sandbox-escape.txt', 'w').write('x')\n    results.append('write-open')\nexcept OSError:\n    results.append('write-denied')\ntry:\n    os.listdir('{home}')\n    results.append('read-open')\nexcept OSError:\n    results.append('read-denied')\nopen('inside.txt', 'w').write('ok')\nprint(' '.join(results))\n"
    );
    let report = sandbox
        .run(&json!({"mode":"stdin","time_limit_ms":4000,"source":source,
            "tests":[{"name":"a","input":"","output":"net-denied write-denied read-denied\n"}]}))
        .await
        .unwrap();
    assert_eq!(statuses(&report), ["pass"], "{report}");
    assert!(!std::path::Path::new(&format!("{home}/geb-sandbox-escape.txt")).exists());
}
