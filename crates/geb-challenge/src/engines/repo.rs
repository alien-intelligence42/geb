//! SWE-bench: a repository, an issue, and a patch. The actor reads and edits
//! the working tree and may run the visible tests. On submission the hidden
//! test patch is laid over the tree and the instance counts as resolved only
//! when every FAIL_TO_PASS and every PASS_TO_PASS test passes.
use super::{diff, text, Cx, Engine, Verdict, View};
use crate::{refuse, ChallengeError, Definition};
use serde_json::{json, Map, Value};

const MAX_FILE: usize = 30_000;
const MAX_FILES: usize = 24;
pub(crate) struct Repo;

fn safe(path: &str) -> Result<(), ChallengeError> {
    let fine = !path.is_empty()
        && path.len() <= 120
        && !path.starts_with('/')
        && path.ends_with(".py")
        && path.split('/').all(|part| {
            !part.is_empty()
                && !part.starts_with('.')
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || ['_', '-', '.'].contains(&c))
        });
    if fine {
        Ok(())
    } else {
        refuse("路径必须是仓库内的相对 .py 文件路径")
    }
}
fn files(state: &Value) -> &Map<String, Value> {
    state["files"].as_object().expect("working tree")
}
fn ids(value: &Value) -> Vec<Value> {
    value.as_array().cloned().unwrap_or_default()
}
/// The submission in SWE-bench's format: one unified diff against the base commit.
fn patch(def: &Definition, state: &Value) -> String {
    let base = def.private["files"]
        .as_object()
        .cloned()
        .unwrap_or_default();
    let tree = files(state);
    let mut paths: Vec<&String> = base.keys().chain(tree.keys()).collect();
    paths.sort();
    paths.dedup();
    paths
        .into_iter()
        .map(|p| {
            diff::unified(
                p,
                base.get(p).and_then(Value::as_str),
                tree.get(p).and_then(Value::as_str),
            )
        })
        .collect()
}
fn results(report: &Value) -> Result<&Vec<Value>, ChallengeError> {
    if report["ok"] != true {
        return Err(ChallengeError(format!(
            "代码执行器故障：{}",
            report["error"].as_str().unwrap_or("未知错误")
        )));
    }
    report["tests"]
        .as_array()
        .ok_or_else(|| ChallengeError("代码执行器返回了无效报告".into()))
}
fn group(tests: &[Value], wanted: &[Value]) -> Value {
    let rows: Vec<Value> = wanted
        .iter()
        .map(|id| {
            let status = tests
                .iter()
                .find(|t| t["name"] == *id)
                .map_or(json!("error"), |t| t["status"].clone());
            json!({"name":id,"status":status})
        })
        .collect();
    let passed = rows.iter().filter(|t| t["status"] == "pass").count();
    json!({"passed":passed,"total":rows.len(),"tests":rows})
}
impl Engine for Repo {
    fn init(&self, def: &Definition, _seed: u64) -> (Value, Value) {
        (
            json!({"files":def.private["files"],"run":null,"patch":""}),
            Value::Null,
        )
    }
    fn step(&self, cx: &mut Cx, name: &str, args: &Value) -> Result<String, ChallengeError> {
        let path = text(args, "path", 120)?.to_owned();
        safe(&path)?;
        let message = match name {
            "edit" => {
                let content = text(args, "content", MAX_FILE)?;
                if !files(cx.state).contains_key(&path) && files(cx.state).len() >= MAX_FILES {
                    return refuse("工作区文件数已达上限");
                }
                cx.state["files"][&path] = json!(content);
                format!("已写入 {path}")
            }
            "replace" => {
                let (old, new) = (text(args, "old", MAX_FILE)?, text(args, "new", MAX_FILE)?);
                let current = files(cx.state)
                    .get(&path)
                    .and_then(Value::as_str)
                    .ok_or_else(|| ChallengeError(format!("{path} 不存在")))?;
                match current.matches(old).count() {
                    0 => return refuse("没有找到要替换的原文；请原样复制包含缩进的片段"),
                    1 => {}
                    n => return refuse(format!("原文出现了 {n} 次；请多带几行上下文使其唯一")),
                }
                let updated = current.replacen(old, new, 1);
                if updated.len() > MAX_FILE {
                    return refuse("文件过大");
                }
                cx.state["files"][&path] = json!(updated);
                format!("已修改 {path}")
            }
            "delete" => {
                if cx.state["files"]
                    .as_object_mut()
                    .unwrap()
                    .remove(&path)
                    .is_none()
                {
                    return refuse(format!("{path} 不存在"));
                }
                format!("已删除 {path}")
            }
            _ => return refuse("可用动作：edit、replace、delete、run_tests、run"),
        };
        cx.state["patch"] = json!(patch(cx.def, cx.state));
        Ok(message)
    }
    fn execution(
        &self,
        view: &View,
        name: Option<&str>,
        payload: &Value,
    ) -> Result<Option<Value>, ChallengeError> {
        let limit = view.def.data["time_limit_ms"].as_u64().unwrap_or(5000);
        Ok(match name {
            Some("run_tests") => {
                let target = payload["target"].as_str().unwrap_or("");
                if target.len() > 160 {
                    return refuse("测试目标过长");
                }
                Some(
                    json!({"mode":"repo","files":view.state["files"],"overlay":{},
                    "tests":Value::Null,"target":target,"time_limit_ms":limit}),
                )
            }
            Some("run") => {
                let path = text(payload, "path", 120)?;
                safe(path)?;
                if !files(view.state).contains_key(path) {
                    return refuse(format!("{path} 不存在"));
                }
                Some(
                    json!({"mode":"script","files":view.state["files"],"path":path,
                    "time_limit_ms":limit}),
                )
            }
            Some(_) => None,
            None => {
                if patch(view.def, view.state).is_empty() {
                    return refuse("工作区与基线提交完全相同，没有可提交的补丁");
                }
                let mut tests = ids(&view.def.private["FAIL_TO_PASS"]);
                tests.extend(ids(&view.def.private["PASS_TO_PASS"]));
                Some(json!({"mode":"repo","files":view.state["files"],
                    "overlay":view.def.private["test_patch"],"tests":tests,"time_limit_ms":limit}))
            }
        })
    }
    fn step_executed(
        &self,
        cx: &mut Cx,
        name: &str,
        args: &Value,
        report: &Value,
    ) -> Result<String, ChallengeError> {
        if name == "run" {
            if report["ok"] != true {
                return refuse(format!(
                    "代码执行器故障：{}",
                    report["error"].as_str().unwrap_or("未知错误")
                ));
            }
            cx.state["run"] = json!({"kind":"script","path":args["path"],"exit":report["exit"],
                "status":report["status"],"stdout":report["stdout"],"stderr":report["stderr"],
                "isolation":report["isolation"]});
            return Ok(format!(
                "{} 退出码 {}",
                args["path"].as_str().unwrap_or(""),
                report["exit"]
            ));
        }
        let tests = results(report)?;
        let passed = tests.iter().filter(|t| t["status"] == "pass").count();
        cx.state["run"] = json!({"kind":"tests","tests":tests,"passed":passed,"total":tests.len(),
            "isolation":report["isolation"]});
        Ok(format!("可见测试 {passed} / {} 通过", tests.len()))
    }
    fn evaluate_executed(
        &self,
        cx: &mut Cx,
        _answer: &Value,
        report: &Value,
    ) -> Result<Verdict, ChallengeError> {
        let tests = results(report)?;
        let fail_to_pass = group(tests, &ids(&cx.def.private["FAIL_TO_PASS"]));
        let pass_to_pass = group(tests, &ids(&cx.def.private["PASS_TO_PASS"]));
        let done = |g: &Value| g["passed"] == g["total"];
        let success = done(&fail_to_pass) && done(&pass_to_pass);
        let summary = format!(
            "FAIL_TO_PASS {}/{} · PASS_TO_PASS {}/{}",
            fail_to_pass["passed"],
            fail_to_pass["total"],
            pass_to_pass["passed"],
            pass_to_pass["total"]
        );
        let model_patch = patch(cx.def, cx.state);
        cx.state["patch"] = json!(model_patch);
        Ok(Verdict::new(
            success,
            if success {
                format!("RESOLVED · {summary}")
            } else if !done(&pass_to_pass) {
                format!("未解决 · {summary}。补丁破坏了原本通过的行为。")
            } else {
                format!("未解决 · {summary}。issue 描述的行为仍未修复。")
            },
        )
        .summary(summary)
        .detail(
            json!({"resolved":success,"FAIL_TO_PASS":fail_to_pass,"PASS_TO_PASS":pass_to_pass,
            "model_patch":model_patch,"isolation":report["isolation"]}),
        ))
    }
    fn evaluate(&self, _cx: &mut Cx, _answer: &Value) -> Result<Verdict, ChallengeError> {
        refuse("补丁必须经过执行器运行测试")
    }
}
