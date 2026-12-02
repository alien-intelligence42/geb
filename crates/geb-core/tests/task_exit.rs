use geb_core::Game;
use geb_protocol::{Action, ActionRequest, SessionConfig, StepResult};
use serde_json::{json, Value};

fn act(game: &mut Game, action: Action) -> StepResult {
    game.step(ActionRequest {
        observation_seq: game.seq,
        action,
    })
    .unwrap()
}

fn task(game: &mut Game, name: &str, args: Value) -> StepResult {
    act(
        game,
        Action::TaskAction {
            name: name.into(),
            args,
        },
    )
}

fn approach(game: &mut Game, entity: &str) {
    for _ in 0..100 {
        let world = game.observe().world_view;
        let destination = world
            .entities
            .iter()
            .find(|e| e.id == entity)
            .unwrap()
            .position;
        if world.player.distance(destination) <= 1 {
            return;
        }
        let obstacles: Vec<_> = world.entities.iter().map(|e| e.position).collect();
        let (dx, dy) =
            geb_agent::route(world.player, destination, &world.tiles, &obstacles, 1).unwrap();
        act(game, Action::Move { dx, dy });
    }
    panic!("could not reach {entity}");
}

fn enter(game: &mut Game, entity: &str) -> StepResult {
    approach(game, entity);
    act(
        game,
        Action::Interact {
            entity_id: entity.into(),
        },
    )
}

fn configured(world: &str, mode: &str) -> Game {
    Game::new(
        "exit-test".into(),
        SessionConfig {
            world: world.into(),
            mode: mode.into(),
            max_actions: 1000,
            ..Default::default()
        },
    )
    .unwrap()
}

#[test]
fn a_saved_workbench_can_be_left_walked_away_from_and_resumed_without_resetting() {
    let mut game = configured("gsm8k", "adventure");
    enter(&mut game, "mentor");
    enter(&mut game, "gsm8k-s1");
    task(&mut game, "calc", json!({"expr":"16 - 3"}));
    act(
        &mut game,
        Action::SubmitAnswer {
            answer: json!("17"),
        },
    );
    act(
        &mut game,
        Action::UseTool {
            tool_id: "hint".into(),
            args: json!({}),
        },
    );
    let before = game.observe();
    let challenge = json!(before.challenge.as_ref().unwrap());
    let next_reference = json!(game.reference_action());
    assert_eq!(challenge["attempts"], 1);
    assert_eq!(challenge["hint_level"], 1);
    assert_eq!(challenge["state"]["tape"][0]["value"], "13");

    let left = task(&mut game, "leave", json!({}));
    assert_eq!(left.events[0].kind, "challenge.left");
    assert!(left.observation.challenge.is_none());
    assert!(left.observation.available_actions.contains(&"walk".into()));
    assert_eq!(
        left.observation.remaining_budget.actions,
        before.remaining_budget.actions + 1
    );
    assert_eq!(left.observation.remaining_budget.submissions, 1);
    assert_eq!(left.observation.remaining_budget.tool_calls, 1);
    assert_eq!(left.observation.progress.xp, 0);
    assert!(left.observation.progress.completed.is_empty());
    // No challenge internals become public while the actor is outside it.
    assert!(json!(left.observation).get("suspended").is_none());
    let saved = json!(game);
    assert!(game
        .step(ActionRequest {
            observation_seq: game.seq,
            action: Action::SubmitAnswer {
                answer: json!("18")
            },
        })
        .is_err());
    assert_eq!(json!(game), saved);

    let world = game.observe().world_view;
    let mentor = world
        .entities
        .iter()
        .find(|e| e.id == "mentor")
        .unwrap()
        .position;
    let obstacles: Vec<_> = world.entities.iter().map(|e| e.position).collect();
    let (dx, dy) = geb_agent::route(world.player, mentor, &world.tiles, &obstacles, 1).unwrap();
    act(
        &mut game,
        Action::Walk {
            dx: f64::from(dx),
            dy: f64::from(dy),
            dt_ms: 200,
        },
    );
    let walked = game.observe().world_view.walk_position.unwrap();
    assert!(
        (walked.x - f64::from(world.player.x)).hypot(walked.y - f64::from(world.player.y)) > 0.1
    );

    // The pending challenge also survives server persistence while outside it.
    let mut restored: Game = serde_json::from_value(json!(game)).unwrap();
    approach(&mut restored, "mentor");
    let resumed = enter(&mut restored, "gsm8k-s1");
    assert_eq!(resumed.events[0].kind, "challenge.resumed");
    assert_eq!(json!(resumed.observation.challenge.unwrap()), challenge);
    assert_eq!(json!(restored.reference_action()), next_reference);
    assert_eq!(resumed.observation.remaining_budget.submissions, 1);
    assert_eq!(resumed.observation.remaining_budget.tool_calls, 1);
    assert!(resumed.observation.remaining_budget.actions > before.remaining_budget.actions);
    let passed = act(
        &mut restored,
        Action::SubmitAnswer {
            answer: json!("18"),
        },
    );
    assert_eq!(passed.observation.progress.completed, ["gsm8k-s1"]);
    assert_eq!(passed.observation.progress.xp, 100);
    assert!(serde_json::to_value(&restored)
        .unwrap()
        .get("suspended")
        .is_none());
}

