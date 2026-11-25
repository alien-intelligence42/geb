//! A small prediction game played with public native frames. Light catches are
//! GEB keepsakes; only ARC itself can grant native checkpoints or open bridges.
use super::*;

pub(super) fn schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS journey_echo_hunts(id TEXT PRIMARY KEY,state TEXT NOT NULL);",
    )
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "snake_case")]
enum Expectation {
    Change,
    Still,
}

#[derive(Clone, Serialize, Deserialize)]
struct Prediction {
    run_id: String,
    observation_seq: u64,
    x: u8,
    y: u8,
    expectation: Expectation,
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "snake_case")]
enum Slot {
    Change,
    Still,
    Wander,
}

#[derive(Clone, Serialize, Deserialize)]
struct Catch {
    slot: Slot,
    game_id: String,
    x: u8,
    y: u8,
    color: u8,
}

#[derive(Clone, Serialize, Deserialize)]
struct ResultRecord {
    run_id: String,
    seq: u64,
    x: u8,
    y: u8,
    expectation: Expectation,
    changed_pixels: usize,
    matched: bool,
    cancelled: bool,
    new_catch: Option<Slot>,
    color: u8,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
struct Hunt {
    pending: Option<Prediction>,
    last_result: Option<ResultRecord>,
    catches: Vec<Catch>,
    streak: u32,
    best_streak: u32,
    name: String,
}

impl Default for Hunt {
    fn default() -> Self {
        Self {
            pending: None,
            last_result: None,
            catches: vec![],
            streak: 0,
            best_streak: 0,
            name: "小满".into(),
        }
    }
}

fn load(conn: &Connection, id: &str) -> Result<Hunt, ApiError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT state FROM journey_echo_hunts WHERE id=?1",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| internal())?;
    raw.map(|s| serde_json::from_str(&s).map_err(|_| internal()))
        .transpose()
        .map(|s| s.unwrap_or_default())
}

fn save(conn: &Connection, id: &str, hunt: &Hunt) -> Result<(), ApiError> {
    conn.execute("INSERT INTO journey_echo_hunts(id,state) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET state=excluded.state", params![id,serde_json::to_string(hunt).map_err(|_| internal())?]).map_err(|_| internal())?;
    Ok(())
}

fn companion(hunt: &Hunt) -> bool {
    [Slot::Change, Slot::Still, Slot::Wander]
        .iter()
        .all(|slot| hunt.catches.iter().any(|c| c.slot == *slot))
}

pub(super) fn public(conn: &Connection, id: &str) -> Result<Value, ApiError> {
    let hunt = load(conn, id)?;
    let mut value = serde_json::to_value(&hunt).map_err(|_| internal())?;
    value["companion"] = json!(companion(&hunt));
    Ok(value)
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    Predict {
        run_id: String,
        observation_seq: u64,
        x: u8,
        y: u8,
        expectation: Expectation,
    },
    Cancel,
    Name {
        name: String,
    },
}

fn native_run(conn: &Connection, id: &str) -> Result<Run, ApiError> {
    let raw: Option<String> = conn
        .query_row("SELECT state FROM arc_runs WHERE id=?1", [id], |row| {
            row.get(0)
        })
        .optional()
        .map_err(|_| internal())?;
    serde_json::from_str(&raw.ok_or_else(|| ApiError(404, "原生探索记录不存在".into()))?)
        .map_err(|_| internal())
}

fn cancelled(prediction: Prediction, seq: u64) -> ResultRecord {
    ResultRecord {
        run_id: prediction.run_id,
        seq,
        x: prediction.x,
        y: prediction.y,
        expectation: prediction.expectation,
        changed_pixels: 0,
        matched: false,
        cancelled: true,
        new_catch: None,
        color: 0,
    }
}

