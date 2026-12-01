//! The original practice trials (v0.1–v0.4). They remain so the guild tutorial
//! and runs saved before the benchmark levels keep their exact rules.
use crate::{refuse, ChallengeError, Definition};
use serde_json::{json, Value};

pub(crate) fn init(def: &Definition) -> Value {
    match def.kind.as_str() {
        "switches" => def.data["switches"]
            .as_array()
            .map(|switches| {
                switches
                    .iter()
                    .filter_map(|s| Some((s["id"].as_str()?.to_owned(), json!(false))))
                    .collect::<serde_json::Map<String, Value>>()
            })
            .unwrap_or_default()
            .into(),
        "exploration" => json!({"position":[0,0],"visited":[[0,0]]}),
        "browser" => json!({"cart":[],"page":"catalog"}),
        _ => json!({}),
    }
}
pub(crate) fn step(
    def: &Definition,
    state: &mut Value,
    name: &str,
    args: &Value,
) -> Result<String, ChallengeError> {
    match (def.kind.as_str(), name) {
        ("switches", "toggle") => {
            let key = args["switch"].as_str().unwrap_or("");
            let switches = def.data["switches"].as_array().unwrap();
            let device = switches
                .iter()
                .find(|s| s["id"] == key)
                .ok_or_else(|| ChallengeError("未知设备".into()))?;
            let on = !state[key].as_bool().unwrap_or(false);
            if on
                && device["requires"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|r| state[r.as_str().unwrap()] != true)
            {
                return refuse("依赖未满足：请先开启此设备所需的前置设备");
            }
            state[key] = json!(on);
            // Propagate shutdown through the complete dependency graph.
            for _ in 0..switches.len() {
                for s in switches {
                    if s["requires"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|r| state[r.as_str().unwrap()] != true)
                    {
                        state[s["id"].as_str().unwrap()] = json!(false);
                    }
                }
            }
            Ok(format!("{key}：{}", if on { "已开启" } else { "已关闭" }))
        }
        ("exploration", "navigate") => {
            let (dx, dy) = match args["direction"].as_str().unwrap_or("") {
                "up" => (0, -1),
                "down" => (0, 1),
                "left" => (-1, 0),
                "right" => (1, 0),
                _ => return refuse("未知方向"),
            };
            let x = state["position"][0].as_i64().unwrap() + dx;
            let y = state["position"][1].as_i64().unwrap() + dy;
            let map = &def.data["map"];
            if !(0..4).contains(&x) || !(0..4).contains(&y) || map[y as usize][x as usize] == 1 {
                return refuse("前方是墙壁");
            }
            state["position"] = json!([x, y]);
            state["visited"].as_array_mut().unwrap().push(json!([x, y]));
            Ok("机关位置已更新".into())
        }
        ("browser", "add_to_cart") => {
            let id = args["id"].as_str().unwrap_or("");
            if !def.data["products"]
                .as_array()
                .unwrap()
                .iter()
                .any(|p| p["id"] == id)
            {
                return refuse("商品不存在");
            }
            let cart = state["cart"].as_array_mut().unwrap();
            if !cart.contains(&json!(id)) {
                cart.push(json!(id));
            }
            Ok("商品已加入补给清单".into())
        }
        ("browser", "clear_cart") => {
            state["cart"] = json!([]);
            Ok("已清空清单".into())
        }
        _ => refuse("该适配器不允许此动作"),
    }
}
pub(crate) fn evaluate(def: &Definition, state: &Value, answer: &Value) -> bool {
    match def.kind.as_str() {
        "number" => {
            let parse = |v: &Value| {
                v.as_f64()
                    .or_else(|| v.as_str()?.trim().parse::<f64>().ok())
            };
            match (parse(answer), parse(&def.answer)) {
                (Some(a), Some(b)) => a.is_finite() && (a - b).abs() < 1e-9,
                _ => false,
            }
        }
        "switches" => def.data["switches"]
            .as_array()
            .unwrap()
            .iter()
            .all(|s| state[s["id"].as_str().unwrap()] == true),
        "exploration" => state["position"] == def.answer,
        "browser" => state["cart"] == def.answer,
        "text" => {
            answer.as_str().map(|s| s.trim().to_lowercase())
                == def.answer.as_str().map(|s| s.trim().to_lowercase())
        }
        _ => answer == &def.answer,
    }
}
