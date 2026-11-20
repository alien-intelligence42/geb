use geb_core::Game;
use geb_protocol::{Action, ActionRequest, SessionConfig};
use serde_json::json;

fn run(actor: &str, world: &str, seed: u64) -> (Game, Vec<serde_json::Value>) {
    let mut game = Game::new(
        "deterministic-run".into(),
        SessionConfig {
            actor: actor.into(),
            world: world.into(),
            seed,
            ..Default::default()
        },
    )
    .unwrap();
    let mut events = vec![];
    for _ in 0..200 {
        let o = game.observe();
        let Some(action) = geb_agent::decide(&o) else {
            break;
        };
        let step = game
            .step(ActionRequest {
                observation_seq: o.seq,
                action,
            })
            .unwrap();
        events.push(json!(step.events));
    }
    assert_eq!(game.status, "FINISHED", "world {world} did not complete");
    (game, events)
}
#[test]
fn human_and_agent_share_all_rules_and_rewards() {
    let (human, h) = run("human", "guild", 42);
    let (agent, a) = run("agent", "guild", 42);
    assert_eq!(h, a);
    assert_eq!(
        json!(human.observe().progress),
        json!(agent.observe().progress)
    );
    assert_eq!(
        human.observe().progress.completed,
        vec!["supply", "runes", "control"]
    );
    assert_eq!(human.observe().progress.xp, 450);
    assert_eq!(human.observe().progress.coins, 125);
}
#[test]
fn hundred_resets_have_no_state_leakage() {
    let (_, baseline) = run("agent", "guild", 42);
    for _ in 0..100 {
        assert_eq!(run("agent", "guild", 42).1, baseline);
    }
}
#[test]
fn all_ten_native_regions_complete() {
    let mut layouts = std::collections::HashSet::new();
    for pack in geb_challenge::packs() {
        let (game, events) = run("agent", &pack.id, 42);
        let (human, human_events) = run("human", &pack.id, 42);
        let o = game.observe();
        assert_eq!(events, human_events);
        assert_eq!(json!(o.progress), json!(human.observe().progress));
        assert_eq!(
            o.progress.completed,
            geb_challenge::quest_chain(&pack.id)
                .iter()
                .map(|d| d.id.clone())
                .collect::<Vec<_>>()
        );
        assert_eq!(o.progress.xp, 450);
        assert_eq!(o.progress.coins, 125);
        assert_eq!(o.world_view.version, "0.3.0");
        assert_eq!(o.progress.completed, o.world_view.quest_order);
        layouts.insert(json!(o.world_view.tiles).to_string());
    }
    assert_eq!(layouts.len(), 10);
}

fn approach(g: &mut Game, id: &str) {
    for _ in 0..200 {
        let o = g.observe();
        let e = o.world_view.entities.iter().find(|e| e.id == id).unwrap();
        if o.world_view.player.distance(e.position) <= 1 {
            return;
        }
        let blocked: Vec<_> = o.world_view.entities.iter().map(|e| e.position).collect();
        let (dx, dy) = geb_agent::route(
            o.world_view.player,
            e.position,
            &o.world_view.tiles,
            &blocked,
            1,
        )
        .expect("reachable station");
        g.step(ActionRequest {
            observation_seq: g.seq,
            action: Action::Move { dx, dy },
        })
        .unwrap();
    }
    panic!("path never arrived");
}

#[test]
fn regional_order_and_portal_are_authoritative_and_atomic() {
    for pack in geb_challenge::packs() {
        let mut g = Game::new(
            "locked".into(),
            SessionConfig {
                world: pack.id.clone(),
                ..Default::default()
            },
        )
        .unwrap();
        approach(&mut g, "mentor");
        g.step(ActionRequest {
            observation_seq: g.seq,
            action: Action::Interact {
                entity_id: "mentor".into(),
            },
        })
        .unwrap();
        let locked = g.observe().world_view.quest_order[2].clone();
        for id in [locked.as_str(), "guild_portal"] {
            approach(&mut g, id);
            let before = json!(g);
            let error = g
                .step(ActionRequest {
                    observation_seq: g.seq,
                    action: Action::Interact {
                        entity_id: id.into(),
                    },
                })
                .unwrap_err();
            assert_eq!(error.code, 422);
            assert_eq!(before, json!(g));
        }
    }
}