fn apply(store: &Store, id: &str, request: Request) -> Result<(), ApiError> {
    let mut hunt = load(&store.conn, id)?;
    match request {
        Request::Predict {
            run_id,
            observation_seq,
            x,
            y,
            expectation,
        } => {
            if x > 56 || y > 56 || x % 8 != 0 || y % 8 != 0 {
                return Err(ApiError(422, "请选择画面中的一格 8×8 追光窗口".into()));
            }
            let run = native_run(&store.conn, &run_id)?;
            if run.journey_id.as_deref() != Some(id) {
                return Err(ApiError(403, "只能在这次远征的原生环境里追光".into()));
            }
            if store.busy.contains(&run_id)
                || hunt
                    .pending
                    .as_ref()
                    .is_some_and(|p| store.busy.contains(&p.run_id))
            {
                return Err(ApiError(
                    409,
                    "动作正在执行，等这一步揭晓后再调整预测".into(),
                ));
            }
            if run.seq != observation_seq {
                return Err(ApiError(409, "画面已经变化，请在当前画面重新选择".into()));
            }
            if run.status != "RUNNING"
                || run.actions.len() >= run.max_actions
                || ["WIN", "GAME_OVER"].contains(&run.observation.state.as_str())
            {
                return Err(ApiError(422, "这轮探索暂时结束了，继续探索后再追光".into()));
            }
            hunt.pending = Some(Prediction {
                run_id,
                observation_seq,
                x,
                y,
                expectation,
            });
        }
        Request::Cancel => {
            if hunt
                .pending
                .as_ref()
                .is_some_and(|p| store.busy.contains(&p.run_id))
            {
                return Err(ApiError(
                    409,
                    "动作正在执行，等这一步揭晓后再调整预测".into(),
                ));
            }
            if let Some(p) = hunt.pending.take() {
                let seq = p.observation_seq;
                hunt.last_result = Some(cancelled(p, seq));
            }
        }
        Request::Name { name } => {
            if !companion(&hunt) {
                return Err(ApiError(
                    422,
                    "集齐三束光、唤醒灯灵后，就能给它取名字".into(),
                ));
            }
            let name = name.trim();
            if name.is_empty() || name.chars().count() > 12 {
                return Err(ApiError(422, "灯灵的名字需要 1–12 个字".into()));
            }
            hunt.name = name.into();
        }
    }
    save(&store.conn, id, &hunt)
}

// Prefer a colour witnessed inside this change; a quiet or grey window can
// borrow a native colour visible elsewhere in the same public final frame.
fn observed_color(before: &[Vec<u8>], after: &[Vec<u8>], p: &Prediction) -> u8 {
    let most = |counts: &[usize; 16], colored: bool| -> Option<u8> {
        (0..16)
            .filter(|&i| counts[i] > 0 && (!colored || i >= 6))
            .max_by_key(|&i| (counts[i], std::cmp::Reverse(i)))
            .map(|i| i as u8)
    };
    let mut changed = [0usize; 16];
    let mut region = [0usize; 16];
    let mut all = [0usize; 16];
    for y in p.y as usize..p.y as usize + 8 {
        for x in p.x as usize..p.x as usize + 8 {
            let c = after[y][x] as usize;
            region[c] += 1;
            if before[y][x] != after[y][x] {
                changed[c] += 1;
            }
        }
    }
    for &c in after.iter().flatten() {
        all[c as usize] += 1;
    }
    most(&changed, true)
        .or_else(|| most(&region, true))
        .or_else(|| most(&all, true))
        .or_else(|| most(&region, false))
        .unwrap_or(0)
}

