//! Player-selected observations from committed native history. These are a
//! notebook, never an alternative source of benchmark or journey progress.
use super::*;

pub(super) fn schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS journey_field_notes(
            id TEXT PRIMARY KEY, journey_id TEXT NOT NULL, run_id TEXT NOT NULL,
            seq INTEGER NOT NULL, summary TEXT NOT NULL,
            before_frame TEXT NOT NULL, after_frame TEXT NOT NULL,
            UNIQUE(journey_id,run_id,seq));
         CREATE INDEX IF NOT EXISTS field_notes_journey ON journey_field_notes(journey_id);",
    )
}

pub(super) fn list(store: &Store, journey: &str, frames: bool) -> Result<Vec<Value>, ApiError> {
    let mut stmt = store.conn.prepare(
        "SELECT summary,before_frame,after_frame FROM journey_field_notes WHERE journey_id=?1 ORDER BY rowid",
    ).map_err(|_| internal())?;
    let rows = stmt
        .query_map([journey], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(|_| internal())?;
    rows.map(|row| {
        let (summary, before, after) = row.map_err(|_| internal())?;
        let mut value: Value = serde_json::from_str(&summary).map_err(|_| internal())?;
        if frames {
            value["before"] = serde_json::from_str(&before).map_err(|_| internal())?;
            value["after"] = serde_json::from_str(&after).map_err(|_| internal())?;
        }
        Ok(value)
    })
    .collect()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    run_id: String,
    seq: u64,
    #[serde(default)]
    note: String,
}

// Verify the same hash chain used by replay, stopping at the selected frame.
// Client-supplied pixels, action descriptions and success claims are never used.
fn pair(store: &Store, request: &Request) -> Result<(Value, Value), ApiError> {
    let mut stmt = store
        .conn
        .prepare("SELECT seq,payload,hash FROM arc_frames WHERE run_id=?1 AND seq<=?2 ORDER BY seq")
        .map_err(|_| internal())?;
    let rows = stmt
        .query_map(params![request.run_id, request.seq], |row| {
            Ok((
                row.get::<_, u64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(|_| internal())?;
    let mut previous_hash = String::new();
    let mut before = None;
    let mut after = None;
    for (expected_seq, row) in rows.enumerate() {
        let (seq, payload, hash) = row.map_err(|_| internal())?;
        let expected_hash = format!("{:x}", Sha256::digest(format!("{previous_hash}{payload}")));
        if seq != expected_seq as u64 || hash != expected_hash {
            return Err(ApiError(500, "回声底片的原生记录完整性校验失败".into()));
        }
        previous_hash = hash;
        if seq + 1 == request.seq {
            before = Some(serde_json::from_str(&payload).map_err(|_| internal())?);
        } else if seq == request.seq {
            after = Some(serde_json::from_str(&payload).map_err(|_| internal())?);
        }
    }
    before
        .zip(after)
        .ok_or_else(|| ApiError(422, "只能收藏已经发生、具有前后画面的行动".into()))
}

fn collect(store: &Store, journey: &str, request: &Request) -> Result<Value, ApiError> {
    if request.seq == 0 || request.seq > i64::MAX as u64 || request.note.chars().count() > 160 {
        return Err(ApiError(422, "请选择已发生的行动，手记最多 160 字".into()));
    }
    let raw: Option<String> = store
        .conn
        .query_row(
            "SELECT state FROM arc_runs WHERE id=?1",
            [&request.run_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| internal())?;
    let run: Run =
        serde_json::from_str(&raw.ok_or_else(|| ApiError(404, "原生探索记录不存在".into()))?)
            .map_err(|_| internal())?;
    if run.journey_id.as_deref() != Some(journey) {
        return Err(ApiError(403, "只能收藏这次远征中亲历的原生行动".into()));
    }
    let notes = list(store, journey, true)?;
    if let Some(existing) = notes
        .iter()
        .find(|n| n["run_id"] == request.run_id && n["seq"] == request.seq)
    {
        return Ok(existing.clone());
    }
    if notes.len() >= 12 {
        return Err(ApiError(422, "手账已经收好 12 张回声底片".into()));
    }
    let (before, after) = pair(store, request)?;
    if before["run"]["journey_id"] != journey || after["run"]["journey_id"] != journey {
        return Err(ApiError(403, "底片不属于这次远征".into()));
    }
    let action: Action = serde_json::from_value(after["action"].clone())
        .map_err(|_| ApiError(422, "起始画面与结束记录不能收藏为行动".into()))?;
    if action.name == "RESET" {
        return Err(ApiError(
            422,
            "重置不作为观察底片，请选择一次探索行动".into(),
        ));
    }
    let before_observation: Observation =
        serde_json::from_value(before["run"]["observation"].clone()).map_err(|_| internal())?;
    let after_observation: Observation =
        serde_json::from_value(after["run"]["observation"].clone()).map_err(|_| internal())?;
    if !before_observation.valid() || !after_observation.valid() {
        return Err(ApiError(500, "原生画面记录不完整".into()));
    }
    let before_frame = before_observation.frame.last().unwrap();
    let after_frame = after_observation.frame.last().unwrap();
    let changed_pixels = before_frame
        .iter()
        .flatten()
        .zip(after_frame.iter().flatten())
        .filter(|(a, b)| a != b)
        .count();
    let mut counts = [0usize; 16];
    for &color in after_frame.iter().flatten() {
        counts[color as usize] += 1;
    }
    let mut palette: Vec<usize> = (0..16).filter(|&color| counts[color] > 0).collect();
    palette.sort_by_key(|&color| (std::cmp::Reverse(counts[color]), color));
    palette.truncate(8);
    let summary = json!({
        "id":format!("note_{}", Uuid::new_v4().simple()), "run_id":run.id,
        "seq":request.seq, "game_id":run.game.id, "action":action,
        "changed_pixels":changed_pixels,
        "levels_gained":after_observation.levels_completed.saturating_sub(before_observation.levels_completed),
        "palette":palette, "note":request.note.trim(),
    });
    store.conn.execute(
        "INSERT INTO journey_field_notes(id,journey_id,run_id,seq,summary,before_frame,after_frame) VALUES(?1,?2,?3,?4,?5,?6,?7)",
        params![summary["id"].as_str().unwrap(), journey, run.id, request.seq, summary.to_string(),
            serde_json::to_string(before_frame).map_err(|_| internal())?, serde_json::to_string(after_frame).map_err(|_| internal())?],
    ).map_err(|_| internal())?;
    let mut note = summary;
    note["before"] = json!(before_frame);
    note["after"] = json!(after_frame);
    Ok(note)
}

async fn read(State(app): State<App>, Path(id): Path<String>, headers: HeaderMap) -> ApiResult {
    authorize_guild(&app, &id, &headers)?;
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    Ok(Json(json!({"notes":list(&store, &id, true)?})))
}

async fn create(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(request): Json<Request>,
) -> ApiResult {
    let portal = authorize_guild(&app, &id, &headers)?;
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    collect(&store, &id, &request)?;
    Ok(Json(snapshot(&store, &id, portal, app.arcade.ready())?))
}

pub(super) fn routes() -> Router<App> {
    Router::new().route(
        "/api/v1/arc3/journeys/{id}/field-notes",
        get(read).post(create),
    )
}

#[cfg(test)]
mod tests {
    use super::super::tests::{run, store};
    use super::*;

    fn action(name: &str) -> Action {
        Action {
            name: name.into(),
            x: None,
            y: None,
        }
    }
    fn advance(store: &mut Store, run: &mut Run, name: &str) {
        let action = action(name);
        run.seq += 1;
        run.actions.push(action.clone());
        run.observation.frame[0][0][0] = 9;
        run.observation.frame[0][3][7] = 2;
        store.save(run, Some(&action), None, "").unwrap();
    }
    fn request(run: &Run, seq: u64) -> Request {
        Request {
            run_id: run.id.clone(),
            seq,
            note: "边缘出现了两处变化，还需要再观察。".into(),
        }
    }

    #[test]
    fn notes_use_native_pixels_survive_reload_and_never_award_progress() {
        let mut store = store();
        let mut run = run(0, Some("trial_notes"));
        store.save(&run, None, None, "").unwrap();
        advance(&mut store, &mut run, "ACTION1");
        let native_before = run.public();
        let note = collect(&store, "trial_notes", &request(&run, 1)).unwrap();
        assert_eq!(note["changed_pixels"], 2);
        assert_eq!(note["levels_gained"], 0);
        assert_eq!(note["action"], json!({"name":"ACTION1"}));
        assert_eq!(note["palette"], json!([0, 2, 9]));
        assert_eq!(note["before"][0][0], 0);
        assert_eq!(note["after"][0][0], 9);
        assert_eq!(note["after"][3][7], 2);
        let mut duplicate = request(&run, 1);
        duplicate.note = "重复请求不能改变最初记录".into();
        assert_eq!(collect(&store, "trial_notes", &duplicate).unwrap(), note);
        assert_eq!(list(&store, "trial_notes", true).unwrap().len(), 1);
        let summary = snapshot(&store, "trial_notes", true, true).unwrap();
        assert_eq!(summary["signals"], 0);
        assert!(summary["field_notes"][0]["before"].is_null());
        assert!(summary["field_notes"][0]["after"].is_null());
        assert!(!summary.to_string().contains("private"));
        let mut headers = HeaderMap::new();
        headers.insert(header::AUTHORIZATION, "Bearer private".parse().unwrap());
        assert_eq!(
            store.load(&run.id, &headers).unwrap().public(),
            native_before
        );

        // A later reset and an actual database reopen keep the captured pair intact.
        run.observation.frame[0] = vec![vec![0; 64]; 64];
        run.seq += 1;
        run.actions.push(action("RESET"));
        store.save(&run, Some(&action("RESET")), None, "").unwrap();
        let path = std::env::temp_dir().join(format!("geb-field-notes-{}.sqlite", Uuid::new_v4()));
        store
            .conn
            .execute("VACUUM INTO ?1", [path.to_str().unwrap()])
            .unwrap();
        let reopened = Store {
            conn: Connection::open(&path).unwrap(),
            busy: HashSet::new(),
        };
        schema(&reopened.conn).unwrap(); // Safe, additive upgrade of an existing database.
        assert_eq!(list(&reopened, "trial_notes", true).unwrap(), vec![note]);
        assert_eq!(
            snapshot(&reopened, "trial_notes", true, true).unwrap()["signals"],
            0
        );
        drop(reopened);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn foreign_future_reset_and_forged_observations_are_rejected() {
        let mut store = store();
        let mut run = run(0, Some("owner"));
        store.save(&run, None, None, "").unwrap();
        advance(&mut store, &mut run, "ACTION1");
        assert_eq!(
            collect(&store, "other", &request(&run, 1)).unwrap_err().0,
            403
        );
        for seq in [0, 2, u64::MAX] {
            assert_eq!(
                collect(&store, "owner", &request(&run, seq)).unwrap_err().0,
                422
            );
        }
        let mut long = request(&run, 1);
        long.note = "字".repeat(161);
        assert_eq!(collect(&store, "owner", &long).unwrap_err().0, 422);
        for extra in [
            "before",
            "after",
            "changed_pixels",
            "levels_gained",
            "action",
            "signal_recovered",
        ] {
            let mut value = json!({"run_id":run.id, "seq":1});
            value[extra] = json!(true);
            assert!(serde_json::from_value::<Request>(value).is_err());
        }
        advance(&mut store, &mut run, "RESET");
        assert_eq!(
            collect(&store, "owner", &request(&run, 2)).unwrap_err().0,
            422
        );
        run.seq += 1;
        store.save(&run, None, None, "").unwrap();
        assert_eq!(
            collect(&store, "owner", &request(&run, 3)).unwrap_err().0,
            422
        );
        store
            .conn
            .execute(
                "UPDATE arc_frames SET payload='{}' WHERE run_id=?1 AND seq=1",
                [&run.id],
            )
            .unwrap();
        assert_eq!(
            collect(&store, "owner", &request(&run, 1)).unwrap_err().0,
            500
        );
        assert!(list(&store, "owner", true).unwrap().is_empty());
    }

    #[test]
    fn twelve_note_limit_is_idempotent_and_levels_remain_observed_facts() {
        let mut store = store();
        let mut run = run(0, Some("owner"));
        store.save(&run, None, None, "").unwrap();
        for seq in 1..=13 {
            if seq == 2 {
                run.observation.levels_completed = 1;
            }
            // Repeated unchanged frames are valid observations, not extra wins.
            advance(&mut store, &mut run, "ACTION1");
            let result = collect(&store, "owner", &request(&run, seq));
            if seq <= 12 {
                let note = result.unwrap();
                assert_eq!(note["levels_gained"], if seq == 2 { 1 } else { 0 });
                assert_eq!(note["changed_pixels"], if seq == 1 { 2 } else { 0 });
            } else {
                assert_eq!(result.unwrap_err().0, 422);
            }
        }
        assert!(collect(&store, "owner", &request(&run, 1)).is_ok());
        assert_eq!(list(&store, "owner", false).unwrap().len(), 12);
        assert!(list(&store, "different", false).unwrap().is_empty());
        assert_eq!(snapshot(&store, "owner", true, true).unwrap()["signals"], 0);
    }
}
