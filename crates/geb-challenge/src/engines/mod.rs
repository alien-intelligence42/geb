//! One engine per benchmark interaction protocol.
use crate::{refuse, ChallengeError, Definition};
use serde_json::Value;

mod arc;
mod code;
mod desktop;
mod diff;
mod ledger;
mod math;
mod probe;
mod repo;
mod research;
mod tools;
mod web;

/// Mutable access for an accepted action.
pub(crate) struct Cx<'a> {
    pub def: &'a Definition,
    pub state: &'a mut Value,
    pub hidden: &'a mut Value,
}
/// Read-only access for queries that must not change the level.
pub(crate) struct View<'a> {
    pub def: &'a Definition,
    pub state: &'a Value,
    #[allow(dead_code)] // available to engines whose queries depend on simulator internals
    pub hidden: &'a Value,
}
pub(crate) struct Verdict {
    pub success: bool,
    /// Evaluator feedback shown to the actor. Must not reveal the reference.
    pub message: String,
    /// One-line metric kept with the reward, in the benchmark's own terms.
    pub summary: String,
    pub detail: Value,
}
impl Verdict {
    pub fn new(success: bool, message: impl Into<String>) -> Self {
        Self {
            success,
            message: message.into(),
            summary: String::new(),
            detail: Value::Null,
        }
    }
    pub fn summary(mut self, summary: impl Into<String>) -> Self {
        self.summary = summary.into();
        self
    }
    pub fn detail(mut self, detail: Value) -> Self {
        self.detail = detail;
        self
    }
}
pub(crate) trait Engine: Sync {
    /// Public state and hidden simulator state for a fresh attempt.
    fn init(&self, def: &Definition, seed: u64) -> (Value, Value);
    fn step(&self, _cx: &mut Cx, _name: &str, _args: &Value) -> Result<String, ChallengeError> {
        refuse("该环境不允许此动作")
    }
    fn evaluate(&self, cx: &mut Cx, answer: &Value) -> Result<Verdict, ChallengeError>;
    /// True once the environment itself reports the task complete.
    fn solved(&self, _view: &View) -> bool {
        false
    }
    /// A sandbox request when the action (`name`) or submission (`None`) runs code.
    fn execution(
        &self,
        _view: &View,
        _name: Option<&str>,
        _payload: &Value,
    ) -> Result<Option<Value>, ChallengeError> {
        Ok(None)
    }
    fn step_executed(
        &self,
        _cx: &mut Cx,
        _name: &str,
        _args: &Value,
        _report: &Value,
    ) -> Result<String, ChallengeError> {
        refuse("该环境不执行代码")
    }
    fn evaluate_executed(
        &self,
        _cx: &mut Cx,
        _answer: &Value,
        _report: &Value,
    ) -> Result<Verdict, ChallengeError> {
        refuse("该环境不执行代码")
    }
}
pub(crate) fn engine(kind: &str) -> Option<&'static dyn Engine> {
    Some(match kind {
        "ledger" => &ledger::Ledger,
        "math" => &math::Math,
        "arc" => &arc::Arc,
        "probe" => &probe::Probe,
        "tools" => &tools::Tools,
        "research" => &research::Research,
        "code" => &code::Code,
        "repo" => &repo::Repo,
        "web" => &web::Web,
        "desktop" => &desktop::Desktop,
        _ => return None,
    })
}
/// Bounded text argument; engines never accept unbounded actor input.
pub(crate) fn text<'a>(args: &'a Value, key: &str, max: usize) -> Result<&'a str, ChallengeError> {
    let value = args[key]
        .as_str()
        .ok_or_else(|| ChallengeError(format!("缺少文本参数 {key}")))?;
    if value.len() > max {
        return refuse(format!("参数 {key} 过长（上限 {max} 字节）"));
    }
    Ok(value)
}
/// Append to a public trace, keeping only the most recent entries.
pub(crate) fn push_trace(state: &mut Value, key: &str, entry: Value, keep: usize) {
    if !state[key].is_array() {
        state[key] = Value::Array(vec![]);
    }
    let list = state[key].as_array_mut().unwrap();
    list.push(entry);
    if list.len() > keep {
        let extra = list.len() - keep;
        list.drain(0..extra);
    }
}