pub(super) fn settle(
    conn: &Connection,
    run: &Run,
    action: Option<&Action>,
) -> Result<(), ApiError> {
    let Some(id) = run.journey_id.as_deref() else {
        return Ok(());
    };
    let mut hunt = load(conn, id)?;
    let Some(p) = hunt.pending.as_ref() else {
        return Ok(());
    };
    if p.run_id != run.id {
        return Ok(());
    }
    let p = hunt.pending.take().unwrap();
    // A reset, stop, or out-of-order transition never masquerades as a catch.
    if action.is_none_or(|a| a.name == "RESET") || p.observation_seq.checked_add(1) != Some(run.seq)
    {
        hunt.last_result = Some(cancelled(p, run.seq));
        return save(conn, id, &hunt);
    }
    let before = native_run(conn, &run.id)?;
    if before.seq != p.observation_seq
        || before.journey_id.as_deref() != Some(id)
        || before.status != "RUNNING"
        || ["WIN", "GAME_OVER"].contains(&before.observation.state.as_str())
    {
        hunt.last_result = Some(cancelled(p, run.seq));
        return save(conn, id, &hunt);
    }
    if !before.observation.valid() || !run.observation.valid() {
        return Err(ApiError(500, "原生画面记录不完整，追光尚未结算".into()));
    }
    let first = before.observation.frame.last().unwrap();
    let last = run.observation.frame.last().unwrap();
    let mut changed_pixels = 0;
    for y in p.y as usize..p.y as usize + 8 {
        for x in p.x as usize..p.x as usize + 8 {
            if first[y][x] != last[y][x] {
                changed_pixels += 1;
            }
        }
    }
    let matched = match p.expectation {
        Expectation::Change => changed_pixels > 0,
        Expectation::Still => changed_pixels == 0,
    };
    let color = observed_color(first, last, &p);
    let mut new_catch = None;
    if matched {
        hunt.streak = hunt.streak.saturating_add(1);
        hunt.best_streak = hunt.best_streak.max(hunt.streak);
        new_catch = match p.expectation {
            Expectation::Still if !hunt.catches.iter().any(|c| c.slot == Slot::Still) => {
                Some(Slot::Still)
            }
            Expectation::Change if !hunt.catches.iter().any(|c| c.slot == Slot::Change) => {
                Some(Slot::Change)
            }
            Expectation::Change
                if !hunt.catches.iter().any(|c| c.slot == Slot::Wander)
                    && hunt
                        .catches
                        .iter()
                        .find(|c| c.slot == Slot::Change)
                        .is_some_and(|c| c.game_id != run.game.id || c.x != p.x || c.y != p.y) =>
            {
                Some(Slot::Wander)
            }
            _ => None,
        };
        if let Some(slot) = new_catch {
            hunt.catches.push(Catch {
                slot,
                game_id: run.game.id.clone(),
                x: p.x,
                y: p.y,
                color,
            });
        }
    } else {
        hunt.streak = 0;
    }
    hunt.last_result = Some(ResultRecord {
        run_id: run.id.clone(),
        seq: run.seq,
        x: p.x,
        y: p.y,
        expectation: p.expectation,
        changed_pixels,
        matched,
        cancelled: false,
        new_catch,
        color,
    });
    save(conn, id, &hunt)
}

async fn update(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(request): Json<Request>,
) -> ApiResult {
    let portal = authorize_guild(&app, &id, &headers)?;
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    apply(&store, &id, request)?;
    Ok(Json(snapshot(&store, &id, portal, app.arcade.ready())?))
}

pub(super) fn routes() -> Router<App> {
    Router::new().route("/api/v1/arc3/journeys/{id}/echo-hunt", post(update))
}

#[cfg(test)]
mod tests {
    use super::super::tests::{run, store};
    use super::*;