#[test]
fn regional_snapshot_resumes_mid_challenge_and_pins_definitions() {
    let mut g = Game::new(
        "snapshot".into(),
        SessionConfig {
            world: "osworld".into(),
            ..Default::default()
        },
    )
    .unwrap();
    while g.observe().progress.completed.len() < 1 || g.observe().challenge.is_none() {
        let o = g.observe();
        g.step(ActionRequest {
            observation_seq: g.seq,
            action: geb_agent::decide(&o).unwrap(),
        })
        .unwrap();
    }
    let snapshot = json!(g);
    assert_eq!(snapshot["native_definitions"].as_array().unwrap().len(), 3);
    let mut restored: Game = serde_json::from_value(snapshot).unwrap();
    while g.status == "RUNNING" {
        let o = g.observe();
        let req = ActionRequest {
            observation_seq: g.seq,
            action: geb_agent::decide(&o).unwrap(),
        };
        assert_eq!(
            json!(g.step(req.clone()).unwrap()),
            json!(restored.step(req).unwrap())
        );
    }
    assert_eq!(g.status, "FINISHED");
}

#[test]
fn legacy_world_snapshots_keep_their_original_rules() {
    let g = Game::new("legacy".into(), Default::default()).unwrap();
    let mut old = json!(g);
    old.as_object_mut().unwrap().remove("native_definitions");
    let world = old["world"].as_object_mut().unwrap();
    for key in ["quest_order", "area", "version"] {
        world.remove(key);
    }
    let restored: Game = serde_json::from_value(old).unwrap();
    assert_eq!(restored.observe().world_view.version, "0.1.0");
    assert!(restored.observe().world_view.quest_order.is_empty());
    assert_eq!(restored.observe().world_view.entities.len(), 5);
}

#[test]
fn three_stage_challenge_uses_one_shared_submission_budget() {
    for pack in geb_challenge::packs() {
        let mut g = Game::new(
            "budget".into(),
            SessionConfig {
                world: pack.id,
                mode: "challenge".into(),
                ..Default::default()
            },
        )
        .unwrap();
        for _ in 0..200 {
            let o = g.observe();
            if o.status != "RUNNING" {
                break;
            }
            g.step(ActionRequest {
                observation_seq: g.seq,
                action: geb_agent::decide(&o).unwrap(),
            })
            .unwrap();
        }
        assert_eq!(g.status, "FINISHED");
        assert_eq!(g.observe().remaining_budget.submissions, 3);
        assert_eq!(g.observe().remaining_budget.max_submissions, 3);
    }
}
#[test]
fn invalid_actions_are_atomic_and_stale_actions_are_rejected() {
    let mut g = Game::new("test".into(), Default::default()).unwrap();
    let before = json!(g.observe());
    for action in [
        Action::Move { dx: 2, dy: 0 },
        Action::Move { dx: i8::MIN, dy: 0 },
        Action::Interact {
            entity_id: "supply".into(),
        },
        Action::SubmitAnswer { answer: json!(49) },
        Action::UseTool {
            tool_id: "shell".into(),
            args: json!({}),
        },
    ] {
        assert_eq!(
            g.step(ActionRequest {
                observation_seq: 0,
                action
            })
            .unwrap_err()
            .code,
            422
        );
        assert_eq!(before, json!(g.observe()));
    }
    g.step(ActionRequest {
        observation_seq: 0,
        action: Action::Move { dx: 0, dy: -1 },
    })
    .unwrap();
    assert_eq!(
        g.step(ActionRequest {
            observation_seq: 0,
            action: Action::Move { dx: 0, dy: -1 }
        })
        .unwrap_err()
        .code,
        409
    );
}
#[test]
fn collision_pause_cancel_and_budget_are_enforced() {
    let mut g = Game::new(
        "test".into(),
        SessionConfig {
            max_actions: 10,
            ..Default::default()
        },
    )
    .unwrap();
    g.control("pause").unwrap();
    assert!(g
        .step(ActionRequest {
            observation_seq: g.seq,
            action: Action::Move { dx: 0, dy: -1 }
        })
        .is_err());
    g.control("resume").unwrap();
    for i in 0..10 {
        g.step(ActionRequest {
            observation_seq: g.seq,
            action: Action::Move {
                dx: if i % 2 == 0 { 1 } else { -1 },
                dy: 0,
            },
        })
        .unwrap();
    }
    assert_eq!(g.status, "FAILED");
    assert!(g
        .step(ActionRequest {
            observation_seq: g.seq,
            action: Action::Move { dx: 0, dy: -1 }
        })
        .is_err());
    let mut c = Game::new("cancel".into(), Default::default()).unwrap();
    c.control("cancel").unwrap();
    assert_eq!(c.status, "CANCELLED");
    assert!(c.control("resume").is_err());
    let mut w = Game::new("wall".into(), Default::default()).unwrap();
    w.step(ActionRequest {
        observation_seq: 0,
        action: Action::Move { dx: 0, dy: 1 },
    })
    .unwrap();
    assert!(w
        .step(ActionRequest {
            observation_seq: 1,
            action: Action::Move { dx: 0, dy: 1 }
        })
        .is_err());
}
#[test]
fn challenge_attempts_and_hints_cannot_be_reset() {
    let mut g = Game::new(
        "challenge".into(),
        SessionConfig {
            actor: "agent".into(),
            mode: "challenge".into(),
            ..Default::default()
        },
    )
    .unwrap();
    while g.observe().challenge.is_none() {
        let o = g.observe();
        let action = geb_agent::decide(&o).unwrap();
        g.step(ActionRequest {
            observation_seq: o.seq,
            action,
        })
        .unwrap();
    }
    assert!(g
        .step(ActionRequest {
            observation_seq: g.seq,
            action: Action::TaskAction {
                name: "leave".into(),
                args: json!({})
            }
        })
        .is_err());
    assert!(g
        .step(ActionRequest {
            observation_seq: g.seq,
            action: Action::UseTool {
                tool_id: "hint".into(),
                args: json!({})
            }
        })
        .is_err());
    for _ in 0..3 {
        g.step(ActionRequest {
            observation_seq: g.seq,
            action: Action::SubmitAnswer { answer: json!(0) },
        })
        .unwrap();
    }
    assert_eq!(g.status, "FAILED");
    assert!(g.observe().progress.completed.is_empty());
}
#[test]
fn observations_never_expose_answer_definitions() {
    let mut g = Game::new(
        "visibility".into(),
        SessionConfig {
            actor: "agent".into(),
            ..Default::default()
        },
    )
    .unwrap();
    while g.observe().challenge.is_none() {
        let o = g.observe();
        g.step(ActionRequest {
            observation_seq: o.seq,
            action: geb_agent::decide(&o).unwrap(),
        })
        .unwrap();
    }
    let v = json!(g.observe());
    assert!(v["challenge"].get("answer").is_none());
    assert!(v["challenge"].get("definition").is_none());
    assert!(v["challenge"].get("hints").is_none());
}
#[test]
fn takeover_requires_checkpoint_and_marks_assisted() {
    let mut g = Game::new(
        "takeover".into(),
        SessionConfig {
            actor: "agent".into(),
            ..Default::default()
        },
    )
    .unwrap();
    g.control("takeover").unwrap();
    assert!(g.observe().progress.assisted);
    assert_eq!(g.observe().actor, "human");
}

