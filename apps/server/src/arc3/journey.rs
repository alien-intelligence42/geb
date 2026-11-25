//! GEB story progress is derived from authenticated, durable game evidence.
//! It never changes native ARC observations, actions, budgets or scoring.
use super::*;
mod corridor;
mod echo_hunt;
mod field_notes;

pub(super) fn field_notes_schema(conn: &Connection) -> rusqlite::Result<()> {
    field_notes::schema(conn)
}

pub(super) fn echo_hunt_schema(conn: &Connection) -> rusqlite::Result<()> {
    echo_hunt::schema(conn)
}

pub(super) fn settle_echo_hunt(
    conn: &Connection,
    run: &Run,
    action: Option<&Action>,
) -> Result<(), ApiError> {
    echo_hunt::settle(conn, run, action)
}

const NODES: [(&str, &str, &str, &str); 3] = [
    ("ls20-9607627b", "回声之门", "艾琳", "桥那边还有人在等。走近回声门，尝试一次行动，把前后的变化留成底片；找到规律，就能让第一段航路重新响应。"),
    ("ft09-0d8bbf25", "折光庭院", "符文研究员", "第一枚信标送回了第二处坐标。但这里不会沿用上一扇门的规则。重新观察、提出猜想，用环境的反馈检验它。"),
    ("vc33-5430563c", "归航核心", "工程师 · 诺瓦", "两段回声已经接通，最后一段仍然沉默。让这座节点再次响应，我们才能把三枚信标连成回到公会的航路。"),
];

pub(super) fn recovered(o: &Observation) -> bool {
    o.levels_completed > 0 || o.state == "WIN"
}

fn authorize_guild(app: &App, id: &str, headers: &HeaderMap) -> Result<bool, ApiError> {
    if id.starts_with("trial_") {
        let store = app.arcade.store.lock().map_err(|_| internal())?;
        return corridor::authorize_trial(&store, id, headers).map(|_| true);
    }
    let data = app.data.lock().map_err(|_| internal())?;
    let session = super::super::authorize(&data, id, headers)?;
    if session.game.config.world != "guild" || session.game.config.mode != "adventure" {
        return Err(ApiError(422, "主线必须从公会冒险开始".into()));
    }
    Ok(session.game.status == "FINISHED" && session.game.observe().progress.portal_open)
}