    fn predict(
        store: &Store,
        run: &Run,
        x: u8,
        y: u8,
        expectation: Expectation,
    ) -> Result<(), ApiError> {
        apply(
            store,
            run.journey_id.as_deref().unwrap_or("owner"),
            Request::Predict {
                run_id: run.id.clone(),
                observation_seq: run.seq,
                x,
                y,
                expectation,
            },
        )
    }
    fn advance(store: &mut Store, run: &mut Run, patch: Option<(usize, usize, u8)>, name: &str) {
        let action = Action {
            name: name.into(),
            x: None,
            y: None,
        };
        if let Some((x, y, color)) = patch {
            run.observation.frame.last_mut().unwrap()[y][x] = color;
        }
        run.seq += 1;
        run.actions.push(action.clone());
        store
            .save(
                run,
                Some(&action),
                Some(&format!("step-{}", run.seq)),
                "fixture",
            )
            .unwrap();
    }
    fn state(store: &Store) -> Value {
        public(&store.conn, "owner").unwrap()
    }

    #[test]
    fn native_transitions_fill_three_distinct_catches_in_any_order_and_keep_misses_safe() {
        let mut store = store();
        let mut run = run(0, Some("owner"));
        store.save(&run, None, None, "").unwrap();
        let original = run.public();
        assert_eq!(state(&store)["name"], "小满");
        assert_eq!(state(&store)["companion"], false);
        assert_eq!(
            apply(
                &store,
                "owner",
                Request::Name {
                    name: "月亮".into()
                }
            )
            .unwrap_err()
            .0,
            422
        );

        // Quiet light is attainable first, but it cannot awaken a companion alone.
        predict(&store, &run, 16, 16, Expectation::Still).unwrap();
        assert_eq!(native_run(&store.conn, &run.id).unwrap().public(), original);
        assert_eq!(state(&store)["pending"]["observation_seq"], 0);
        assert_eq!(state(&store)["catches"], json!([]));
        advance(&mut store, &mut run, Some((1, 1, 9)), "ACTION1");
        assert_eq!(state(&store)["last_result"]["changed_pixels"], 0);
        assert_eq!(state(&store)["last_result"]["new_catch"], "still");
        assert_eq!(state(&store)["last_result"]["color"], 9);

        predict(&store, &run, 0, 0, Expectation::Change).unwrap();
        advance(&mut store, &mut run, Some((1, 1, 8)), "ACTION1");
        assert_eq!(state(&store)["last_result"]["changed_pixels"], 1);
        assert_eq!(state(&store)["last_result"]["new_catch"], "change");
        assert_eq!(state(&store)["last_result"]["color"], 8);

        // Repeating the same changing region (even with a new colour) is no new catch.
        predict(&store, &run, 0, 0, Expectation::Change).unwrap();
        advance(&mut store, &mut run, Some((1, 1, 9)), "ACTION1");
        assert_eq!(state(&store)["last_result"]["matched"], true);
        assert!(state(&store)["last_result"]["new_catch"].is_null());
        assert_eq!(state(&store)["catches"].as_array().unwrap().len(), 2);

        predict(&store, &run, 8, 0, Expectation::Change).unwrap();
        advance(&mut store, &mut run, Some((9, 1, 14)), "ACTION1");
        let awakened = state(&store);
        assert_eq!(awakened["last_result"]["new_catch"], "wander");
        assert_eq!(awakened["companion"], true);
        assert_eq!(awakened["streak"], 4);
        assert_eq!(awakened["best_streak"], 4);
        assert!(awakened["pending"].is_null());
        assert_eq!(snapshot(&store, "owner", true, true).unwrap()["signals"], 0);
        assert_eq!(run.actions.len(), 4);
        assert!(!run.signal_recovered);

        predict(&store, &run, 0, 0, Expectation::Still).unwrap();
        advance(&mut store, &mut run, Some((1, 1, 12)), "ACTION1");
        assert_eq!(state(&store)["last_result"]["matched"], false);
        assert_eq!(state(&store)["streak"], 0);
        assert_eq!(state(&store)["best_streak"], 4);
        assert_eq!(state(&store)["catches"], awakened["catches"]);
        assert_eq!(state(&store)["companion"], true);
        apply(
            &store,
            "owner",
            Request::Name {
                name: "  月亮  ".into(),
            },
        )
        .unwrap();
        assert_eq!(state(&store)["name"], "月亮");
        for name in [" ".into(), "字".repeat(13)] {
            assert_eq!(
                apply(&store, "owner", Request::Name { name })
                    .unwrap_err()
                    .0,
                422
            );
        }
    }

