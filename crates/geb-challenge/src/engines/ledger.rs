//! GSM8K: a word problem, a calculator tape, one numeric answer.
//! The tape mirrors the `<<48/2=24>>` calculator annotations of the dataset;
//! scoring is the upstream exact comparison of the number after `####`.
use super::{push_trace, text, Cx, Engine, Verdict};
use crate::{refuse, scoring, ChallengeError, Definition};
use serde_json::{json, Value};

pub(crate) struct Ledger;
impl Engine for Ledger {
    fn init(&self, _def: &Definition, _seed: u64) -> (Value, Value) {
        (json!({"tape":[]}), Value::Null)
    }
    fn step(&self, cx: &mut Cx, name: &str, args: &Value) -> Result<String, ChallengeError> {
        match name {
            "calc" => {
                let expression = text(args, "expr", 200)?.trim().to_owned();
                let value = scoring::calc(&expression).map_err(ChallengeError)?;
                let value = scoring::format_number(value);
                push_trace(
                    cx.state,
                    "tape",
                    json!({"expr":expression,"value":value}),
                    24,
                );
                Ok(format!("<<{expression}={value}>>"))
            }
            "clear" => {
                cx.state["tape"] = json!([]);
                Ok("账页已清空".into())
            }
            _ => refuse("账台只接受 calc 与 clear"),
        }
    }
    fn evaluate(&self, cx: &mut Cx, answer: &Value) -> Result<Verdict, ChallengeError> {
        let reference = cx.def.answer.as_str().unwrap_or("");
        let success = scoring::gsm8k_correct(answer, reference);
        Ok(Verdict::new(
            success,
            if success {
                "数目与账本一致。"
            } else {
                "数目不符。判定只比较最终数字，逐字符一致才算对（12.0 不等于 12）。"
            },
        )
        .summary("最终数字精确匹配"))
    }
}
