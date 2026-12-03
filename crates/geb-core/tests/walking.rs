use geb_core::Game;
use geb_protocol::{Action, ActionRequest, Position, SessionConfig, WalkPosition};
use serde_json::{json, Value};

fn fixture(edit: impl FnOnce(&mut Value)) -> Game {
    let game = Game::new("walk-test".into(), SessionConfig::default()).unwrap();
    let mut saved = serde_json::to_value(game).unwrap();
    saved["world"]["width"] = json!(8);
    saved["world"]["height"] = json!(8);
    saved["world"]["tiles"] = json!(vec![vec![0; 8]; 8]);
    saved["world"]["player"] = json!({"x":3,"y":3});
    saved["world"]["entities"] = json!([]);
    edit(&mut saved);
    serde_json::from_value(saved).unwrap()
}
fn step(game: &mut Game, action: Action) -> Result<geb_protocol::StepResult, geb_core::CoreError> {
    game.step(ActionRequest {
        observation_seq: game.seq,
        action,
    })
}
fn walk(game: &mut Game, dx: f64, dy: f64, dt_ms: u32) -> WalkPosition {
    step(game, Action::Walk { dx, dy, dt_ms })
        .unwrap()
        .observation
        .world_view
        .walk_position
        .unwrap()
}
fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() < 1e-8, "{actual} != {expected}");
}
fn entity(id: &str, x: i16, y: i16, challenge: Option<&str>) -> Value {
    json!({"id":id,"kind":"station","name":id,"position":{"x":x,"y":y},"completed":false,"challenge_id":challenge})
}

#[test]
fn continuous_steps_are_fractional_and_diagonals_have_the_same_speed() {
    let mut straight = fixture(|_| {});
    let p = walk(&mut straight, 1.0, 0.0, 100);
    close(p.x, 3.3);
    close(p.y, 3.0);
    assert_eq!(
        straight.observe().world_view.player,
        Position { x: 3, y: 3 }
    );
    let mut diagonal = fixture(|_| {});
    let q = walk(&mut diagonal, 1.0, 1.0, 100);
    close((q.x - 3.0).hypot(q.y - 3.0), 0.3);
    close(q.x, q.y);
    assert!(straight
        .observe()
        .available_actions
        .iter()
        .any(|a| a == "walk"));
    assert_eq!(straight.observe().remaining_budget.actions, 1);
}

#[test]
fn wall_and_water_sweeps_do_not_tunnel_and_slide_on_the_free_axis() {
    for tile in [1, 2] {
        let mut game = fixture(|state| {
            for y in 0..8 {
                state["world"]["tiles"][y][4] = json!(tile);
            }
        });
        for _ in 0..10 {
            walk(&mut game, 1.0, 0.0, 200);
        }
        let p = game.observe().world_view.walk_position.unwrap();
        assert!((3.28..=3.320000001).contains(&p.x), "{p:?}");
        close(p.y, 3.0);
        let q = walk(&mut game, 1.0, 1.0, 200);
        close(q.x, p.x);
        assert!(
            q.y > p.y + 0.4,
            "wall should permit parallel movement: {q:?}"
        );
        assert_eq!(game.observe().world_view.player.x, 3);
    }
}

#[test]
fn feet_cannot_cut_across_an_impassable_corner_or_map_boundary() {
    let mut game = fixture(|state| {
        state["world"]["tiles"][3][4] = json!(1);
        state["world"]["tiles"][4][3] = json!(2);
    });
    for _ in 0..8 {
        walk(&mut game, 1.0, 1.0, 200);
    }
    let p = game.observe().world_view.walk_position.unwrap();
    assert!(p.x <= 3.32 + 1e-9 && p.y <= 3.38 + 1e-9, "{p:?}");
    let mut edge = fixture(|state| {
        state["world"]["player"] = json!({"x":0,"y":0});
    });
    for _ in 0..3 {
        walk(&mut edge, -1.0, -1.0, 200);
    }
    let p = edge.observe().world_view.walk_position.unwrap();
    assert!(p.x >= -0.32 && p.y >= -0.38, "{p:?}");
}

#[test]
fn npc_footprint_stops_motion_and_keeps_legacy_anchor_on_a_free_tile() {
    let mut game = fixture(|state| {
        state["world"]["entities"] = json!([entity("mentor", 3, 4, None)]);
    });
    for _ in 0..5 {
        walk(&mut game, 0.0, 1.0, 200);
    }
    let p = game.observe().world_view.walk_position.unwrap();
    assert!(p.y <= 3.53 + 1e-9 && p.y > 3.49, "{p:?}");
    assert_eq!(game.observe().world_view.player, Position { x: 3, y: 3 });
    step(&mut game, Action::Move { dx: -1, dy: 0 }).unwrap();
    assert_eq!(game.observe().world_view.player, Position { x: 2, y: 3 });
    assert_eq!(
        game.observe().world_view.walk_position,
        Some(WalkPosition { x: 2.0, y: 3.0 })
    );
}

#[test]
fn worktable_legs_block_sideways_walks_but_adjacent_interaction_stays_reachable() {
    let mut game = fixture(|state| {
        state["world"]["entities"] = json!([entity("supply", 4, 3, Some("supply"))]);
        state["progress"]["quest_started"] = json!(true);
    });
    for _ in 0..5 {
        walk(&mut game, 1.0, 0.0, 200);
    }
    let p = game.observe().world_view.walk_position.unwrap();
    let edge = 4.0 - 21.0 / 32.0 - 0.18;
    assert!(p.x <= edge + 1e-9 && p.x > edge - 0.041, "{p:?}");
    close(p.y, 3.0);
    // The side approach still fits the usual E interaction distance.
    assert!((4.0 - p.x).abs() < 1.1);
    step(&mut game, Action::Interact { entity_id: "supply".into() }).unwrap();
    assert!(game.observe().challenge.is_some());
}

