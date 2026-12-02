use geb_protocol::*;
use geb_replay::Store;
use serde_json::json;
fn frame() -> ReplayFrame {
    ReplayFrame {
        seq: 0,
        timestamp_ms: 1,
        action: None,
        events: vec![],
        observation: Observation {
            evaluation_label: "GEB_NATIVE".into(),
            task: None,
            protocol_version: "1".into(),
            run_id: "run".into(),
            seq: 0,
            world_view: WorldView {
                quest_order: vec![],
                area: "晨光庭院".into(),
                version: "0.1.0".into(),
                id: "guild".into(),
                name: "Guild".into(),
                width: 1,
                height: 1,
                tiles: vec![vec![0]],
                player: Position { x: 0, y: 0 },
                walk_position: None,
                facing: "up".into(),
                entities: vec![],
            },
            challenge: None,
            available_actions: vec![],
            remaining_budget: BudgetView {
                max_actions: 100,
                actions: 0,
                max_submissions: 3,
                submissions: 0,
                tool_calls: 0,
                max_tools: 3,
                max_seconds: 30,
            },
            progress: Progress {
                quest_started: false,
                completed: vec![],
                inventory: vec![],
                xp: 0,
                coins: 0,
                portal_open: false,
                assisted: false,
            },
            status: "RUNNING".into(),
            actor: "human".into(),
            mode: "adventure".into(),
            message: String::new(),
        },
    }
}
#[test]
fn replay_is_ordered_immutable_and_survives_reopen() {
    let path = std::env::temp_dir().join(format!("geb-store-{}.sqlite", std::process::id()));
    let mut store = Store::open(&path).unwrap();
    let f = frame();
    store.save("run", &json!({"seq":0}), &f).unwrap();
    let mut second = f.clone();
    second.seq = 1;
    second.observation.seq = 1;
    store.save("run", &json!({"seq":1}), &second).unwrap();
    assert!(store.save("run", &json!({"seq":99}), &f).is_err());
    drop(store);
    let store = Store::open(&path).unwrap();
    let replay = store.replay("run").unwrap();
    assert_eq!(replay["frames"].as_array().unwrap().len(), 2);
    assert_eq!(replay["integrity"], "sha256-chain-valid");
    assert_eq!(store.load().unwrap(), vec!["{\"seq\":1}"]);
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute("UPDATE events SET payload='{}' WHERE seq=0", [])
        .unwrap();
    assert!(store.replay("run").is_err());
    drop(db);
    drop(store);
    std::fs::remove_file(path).unwrap();
}
