//! ARC-AGI-1/2: infer the transformation from demonstration pairs and draw
//! every test output. A test output counts only when every cell matches, and
//! each test input allows two attempts, as in the ARC Prize rules.
use super::{Cx, Engine, Verdict};
use crate::{refuse, scoring, ChallengeError, Definition};
use serde_json::{json, Value};

const ATTEMPTS: u64 = 2;
pub(crate) struct Arc;
impl Engine for Arc {
    fn init(&self, def: &Definition, _seed: u64) -> (Value, Value) {
        let tests = def.answer.as_array().map_or(0, Vec::len);
        (
            json!({"tests":(0..tests).map(|_|json!({"attempts":0,"solved":false})).collect::<Vec<_>>(),
                "max_attempts":ATTEMPTS}),
            Value::Null,
        )
    }
    fn evaluate(&self, cx: &mut Cx, answer: &Value) -> Result<Verdict, ChallengeError> {
        let expected = cx.def.answer.as_array().cloned().unwrap_or_default();
        let outputs = answer
            .as_array()
            .filter(|o| o.len() == expected.len())
            .ok_or_else(|| ChallengeError("需要为每个测试输入各提交一个输出网格".into()))?;
        let tests = cx.state["tests"].as_array().cloned().unwrap_or_default();
        let open =
            |t: &Value| t["solved"] != true && t["attempts"].as_u64().unwrap_or(0) < ATTEMPTS;
        if !tests.iter().any(open) {
            return refuse("每个测试输入的两次尝试都已用完；离开后可以重新开始。");
        }
        for (test, output) in tests.iter().zip(outputs) {
            if open(test) && !scoring::valid_grid(output) {
                return refuse("输出必须是 1–30 行列、颜色 0–9 的矩形网格");
            }
        }
        for (i, output) in outputs.iter().enumerate() {
            if open(&tests[i]) {
                let attempts = tests[i]["attempts"].as_u64().unwrap_or(0) + 1;
                cx.state["tests"][i] = json!({"attempts":attempts,"solved":output == &expected[i]});
            }
        }
        let tests = cx.state["tests"].as_array().unwrap();
        let solved = tests.iter().filter(|t| t["solved"] == true).count();
        let success = solved == tests.len();
        let exhausted = tests.iter().any(|t| t["solved"] != true && !open(t));
        Ok(Verdict::new(
            success,
            if success {
                "每个测试输出都逐格吻合。".to_owned()
            } else if exhausted {
                format!(
                    "{solved} / {} 个输出吻合；有测试输入已用完两次尝试。",
                    tests.len()
                )
            } else {
                format!(
                    "{solved} / {} 个输出吻合。只有逐格完全一致才算对，每个输入还可再试一次。",
                    tests.len()
                )
            },
        )
        .summary(format!("{solved}/{} 测试输出逐格一致", tests.len())))
    }
}