#[test]
fn external_verdict_requires_active_task_and_uses_shared_rewards() {
    let mut g = Game::new(
        "external".into(),
        SessionConfig {
            world: "gsm8k".into(),
            mode: "challenge".into(),
            ..Default::default()
        },
    )
    .unwrap();
    let mut def = geb_challenge::definition("supply").unwrap();
    def.external = true;
    def.answer = serde_json::Value::Null;
    def.hints.clear();
    g.attach_task(def).unwrap();
    assert_eq!(g.observe().evaluation_label, "UNVERIFIED");
    while g.observe().challenge.is_none() {
        let o = g.observe();
        let a = geb_agent::decide(&o).unwrap();
        g.step(ActionRequest {
            observation_seq: o.seq,
            action: a,
        })
        .unwrap();
    }
    let answer = Action::SubmitAnswer { answer: json!(49) };
    assert!(g
        .step(ActionRequest {
            observation_seq: g.seq,
            action: answer.clone()
        })
        .is_err());
    let wrong = g
        .step_evaluated(
            ActionRequest {
                observation_seq: g.seq,
                action: answer.clone(),
            },
            false,
        )
        .unwrap();
    assert_eq!(wrong.observation.progress.xp, 0);
    assert!(g
        .step_evaluated(
            ActionRequest {
                observation_seq: g.seq - 1,
                action: answer.clone()
            },
            true
        )
        .is_err());
    let correct = g
        .step_evaluated(
            ActionRequest {
                observation_seq: g.seq,
                action: answer,
            },
            true,
        )
        .unwrap();
    assert_eq!(correct.observation.progress.xp, 100);
    assert_eq!(correct.events[0].data["evaluation_label"], "UNVERIFIED");
}
