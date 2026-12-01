//! BFCL: read a user request and a set of function documents, then answer
//! with function calls. Scoring ports the leaderboard's AST checker.
use super::{Cx, Engine, Verdict};
use crate::{scoring, ChallengeError, Definition};
use serde_json::{json, Value};

pub(crate) struct Tools;
impl Engine for Tools {
    fn init(&self, _def: &Definition, _seed: u64) -> (Value, Value) {
        (json!({}), Value::Null)
    }
    fn evaluate(&self, cx: &mut Cx, answer: &Value) -> Result<Verdict, ChallengeError> {
        if !answer.as_array().is_some_and(|calls| {
            calls.len() <= 16
                && calls.iter().all(|c| {
                    c["name"].is_string()
                        && (c["arguments"].is_object() || c["arguments"].is_null())
                })
        }) {
            return Err(ChallengeError(
                "提交格式：[{\"name\":函数名,\"arguments\":{参数}}]；不调用任何函数时提交 []"
                    .into(),
            ));
        }
        let category = cx.def.data["category"].as_str().unwrap_or("simple");
        let checked =
            scoring::bfcl_check(category, &cx.def.data["functions"], answer, &cx.def.answer);
        let calls = answer.as_array().map_or(0, Vec::len);
        Ok(match checked {
            Ok(()) => Verdict::new(true, "调用通过了 AST 检查。"),
            Err(reason) => Verdict::new(false, format!("AST 检查未通过：{reason}")),
        }
        .summary(format!("AST · {category} · {calls} 个调用")))
    }
}
