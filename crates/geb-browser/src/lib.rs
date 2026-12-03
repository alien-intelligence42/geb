//! Browser bridge for the same deterministic game used by the native server.
//!
//! JavaScript owns clocks, identifiers, Python Workers and durable storage. Each
//! request returns a new serialized Game so a successful IndexedDB transaction
//! can commit the state and replay together before the UI accepts the action.
use geb_challenge::{Definition, NativeChallenge};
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
            "evaluation_label":p.challenge.evaluation_label(),"challenge_title":p.challenge.title,
            "protocol":p.protocol,
            "stages":geb_challenge::quest_chain(&p.id).iter().map(|d|json!({"id":d.id,"title":d.title,
                "tier":d.data["tier"],"origin":d.data["source"]["origin"]})).collect::<Vec<_>>()})
    }).collect::<Vec<_>>())
}

fn same_kind(expected: &Value, actual: &Value) -> bool {
    expected.is_null()
        || (expected.is_object() && actual.is_object())
        || (expected.is_array() && actual.is_array())
        || (expected.is_string() && actual.is_string())
        || (expected.is_number() && actual.is_number())
        || (expected.is_boolean() && actual.is_boolean())
}

/// Definition payloads are immutable; check their required structure against
/// the bundled level before a restored simulator is allowed to initialize.
/// Values such as text and numbers may differ in a version-pinned save.
fn definition_shape(expected: &Value, actual: &Value) -> bool {
    if !same_kind(expected, actual) {
        return false;
    }
    match expected {
        Value::Object(fields) => fields.iter().all(|(key, shape)| {
            actual
                .get(key)
                .is_some_and(|value| definition_shape(shape, value))
        }),
        Value::Array(items) if !items.is_empty() => actual.as_array().is_some_and(|values| {
            !values.is_empty()
                && values.iter().enumerate().all(|(index, value)| {
                    definition_shape(items.get(index).unwrap_or(&items[0]), value)
                })
        }),
        _ => true,
    }
}

fn validate_definition(definition: &Definition) -> Result<Definition, CoreError> {
    let bundled = geb_challenge::definition(&definition.id)
        .ok_or_else(|| invalid("存档包含当前版本不认识的关卡"))?;
    if definition.kind != bundled.kind
        || definition.pack != bundled.pack
        || definition.external
        || !definition_shape(&bundled.data, &definition.data)
        || !definition_shape(&bundled.private, &definition.private)
        || !definition_shape(&bundled.answer, &definition.answer)
    {
        return Err(invalid("存档的关卡定义已损坏，原有进度未改变"));
    }
    Ok(bundled)
}

fn validate_challenge(value: &Value, seed: u64) -> Result<(), CoreError> {
    let challenge: NativeChallenge =
        serde_json::from_value(value.clone()).map_err(|_| invalid("存档中的工作台状态无效"))?;
    let bundled = validate_definition(challenge.definition())?;
    // Compare against trusted initialization, not the potentially damaged save.
    let fresh = json!(NativeChallenge::new(bundled, seed));
    let state = value
        .get("state")
        .and_then(Value::as_object)
        .ok_or_else(|| invalid("存档中的工作台内容已损坏"))?;
    for (key, expected) in fresh["state"].as_object().into_iter().flatten() {
        if !state
            .get(key)
            .is_some_and(|actual| same_kind(expected, actual))
        {
            return Err(invalid(format!("存档中的工作台字段 {key} 已损坏")));
        }
    }
    if !same_kind(&fresh["hidden"], &value["hidden"]) {
        return Err(invalid("存档中的模拟环境状态已损坏"));
    }
    if challenge.definition().kind == "repo"
        && !value["state"]["files"]
            .as_object()
            .is_some_and(|files| files.values().all(Value::is_string))
    {
        return Err(invalid("存档中的代码文件内容无效"));
    }
    if challenge.definition().kind == "arc" {
        let valid = value["state"]["tests"].as_array().is_some_and(|tests| {
            tests.len() == fresh["state"]["tests"].as_array().map_or(0, Vec::len)
                && tests
                    .iter()
                    .all(|test| test["attempts"].is_u64() && test["solved"].is_boolean())
        });
        if !valid {
            return Err(invalid("存档中的图案试炼状态无效"));
        }
    }
    Ok(())
}

