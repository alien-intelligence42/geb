//! Browser bridge for the same deterministic game used by the native server.
//!
//! JavaScript owns clocks, identifiers and durable storage. Each
//! request returns a new serialized Game so a successful IndexedDB transaction
//! can commit the state and replay together before the UI accepts the action.
use geb_core::{CoreError, Game};
use geb_protocol::{ActionRequest, SessionConfig};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU32, Ordering};

fn invalid(message: impl Into<String>) -> CoreError {
    CoreError {
        code: 422,
        message: message.into(),
    }
}

fn field<T: DeserializeOwned>(input: &Value, key: &str) -> Result<T, CoreError> {
    serde_json::from_value(input.get(key).cloned().unwrap_or(Value::Null))
        .map_err(|error| invalid(format!("无效的 {key}：{error}")))
}

fn registry() -> Value {
    json!(geb_challenge::packs().into_iter().map(|p| {
        json!({"id":p.id,"name":p.name,"zone":p.zone,"subtitle":p.subtitle,"color":p.color,
            "pack_version":p.version,"upstream_url":p.upstream_url,"runner_status":p.runner_status,
            "interactive_ready":false,"interactive_tasks":0,"imported_tasks":0,
            "playable_tasks":0,"catalog_only_tasks":0,"source_status":null,"source_reason":null,
            "official_verified":false,"requirement":p.requirement,"native_ready":true,
            "evaluation_label":"GEB_NATIVE","challenge_title":p.challenge.title,
            "stages":geb_challenge::quest_chain(&p.id).iter().map(|d|json!({"id":d.id,"title":d.title})).collect::<Vec<_>>()})
    }).collect::<Vec<_>>())
}

fn dispatch(input: Value) -> Result<Value, CoreError> {
    let op = input["op"]
        .as_str()
        .ok_or_else(|| invalid("缺少操作名称"))?;
    match op {
        "new" => {
            let id: String = field(&input, "id")?;
            if id.is_empty() || id.len() > 128 {
                return Err(invalid("会话标识应为 1–128 字节"));
            }
            let config: SessionConfig =
                serde_json::from_value(input.get("config").cloned().unwrap_or_else(|| json!({})))
                    .map_err(|error| invalid(format!("无效的 config：{error}")))?;
            if config.model != "builtin" {
                return Err(invalid("浏览器版本只提供本机演示，不连接外部模型"));
            }
            if config.task_id.is_some() {
                return Err(invalid("浏览器版本仅提供内置任务"));
            }
            let game = Game::new(id, config)?;
            Ok(json!({"observation":game.observe(),"game":game}))
        }
        "registry" => Ok(registry()),
        "worlds" => {
            let mut worlds = vec![
                json!({"id":"guild","name":"The Guild","subtitle":"公会大厅 · 重启传送门","color":"#a9e5bd"}),
            ];
            worlds.extend(
                geb_challenge::packs().into_iter().map(
                    |p| json!({"id":p.id,"name":p.zone,"subtitle":p.subtitle,"color":p.color}),
                ),
            );
            Ok(json!(worlds))
        }
        "observe" => Ok(json!(field::<Game>(&input, "game")?.observe())),
        "action" => {
            let mut game: Game = field(&input, "game")?;
            let request: ActionRequest = field(&input, "request")?;
            let result = game.step(request)?;
            Ok(json!({"game":game,"result":result}))
        }
        "control" => {
            let mut game: Game = field(&input, "game")?;
            let operation: String = field(&input, "operation")?;
            let result = game.control(&operation)?;
            Ok(json!({"game":game,"result":result}))
        }
        "reference" => Ok(json!(geb_agent::decide(
            &field::<Game>(&input, "game")?.observe()
        ))),
        "results" => {
            let game: Game = field(&input, "game")?;
            let observation = game.observe();
            let original_actor = input["original_actor"]
                .as_str()
                .unwrap_or(&game.config.actor);
            let model = if original_actor == "human" {
                "human"
            } else {
                "builtin-rule-agent-v1"
            };
            let mut result = geb_eval::evaluate(
                &observation,
                model,
                &geb_eval::Usage::default(),
                input["elapsed_ms"].as_u64().unwrap_or_default(),
            );
            result["provenance"]["initial_actor"] = json!(original_actor);
            result["provenance"]["seed"] = json!(game.config.seed);
            result["provenance"]["agent_harness"] =
                json!(concat!("geb-browser-v", env!("CARGO_PKG_VERSION")));
            result["provenance"]["storage"] = json!("browser-local");
            Ok(result)
        }
        _ => Err(invalid(format!("未知浏览器引擎操作：{op}"))),
    }
}

