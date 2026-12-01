//! MATH: a competition problem answered in LaTeX. Scoring ports `is_equiv`
//! from hendrycks/math, a string normalisation rather than symbolic equality.
use super::{Cx, Engine, Verdict};
use crate::{scoring, ChallengeError, Definition};
use serde_json::{json, Value};

pub(crate) struct Math;
impl Engine for Math {
    fn init(&self, _def: &Definition, _seed: u64) -> (Value, Value) {
        (json!({}), Value::Null)
    }
    fn evaluate(&self, cx: &mut Cx, answer: &Value) -> Result<Verdict, ChallengeError> {
        let reference = cx.def.answer.as_str().unwrap_or("");
        let success = answer
            .as_str()
            .and_then(scoring::math_final)
            .is_some_and(|candidate| scoring::math_equiv(candidate, reference));
        Ok(Verdict::new(
            success,
            if success {
                "封印认可了这个答案。"
            } else {
                "答案与参考形式不一致。判定先做 LaTeX 归一化再逐字符比较：分数请约到最简，根式与分数写成题目要求的形式。"
            },
        )
        .summary("归一化后精确匹配"))
    }
}
