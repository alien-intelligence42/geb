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

#[derive(Clone, Copy, Default, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "snake_case")]
enum VoyageStatus {
    #[default]
    Idle,
    Sailing,
    Failed,
    Ready,
    Complete,
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "snake_case")]
enum VoyageRoute {
    Steady,
    Return,
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "snake_case")]
enum VoyageEnding {
    Harbor,
    Faraway,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Voyage {
    status: VoyageStatus,
    route: Option<VoyageRoute>,
    run_id: Option<String>,
    step: u8,
    x: u8,
    y: u8,
    color: u8,
    ending: Option<VoyageEnding>,
    attempts: u32,
    last_message: String,
}

// Only the server records the departure frame and the last accepted sequence.
// These are persisted for restart recovery but never included in a snapshot.
#[derive(Clone, Serialize, Deserialize)]
struct VoyageEvidence {
    observation_seq: u64,
    initial_crop: Vec<u8>,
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
    voyage: Voyage,
    voyage_evidence: Option<VoyageEvidence>,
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
            voyage: Voyage::default(),
            voyage_evidence: None,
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
    value.as_object_mut().unwrap().remove("voyage_evidence");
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
    Cancel {},
    Name {
        name: String,
    },
    VoyageStart {
        route: VoyageRoute,
        run_id: String,
        observation_seq: u64,
        x: u8,
        y: u8,
    },
    VoyageCancel {
        attempts: u32,
    },
    VoyageEnd {
        ending: VoyageEnding,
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

fn active_run(
    store: &Store,
    id: &str,
    run_id: &str,
    observation_seq: u64,
    x: u8,
    y: u8,
) -> Result<Run, ApiError> {
    if x > 56 || y > 56 || x % 8 != 0 || y % 8 != 0 {
        return Err(ApiError(422, "请选择画面中的一格 8×8 追光窗口".into()));
    }
    let run = native_run(&store.conn, run_id)?;
    if run.journey_id.as_deref() != Some(id) {
        return Err(ApiError(403, "只能使用这次远征的原生环境".into()));
    }
    if store.busy.contains(run_id) {
        return Err(ApiError(409, "动作正在执行，请等这一步揭晓".into()));
    }
    if run.seq != observation_seq {
        return Err(ApiError(409, "画面已经变化，请在当前画面重新选择".into()));
    }
    if native_finished(&run) {
        return Err(ApiError(422, "这轮探索暂时结束了，继续探索后再出发".into()));
    }
    if !run.observation.valid() {
        return Err(ApiError(500, "原生画面记录不完整，暂时不能出发".into()));
    }
    Ok(run)
}

fn native_finished(run: &Run) -> bool {
    run.status != "RUNNING"
        || run.actions.len() >= run.max_actions
        || ["WIN", "GAME_OVER"].contains(&run.observation.state.as_str())
}

fn crop(frame: &[Vec<u8>], x: u8, y: u8) -> Vec<u8> {
    frame[y as usize..y as usize + 8]
        .iter()
        .flat_map(|row| row[x as usize..x as usize + 8].iter().copied())
        .collect()
}

fn at_voyage_shore(store: &Store, id: &str) -> Result<(), ApiError> {
    // Read only the persisted map position; no native success or bridge changes.
    #[derive(Deserialize)]
    struct Position {
        x: i32,
        y: i32,
        active: Option<usize>,
    }
    let raw: Option<String> = store
        .conn
        .query_row("SELECT state FROM corridors WHERE id=?1", [id], |row| {
            row.get(0)
        })
        .optional()
        .map_err(|_| internal())?;
    let position = raw
        .map(|raw| serde_json::from_str::<Position>(&raw))
        .transpose()
        .map_err(|_| internal())?;
    if !position.is_some_and(|p| {
        p.active.is_none() && (i64::from(p.x) - 4).abs() + (i64::from(p.y) - 9).abs() <= 1
    }) {
        return Err(ApiError(
            422,
            "回到第一座岛的岸边，再决定这封信的去向".into(),
        ));
    }
    Ok(())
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
            if hunt.voyage.status == VoyageStatus::Sailing {
                return Err(ApiError(
                    409,
                    "来信的两步试验正在进行，请完成或暂停后再追光".into(),
                ));
            }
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
        Request::Cancel {} => {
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
        Request::VoyageStart {
            route,
            run_id,
            observation_seq,
            x,
            y,
        } => {
            let run = active_run(store, id, &run_id, observation_seq, x, y)?;
            if run.game.id != NODES[0].0 {
                return Err(ApiError(422, "这封来信要从第一座岛的回声门出发".into()));
            }
            if hunt.voyage.status == VoyageStatus::Complete {
                return Err(ApiError(422, "这封来信已经送达，岸边会记住你的选择".into()));
            }
            if hunt.voyage.status == VoyageStatus::Ready {
                return Err(ApiError(
                    422,
                    "来信已经准备好了，回到岸边决定它的去向吧".into(),
                ));
            }
            if hunt.pending.is_some() || hunt.voyage.status == VoyageStatus::Sailing {
                return Err(ApiError(
                    409,
                    "先完成或暂停正在进行的预测，再选择航线".into(),
                ));
            }
            let first = run.observation.frame.last().unwrap();
            let p = Prediction {
                run_id: run_id.clone(),
                observation_seq,
                x,
                y,
                expectation: Expectation::Change,
            };
            hunt.voyage = Voyage {
                status: VoyageStatus::Sailing,
                route: Some(route),
                run_id: Some(run_id),
                x,
                y,
                color: observed_color(first, first, &p),
                attempts: hunt.voyage.attempts.saturating_add(1),
                last_message: match route {
                    VoyageRoute::Steady => "先让这一格保持原样，再用下一步让它改变。",
                    VoyageRoute::Return => "先让这一格改变，再用下一步回到出发时的模样。",
                }
                .into(),
                ..Voyage::default()
            };
            hunt.voyage_evidence = Some(VoyageEvidence {
                observation_seq,
                initial_crop: crop(first, x, y),
            });
        }
        Request::VoyageCancel { attempts } => {
            if attempts != hunt.voyage.attempts {
                return Err(ApiError(
                    409,
                    "航次已经变化，请查看当前灯号后再决定是否取消".into(),
                ));
            }
            if hunt
                .voyage
                .run_id
                .as_ref()
                .is_some_and(|r| store.busy.contains(r))
            {
                return Err(ApiError(409, "动作正在执行，请等这一步揭晓后再取消".into()));
            }
            if hunt.voyage.status == VoyageStatus::Sailing {
                hunt.voyage = Voyage {
                    attempts: hunt.voyage.attempts,
                    last_message: "本次灯号已取消。纸船还在等，下次从第一拍重新开始。".into(),
                    ..Voyage::default()
                };
                hunt.voyage_evidence = None;
            }
        }
        Request::VoyageEnd { ending } => {
            if hunt.voyage.status == VoyageStatus::Complete {
                return if hunt.voyage.ending == Some(ending) {
                    Ok(())
                } else {
                    Err(ApiError(422, "这封来信已经送达，不能改变它的去向".into()))
                };
            }
            if hunt.voyage.status != VoyageStatus::Ready {
                return Err(ApiError(422, "先完成两步航线，再决定这封信的去向".into()));
            }
            at_voyage_shore(store, id)?;
            hunt.voyage.status = VoyageStatus::Complete;
            hunt.voyage.ending = Some(ending);
            hunt.voyage.last_message = match ending {
                VoyageEnding::Harbor => "你把信留在港湾。岸边亮起一盏灯，为后来的人照着归路。",
                VoyageEnding::Faraway => {
                    "你把信送往远方。一叶带着光的纸船离岸，湖那边也许会有人回信。"
                }
            }
            .into();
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
    settle_prediction(conn, run, action)?;
    let Some(id) = run.journey_id.as_deref() else {
        return Ok(());
    };
    let mut hunt = load(conn, id)?;
    if hunt.voyage.status != VoyageStatus::Sailing
        || hunt.voyage.run_id.as_deref() != Some(run.id.as_str())
    {
        return Ok(());
    }
    settle_voyage(conn, run, action, &mut hunt)?;
    save(conn, id, &hunt)
}

fn fail_voyage(hunt: &mut Hunt, message: &str) {
    hunt.voyage.status = VoyageStatus::Failed;
    hunt.voyage.last_message = message.into();
    hunt.voyage_evidence = None;
}

fn settle_voyage(
    conn: &Connection,
    run: &Run,
    action: Option<&Action>,
    hunt: &mut Hunt,
) -> Result<(), ApiError> {
    if action.is_none_or(|a| a.name == "RESET") {
        fail_voyage(hunt, "这次航行中断了。回声还在，可以重新出发。");
        return Ok(());
    }
    let Some(evidence) = hunt.voyage_evidence.as_ref() else {
        fail_voyage(hunt, "出发时的回声已经散去，请重新选择航线。");
        return Ok(());
    };
    let before = native_run(conn, &run.id)?;
    if evidence.observation_seq.checked_add(1) != Some(run.seq)
        || before.seq != evidence.observation_seq
        || before.journey_id != run.journey_id
        || native_finished(&before)
        || evidence.initial_crop.len() != 64
        || hunt.voyage.step > 1
    {
        fail_voyage(hunt, "两步回声没有连起来，请在当前画面重新出发。");
        return Ok(());
    }
    if !before.observation.valid() || !run.observation.valid() {
        return Err(ApiError(500, "原生画面记录不完整，来信尚未结算".into()));
    }
    let first = before.observation.frame.last().unwrap();
    let last = run.observation.frame.last().unwrap();
    let old_crop = crop(first, hunt.voyage.x, hunt.voyage.y);
    let new_crop = crop(last, hunt.voyage.x, hunt.voyage.y);
    let changed = old_crop != new_crop;
    let matched = match (hunt.voyage.route, hunt.voyage.step) {
        (Some(VoyageRoute::Steady), 0) => !changed,
        (Some(VoyageRoute::Steady), 1) | (Some(VoyageRoute::Return), 0) => changed,
        (Some(VoyageRoute::Return), 1) => new_crop == evidence.initial_crop,
        _ => false,
    };
    if !matched {
        let message = match (hunt.voyage.route, hunt.voyage.step) {
            (Some(VoyageRoute::Steady), 0) => {
                "这一格提前改变了。第一步需要保持原样，可以换个动作再试。"
            }
            (Some(VoyageRoute::Steady), _) => "第二步还没有带来变化。试试另一种动作，再次出发。",
            (Some(VoyageRoute::Return), 0) => {
                "第一步还没有带来变化。选一处会响应的地方，再次出发。"
            }
            _ => "第二步还没回到出发时的模样。记住这次变化，再试一条归路。",
        };
        fail_voyage(hunt, message);
        return Ok(());
    }
    let p = Prediction {
        run_id: run.id.clone(),
        observation_seq: before.seq,
        x: hunt.voyage.x,
        y: hunt.voyage.y,
        expectation: Expectation::Change,
    };
    hunt.voyage.color = observed_color(first, last, &p);
    hunt.voyage.step += 1;
    // A successful final action remains a success even if ARC ends on that action.
    if hunt.voyage.step == 2 {
        hunt.voyage.status = VoyageStatus::Ready;
        hunt.voyage.last_message =
            "两步回声连成了来信。回到第一座岛的岸边，选择把光留下，还是送往远方。".into();
        hunt.voyage_evidence = None;
    } else if native_finished(run) {
        fail_voyage(
            hunt,
            "这一轮探索结束了，来信还差一步。开启新一轮后，可以重新出发。",
        );
    } else {
        hunt.voyage.last_message = match hunt.voyage.route {
            Some(VoyageRoute::Steady) => "第一步稳住了。现在让同一格发生变化，完成来信。",
            _ => "第一步改变了。现在让同一格回到出发时的模样，完成来信。",
        }
        .into();
        hunt.voyage_evidence.as_mut().unwrap().observation_seq = run.seq;
    }
    Ok(())
}

fn settle_prediction(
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

    fn sail(store: &Store, run: &Run, route: VoyageRoute) -> Result<(), ApiError> {
        apply(
            store,
            "owner",
            Request::VoyageStart {
                route,
                run_id: run.id.clone(),
                observation_seq: run.seq,
                x: 0,
                y: 0,
            },
        )
    }

    fn shore(store: &Store, x: i32, y: i32, active: Option<usize>) {
        let mut c = serde_json::to_value(corridor::Corridor::default()).unwrap();
        c["x"] = json!(x);
        c["y"] = json!(y);
        c["active"] = json!(active);
        store.conn.execute("INSERT INTO corridors(id,state) VALUES('owner',?1) ON CONFLICT(id) DO UPDATE SET state=excluded.state", [c.to_string()]).unwrap();
    }

    #[test]
    fn voyage_two_step_routes_use_native_frames_without_granting_catches_or_signals() {
        for route in [VoyageRoute::Steady, VoyageRoute::Return] {
            let mut store = store();
            let mut run = run(0, Some("owner"));
            store.save(&run, None, None, "").unwrap();
            let original = run.public();
            sail(&store, &run, route).unwrap();
            assert_eq!(native_run(&store.conn, &run.id).unwrap().public(), original);
            assert_eq!(state(&store)["voyage"]["status"], "sailing");
            assert_eq!(state(&store)["voyage"]["step"], 0);
            assert!(state(&store).get("voyage_evidence").is_none());
            assert!(!state(&store).to_string().contains("initial_crop"));
            assert!(state(&store)["pending"].is_null());

            let first = if route == VoyageRoute::Return {
                Some((0, 0, 9))
            } else {
                None
            };
            advance(&mut store, &mut run, first, "ACTION1");
            assert_eq!(state(&store)["voyage"]["step"], 1);
            assert_eq!(state(&store)["voyage"]["status"], "sailing");
            // Persisted evidence, not client input, survives a process restart.
            let path = std::env::temp_dir().join(format!("geb-voyage-{}.sqlite", Uuid::new_v4()));
            store
                .conn
                .execute("VACUUM INTO ?1", [path.to_str().unwrap()])
                .unwrap();
            let reopened = Connection::open(&path).unwrap();
            schema(&reopened).unwrap();
            store.conn = reopened;
            // Transient native animation frames must not replace the final frame.
            let mut transient = run.observation.frame.last().unwrap().clone();
            transient[0][0] = 14;
            run.observation.frame.insert(0, transient);
            let color = if route == VoyageRoute::Return { 0 } else { 9 };
            advance(&mut store, &mut run, Some((0, 0, color)), "ACTION1");
            let ready = state(&store);
            assert_eq!(ready["voyage"]["status"], "ready");
            assert_eq!(ready["voyage"]["step"], 2);
            assert_eq!(ready["voyage"]["attempts"], 1);
            assert_eq!(ready["catches"], json!([]));
            assert_eq!(ready["streak"], 0);
            assert_eq!(snapshot(&store, "owner", true, true).unwrap()["signals"], 0);
            assert_eq!(run.actions.len(), 2);
            assert!(!run.signal_recovered);
            assert!(load(&store.conn, "owner")
                .unwrap()
                .voyage_evidence
                .is_none());
            // A completed experiment remains ready when the native session ends.
            run.status = "STOPPED".into();
            run.seq += 1;
            store.save(&run, None, None, "").unwrap();
            assert_eq!(state(&store), ready);
            drop(store);
            std::fs::remove_file(path).unwrap();
        }
    }

    #[test]
    fn voyage_failures_keep_keepsakes_and_allow_a_fresh_departure() {
        let mut store = store();
        let mut run = run(0, Some("owner"));
        store.save(&run, None, None, "").unwrap();
        predict(&store, &run, 16, 16, Expectation::Still).unwrap();
        advance(&mut store, &mut run, None, "ACTION1");
        let keepsakes = state(&store);
        let scenarios = [
            (VoyageRoute::Steady, Some((0, 0, 9)), None),
            (VoyageRoute::Return, None, None),
            (VoyageRoute::Steady, None, Some(None)),
            (
                VoyageRoute::Return,
                Some((0, 0, 12)),
                Some(Some((0, 0, 14))),
            ),
        ];
        for (attempt, (route, first, second)) in scenarios.into_iter().enumerate() {
            sail(&store, &run, route).unwrap();
            advance(&mut store, &mut run, first, "ACTION1");
            if let Some(patch) = second {
                assert_eq!(state(&store)["voyage"]["status"], "sailing");
                advance(&mut store, &mut run, patch, "ACTION1");
            }
            let failed = state(&store);
            assert_eq!(failed["voyage"]["status"], "failed");
            assert_eq!(failed["voyage"]["attempts"], attempt + 1);
            assert!(failed["voyage"]["ending"].is_null());
            assert_eq!(failed["catches"], keepsakes["catches"]);
            assert_eq!(failed["streak"], keepsakes["streak"]);
            assert_eq!(failed["last_result"], keepsakes["last_result"]);
        }
    }

    #[test]
    fn voyage_reset_finish_cancel_and_sequence_gaps_cannot_complete_an_experiment() {
        for first_step in [false, true] {
            for stop in ["RESET", "finish", "gap"] {
                let mut store = store();
                let mut run = run(0, Some("owner"));
                store.save(&run, None, None, "").unwrap();
                sail(&store, &run, VoyageRoute::Steady).unwrap();
                if first_step {
                    advance(&mut store, &mut run, None, "ACTION1");
                }
                if stop == "finish" {
                    run.status = "STOPPED".into();
                    run.seq += 1;
                    store.save(&run, None, None, "").unwrap();
                } else {
                    if stop == "gap" {
                        run.seq += 1;
                    }
                    advance(
                        &mut store,
                        &mut run,
                        Some((0, 0, 9)),
                        if stop == "RESET" { "RESET" } else { "ACTION1" },
                    );
                }
                assert_eq!(state(&store)["voyage"]["status"], "failed");
                assert_eq!(state(&store)["catches"], json!([]));
                assert!(load(&store.conn, "owner")
                    .unwrap()
                    .voyage_evidence
                    .is_none());
            }
        }
        let mut store = store();
        let mut run = run(0, Some("owner"));
        store.save(&run, None, None, "").unwrap();
        sail(&store, &run, VoyageRoute::Return).unwrap();
        advance(&mut store, &mut run, Some((0, 0, 9)), "ACTION1");
        store.busy.insert(run.id.clone());
        let locked = state(&store);
        assert_eq!(
            apply(&store, "owner", Request::VoyageCancel { attempts: 1 })
                .unwrap_err()
                .0,
            409
        );
        assert_eq!(state(&store), locked);
        store.busy.remove(&run.id);
        apply(&store, "owner", Request::VoyageCancel { attempts: 1 }).unwrap();
        assert_eq!(state(&store)["voyage"]["status"], "idle");
        assert_eq!(state(&store)["voyage"]["attempts"], 1);
        advance(&mut store, &mut run, Some((0, 0, 0)), "ACTION1");
        assert_eq!(state(&store)["voyage"]["status"], "idle");
        sail(&store, &run, VoyageRoute::Return).unwrap();
        assert_eq!(state(&store)["voyage"]["attempts"], 2);
    }

    #[test]
    fn voyage_final_match_precedes_native_terminal_but_an_unfinished_route_fails() {
        for ending in ["WIN", "GAME_OVER", "BUDGET_EXHAUSTED"] {
            for first_step in [false, true] {
                let mut store = store();
                let mut run = run(0, Some("owner"));
                store.save(&run, None, None, "").unwrap();
                sail(&store, &run, VoyageRoute::Steady).unwrap();
                if first_step {
                    advance(&mut store, &mut run, None, "ACTION1");
                }
                if ending == "BUDGET_EXHAUSTED" {
                    run.status = ending.into();
                    run.max_actions = run.actions.len() + 1;
                } else {
                    run.observation.state = ending.into();
                }
                let patch = if first_step { Some((0, 0, 9)) } else { None };
                advance(&mut store, &mut run, patch, "ACTION1");
                assert_eq!(
                    state(&store)["voyage"]["status"],
                    if first_step { "ready" } else { "failed" }
                );
            }
        }
    }

    #[test]
    fn stale_voyage_cancel_cannot_erase_a_new_attempt_but_current_cancel_works_after_step_one() {
        let mut store = store();
        let mut run = run(0, Some("owner"));
        store.save(&run, None, None, "").unwrap();
        predict(&store, &run, 8, 8, Expectation::Still).unwrap();
        advance(&mut store, &mut run, None, "ACTION1");
        let keepsakes = state(&store)["catches"].clone();

        // Both tabs saw attempt one. The first tab pauses it and starts again.
        sail(&store, &run, VoyageRoute::Return).unwrap();
        apply(&store, "owner", Request::VoyageCancel { attempts: 1 }).unwrap();
        sail(&store, &run, VoyageRoute::Steady).unwrap();
        advance(&mut store, &mut run, None, "ACTION1");
        let second = state(&store);
        assert_eq!(second["voyage"]["attempts"], 2);
        assert_eq!(second["voyage"]["step"], 1);
        let native = native_run(&store.conn, &run.id).unwrap().public();

        // The other tab's old pause must not erase the new first beat or its evidence.
        assert_eq!(
            apply(&store, "owner", Request::VoyageCancel { attempts: 1 })
                .unwrap_err()
                .0,
            409
        );
        assert_eq!(state(&store), second);
        assert!(load(&store.conn, "owner")
            .unwrap()
            .voyage_evidence
            .is_some());
        apply(&store, "owner", Request::VoyageCancel { attempts: 2 }).unwrap();
        let paused = state(&store);
        assert_eq!(paused["voyage"]["status"], "idle");
        assert_eq!(paused["voyage"]["attempts"], 2);
        assert_eq!(paused["catches"], keepsakes);
        assert!(load(&store.conn, "owner")
            .unwrap()
            .voyage_evidence
            .is_none());
        assert_eq!(native_run(&store.conn, &run.id).unwrap().public(), native);

        // Retrying the same pause is harmless until another attempt starts.
        apply(&store, "owner", Request::VoyageCancel { attempts: 2 }).unwrap();
        assert_eq!(state(&store), paused);
        sail(&store, &run, VoyageRoute::Return).unwrap();
        let third = state(&store);
        assert_eq!(
            apply(&store, "owner", Request::VoyageCancel { attempts: 2 })
                .unwrap_err()
                .0,
            409
        );
        assert_eq!(state(&store), third);
        assert!(serde_json::from_value::<Request>(json!({"type":"voyage_cancel"})).is_err());
    }

    #[test]
    fn voyage_start_rejects_forged_stale_foreign_and_competing_work() {
        let mut store = store();
        let native = run(0, Some("owner"));
        store.save(&native, None, None, "").unwrap();
        for observation_seq in [1, u64::MAX] {
            assert_eq!(
                apply(
                    &store,
                    "owner",
                    Request::VoyageStart {
                        route: VoyageRoute::Return,
                        run_id: native.id.clone(),
                        observation_seq,
                        x: 0,
                        y: 0,
                    }
                )
                .unwrap_err()
                .0,
                409
            );
        }
        for (x, y) in [(1, 0), (0, 7), (64, 0), (56, 57)] {
            assert_eq!(
                apply(
                    &store,
                    "owner",
                    Request::VoyageStart {
                        route: VoyageRoute::Return,
                        run_id: native.id.clone(),
                        observation_seq: 0,
                        x,
                        y,
                    }
                )
                .unwrap_err()
                .0,
                422
            );
        }
        for other in [
            run(0, None),
            run(0, Some("other")),
            run(1, Some("owner")),
            run(2, Some("owner")),
        ] {
            store.save(&other, None, None, "").unwrap();
            let expected = if other.journey_id.as_deref() == Some("owner") {
                422
            } else {
                403
            };
            assert_eq!(
                sail(&store, &other, VoyageRoute::Steady).unwrap_err().0,
                expected
            );
        }
        store.busy.insert(native.id.clone());
        assert_eq!(
            sail(&store, &native, VoyageRoute::Steady).unwrap_err().0,
            409
        );
        store.busy.clear();
        predict(&store, &native, 0, 0, Expectation::Change).unwrap();
        assert_eq!(
            sail(&store, &native, VoyageRoute::Steady).unwrap_err().0,
            409
        );
        apply(&store, "owner", Request::Cancel {}).unwrap();
        sail(&store, &native, VoyageRoute::Steady).unwrap();
        assert_eq!(
            sail(&store, &native, VoyageRoute::Return).unwrap_err().0,
            409
        );
        assert_eq!(
            predict(&store, &native, 0, 0, Expectation::Still)
                .unwrap_err()
                .0,
            409
        );
        for kind in ["voyage_start", "voyage_cancel", "voyage_end"] {
            let mut raw = match kind {
                "voyage_start" => {
                    json!({"type":kind,"route":"steady","run_id":native.id,"observation_seq":0,"x":0,"y":0})
                }
                "voyage_end" => json!({"type":kind,"ending":"harbor"}),
                _ => json!({"type":kind,"attempts":1}),
            };
            assert!(serde_json::from_value::<Request>(raw.clone()).is_ok());
            raw["initial_crop"] = json!([]);
            assert!(serde_json::from_value::<Request>(raw).is_err());
        }
        apply(&store, "owner", Request::VoyageCancel { attempts: 1 }).unwrap();
        let mut stopped = native.clone();
        stopped.status = "STOPPED".into();
        stopped.seq += 1;
        store.save(&stopped, None, None, "").unwrap();
        assert_eq!(
            sail(&store, &native, VoyageRoute::Steady).unwrap_err().0,
            409
        );
        assert_eq!(
            sail(&store, &stopped, VoyageRoute::Steady).unwrap_err().0,
            422
        );
    }

    #[test]
    fn voyage_endings_require_the_shore_and_remain_durable_and_idempotent() {
        for ending in [VoyageEnding::Harbor, VoyageEnding::Faraway] {
            let mut store = store();
            let mut run = run(0, Some("owner"));
            store.save(&run, None, None, "").unwrap();
            assert_eq!(
                apply(&store, "owner", Request::VoyageEnd { ending })
                    .unwrap_err()
                    .0,
                422
            );
            sail(&store, &run, VoyageRoute::Steady).unwrap();
            advance(&mut store, &mut run, None, "ACTION1");
            advance(&mut store, &mut run, Some((0, 0, 9)), "ACTION1");
            let ready = state(&store);
            assert_eq!(sail(&store, &run, VoyageRoute::Return).unwrap_err().0, 422);
            assert_eq!(state(&store), ready);
            assert_eq!(
                apply(&store, "owner", Request::VoyageEnd { ending })
                    .unwrap_err()
                    .0,
                422
            );
            for (x, y, active) in [(2, 9, None), (5, 8, None), (4, 9, Some(0))] {
                shore(&store, x, y, active);
                assert_eq!(
                    apply(&store, "owner", Request::VoyageEnd { ending })
                        .unwrap_err()
                        .0,
                    422
                );
                assert_eq!(state(&store)["voyage"]["status"], "ready");
            }
            shore(&store, 4, 8, None);
            apply(&store, "owner", Request::VoyageEnd { ending }).unwrap();
            let finished = state(&store);
            assert_eq!(finished["voyage"]["status"], "complete");
            assert_eq!(
                finished["voyage"]["ending"],
                serde_json::to_value(ending).unwrap()
            );
            assert_eq!(finished["voyage"]["color"], 9);
            assert_eq!(finished["catches"], json!([]));
            // A retried delivery acknowledges the same ending, even after walking away.
            shore(&store, 2, 9, None);
            apply(&store, "owner", Request::VoyageEnd { ending }).unwrap();
            let other = if ending == VoyageEnding::Harbor {
                VoyageEnding::Faraway
            } else {
                VoyageEnding::Harbor
            };
            assert_eq!(
                apply(&store, "owner", Request::VoyageEnd { ending: other })
                    .unwrap_err()
                    .0,
                422
            );
            assert_eq!(sail(&store, &run, VoyageRoute::Return).unwrap_err().0, 422);
            apply(&store, "owner", Request::VoyageCancel { attempts: 1 }).unwrap();
            assert_eq!(state(&store), finished);
            assert_eq!(snapshot(&store, "owner", true, true).unwrap()["signals"], 0);
        }
    }

    #[test]
    fn old_hunt_saves_default_to_idle_and_voyage_settlement_rolls_back_atomically() {
        let mut store = store();
        let mut run = run(0, Some("owner"));
        store.save(&run, None, None, "").unwrap();
        let old = json!({"pending":null,"last_result":null,"catches":[],"streak":4,"best_streak":7,"name":"阿圆"});
        store
            .conn
            .execute(
                "INSERT INTO journey_echo_hunts(id,state) VALUES('owner',?1)",
                [old.to_string()],
            )
            .unwrap();
        assert_eq!(state(&store)["voyage"]["status"], "idle");
        assert_eq!(state(&store)["name"], "阿圆");
        sail(&store, &run, VoyageRoute::Steady).unwrap();
        let locked = state(&store);
        let action = Action {
            name: "ACTION1".into(),
            x: None,
            y: None,
        };
        run.seq += 1;
        run.actions.push(action.clone());
        store.conn.execute_batch("CREATE TRIGGER reject_native_write BEFORE UPDATE ON arc_runs BEGIN SELECT RAISE(ABORT,'fixture write failure'); END;").unwrap();
        assert!(store
            .save(&run, Some(&action), Some("voyage-once"), "fixture")
            .is_err());
        assert_eq!(state(&store), locked);
        store
            .conn
            .execute_batch("DROP TRIGGER reject_native_write;")
            .unwrap();
        store
            .save(&run, Some(&action), Some("voyage-once"), "fixture")
            .unwrap();
        let progressed = state(&store);
        assert_eq!(progressed["voyage"]["step"], 1);
        assert!(store
            .cached(&run.id, "voyage-once", "fixture")
            .unwrap()
            .is_some());
        assert!(store
            .save(&run, Some(&action), Some("voyage-once"), "fixture")
            .is_err());
        assert_eq!(state(&store), progressed);
        assert_eq!(progressed["streak"], 4);
        assert_eq!(progressed["best_streak"], 7);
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
        assert_eq!(
            apply(&store, "owner", Request::Cancel {}).unwrap_err().0,
            409
        );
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