/// The JSON envelope deliberately avoids JS-specific Rust dependencies. The
/// same bridge can be tested natively and instantiated by any WebAssembly host.
pub fn invoke(bytes: &[u8]) -> Vec<u8> {
    let result = serde_json::from_slice(bytes)
        .map_err(|error| invalid(format!("请求不是有效 JSON：{error}")))
        .and_then(dispatch);
    let envelope = match result {
        Ok(value) => json!({"ok":true,"value":value}),
        Err(error) => json!({"ok":false,"error":{"code":error.code,"message":error.message}}),
    };
    serde_json::to_vec(&envelope).expect("JSON bridge contains serializable values")
}

static RESULT_LEN: AtomicU32 = AtomicU32::new(0);

/// Allocate exactly `len` bytes. The caller fills them and later frees them.
#[no_mangle]
pub extern "C" fn geb_alloc(len: u32) -> *mut u8 {
    Box::into_raw(vec![0u8; len as usize].into_boxed_slice()).cast::<u8>()
}

/// Release a buffer previously returned by `geb_alloc` or `geb_call`.
///
/// # Safety
/// `ptr` and `len` must describe that exact live allocation, and it must not be
/// read or freed again after this call.
#[no_mangle]
pub unsafe extern "C" fn geb_free(ptr: *mut u8, len: u32) {
    if !ptr.is_null() {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(
            ptr,
            len as usize,
        )));
    }
}

/// Read one borrowed UTF-8 JSON input and return an independently owned output.
/// Input ownership stays with JavaScript; output ownership transfers to it.
///
/// # Safety
/// `ptr` must identify at least `len` readable bytes in WebAssembly memory.
#[no_mangle]
pub unsafe extern "C" fn geb_call(ptr: *const u8, len: u32) -> *mut u8 {
    let input = if ptr.is_null() || len == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(ptr, len as usize)
    };
    let output = invoke(input).into_boxed_slice();
    RESULT_LEN.store(output.len() as u32, Ordering::Relaxed);
    Box::into_raw(output).cast::<u8>()
}

