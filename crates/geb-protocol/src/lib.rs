use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const VERSION: &str = "1";
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", content = "params", rename_all = "snake_case")]
pub enum Action {
    Move { dx: i8, dy: i8 },
    Walk { dx: f64, dy: f64, dt_ms: u32 },
    Interact { entity_id: String },
    SubmitAnswer { answer: Value },
    TaskAction { name: String, args: Value },
    UseTool { tool_id: String, args: Value },
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActionRequest {
    pub observation_seq: u64,
    pub action: Action,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct Position {
    pub x: i16,
    pub y: i16,
}
impl Position {
    pub fn distance(self, other: Self) -> i16 {
        (self.x - other.x).abs() + (self.y - other.y).abs()
    }
}
/// Feet position in tile units. Integer coordinates coincide with legacy tile centres.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct WalkPosition {
    pub x: f64,
    pub y: f64,
}
impl From<Position> for WalkPosition {
    fn from(value: Position) -> Self {
        Self { x: f64::from(value.x), y: f64::from(value.y) }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entity {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub position: Position,
    pub challenge_id: Option<String>,
    pub completed: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorldView {
    pub id: String,
    pub name: String,
    pub width: usize,
    pub height: usize,
    pub tiles: Vec<Vec<u8>>,
    pub player: Position,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub walk_position: Option<WalkPosition>,
    pub facing: String,
    pub entities: Vec<Entity>,
    #[serde(default)]
    pub quest_order: Vec<String>,
    #[serde(default)]
    pub area: String,
    #[serde(default = "legacy_world_version")]
    pub version: String,
}
fn legacy_world_version() -> String {
    "0.1.0".into()
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChallengeView {
    pub id: String,
    pub title: String,
    pub pack: String,
    pub kind: String,
    pub prompt: String,
    pub data: Value,
    pub state: Value,
    pub attempts: u32,
    pub evaluation_label: String,
    pub hint_level: u8,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BudgetView {
    pub max_actions: u32,
    pub actions: u32,
    pub max_submissions: u32,
    pub submissions: u32,
    pub tool_calls: u32,
    pub max_tools: u32,
    pub max_seconds: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Progress {
    pub quest_started: bool,
    pub completed: Vec<String>,
    pub inventory: Vec<String>,
    pub xp: u32,
    pub coins: u32,
    pub portal_open: bool,
    pub assisted: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Observation {
    pub protocol_version: String,
    pub run_id: String,
    pub seq: u64,
    pub world_view: WorldView,
    pub challenge: Option<ChallengeView>,
    pub available_actions: Vec<String>,
    pub remaining_budget: BudgetView,
    pub progress: Progress,
    pub status: String,
    pub actor: String,
    pub mode: String,
    pub message: String,
    #[serde(default = "native_label")]
    pub evaluation_label: String,
    #[serde(default)]
    pub task: Option<Value>,
}
fn native_label() -> String {
    "GEB_NATIVE".into()
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameEvent {
    pub kind: String,
    pub message: String,
    pub data: Value,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StepResult {
    pub seq: u64,
    pub observation: Observation,
    pub events: Vec<GameEvent>,
    pub status: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReplayFrame {
    pub seq: u64,
    pub timestamp_ms: u64,
    pub action: Option<Action>,
    pub events: Vec<GameEvent>,
    pub observation: Observation,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SessionConfig {
    pub actor: String,
    pub mode: String,
    pub world: String,
    pub task_id: Option<String>,
    pub seed: u64,
    pub max_actions: u32,
    pub max_seconds: u64,
    pub model: String,
    pub max_cost_usd: f64,
}
impl Default for SessionConfig {
    fn default() -> Self {
        Self {
            actor: "human".into(),
            mode: "adventure".into(),
            world: "guild".into(),
            task_id: None,
            seed: 42,
            max_actions: 200,
            max_seconds: 1800,
            model: "builtin".into(),
            max_cost_usd: 1.0,
        }
    }
}