#[test]
fn old_side_of_desk_save_recovers_to_its_own_edge_without_crossing_the_desk() {
    for side in [-1.0, 1.0] {
        let mut game = fixture(|state| {
            state["world"]["entities"] = json!([entity("supply", 4, 3, Some("supply"))]);
            state["world"]["walk_position"] = json!({"x":4.0 + side * 0.6,"y":3.0});
        });
        let p = walk(&mut game, -side, 0.0, 100);
        close(p.x, 4.0 + side * (21.0 / 32.0 + 0.18));
        close(p.y, 3.0);
        let q = walk(&mut game, side, 0.0, 100);
        close(q.x, p.x + side * 0.3);
    }
}

#[test]
fn desk_recovery_never_accepts_an_old_invalid_entity_or_wall_position() {
    for inside_wall in [false, true] {
        let mut game = fixture(|state| {
            state["world"]["entities"] = json!([entity("supply", 4, 3, Some("supply"))]);
            state["world"]["walk_position"] = json!({"x":if inside_wall { 3.4 } else { 3.8 },"y":3.0});
            if inside_wall { state["world"]["tiles"][3][3] = json!(1); }
        });
        let before = serde_json::to_value(&game).unwrap();
        assert!(step(&mut game, Action::Walk { dx: -1.0, dy: 0.0, dt_ms: 100 }).is_err());
        assert_eq!(serde_json::to_value(game).unwrap(), before);
    }
}

#[test]
fn malformed_walk_inputs_are_atomic() {
    let mut game = fixture(|_| {});
    let before = serde_json::to_value(&game).unwrap();
    for action in [
        Action::Walk {
            dx: 1.01,
            dy: 0.0,
            dt_ms: 100,
        },
        Action::Walk {
            dx: 0.0,
            dy: -1.01,
            dt_ms: 100,
        },
        Action::Walk {
            dx: f64::NAN,
            dy: 0.0,
            dt_ms: 100,
        },
        Action::Walk {
            dx: 0.0,
            dy: f64::INFINITY,
            dt_ms: 100,
        },
        Action::Walk {
            dx: 1.0,
            dy: 0.0,
            dt_ms: 0,
        },
        Action::Walk {
            dx: 1.0,
            dy: 0.0,
            dt_ms: 201,
        },
        Action::Walk {
            dx: 1.0,
            dy: 0.0,
            dt_ms: u32::MAX,
        },
    ] {
        assert!(step(&mut game, action).is_err());
        assert_eq!(serde_json::to_value(&game).unwrap(), before);
    }
    assert!(serde_json::from_value::<Action>(
        json!({"type":"walk","params":{"dx":1,"dy":0,"dt_ms":-1}})
    )
    .is_err());
}

#[test]
fn old_saves_initialize_lazily_and_fractional_saves_continue_exactly() {
    let mut game = fixture(|state| {
        state["world"]
            .as_object_mut()
            .unwrap()
            .remove("walk_position");
    });
    assert!(game.observe().world_view.walk_position.is_none());
    walk(&mut game, 0.0, -1.0, 73);
    let encoded = serde_json::to_string(&game).unwrap();
    let mut resumed: Game = serde_json::from_str(&encoded).unwrap();
    assert_eq!(
        resumed.observe().world_view.walk_position,
        game.observe().world_view.walk_position
    );
    let a = walk(&mut game, 1.0, -1.0, 117);
    let b = walk(&mut resumed, 1.0, -1.0, 117);
    assert_eq!(a, b);
    assert_eq!(
        serde_json::to_value(game).unwrap(),
        serde_json::to_value(resumed).unwrap()
    );
}

#[test]
fn interaction_uses_real_feet_distance_and_no_walking_is_allowed_inside_a_challenge() {
    let mut far = fixture(|state| {
        state["world"]["entities"] = json!([entity("mentor", 4, 3, None)]);
        state["world"]["walk_position"] = json!({"x":2.8,"y":3.0});
    });
    // Logical adjacency alone must not activate a target from farther away.
    let before = serde_json::to_value(&far).unwrap();
    assert!(step(
        &mut far,
        Action::Interact {
            entity_id: "mentor".into()
        }
    )
    .is_err());
    assert_eq!(serde_json::to_value(&far).unwrap(), before);
    walk(&mut far, 1.0, 0.0, 100);
    step(
        &mut far,
        Action::Interact {
            entity_id: "mentor".into(),
        },
    )
    .unwrap();
    assert!(far.observe().progress.quest_started);

    let mut challenge = fixture(|state| {
        state["progress"]["quest_started"] = json!(true);
        state["world"]["entities"] = json!([entity("supply", 4, 3, Some("supply"))]);
    });
    step(
        &mut challenge,
        Action::Interact {
            entity_id: "supply".into(),
        },
    )
    .unwrap();
    let before = serde_json::to_value(&challenge).unwrap();
    assert!(step(
        &mut challenge,
        Action::Walk {
            dx: -1.0,
            dy: 0.0,
            dt_ms: 200
        }
    )
    .is_err());
    assert_eq!(serde_json::to_value(&challenge).unwrap(), before);
    let mut paused = fixture(|_| {});
    paused.control("pause").unwrap();
    assert!(step(
        &mut paused,
        Action::Walk {
            dx: 1.0,
            dy: 0.0,
            dt_ms: 200
        }
    )
    .is_err());
}
