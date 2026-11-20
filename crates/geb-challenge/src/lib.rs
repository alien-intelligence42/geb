use geb_protocol::ChallengeView;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Definition {
    pub id: String,
    pub title: String,
    pub pack: String,
    pub kind: String,
    pub prompt: String,
    pub data: Value,
    pub answer: Value,
    pub hints: Vec<String>,
    #[serde(default)]
    pub external: bool,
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
    pub challenge: Definition,
}
pub fn packs() -> Vec<Pack> {
    serde_json::from_str(include_str!("../../../packs/registry.json"))
        .expect("valid built-in pack registry")
}
pub fn definition(id: &str) -> Option<Definition> {
    packs()
        .into_iter()
        .map(|p| p.challenge)
        .chain(expedition_tasks())
        .find(|c| c.id == id)
}
pub fn expedition_tasks() -> Vec<Definition> {
    serde_json::from_str(include_str!("../../../packs/expeditions.json"))
        .expect("valid expedition tasks")
}
pub fn quest_chain(pack: &str) -> Vec<Definition> {
    packs()
        .into_iter()
        .filter(|p| p.id == pack)
        .map(|p| p.challenge)
        .chain(expedition_tasks().into_iter().filter(|c| c.pack == pack))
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
}
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct ChallengeError(pub String);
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
        };
        c.reset(seed).expect("native reset");
        c
    }
    pub fn evaluate_external(&mut self, success: bool) -> Result<bool, ChallengeError> {
        if !self.definition.external || self.closed || self.solved {
            return Err(ChallengeError("当前挑战不接受外部验证结果".into()));
        }
        self.attempts += 1;
        self.solved = success;
        Ok(success)
    }
    pub fn hint(&mut self) -> Result<String, ChallengeError> {
        if self.hint_level as usize >= self.definition.hints.len() {
            return Err(ChallengeError("本关的提示已全部使用".into()));
        }
        let h = self.definition.hints[self.hint_level as usize].clone();
        self.hint_level += 1;
        Ok(h)
    }
}
impl Challenge for NativeChallenge {
    fn reset(&mut self, _seed: u64) -> Result<ChallengeView, ChallengeError> {
        self.state = match self.definition.kind.as_str() {
            "switches" => self.definition.data["switches"]
                .as_array()
                .unwrap()
                .iter()
                .map(|s| (s["id"].as_str().unwrap().to_owned(), json!(false)))
                .collect::<serde_json::Map<String, Value>>()
                .into(),
            "exploration" => json!({"position":[0,0],"visited":[[0,0]]}),
            "browser" => json!({"cart":[],"page":"catalog"}),
            _ => json!({}),
        };
        self.attempts = 0;
        self.solved = false;
        self.closed = false;
        self.hint_level = 0;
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
            evaluation_label: if self.definition.external {
                "UNVERIFIED"
            } else {
                "GEB_NATIVE"
            }
            .into(),
            hint_level: self.hint_level,
        }
    }
    fn step(&mut self, name: &str, args: &Value) -> Result<String, ChallengeError> {
        if self.closed || self.solved {
            return Err(ChallengeError("挑战已关闭".into()));
        }
        match (self.definition.kind.as_str(), name) {
            ("switches", "toggle") => {
                let key = args["switch"].as_str().unwrap_or("");
                let switches = self.definition.data["switches"].as_array().unwrap();
                let device = switches
                    .iter()
                    .find(|s| s["id"] == key)
                    .ok_or_else(|| ChallengeError("未知设备".into()))?;
                let on = !self.state[key].as_bool().unwrap_or(false);
                if on
                    && device["requires"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|r| self.state[r.as_str().unwrap()] != true)
                {
                    return Err(ChallengeError(
                        "依赖未满足：请先开启此设备所需的前置设备".into(),
                    ));
                }
                self.state[key] = json!(on);
                // Propagate shutdown through the complete dependency graph.
                for _ in 0..switches.len() {
                    for s in switches {
                        if s["requires"]
                            .as_array()
                            .unwrap()
                            .iter()
                            .any(|r| self.state[r.as_str().unwrap()] != true)
                        {
                            self.state[s["id"].as_str().unwrap()] = json!(false);
                        }
                    }
                }
                Ok(format!("{key}：{}", if on { "已开启" } else { "已关闭" }))
            }
            ("exploration", "navigate") => {
                let dir = args["direction"].as_str().unwrap_or("");
                let (dx, dy) = match dir {
                    "up" => (0, -1),
                    "down" => (0, 1),
                    "left" => (-1, 0),
                    "right" => (1, 0),
                    _ => return Err(ChallengeError("未知方向".into())),
                };
                let x = self.state["position"][0].as_i64().unwrap() + dx;
                let y = self.state["position"][1].as_i64().unwrap() + dy;
                let map = &self.definition.data["map"];
                if !(0..4).contains(&x) || !(0..4).contains(&y) || map[y as usize][x as usize] == 1
                {
                    return Err(ChallengeError("前方是墙壁".into()));
                }
                self.state["position"] = json!([x, y]);
                self.state["visited"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!([x, y]));
                Ok("机关位置已更新".into())
            }
            ("browser", "add_to_cart") => {
                let id = args["id"].as_str().unwrap_or("");
                if !self.definition.data["products"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|p| p["id"] == id)
                {
                    return Err(ChallengeError("商品不存在".into()));
                }
                let cart = self.state["cart"].as_array_mut().unwrap();
                if !cart.contains(&json!(id)) {
                    cart.push(json!(id));
                }
                Ok("商品已加入补给清单".into())
            }
            ("browser", "clear_cart") => {
                self.state["cart"] = json!([]);
                Ok("已清空清单".into())
            }
            _ => Err(ChallengeError("该适配器不允许此动作".into())),
        }
    }
    fn evaluate(&mut self, answer: &Value) -> Result<bool, ChallengeError> {
        if self.definition.external {
            return Err(ChallengeError("该任务必须由独立 Worker 验证".into()));
        }
        if self.closed || self.solved {
            return Err(ChallengeError("挑战已关闭".into()));
        }
        self.attempts += 1;
        let correct = match self.definition.kind.as_str() {
            "number" => {
                let parse = |v: &Value| {
                    v.as_f64()
                        .or_else(|| v.as_str()?.trim().parse::<f64>().ok())
                };
                match (parse(answer), parse(&self.definition.answer)) {
                    (Some(a), Some(b)) => a.is_finite() && (a - b).abs() < 1e-9,
                    _ => false,
                }
            }
            "switches" => self.definition.data["switches"]
                .as_array()
                .unwrap()
                .iter()
                .all(|s| self.state[s["id"].as_str().unwrap()] == true),
            "exploration" => self.state["position"] == self.definition.answer,
            "browser" => self.state["cart"] == self.definition.answer,
            "text" => {
                answer.as_str().map(|s| s.trim().to_lowercase())
                    == self
                        .definition
                        .answer
                        .as_str()
                        .map(|s| s.trim().to_lowercase())
            }
            _ => answer == &self.definition.answer,
        };
        self.solved = correct;
        Ok(correct)
    }
    fn close(&mut self) {
        self.closed = true;
    }
}
