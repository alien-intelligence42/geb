use geb_protocol::Observation;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Usage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cost_usd: f64,
    pub model_calls: u32,
    pub reserved_usd: f64,
}
pub fn evaluate(o: &Observation, model: &str, usage: &Usage, elapsed_ms: u64) -> Value {
    json!({"run_id":o.run_id,"task":{"pack":o.world_view.id,"version":o.world_view.version,"completed":o.progress.completed},"mode":o.mode,"evaluation_label":o.evaluation_label,"verified":false,"status":o.status,"metrics":{"native_success":o.status=="FINISHED","game_actions":o.remaining_budget.actions,"submissions":o.remaining_budget.submissions,"tool_calls":o.remaining_budget.tool_calls,"latency_ms":elapsed_ms,"input_tokens":usage.input_tokens,"output_tokens":usage.output_tokens,"cost_usd":usage.cost_usd,"reserved_usd":usage.reserved_usd,"model_calls":usage.model_calls},"game_score":{"xp":o.progress.xp,"coins":o.progress.coins},"provenance":{"evaluator_version":"geb-native-v1","world_version":o.world_view.version,"protocol_version":"1","model":model,"assisted":o.progress.assisted,"source":"GEB original practice tasks; no official benchmark claim"},"evidence":{"event_log_id":o.run_id,"last_seq":o.seq}})
}