fn validate_game(game: &Game, raw: &Value) -> Result<(), CoreError> {
    Game::new(game.id.clone(), game.config.clone())?;
    if game.config.model != "builtin"
        || game.config.task_id.is_some()
        || raw["external_definition"].is_object()
    {
        return Err(invalid("这份存档需要浏览器版尚未提供的运行环境"));
    }
    let observation = game.observe();
    let world = &observation.world_view;
    let inside =
        |x: f64, y: f64| x >= 0.0 && y >= 0.0 && x < world.width as f64 && y < world.height as f64;
    if world.id != game.config.world
        || world.width == 0
        || world.height == 0
        || world.width > 256
        || world.height > 256
        || world.tiles.len() != world.height
        || world.tiles.iter().any(|row| row.len() != world.width)
        || !inside(f64::from(world.player.x), f64::from(world.player.y))
        || world.walk_position.is_some_and(|p| !inside(p.x, p.y))
        || world
            .entities
            .iter()
            .any(|entity| !inside(f64::from(entity.position.x), f64::from(entity.position.y)))
        || !["RUNNING", "PAUSED", "FINISHED", "FAILED", "CANCELLED"].contains(&game.status.as_str())
    {
        return Err(invalid("存档中的地图或角色位置无效"));
    }
    if let Some(definitions) = raw["native_definitions"].as_array() {
        for definition in definitions {
            let definition = serde_json::from_value(definition.clone())
                .map_err(|_| invalid("存档中的关卡定义无效"))?;
            validate_definition(&definition)?;
        }
    }
    if !raw["active"].is_null() {
        validate_challenge(&raw["active"], game.config.seed)?;
    }
    if let Some(suspended) = raw["suspended"].as_object() {
        for (id, challenge) in suspended {
            if challenge["definition"]["id"].as_str() != Some(id) {
                return Err(invalid("存档中的暂停工作台编号不一致"));
            }
            validate_challenge(challenge, game.config.seed)?;
        }
    }
    Ok(())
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
                return Err(invalid("浏览器版本包含农场委托，尚未导入额外源任务"));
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
        "validate" => {
            let game: Game = field(&input, "game")?;
            validate_game(&game, &input["game"])?;
            Ok(json!(game.observe()))
        }
        "action" => {
            let mut game: Game = field(&input, "game")?;
            let request: ActionRequest = field(&input, "request")?;
            let execution = game.execution_request(&request)?;
            let result = if execution.is_some() {
                let report = input
                    .get("report")
                    .filter(|r| !r.is_null())
                    .ok_or_else(|| {
                        invalid("这一步需要先在浏览器 Python 执行器中运行，再提交执行报告")
                    })?;
                game.step_executed(request, report.clone())?
            } else {
                // An unsolicited report must never turn an ordinary answer into
                // a passed external evaluation.
                game.step(request)?
            };
            Ok(json!({"game":game,"result":result}))
        }
        "execution" => {
            let game: Game = field(&input, "game")?;
            let request: ActionRequest = field(&input, "request")?;
            Ok(json!(game.execution_request(&request)?))
        }
        "control" => {
            let mut game: Game = field(&input, "game")?;
            let operation: String = field(&input, "operation")?;
            let result = game.control(&operation)?;
            Ok(json!({"game":game,"result":result}))
        }
        "reference" => Ok(json!(field::<Game>(&input, "game")?.reference_action())),
        "results" => {
            let game: Game = field(&input, "game")?;
            let observation = game.observe();
            let elapsed_ms = input["elapsed_ms"].as_u64().unwrap_or_else(|| {
                input["ended_at"]
                    .as_u64()
                    .unwrap_or(0)
                    .saturating_sub(input["started_at"].as_u64().unwrap_or(0))
            });
            let mut result = geb_eval::evaluate(
                &observation,
                if game.config.actor == "human" {
                    "human"
                } else {
                    "demonstration-baseline-v2"
                },
                &geb_eval::Usage::default(),
                elapsed_ms,
            );
            result["provenance"]["initial_actor"] = input
                .get("original_actor")
                .filter(|v| v.is_string())
                .cloned()
                .unwrap_or_else(|| json!(game.config.actor));
            result["provenance"]["seed"] = json!(game.config.seed);
            result["provenance"]["agent_harness"] =
                json!(concat!("geb-browser-v", env!("CARGO_PKG_VERSION")));
            result["provenance"]["prompt_hash"] = Value::Null;
            result["provenance"]["model_configuration_hash"] = json!("");
            result["provenance"]["code_sandbox"] = json!("browser-worker");
            result["provenance"]["storage"] = json!("browser-local");
            result["metrics"]["cost_source"] = json!("local browser execution; no model API calls");
            result["provenance"]["source"] = json!(
                if observation.evaluation_label == "UNVERIFIED" {
                    "public upstream benchmark instances scored by local ports of the published rules; no official benchmark claim"
                } else {
                    "GEB original tasks run in the browser under the benchmark's interaction protocol and scoring rule; no official benchmark claim"
                }
            );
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