    #[test]
    fn quiet_farming_resets_and_finish_never_grant_extra_catches() {
        let mut store = store();
        let mut run = run(0, Some("owner"));
        store.save(&run, None, None, "").unwrap();
        for _ in 0..4 {
            predict(&store, &run, 0, 0, Expectation::Still).unwrap();
            advance(&mut store, &mut run, None, "ACTION1");
        }
        assert_eq!(state(&store)["catches"].as_array().unwrap().len(), 1);
        assert_eq!(state(&store)["companion"], false);
        let before = state(&store);
        predict(&store, &run, 0, 0, Expectation::Change).unwrap();
        advance(&mut store, &mut run, Some((0, 0, 9)), "RESET");
        assert_eq!(state(&store)["last_result"]["cancelled"], true);
        assert_eq!(state(&store)["last_result"]["matched"], false);
        assert_eq!(state(&store)["catches"], before["catches"]);
        assert_eq!(state(&store)["streak"], before["streak"]);
        assert!(state(&store)["pending"].is_null());

        predict(&store, &run, 0, 0, Expectation::Still).unwrap();
        run.status = "STOPPED".into();
        run.seq += 1;
        store.save(&run, None, None, "").unwrap();
        assert!(state(&store)["pending"].is_null());
        assert_eq!(state(&store)["last_result"]["cancelled"], true);
        assert_eq!(state(&store)["catches"], before["catches"]);
        assert_eq!(
            predict(&store, &run, 0, 0, Expectation::Still)
                .unwrap_err()
                .0,
            422
        );
    }

    #[test]
    fn stale_foreign_terminal_and_in_flight_predictions_cannot_change_outcomes() {
        let mut store = store();
        let mut first = run(0, Some("owner"));
        store.save(&first, None, None, "").unwrap();
        let second = run(1, Some("owner"));
        store.save(&second, None, None, "").unwrap();
        predict(&store, &first, 0, 0, Expectation::Change).unwrap();
        let locked = state(&store);
        store.busy.insert(first.id.clone());
        assert_eq!(
            predict(&store, &first, 8, 0, Expectation::Still)
                .unwrap_err()
                .0,
            409
        );
        assert_eq!(
            predict(&store, &second, 0, 0, Expectation::Change)
                .unwrap_err()
                .0,
            409
        );
        assert_eq!(apply(&store, "owner", Request::Cancel).unwrap_err().0, 409);
        assert_eq!(state(&store), locked);
        store.busy.remove(&first.id);
        // A wrong/failed native operation calls no save and leaves the prediction intact.
        assert!(super::super::super::validate(
            &first,
            &super::super::super::Request {
                observation_seq: 0,
                action: Action {
                    name: "ACTION7".into(),
                    x: None,
                    y: None
                }
            }
        )
        .is_err());
        assert_eq!(state(&store), locked);
        advance(&mut store, &mut first, Some((0, 0, 9)), "ACTION1");
        for observation_seq in [0, 2, u64::MAX] {
            assert_eq!(
                apply(
                    &store,
                    "owner",
                    Request::Predict {
                        run_id: first.id.clone(),
                        observation_seq,
                        x: 0,
                        y: 0,
                        expectation: Expectation::Still
                    }
                )
                .unwrap_err()
                .0,
                409
            );
        }
        for (x, y) in [(1, 0), (0, 7), (64, 0), (56, 57)] {
            assert_eq!(
                predict(&store, &first, x, y, Expectation::Change)
                    .unwrap_err()
                    .0,
                422
            );
        }
        let foreign = run(0, Some("other"));
        store.save(&foreign, None, None, "").unwrap();
        let free = run(0, None);
        store.save(&free, None, None, "").unwrap();
        for r in [&foreign, &free] {
            assert_eq!(
                apply(
                    &store,
                    "owner",
                    Request::Predict {
                        run_id: r.id.clone(),
                        observation_seq: r.seq,
                        x: 0,
                        y: 0,
                        expectation: Expectation::Change
                    }
                )
                .unwrap_err()
                .0,
                403
            );
        }
        first.observation.state = "GAME_OVER".into();
        first.seq += 1;
        store.save(&first, None, None, "").unwrap();
        assert_eq!(
            predict(&store, &first, 0, 0, Expectation::Change)
                .unwrap_err()
                .0,
            422
        );
        for extra in [
            "changed_pixels",
            "matched",
            "catches",
            "companion",
            "before",
            "after",
        ] {
            let mut raw = json!({"type":"predict","run_id":first.id,"observation_seq":first.seq,"x":0,"y":0,"expectation":"change"});
            raw[extra] = json!(true);
            assert!(serde_json::from_value::<Request>(raw).is_err());
        }
    }