/// Length of the most recent `geb_call` result; read before making another call.
#[no_mangle]
pub extern "C" fn geb_result_len() -> u32 {
    RESULT_LEN.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(request: Value) -> Value {
        serde_json::from_slice(&invoke(&serde_json::to_vec(&request).unwrap())).unwrap()
    }

    #[test]
    fn registry_keeps_all_thirty_stages_without_answer_definitions() {
        let response = call(json!({"op":"registry"}));
        let packs = response["value"].as_array().unwrap();
        assert_eq!(packs.len(), 10);
        for pack in packs {
            assert_eq!(pack["native_ready"], true);
            assert_eq!(pack["stages"].as_array().unwrap().len(), 3);
            for secret in ["challenge", "answer", "private", "reference"] {
                assert!(pack.get(secret).is_none(), "{secret}");
            }
            let game = call(
                json!({"op":"new","id":format!("run_{}",pack["id"].as_str().unwrap()),"config":{"world":pack["id"]}}),
            );
            assert_eq!(game["ok"], true, "{game}");
            let restored = call(json!({"op":"observe","game":game["value"]["game"]}));
            assert_eq!(restored["value"], game["value"]["observation"]);
        }
    }

    #[test]
    fn movement_round_trip_preserves_state_and_rejects_stale_actions() {
        let created = call(json!({"op":"new","id":"run_persist","config":{}}));
        let request =
            json!({"observation_seq":0,"action":{"type":"move","params":{"dx":0,"dy":-1}}});
        let moved = call(json!({"op":"action","game":created["value"]["game"],"request":request}));
        assert_eq!(moved["ok"], true, "{moved}");
        assert_eq!(moved["value"]["result"]["seq"], 1);
        let stale = call(json!({"op":"action","game":moved["value"]["game"],"request":request}));
        assert_eq!(stale["error"]["code"], 409);
        let paused =
            call(json!({"op":"control","game":moved["value"]["game"],"operation":"pause"}));
        let restored = call(json!({"op":"observe","game":paused["value"]["game"]}));
        assert_eq!(restored["value"]["status"], "PAUSED");
        assert_eq!(
            restored["value"]["world_view"]["player"],
            moved["value"]["result"]["observation"]["world_view"]["player"]
        );
        let result = call(json!({"op":"results","game":paused["value"]["game"],"elapsed_ms":1234}));
        assert_eq!(result["value"]["metrics"]["latency_ms"], 1234);
        assert_eq!(result["value"]["metrics"]["cost_usd"], 0.0);
        assert_eq!(result["value"]["verified"], false);
    }

    #[test]
    fn rule_agent_can_reach_the_portal_through_the_browser_api() {
        let mut game = call(json!({"op":"new","id":"test","config":{"actor":"agent"}}))["value"]
            ["game"]
            .take();
        for _ in 0..200 {
            if game["status"] != "RUNNING" {
                break;
            }
            let action = call(json!({"op":"reference","game":game}));
            let step = call(json!({"op":"action","game":game,
                "request":{"observation_seq":game["seq"],"action":action["value"]}}));
            assert_eq!(step["ok"], true, "{step}");
            game = step["value"]["game"].clone();
        }
        let result = call(json!({"op":"results","game":game,"original_actor":"agent"}));
        assert_eq!(result["value"]["status"], "FINISHED");
        assert_eq!(result["value"]["game_score"]["xp"], 450);
        assert_eq!(result["value"]["metrics"]["model_calls"], 0);
    }

    #[test]
    fn timeout_after_takeover_preserves_initial_actor() {
        let agent = call(json!({"op":"new","id":"test","config":{"actor":"agent"}}));
        let human =
            call(json!({"op":"control","game":agent["value"]["game"],"operation":"takeover"}));
        let expired =
            call(json!({"op":"control","game":human["value"]["game"],"operation":"timeout"}));
        let result =
            call(json!({"op":"results","game":expired["value"]["game"],"original_actor":"agent"}));
        assert_eq!(result["value"]["status"], "FAILED");
        assert_eq!(result["value"]["provenance"]["initial_actor"], "agent");
        assert_eq!(result["value"]["provenance"]["assisted"], true);
    }

    #[test]
    fn malformed_requests_are_errors_without_fabricated_game_results() {
        let invalid_json: Value = serde_json::from_slice(&invoke(b"not JSON")).unwrap();
        assert_eq!(invalid_json["ok"], false);
        assert_eq!(call(json!({"op":"observe","game":{}}))["ok"], false);
        assert_eq!(call(json!({"op":"unknown"}))["ok"], false);
        assert_eq!(
            call(json!({"op":"new","id":"x","config":{"model":"configured"}}))["ok"],
            false
        );
        assert_eq!(
            call(json!({"op":"new","id":"x","config":{"task_id":"not-packaged"}}))["ok"],
            false
        );
    }

    #[test]
    fn native_memory_bridge_supports_explicit_input_and_output_ownership() {
        let request = br#"{"op":"worlds"}"#;
        unsafe {
            let input = geb_alloc(request.len() as u32);
            std::ptr::copy_nonoverlapping(request.as_ptr(), input, request.len());
            let output = geb_call(input, request.len() as u32);
            let length = geb_result_len();
            let response: Value =
                serde_json::from_slice(std::slice::from_raw_parts(output, length as usize))
                    .unwrap();
            geb_free(output, length);
            geb_free(input, request.len() as u32);
            assert_eq!(response["value"].as_array().unwrap().len(), 11);
        }
    }
}
