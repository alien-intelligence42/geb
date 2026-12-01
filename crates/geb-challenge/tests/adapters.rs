use geb_challenge::{packs, Challenge, NativeChallenge};
use serde_json::json;
/// The v0.1–v0.4 practice trials still back the guild tutorial and saved runs.
#[test]
fn every_legacy_trial_has_success_failure_reset_and_close_paths() {
    for p in packs() {
        let definition = geb_challenge::legacy_chain(&p.id).remove(0);
        let mut c = NativeChallenge::new(definition.clone(), 42);
        assert!(!c.evaluate(&json!("wrong-answer")).unwrap(), "{}", p.id);
        match definition.kind.as_str() {
            "switches" => {
                for key in ["power", "cooling", "link"] {
                    c.step("toggle", &json!({"switch":key})).unwrap();
                }
            }
            "exploration" => {
                for d in ["right", "down", "down", "right", "right", "down"] {
                    c.step("navigate", &json!({"direction":d})).unwrap();
                }
            }
            "browser" => {
                c.step("add_to_cart", &json!({"id":"ranger"})).unwrap();
            }
            _ => {}
        }
        assert!(c.evaluate(&definition.answer).unwrap(), "{}", p.id);
        c.close();
        assert!(c.evaluate(&definition.answer).is_err());
        let fresh = c.reset(42).unwrap();
        assert_eq!(fresh.attempts, 0);
        assert_eq!(fresh.evaluation_label, "GEB_NATIVE");
    }
}
#[test]
fn switch_dependencies_cannot_be_bypassed_and_cascade_off() {
    let mut c = NativeChallenge::new(geb_challenge::definition("control").unwrap(), 42);
    assert!(c.step("toggle", &json!({"switch":"link"})).is_err());
    assert!(!c.evaluate(&json!(true)).unwrap());
    for key in ["power", "cooling", "link"] {
        c.step("toggle", &json!({"switch":key})).unwrap();
    }
    c.step("toggle", &json!({"switch":"power"})).unwrap();
    assert_eq!(
        c.observe().state,
        json!({"power":false,"cooling":false,"link":false})
    );
}
#[test]
fn regional_devices_enforce_transitive_dependencies_in_any_definition_order() {
    let mut def = geb_challenge::definition("control-3").unwrap();
    def.data["switches"].as_array_mut().unwrap().reverse();
    let mut c = NativeChallenge::new(def, 42);
    assert!(c.step("toggle", &json!({"switch":"gate"})).is_err());
    assert!(c.step("toggle", &json!({"switch":"power"})).is_err());
    for key in ["generator", "pump", "shield", "gate"] {
        c.step("toggle", &json!({"switch":key})).unwrap();
    }
    c.step("toggle", &json!({"switch":"generator"})).unwrap();
    assert!(c
        .observe()
        .state
        .as_object()
        .unwrap()
        .values()
        .all(|v| v == false));
    assert!(!c.evaluate(&json!(true)).unwrap());
}
#[test]
fn grid_requires_exact_shape_and_values() {
    let mut c = NativeChallenge::new(geb_challenge::definition("runes").unwrap(), 42);
    assert!(!c.evaluate(&json!([[0, 0, 1], [0, 1, 0]])).unwrap());
    assert!(!c
        .evaluate(&json!([[0, 0, 1], [0, 1, 0], [0, 1, 2]]))
        .unwrap());
    assert!(c
        .evaluate(&json!([[0, 0, 1], [0, 1, 0], [0, 1, 1]]))
        .unwrap());
}
#[test]
fn numeric_parser_rejects_nonfinite_and_extraneous_text() {
    let mut c = NativeChallenge::new(geb_challenge::definition("supply").unwrap(), 42);
    for wrong in ["NaN", "inf", "49 bottles", "49.0001"] {
        assert!(!c.evaluate(&json!(wrong)).unwrap());
    }
    assert!(c.evaluate(&json!(" 49 ")).unwrap());
}
#[test]
fn a_new_data_pack_can_use_existing_native_evaluator() {
    let mut def = geb_challenge::definition("supply").unwrap();
    def.id = "new-demo".into();
    def.prompt = "1 + 1".into();
    def.answer = json!(2);
    let mut c = NativeChallenge::new(def, 7);
    assert!(!c.evaluate(&json!(3)).unwrap());
    assert!(c.evaluate(&json!(2)).unwrap());
}