    #[test]
    fn echo_settlement_is_atomic_idempotent_and_survives_database_upgrade() {
        let mut store = store();
        let mut run = run(0, Some("owner"));
        store.save(&run, None, None, "").unwrap();
        // Older journeys gain an empty hunt without any prerequisite write.
        assert!(state(&store)["pending"].is_null());
        assert_eq!(state(&store)["catches"], json!([]));
        predict(&store, &run, 0, 0, Expectation::Change).unwrap();
        let locked = state(&store);
        let action = Action {
            name: "ACTION1".into(),
            x: None,
            y: None,
        };
        run.seq = 1;
        run.actions.push(action.clone());
        run.observation.frame[0][0][0] = 9;
        // A later failure in the native transaction must roll the hunt back too.
        store.conn.execute_batch("CREATE TRIGGER reject_native_write BEFORE UPDATE ON arc_runs BEGIN SELECT RAISE(ABORT,'fixture write failure'); END;").unwrap();
        assert!(store
            .save(&run, Some(&action), Some("once"), "fixture")
            .is_err());
        assert_eq!(state(&store), locked);
        assert_eq!(native_run(&store.conn, &run.id).unwrap().seq, 0);
        assert_eq!(
            store
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM arc_frames WHERE run_id=?1",
                    [&run.id],
                    |r| r.get::<_, usize>(0)
                )
                .unwrap(),
            1
        );
        store
            .conn
            .execute_batch("DROP TRIGGER reject_native_write;")
            .unwrap();
        store
            .save(&run, Some(&action), Some("once"), "fixture")
            .unwrap();
        let settled = state(&store);
        assert!(store.cached(&run.id, "once", "fixture").unwrap().is_some());
        assert!(store
            .save(&run, Some(&action), Some("once"), "fixture")
            .is_err());
        assert_eq!(state(&store), settled);
        assert_eq!(state(&store)["catches"].as_array().unwrap().len(), 1);
        let before_snapshot = run.public();
        for _ in 0..3 {
            assert_eq!(
                snapshot(&store, "owner", true, true).unwrap()["echo_hunt"],
                settled
            );
        }
        assert_eq!(
            native_run(&store.conn, &run.id).unwrap().public(),
            before_snapshot
        );

        let path = std::env::temp_dir().join(format!("geb-echo-hunt-{}.sqlite", Uuid::new_v4()));
        store
            .conn
            .execute("VACUUM INTO ?1", [path.to_str().unwrap()])
            .unwrap();
        let conn = Connection::open(&path).unwrap();
        schema(&conn).unwrap();
        assert_eq!(public(&conn, "owner").unwrap(), settled);
        assert_eq!(public(&conn, "another").unwrap()["catches"], json!([]));
        drop(conn);
        std::fs::remove_file(path).unwrap();
    }
}