#[test]
fn leaving_an_imported_challenge_preserves_attempts_and_the_shared_submission_limit() {
    let mut game = configured("gsm8k", "challenge");
    let mut definition = geb_challenge::definition("supply").unwrap();
    definition.external = true;
    definition.answer = Value::Null;
    definition.hints.clear();
    game.attach_task(definition).unwrap();
    enter(&mut game, "mentor");
    enter(&mut game, "supply");

    for attempt in 1..=3 {
        let req = ActionRequest {
            observation_seq: game.seq,
            action: Action::SubmitAnswer { answer: json!(0) },
        };
        game.step_evaluated(req, false).unwrap();
        assert_eq!(game.observe().remaining_budget.submissions, attempt);
        assert_eq!(game.observe().challenge.unwrap().attempts, attempt);
        if attempt == 3 {
            break;
        }
        task(&mut game, "leave", json!({}));
        assert!(game.observe().challenge.is_none());
        assert!(game
            .validate_external_submission(&ActionRequest {
                observation_seq: game.seq,
                action: Action::SubmitAnswer { answer: json!(0) },
            })
            .is_err());
        game = serde_json::from_value(json!(game)).unwrap();
        approach(&mut game, "mentor");
        enter(&mut game, "supply");
        assert_eq!(game.observe().challenge.unwrap().attempts, attempt);
        assert_eq!(game.observe().remaining_budget.max_submissions, 3);
    }
    assert_eq!(game.status, "FAILED");
    assert_eq!(game.observe().remaining_budget.submissions, 3);
    assert!(game.observe().progress.completed.is_empty());
}

#[test]
fn several_guild_workbenches_keep_separate_pending_work() {
    let mut game = configured("guild", "adventure");
    enter(&mut game, "mentor");
    enter(&mut game, "supply");
    act(&mut game, Action::SubmitAnswer { answer: json!(0) });
    let supply = json!(game.observe().challenge.unwrap());
    task(&mut game, "leave", json!({}));
    enter(&mut game, "runes");
    act(
        &mut game,
        Action::SubmitAnswer {
            answer: json!([[0, 0, 0], [0, 0, 0], [0, 0, 0]]),
        },
    );
    let runes = json!(game.observe().challenge.unwrap());
    task(&mut game, "leave", json!({}));
    let mut restored: Game = serde_json::from_value(json!(game)).unwrap();
    enter(&mut restored, "supply");
    assert_eq!(json!(restored.observe().challenge.unwrap()), supply);
    task(&mut restored, "leave", json!({}));
    enter(&mut restored, "runes");
    assert_eq!(json!(restored.observe().challenge.unwrap()), runes);
    assert_eq!(restored.observe().remaining_budget.submissions, 2);
}
