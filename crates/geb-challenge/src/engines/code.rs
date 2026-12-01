//! LiveCodeBench: competitive-programming problems in three of the benchmark's
//! scenarios. `execution` predicts a program's output; `generation` and
//! `repair` write Python that a sandbox runs against public and hidden tests.
//! A submission passes only when every test passes, as upstream.
use super::{text, Cx, Engine, Verdict, View};
use crate::{refuse, ChallengeError, Definition};
use serde_json::{json, Value};

const MAX_SOURCE: usize = 20_000;
pub(crate) struct Code;

fn predicts(def: &Definition) -> bool {
    def.data["scenario"] == "execution"
}
/// Sandbox request for the current buffer against `tests`.
fn request(def: &Definition, source: &str, tests: Vec<Value>) -> Value {
    json!({"mode":def.data["io"].as_str().unwrap_or("stdin"),"source":source,
        "entry":def.data["entry"],"tests":tests,
        "time_limit_ms":def.data["time_limit_ms"].as_u64().unwrap_or(2000)})
}
fn named(tests: &Value, prefix: &str) -> Vec<Value> {
    tests
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .map(|(i, t)| {
            let mut t = t.clone();
            t["name"] = json!(format!("{prefix} {}", i + 1));
            t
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
fn passed(tests: &[Value]) -> usize {
    tests.iter().filter(|t| t["status"] == "pass").count()
}
fn squash(value: &str) -> String {
    value
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| if c == '\'' { '"' } else { c })
        .collect()
}
impl Engine for Code {
    fn init(&self, def: &Definition, _seed: u64) -> (Value, Value) {
        (
            json!({"code":def.data["starter_code"].as_str().unwrap_or(""),"run":null}),
            Value::Null,
        )
    }
    fn step(&self, cx: &mut Cx, name: &str, args: &Value) -> Result<String, ChallengeError> {
        match name {
            "write" if !predicts(cx.def) => {
                cx.state["code"] = json!(text(args, "code", MAX_SOURCE)?);
                Ok("代码已保存。".into())
            }
            _ => refuse("该场景不允许此动作"),
        }
    }
    fn execution(
        &self,
        view: &View,
        name: Option<&str>,
        payload: &Value,
    ) -> Result<Option<Value>, ChallengeError> {
        if predicts(view.def) {
            return Ok(None);
        }
        let public = named(&view.def.data["public_tests"], "公开样例");
        match name {
            Some("run") => Ok(Some(request(
                view.def,
                view.state["code"].as_str().unwrap_or(""),
                public,
            ))),
            Some(_) => Ok(None),
            None => {
                let source = match payload {
                    Value::String(source) if source.len() <= MAX_SOURCE => source.as_str(),
                    Value::Null => view.state["code"].as_str().unwrap_or(""),
                    _ => return refuse("提交内容应为 Python 源码"),
                };
                if source.trim().is_empty() {
                    return refuse("还没有可提交的代码");
                }
                let mut tests = public;
                tests.extend(named(&view.def.private["tests"], "隐藏用例"));
                Ok(Some(request(view.def, source, tests)))
            }
        }
    }
    fn step_executed(
        &self,
        cx: &mut Cx,
        _name: &str,
        _args: &Value,
        report: &Value,
    ) -> Result<String, ChallengeError> {
        let tests = results(report)?;
        let message = format!("公开样例 {} / {} 通过", passed(tests), tests.len());
        cx.state["run"] = json!({"tests":tests,"passed":passed(tests),"total":tests.len(),
            "isolation":report["isolation"]});
        Ok(message)
    }
    fn evaluate_executed(
        &self,
        cx: &mut Cx,
        answer: &Value,
        report: &Value,
    ) -> Result<Verdict, ChallengeError> {
        let tests = results(report)?;
        if let Some(source) = answer.as_str() {
            cx.state["code"] = json!(source);
        }
        let public = cx.def.data["public_tests"].as_array().map_or(0, Vec::len);
        let (shown, hidden) = tests.split_at(public.min(tests.len()));
        // Hidden cases report a status only; inputs and outputs stay private.
        let hidden_view: Vec<Value> = hidden
            .iter()
            .map(|t| json!({"name":t["name"],"status":t["status"]}))
            .collect();
        cx.state["run"] = json!({"tests":shown,"passed":passed(shown),"total":shown.len(),
            "isolation":report["isolation"]});
        let success = passed(tests) == tests.len() && !tests.is_empty();
        Ok(Verdict::new(
            success,
            if success {
                "全部用例通过。".to_owned()
            } else {
                format!(
                    "公开样例 {} / {}，隐藏用例 {} / {}。只有全部通过才算解出。",
                    passed(shown),
                    shown.len(),
                    passed(hidden),
                    hidden.len()
                )
            },
        )
        .summary(format!("{} / {} 用例通过", passed(tests), tests.len()))
        .detail(
            json!({"public":{"passed":passed(shown),"total":shown.len()},
            "hidden":{"passed":passed(hidden),"total":hidden.len(),"tests":hidden_view}}),
        ))
    }
    fn evaluate(&self, cx: &mut Cx, answer: &Value) -> Result<Verdict, ChallengeError> {
        if !predicts(cx.def) {
            return refuse("代码提交必须经过执行器");
        }
        let candidate = match answer {
            Value::String(s) if s.len() <= 2000 => s.clone(),
            Value::Number(n) => n.to_string(),
            _ => return refuse("请填写程序的输出"),
        };
        let success = squash(&candidate) == squash(cx.def.answer.as_str().unwrap_or(""));
        Ok(Verdict::new(
            success,
            if success {
                "与程序的实际输出一致。"
            } else {
                "与程序的实际输出不一致。请逐行跟踪变量的变化。"
            },
        )
        .summary("输出预测精确匹配"))
    }
}