fn snapshot(store: &Store, id: &str, portal_open: bool, ready: bool) -> Result<Value, ApiError> {
    let state: Option<(Option<String>, bool)> = store
        .conn
        .query_row(
            "SELECT rune_run_id,restored FROM journeys WHERE id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|_| internal())?;
    let (rune_run_id, restored) = state.unwrap_or((None, false));
    let trial = id.starts_with("trial_");
    // Read authoritative saved runs, not client-reported achievements.
    let mut stmt = store.conn.prepare("SELECT state FROM arc_runs WHERE json_extract(state,'$.journey_id')=?1 ORDER BY json_extract(state,'$.updated') DESC").map_err(|_| internal())?;
    let rows = stmt
        .query_map([id], |r| r.get::<_, String>(0))
        .map_err(|_| internal())?;
    let mut runs = Vec::new();
    for row in rows {
        runs.push(
            serde_json::from_str::<Run>(&row.map_err(|_| internal())?).map_err(|_| internal())?,
        );
    }
    let mut unlocked = portal_open && (rune_run_id.is_some() || trial);
    let nodes: Vec<Value> = NODES
        .iter()
        .map(|(game, title, speaker, briefing)| {
            let evidence = runs
                .iter()
                .find(|r| r.game.id == *game && r.signal_recovered);
            let complete = evidence.is_some();
            let value = json!({"game_id":game,"title":title,"speaker":speaker,"briefing":briefing,
            "unlocked":unlocked,"recovered":complete,"evidence_run_id":evidence.map(|r| &r.id),
            "mastered":runs.iter().any(|r|r.game.id==*game && r.observation.state=="WIN")});
            unlocked &= complete;
            value
        })
        .collect();
    let signals = nodes.iter().filter(|n| n["recovered"] == true).count();
    let phase = if restored {
        "RESTORED"
    } else if !portal_open {
        "GUILD"
    } else if rune_run_id.is_none() && !trial {
        "RUNES"
    } else if signals == 3 {
        "RETURN"
    } else {
        "SIGNALS"
    };
    let corridor = corridor::load(store, id)?.map(|c| corridor::public(&c, id, &nodes, restored));
    Ok(
        json!({"id":id,"title":"失联的航路","phase":phase,"portal_open":portal_open,
        "mode":if trial {"trial"} else {"story"},"corridor":corridor,"field_notes":field_notes::list(store,id,false)?,"echo_hunt":echo_hunt::public(&store.conn,id)?,
        "rune_run_id":rune_run_id,"signals":signals,"nodes":nodes,"arc_ready":ready,
        "reward":if restored {Some("归航者徽记")} else {None},
        "objective":"每个节点完成至少一个原生关卡，取回信标；三枚齐备后返回公会校准航路。"}),
    )
}

pub(super) fn authorize_launch(
    app: &App,
    id: &str,
    headers: &HeaderMap,
    game: &str,
) -> Result<(), ApiError> {
    let portal = authorize_guild(app, id, headers)?;
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    let state = snapshot(&store, id, portal, app.arcade.ready())?;
    if !state["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .any(|n| n["game_id"] == game && n["unlocked"] == true)
    {
        return Err(ApiError(
            422,
            "航路尚未解锁：先完成公会、交回遗迹拓印，再按顺序恢复信标".into(),
        ));
    }
    let c = corridor::load(&store, id)?
        .ok_or_else(|| ApiError(422, "先走进异律回廊，在地图上靠近回声门".into()))?;
    let index = NODES.iter().position(|n| n.0 == game).unwrap();
    corridor::can_enter(&c, index)?;
    Ok(())
}

async fn get_journey(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult {
    let portal = authorize_guild(&app, &id, &headers)?;
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    Ok(Json(snapshot(&store, &id, portal, app.arcade.ready())?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RuneProof {
    run_id: String,
    token: String,
}

async fn runes(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(proof): Json<RuneProof>,
) -> ApiResult {
    if !authorize_guild(&app, &id, &headers)? {
        return Err(ApiError(422, "先重启公会传送门，再交回拓印".into()));
    }
    {
        let data = app.data.lock().map_err(|_| internal())?;
        let mut proof_headers = HeaderMap::new();
        proof_headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {}", proof.token)
                .parse()
                .map_err(|_| ApiError(403, "无效的拓印凭据".into()))?,
        );
        let s = super::super::authorize(&data, &proof.run_id, &proof_headers)?;
        if s.game.config.world != "arc12"
            || s.game.config.mode != "adventure"
            || s.game.config.task_id.is_some()
            || s.game.status != "FINISHED"
            || s.game.observe().world_view.quest_order.len() != 3
        {
            return Err(ApiError(422, "需要完整的符文遗迹原创远征记录".into()));
        }
    }
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    store.conn.execute("INSERT INTO journeys(id,rune_run_id) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET rune_run_id=COALESCE(journeys.rune_run_id,excluded.rune_run_id)", params![id,proof.run_id]).map_err(|_| internal())?;
    Ok(Json(snapshot(&store, &id, true, app.arcade.ready())?))
}

async fn debrief(State(app): State<App>, Path(id): Path<String>, headers: HeaderMap) -> ApiResult {
    let portal = authorize_guild(&app, &id, &headers)?;
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    Ok(Json(complete(&store, &id, portal, app.arcade.ready())?))
}

fn complete(store: &Store, id: &str, portal: bool, ready: bool) -> Result<Value, ApiError> {
    let state = snapshot(store, id, portal, ready)?;
    if state["signals"] != 3
        || !portal
        || (state["rune_run_id"].is_null() && state["mode"] != "trial")
    {
        return Err(ApiError(422, "三枚信标尚未齐备，航路无法校准".into()));
    }
    let c = corridor::load(store, id)?
        .ok_or_else(|| ApiError(422, "先返回异律回廊的归航钟前".into()))?;
    corridor::at_bell(&c)?;
    store
        .conn
        .execute("UPDATE journeys SET restored=1 WHERE id=?1", [id])
        .map_err(|_| internal())?;
    snapshot(store, id, portal, ready)
}

pub(super) fn routes() -> Router<App> {
    Router::new()
        .merge(corridor::routes())
        .merge(field_notes::routes())
        .merge(echo_hunt::routes())
        .route("/api/v1/arc3/journeys/{id}", get(get_journey))
        .route("/api/v1/arc3/journeys/{id}/runes", post(runes))
        .route("/api/v1/arc3/journeys/{id}/debrief", post(debrief))
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(super) fn store() -> Store {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE journeys(id TEXT PRIMARY KEY,rune_run_id TEXT,restored INTEGER DEFAULT 0); CREATE TABLE arc_runs(id TEXT PRIMARY KEY,state TEXT); CREATE TABLE arc_frames(run_id TEXT,seq INTEGER,payload TEXT,hash TEXT,request_key TEXT,request TEXT,PRIMARY KEY(run_id,seq));").unwrap();
        conn.execute_batch(
            "CREATE TABLE corridors(id TEXT PRIMARY KEY,token TEXT,state TEXT NOT NULL);",
        )
        .unwrap();
        field_notes_schema(&conn).unwrap();
        echo_hunt_schema(&conn).unwrap();
        Store {
            conn,
            busy: HashSet::new(),
        }
    }
    fn observation(levels: u32, state: &str) -> Observation {
        Observation {
            frame: vec![vec![vec![0; 64]; 64]],
            state: state.into(),
            levels_completed: levels,
            win_levels: 3,
            available_actions: vec![1],
            full_reset: false,
        }
    }
    pub(super) fn run(index: usize, journey: Option<&str>) -> Run {
        Run {
            id: format!("fixture-{index}-{}", journey.unwrap_or("practice")),
            token: "private".into(),
            game: Environment {
                id: NODES[index].0.into(),
                title: "fixture".into(),
                source_url: String::new(),
                environment_sha256: String::new(),
                preview: vec![],
                available_actions: vec![1],
            },
            sdk_version: "fixture".into(),
            engine_version: "fixture".into(),
            seed: 0,
            max_actions: 500,
            actions: vec![],
            observation: observation(0, "NOT_FINISHED"),
            seq: 0,
            status: "RUNNING".into(),
            started: 0,
            updated: 0,
            journey_id: journey.map(str::to_string),
            signal_recovered: false,
        }
    }
    fn state(store: &Store) -> Value {
        snapshot(store, "guild", true, true).unwrap()
    }
    fn give_runes(store: &Store) {
        store
            .conn
            .execute(
                "INSERT INTO journeys(id,rune_run_id) VALUES('guild','runes-proof')",
                [],
            )
            .unwrap();
    }

    #[test]
    fn story_requires_guild_and_runes_and_ignores_practice_or_other_journeys() {
        let mut store = store();
        assert_eq!(
            snapshot(&store, "guild", false, false).unwrap()["phase"],
            "GUILD"
        );
        assert_eq!(state(&store)["phase"], "RUNES");
        assert_eq!(state(&store)["nodes"][0]["unlocked"], false);
        give_runes(&store);
        for journey in [None, Some("another-guild")] {
            let mut r = run(0, journey);
            r.accept_observation(observation(3, "WIN"));
            store.save(&r, None, None, "").unwrap();
        }
        let s = state(&store);
        assert_eq!(s["phase"], "SIGNALS");
        assert_eq!(s["signals"], 0);
        assert_eq!(s["nodes"][0]["unlocked"], true);
        assert_eq!(s["nodes"][1]["unlocked"], false);
        assert!(s["nodes"][0]["evidence_run_id"].is_null());
    }

    #[test]
    fn native_checkpoints_unlock_in_order_and_survive_reset_reload_and_duplicate_reads() {
        let mut store = store();
        give_runes(&store);
        assert_eq!(complete(&store, "guild", true, true).unwrap_err().0, 422);
        for index in 0..3 {
            let mut r = run(index, Some("guild"));
            r.accept_observation(observation(0, "GAME_OVER"));
            store.save(&r, None, None, "").unwrap();
            assert_eq!(state(&store)["signals"], index);
            r.seq += 1;
            r.accept_observation(observation(1, "NOT_FINISHED"));
            store.save(&r, None, None, "").unwrap();
            assert_eq!(state(&store)["signals"], index + 1);
            assert_eq!(state(&store)["nodes"][index]["mastered"], false);
            if index < 2 {
                assert_eq!(state(&store)["nodes"][index + 1]["unlocked"], true);
            }
            // A full RESET clears native levels, but not already persisted story evidence.
            r.seq += 1;
            r.accept_observation(observation(0, "NOT_FINISHED"));
            store.save(&r, None, None, "").unwrap();
            let mut headers = HeaderMap::new();
            headers.insert(header::AUTHORIZATION, "Bearer private".parse().unwrap());
            let loaded = store.load(&r.id, &headers).unwrap();
            assert!(loaded.signal_recovered);
            assert_eq!(loaded.observation.levels_completed, 0);
            assert_eq!(state(&store), state(&store));
            assert_eq!(state(&store)["signals"], index + 1);
            assert!(!state(&store).to_string().contains("private"));
        }
        assert_eq!(state(&store)["phase"], "RETURN");
        assert!(complete(&store, "guild", true, true).is_err());
        store
            .conn
            .execute(
                "INSERT INTO corridors(id,state) VALUES('guild',?1)",
                [serde_json::to_string(&corridor::Corridor::default()).unwrap()],
            )
            .unwrap();
        let reward = complete(&store, "guild", true, true).unwrap();
        assert_eq!(complete(&store, "guild", true, true).unwrap(), reward);
        assert_eq!(state(&store)["phase"], "RESTORED");
        assert_eq!(state(&store)["reward"], "归航者徽记");
    }

    #[test]
    fn old_arc_saves_remain_readable_and_win_is_separate_from_story_checkpoint() {
        let r = run(0, None);
        let mut legacy = serde_json::to_value(&r).unwrap();
        legacy.as_object_mut().unwrap().remove("journey_id");
        legacy.as_object_mut().unwrap().remove("signal_recovered");
        let loaded: Run = serde_json::from_value(legacy).unwrap();
        assert!(loaded.journey_id.is_none());
        assert!(!loaded.signal_recovered);
        let mut store = store();
        give_runes(&store);
        let mut r = run(0, Some("guild"));
        r.accept_observation(observation(3, "WIN"));
        store.save(&r, None, None, "").unwrap();
        assert_eq!(state(&store)["nodes"][0]["mastered"], true);
        assert_eq!(state(&store)["signals"], 1);
        assert_eq!(r.public()["evaluation_label"], "UNVERIFIED");
    }

    #[test]
    fn standalone_trial_uses_native_evidence_and_settles_once_without_a_forged_rune_proof() {
        let mut store = store();
        let id = "trial_fixture";
        store
            .conn
            .execute("INSERT INTO journeys(id) VALUES(?1)", [id])
            .unwrap();
        store
            .conn
            .execute(
                "INSERT INTO corridors(id,token,state) VALUES(?1,'trial-secret',?2)",
                params![
                    id,
                    serde_json::to_string(&corridor::Corridor::default()).unwrap()
                ],
            )
            .unwrap();
        let initial = snapshot(&store, id, true, true).unwrap();
        assert_eq!(initial["phase"], "SIGNALS");
        assert!(initial["rune_run_id"].is_null());
        assert!(corridor::authorize_trial(&store, id, &HeaderMap::new()).is_err());
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            "Bearer trial-secret".parse().unwrap(),
        );
        corridor::authorize_trial(&store, id, &headers).unwrap();
        for index in 0..3 {
            assert!(complete(&store, id, true, true).is_err());
            let mut r = run(index, Some(id));
            r.accept_observation(observation(1, "NOT_FINISHED"));
            store.save(&r, None, None, "").unwrap();
        }
        let end = complete(&store, id, true, true).unwrap();
        assert_eq!(end["phase"], "RESTORED");
        assert_eq!(end["reward"], "归航者徽记");
        assert!(end["rune_run_id"].is_null());
        assert!(!end.to_string().contains("trial-secret"));
        assert_eq!(complete(&store, id, true, true).unwrap(), end);
        assert_eq!(snapshot(&store, "guild", true, true).unwrap()["signals"], 0);
    }
}
