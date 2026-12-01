//! Benchmark levels. Each level kind is a local implementation of the
//! interaction protocol and scoring rule of the benchmark it stands for.
//! Definitions keep evaluator configuration and simulator seed data in
//! `private` / `answer`; only `data` and the engine's `state` are observable.
use geb_protocol::{Action, ChallengeView};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::OnceLock;

mod engines;
mod legacy;
pub mod scoring;

use engines::{engine, Cx, View};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Definition {
    pub id: String,
    pub title: String,
    pub pack: String,
    pub kind: String,
    pub prompt: String,
    pub data: Value,
    pub answer: Value,
    #[serde(default)]
    pub hints: Vec<String>,
    #[serde(default)]
    pub external: bool,
    /// Evaluator configuration and simulator seed data. Never observable.
    #[serde(default)]
    pub private: Value,
    /// A scripted solution through the public action space. It drives the
    /// demonstration baseline and proves the level is solvable; never observable.
    #[serde(default)]
    pub reference: Vec<Value>,
}
impl Definition {
    /// A real upstream benchmark instance, scored locally by a port of its rule.
    pub fn upstream(&self) -> bool {
        self.external || self.data["source"]["origin"] == "upstream"
    }
    pub fn evaluation_label(&self) -> &'static str {
        if self.upstream() {
            "UNVERIFIED"
        } else {
            "GEB_NATIVE"
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pack {
    pub id: String,
    pub name: String,
    pub zone: String,
    pub subtitle: String,
    pub color: String,
    pub version: String,
    pub upstream_url: String,
    pub runner_status: String,
    pub requirement: String,
    /// What the level reproduces from the benchmark and where it differs.
    #[serde(default)]
    pub protocol: Value,
    /// First stage of the region; kept for catalog summaries.
    #[serde(default = "placeholder")]
    pub challenge: Definition,
}
fn placeholder() -> Definition {
    Definition {
        id: String::new(),
        title: String::new(),
        pack: String::new(),
        kind: String::new(),
        prompt: String::new(),
        data: Value::Null,
        answer: Value::Null,
        hints: vec![],
        external: false,
        private: Value::Null,
        reference: vec![],
    }
}
const LEVEL_FILES: [&str; 10] = [
    include_str!("../../../packs/levels/gsm8k.json"),
    include_str!("../../../packs/levels/math.json"),
    include_str!("../../../packs/levels/arc12.json"),
    include_str!("../../../packs/levels/arc3.json"),
    include_str!("../../../packs/levels/osworld.json"),
    include_str!("../../../packs/levels/swebench.json"),
    include_str!("../../../packs/levels/webarena.json"),
    include_str!("../../../packs/levels/bfcl.json"),
    include_str!("../../../packs/levels/gaia.json"),
    include_str!("../../../packs/levels/livecodebench.json"),
];
fn levels() -> &'static [Definition] {
    static LEVELS: OnceLock<Vec<Definition>> = OnceLock::new();
    LEVELS.get_or_init(|| {
        LEVEL_FILES
            .iter()
            .flat_map(|text| {
                serde_json::from_str::<Vec<Definition>>(text).expect("valid level pack")
            })
            .collect()
    })
}
/// The original v0.1–v0.4 practice trials. The guild tutorial still uses three
/// of them and persisted runs resolve their stations here.
fn legacy_definitions() -> &'static [Definition] {
    static LEGACY: OnceLock<Vec<Definition>> = OnceLock::new();
    LEGACY.get_or_init(|| {
        serde_json::from_str(include_str!("../../../packs/legacy.json"))
            .expect("valid legacy trials")
    })
}
pub fn packs() -> Vec<Pack> {
    static PACKS: OnceLock<Vec<Pack>> = OnceLock::new();
    PACKS
        .get_or_init(|| {
            let mut packs: Vec<Pack> =
                serde_json::from_str(include_str!("../../../packs/registry.json"))
                    .expect("valid built-in pack registry");
            for pack in &mut packs {
                pack.challenge = levels()
                    .iter()
                    .find(|d| d.pack == pack.id)
                    .cloned()
                    .expect("every pack has a first level");
            }
            packs
        })
        .clone()
}
pub fn definition(id: &str) -> Option<Definition> {
    levels()
        .iter()
        .chain(legacy_definitions())
        .find(|c| c.id == id)
        .cloned()
}
/// The three stages of a region, in order.
pub fn quest_chain(pack: &str) -> Vec<Definition> {
    levels()
        .iter()
        .filter(|c| c.pack == pack)
        .cloned()
        .collect()
}
pub fn legacy_chain(pack: &str) -> Vec<Definition> {
    legacy_definitions()
        .iter()
        .filter(|c| c.pack == pack)
        .cloned()
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeChallenge {
    definition: Definition,
    state: Value,
    attempts: u32,
    solved: bool,
    closed: bool,
    hint_level: u8,
    /// Simulator internals the actor must not see: databases, file systems, level maps.
    #[serde(default)]
    hidden: Value,
    /// Accepted actions since the last reset; indexes the reference solution.
    #[serde(default)]
    cursor: u32,
}
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct ChallengeError(pub String);
pub(crate) fn refuse<T>(message: impl Into<String>) -> Result<T, ChallengeError> {
    Err(ChallengeError(message.into()))
}
pub trait Challenge {
    fn reset(&mut self, seed: u64) -> Result<ChallengeView, ChallengeError>;
    fn observe(&self) -> ChallengeView;
    fn step(&mut self, name: &str, args: &Value) -> Result<String, ChallengeError>;
    fn evaluate(&mut self, answer: &Value) -> Result<bool, ChallengeError>;
    fn close(&mut self);
}
impl NativeChallenge {
    pub fn new(definition: Definition, seed: u64) -> Self {
        let mut c = Self {
            definition,
            state: Value::Null,
            attempts: 0,
            solved: false,
            closed: false,
            hint_level: 0,
            hidden: Value::Null,
            cursor: 0,
        };
        c.reset(seed).expect("native reset");
        c
    }
    pub fn definition(&self) -> &Definition {
        &self.definition
    }
    pub fn evaluate_external(&mut self, success: bool) -> Result<bool, ChallengeError> {
        if !self.definition.external || self.closed || self.solved {
            return refuse("当前挑战不接受外部验证结果");
        }
        self.attempts += 1;
        self.solved = success;
        Ok(success)
    }
    pub fn hint(&mut self) -> Result<String, ChallengeError> {
        if self.hint_level as usize >= self.definition.hints.len() {
            return refuse("本关的提示已全部使用");
        }
        let h = self.definition.hints[self.hint_level as usize].clone();
        self.hint_level += 1;
        Ok(h)
    }
    fn open(&self) -> Result<(), ChallengeError> {
        if self.closed || self.solved {
            return refuse("挑战已关闭");
        }
        Ok(())
    }
    fn view(&self) -> View<'_> {
        View {
            def: &self.definition,
            state: &self.state,
            hidden: &self.hidden,
        }
    }
    /// The next action of the scripted reference solution, if the level ships one.
    pub fn reference_action(&self) -> Option<Action> {
        let step = self.definition.reference.get(self.cursor as usize)?;
        Some(match step.get("submit") {
            Some(answer) => Action::SubmitAnswer {
                answer: answer.clone(),
            },
            None => Action::TaskAction {
                name: step["act"].as_str()?.into(),
                args: step.get("args").cloned().unwrap_or(json!({})),
            },
        })
    }
    /// Interactive environments decide completion from their own state, the way
    /// ARC-AGI-3 reports WIN; no separate answer is submitted.
    pub fn solved_by_state(&self) -> bool {
        !self.closed && engine(&self.definition.kind).is_some_and(|e| e.solved(&self.view()))
    }
    /// Mark an environment-declared win. Counts as one evaluated attempt.
    pub fn accept_state(&mut self) -> bool {
        if !self.solved_by_state() {
            return false;
        }
        // The engine words the outcome the same way it would for a submission.
        let Some(e) = engine(&self.definition.kind) else {
            return false;
        };
        match e.evaluate(&mut self.cx(), &Value::Null) {
            Ok(verdict) if verdict.success => self.record(verdict),
            _ => false,
        }
    }
    /// A request for out-of-process code execution, when `name`/`args` (a task
    /// action) or a submission (`name == None`) needs one.
    pub fn execution(
        &self,
        name: Option<&str>,
        payload: &Value,
    ) -> Result<Option<Value>, ChallengeError> {
        if self.definition.external {
            return Ok(None);
        }
        let Some(e) = engine(&self.definition.kind) else {
            return Ok(None);
        };
        self.open()?;
        e.execution(&self.view(), name, payload)
    }
    pub fn step_executed(
        &mut self,
        name: &str,
        args: &Value,
        report: &Value,
    ) -> Result<String, ChallengeError> {
        self.open()?;
        let e = engine(&self.definition.kind)
            .ok_or_else(|| ChallengeError("该环境不执行代码".into()))?;
        let message = e.step_executed(&mut self.cx(), name, args, report)?;
        self.cursor += 1;
        Ok(message)
    }
    pub fn evaluate_executed(
        &mut self,
        answer: &Value,
        report: &Value,
    ) -> Result<bool, ChallengeError> {
        self.open()?;
        let e = engine(&self.definition.kind)
            .ok_or_else(|| ChallengeError("该环境不执行代码".into()))?;
        let verdict = e.evaluate_executed(&mut self.cx(), answer, report)?;
        Ok(self.record(verdict))
    }
    fn cx(&mut self) -> Cx<'_> {
        Cx {
            def: &self.definition,
            state: &mut self.state,
            hidden: &mut self.hidden,
        }
    }
    fn record(&mut self, verdict: engines::Verdict) -> bool {
        self.attempts += 1;
        self.cursor += 1;
        self.solved = verdict.success;
        self.state["verdict"] = json!({"success":verdict.success,"message":verdict.message,
            "summary":verdict.summary,"detail":verdict.detail,"attempt":self.attempts});
        verdict.success
    }
    /// Evaluator feedback for the last submission, phrased the way the benchmark reports it.
    pub fn feedback(&self) -> Option<&str> {
        self.state["verdict"]["message"].as_str()
    }
    /// A one-line metric for the solved level, e.g. `FAIL_TO_PASS 2/2 · PASS_TO_PASS 5/5`.
    pub fn summary(&self) -> Option<&str> {
        self.state["verdict"]["summary"]
            .as_str()
            .filter(|s| !s.is_empty())
    }
}
impl Challenge for NativeChallenge {
    fn reset(&mut self, seed: u64) -> Result<ChallengeView, ChallengeError> {
        // Imported tasks share the level's working surface; only grading differs.
        (self.state, self.hidden) = match engine(&self.definition.kind) {
            Some(e) => e.init(&self.definition, seed),
            None => (legacy::init(&self.definition), Value::Null),
        };
        self.attempts = 0;
        self.solved = false;
        self.closed = false;
        self.hint_level = 0;
        self.cursor = 0;
        Ok(self.observe())
    }
    fn observe(&self) -> ChallengeView {
        ChallengeView {
            id: self.definition.id.clone(),
            title: self.definition.title.clone(),
            pack: self.definition.pack.clone(),
            kind: self.definition.kind.clone(),
            prompt: self.definition.prompt.clone(),
            data: self.definition.data.clone(),
            state: self.state.clone(),
            attempts: self.attempts,
            evaluation_label: self.definition.evaluation_label().into(),
            hint_level: self.hint_level,
        }
    }
    fn step(&mut self, name: &str, args: &Value) -> Result<String, ChallengeError> {
        self.open()?;
        let message = match engine(&self.definition.kind) {
            Some(e) => {
                if e.execution(&self.view(), Some(name), args)?.is_some() {
                    return refuse("此动作需要代码执行器，不能在核心内直接完成");
                }
                e.step(&mut self.cx(), name, args)?
            }
            _ => legacy::step(&self.definition, &mut self.state, name, args)?,
        };
        self.cursor += 1;
        Ok(message)
    }
    fn evaluate(&mut self, answer: &Value) -> Result<bool, ChallengeError> {
        if self.definition.external {
            return refuse("该任务必须由独立 Worker 验证");
        }
        self.open()?;
        match engine(&self.definition.kind) {
            Some(e) => {
                if e.execution(&self.view(), None, answer)?.is_some() {
                    return refuse("此提交需要代码执行器，不能在核心内直接判定");
                }
                let verdict = e.evaluate(&mut self.cx(), answer)?;
                Ok(self.record(verdict))
            }
            None => {
                self.attempts += 1;
                self.cursor += 1;
                self.solved = legacy::evaluate(&self.definition, &self.state, answer);
                Ok(self.solved)
            }
        }
    }
    fn close(&mut self) {
        self.closed = true;
    }
}
