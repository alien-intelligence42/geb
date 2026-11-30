//! Authenticated local ARC-AGI-3 runs. Official environment state stays in Python;
//! the durable action log reconstructs it after worker/server restarts.
use super::{internal, now, ApiError, ApiResult, App};
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap},
    routing::{get, post},
    Json, Router,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    path::{Path as FsPath, PathBuf},
    process::Stdio,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::Mutex as AsyncMutex,
};
use uuid::Uuid;
mod journey;

#[derive(Clone, Serialize, Deserialize)]
struct Environment {
    id: String,
    title: String,
    source_url: String,
    environment_sha256: String,
    preview: Vec<Vec<u8>>,
    available_actions: Vec<u8>,
}
#[derive(Clone, Default, Deserialize)]
struct Manifest {
    sdk_version: String,
    engine_version: String,
    games: Vec<Environment>,
}
#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Action {
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    x: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    y: Option<u8>,
}
#[derive(Clone, Serialize, Deserialize)]
struct Observation {
    frame: Vec<Vec<Vec<u8>>>,
    state: String,
    levels_completed: u32,
    win_levels: u32,
    available_actions: Vec<u8>,
    full_reset: bool,
}
impl Observation {
    fn valid(&self) -> bool {
        !self.frame.is_empty()
            && self.frame.len() <= 256
            && self.frame.iter().all(|f| {
                f.len() == 64 && f.iter().all(|r| r.len() == 64 && r.iter().all(|c| *c < 16))
            })
            && ["NOT_PLAYED", "NOT_FINISHED", "WIN", "GAME_OVER"].contains(&self.state.as_str())
            && self.levels_completed <= self.win_levels
            && self.win_levels <= 254
            && self.available_actions.iter().all(|a| (1..=7).contains(a))
    }
}
#[derive(Clone, Serialize, Deserialize)]
struct Run {
    id: String,
    token: String,
    game: Environment,
    sdk_version: String,
    engine_version: String,
    seed: u32,
    max_actions: usize,
    actions: Vec<Action>,
    observation: Observation,
    seq: u64,
    status: String,
    started: u64,
    updated: u64,
    #[serde(default)]
    journey_id: Option<String>,
    #[serde(default)]
    signal_recovered: bool,
}
impl Run {
    fn accept_observation(&mut self, observation: Observation) {
        self.signal_recovered |= journey::recovered(&observation);
        self.observation = observation;
    }
    fn public(&self) -> Value {
        json!({"run_id":self.id,"game_id":self.game.id,"title":self.game.title,"seq":self.seq,
            "status":self.status,"observation":self.observation,"actions":self.actions.len(),
            "max_actions":self.max_actions,"seed":self.seed,"started":self.started,"updated":self.updated,
            "journey_id":self.journey_id,"signal_recovered":self.signal_recovered,
            "resets":self.actions.iter().filter(|a|a.name=="RESET").count(),
            "evaluation_label":"UNVERIFIED","mode":"LOCAL_PRACTICE","verified":false,
            "provenance":{"source_url":self.game.source_url,"environment_sha256":self.game.environment_sha256,
                "sdk_version":self.sdk_version,"engine_version":self.engine_version,"runner":"geb-arc3-offline-v1"}})
    }
}
struct Store {
    conn: Connection,
    busy: HashSet<String>,
}
struct BusyRun {
    store: Arc<Mutex<Store>>,
    id: String,
}
impl Drop for BusyRun {
    fn drop(&mut self) {
        if let Ok(mut store) = self.store.lock() {
            store.busy.remove(&self.id);
        }
    }
}
impl Store {
    fn load(&self, id: &str, headers: &HeaderMap) -> Result<Run, ApiError> {
        let raw: Option<String> = self
            .conn
            .query_row("SELECT state FROM arc_runs WHERE id=?1", [id], |r| r.get(0))
            .optional()
            .map_err(|_| internal())?;
        let run: Run =
            serde_json::from_str(&raw.ok_or_else(|| ApiError(404, "ARC 运行不存在".into()))?)
                .map_err(|_| internal())?;
        if headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            != Some(&format!("Bearer {}", run.token))
        {
            return Err(ApiError(403, "缺少有效 ARC 会话凭据".into()));
        }
        Ok(run)
    }
    fn cached(&self, id: &str, key: &str, fingerprint: &str) -> Result<Option<Value>, ApiError> {
        let entry: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT request,payload FROM arc_frames WHERE run_id=?1 AND request_key=?2",
                params![id, key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| internal())?;
        match entry {
            Some((original, payload)) if original == fingerprint => Ok(Some(
                serde_json::from_str::<Value>(&payload).map_err(|_| internal())?["run"].clone(),
            )),
            Some(_) => Err(ApiError(409, "幂等键已用于其他动作".into())),
            None => Ok(None),
        }
    }
    fn save(
        &mut self,
        run: &Run,
        action: Option<&Action>,
        key: Option<&str>,
        request: &str,
    ) -> Result<(), ApiError> {
        let tx = self.conn.transaction().map_err(|_| internal())?;
        let prev: String = tx
            .query_row(
                "SELECT hash FROM arc_frames WHERE run_id=?1 ORDER BY seq DESC LIMIT 1",
                [&run.id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| internal())?
            .unwrap_or_default();
        let payload =
            json!({"run":run.public(),"action":action,"timestamp_ms":run.updated}).to_string();
        let hash = format!("{:x}", Sha256::digest(format!("{prev}{payload}")));
        tx.execute("INSERT INTO arc_frames(run_id,seq,payload,hash,request_key,request) VALUES(?1,?2,?3,?4,?5,?6)",params![run.id,run.seq,payload,hash,key,request]).map_err(|_|internal())?;
        // Settle a prediction against this committed transition, inside the
        // same transaction as its native frame. Replays never enter this path.
        journey::settle_echo_hunt(&tx, run, action)?;
        tx.execute("INSERT INTO arc_runs(id,state) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET state=excluded.state",params![run.id,serde_json::to_string(run).map_err(|_|internal())?]).map_err(|_|internal())?;
        tx.commit().map_err(|_| internal())
    }
}
struct Process {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}
#[derive(Clone)]
pub struct Arcade {
    manifest: Arc<Manifest>,
    root: PathBuf,
    runtime: PathBuf,
    store: Arc<Mutex<Store>>,
    process: Arc<AsyncMutex<Option<Process>>>,
}
impl Arcade {
    pub fn environment_count(&self) -> usize {
        self.manifest.games.len()
    }

    pub fn new(root: &FsPath, data: &FsPath) -> Self {
        let runtime = std::env::var_os("GEB_ARC3_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| root.join("data/arc3"));
        let manifest = std::fs::read(runtime.join("manifest.json"))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        let conn = Connection::open(data.join("arc3.sqlite")).expect("ARC database");
        conn.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS arc_runs(id TEXT PRIMARY KEY,state TEXT NOT NULL); CREATE TABLE IF NOT EXISTS arc_frames(run_id TEXT NOT NULL,seq INTEGER NOT NULL,payload TEXT NOT NULL,hash TEXT NOT NULL,request_key TEXT,request TEXT NOT NULL,PRIMARY KEY(run_id,seq),UNIQUE(run_id,request_key));").expect("ARC schema");
        conn.execute_batch("CREATE TABLE IF NOT EXISTS journeys(id TEXT PRIMARY KEY,rune_run_id TEXT,restored INTEGER NOT NULL DEFAULT 0);").expect("journey schema");
        conn.execute_batch("CREATE TABLE IF NOT EXISTS corridors(id TEXT PRIMARY KEY,token TEXT,state TEXT NOT NULL);").expect("corridor schema");
        journey::field_notes_schema(&conn).expect("field notes schema");
        journey::echo_hunt_schema(&conn).expect("echo hunt schema");
        Self {
            manifest: Arc::new(manifest),
            root: root.into(),
            runtime,
            store: Arc::new(Mutex::new(Store {
                conn,
                busy: HashSet::new(),
            })),
            process: Arc::new(AsyncMutex::new(None)),
        }
    }
    pub(super) fn ready(&self) -> bool {
        !self.manifest.games.is_empty() && self.runtime.join("venv/bin/python").is_file()
    }
    async fn transition(
        &self,
        id: &str,
        game: &Environment,
        seed: u32,
        actions: &[Action],
        previous: Option<&Observation>,
    ) -> Result<Observation, ApiError> {
        let mut guard = tokio::time::timeout(Duration::from_secs(5), self.process.lock())
            .await
            .map_err(|_| ApiError(503, "ARC 环境繁忙，请稍后重试".into()))?;
        if guard.is_none() {
            let cwd = self.runtime.join("worker-cwd");
            std::fs::create_dir_all(&cwd).map_err(|_| internal())?;
            let mut child = Command::new(self.runtime.join("venv/bin/python"))
                .arg("-u")
                .arg(self.root.join("scripts/arc3/worker.py"))
                .arg(&self.runtime)
                .current_dir(cwd)
                .env_clear()
                .env("MPLCONFIGDIR", self.runtime.join("mpl"))
                .env("PYTHONDONTWRITEBYTECODE", "1")
                .env("PYTHONHASHSEED", "0")
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()
                .map_err(|_| {
                    ApiError(
                        503,
                        "ARC Python 环境未就绪，请运行 npm run setup:arc3".into(),
                    )
                })?;
            let input = child.stdin.take().unwrap();
            let output = BufReader::new(child.stdout.take().unwrap());
            *guard = Some(Process {
                child,
                input,
                output,
            });
        }
        let request_id = Uuid::new_v4().to_string();
        let payload=json!({"request_id":request_id,"run_id":id,"game_id":game.id,"environment_sha256":game.environment_sha256,"seed":seed,"actions":actions,"expected_previous":previous}).to_string()+"\n";
        let process = guard.as_mut().unwrap();
        let result = tokio::time::timeout(Duration::from_secs(30), async {
            process
                .input
                .write_all(payload.as_bytes())
                .await
                .map_err(|_| ())?;
            process.input.flush().await.map_err(|_| ())?;
            // Read a bounded JSON line; never buffer unbounded worker output.
            let mut bytes = Vec::new();
            loop {
                let available = process.output.fill_buf().await.map_err(|_| ())?;
                if available.is_empty() {
                    return Err(());
                }
                let count = available
                    .iter()
                    .position(|b| *b == b'\n')
                    .map(|n| n + 1)
                    .unwrap_or(available.len());
                if bytes.len() + count > 8 * 1024 * 1024 {
                    return Err(());
                }
                bytes.extend_from_slice(&available[..count]);
                process.output.consume(count);
                if bytes.last() == Some(&b'\n') {
                    break;
                }
            }
            let value: Value = serde_json::from_slice(&bytes).map_err(|_| ())?;
            if value["request_id"] != request_id {
                return Err(());
            }
            let o: Observation =
                serde_json::from_value(value["observation"].clone()).map_err(|_| ())?;
            if !o.valid() {
                return Err(());
            }
            Ok(o)
        })
        .await;
        match result {
            Ok(Ok(o)) => Ok(o),
            _ => {
                if let Some(mut p) = guard.take() {
                    let _ = p.child.kill().await;
                    let _ = p.child.wait().await;
                }
                Err(ApiError(
                    502,
                    "ARC 环境执行失败或超时；本次操作未计入，请重试或检查固定版本环境".into(),
                ))
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Create {
    game_id: String,
    #[serde(default)]
    seed: u32,
    #[serde(default = "default_budget")]
    max_actions: usize,
    journey_id: Option<String>,
}
fn default_budget() -> usize {
    500
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Request {
    observation_seq: u64,
    action: Action,
}

async fn catalog(State(app): State<App>) -> Json<Value> {
    Json(
        json!({"ready":app.arcade.ready(),"games":app.arcade.manifest.games,"sdk_version":app.arcade.manifest.sdk_version,"engine_version":app.arcade.manifest.engine_version,"mode":"LOCAL_PRACTICE"}),
    )
}
async fn create(State(app): State<App>, headers: HeaderMap, Json(req): Json<Create>) -> ApiResult {
    let arc = &app.arcade;
    if let Some(id) = &req.journey_id {
        journey::authorize_launch(&app, id, &headers, &req.game_id)?;
    }
    if !arc.ready() {
        return Err(ApiError(
            503,
            "请先运行 npm run setup:arc3 安装真实环境，然后重启服务".into(),
        ));
    }
    if !(10..=1000).contains(&req.max_actions) {
        return Err(ApiError(422, "行动预算应为 10–1000".into()));
    }
    let game = arc
        .manifest
        .games
        .iter()
        .find(|g| g.id == req.game_id)
        .ok_or_else(|| ApiError(422, "未知的已安装 ARC 环境".into()))?
        .clone();
    let id = format!("arc_{}", Uuid::new_v4().simple());
    let observation = arc.transition(&id, &game, req.seed, &[], None).await?;
    let run = Run {
        id,
        token: Uuid::new_v4().to_string(),
        game,
        sdk_version: arc.manifest.sdk_version.clone(),
        engine_version: arc.manifest.engine_version.clone(),
        seed: req.seed,
        max_actions: req.max_actions,
        actions: vec![],
        observation,
        seq: 0,
        status: "RUNNING".into(),
        started: now(),
        updated: now(),
        journey_id: req.journey_id,
        signal_recovered: false,
    };
    arc.store
        .lock()
        .map_err(|_| internal())?
        .save(&run, None, None, "")?;
    Ok(Json(json!({"token":run.token,"run":run.public()})))
}
async fn observation(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult {
    Ok(Json(
        app.arcade
            .store
            .lock()
            .map_err(|_| internal())?
            .load(&id, &headers)?
            .public(),
    ))
}
fn validate(run: &Run, request: &Request) -> Result<(), ApiError> {
    if request.observation_seq != run.seq {
        return Err(ApiError(409, "观察已过期，请刷新".into()));
    }
    if run.status != "RUNNING" || run.actions.len() >= run.max_actions {
        return Err(ApiError(422, "本次运行已结束".into()));
    }
    let a = &request.action;
    let number = a
        .name
        .strip_prefix("ACTION")
        .and_then(|n| n.parse::<u8>().ok());
    if a.name != "RESET"
        && (!number.is_some_and(|n| {
            (1..=7).contains(&n)
                && a.name == format!("ACTION{n}")
                && run.observation.available_actions.contains(&n)
        }) || ["WIN", "GAME_OVER"].contains(&run.observation.state.as_str()))
    {
        return Err(ApiError(422, "当前环境不允许此动作".into()));
    }
    if a.name == "ACTION6" {
        if !a.x.is_some_and(|x| x < 64) || !a.y.is_some_and(|y| y < 64) {
            return Err(ApiError(422, "点击坐标应为 0–63".into()));
        }
    } else if a.x.is_some() || a.y.is_some() {
        return Err(ApiError(422, "该动作不接受点击坐标".into()));
    }
    Ok(())
}
async fn actions(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(req): Json<Request>,
) -> ApiResult {
    let key = headers
        .get("idempotency-key")
        .and_then(|v| v.to_str().ok())
        .filter(|v| !v.is_empty() && v.len() < 128)
        .ok_or_else(|| ApiError(422, "请提供 Idempotency-Key".into()))?
        .to_owned();
    let fingerprint = serde_json::to_string(&req).map_err(|_| internal())?;
    let arc = &app.arcade;
    let mut run = {
        let mut store = arc.store.lock().map_err(|_| internal())?;
        let run = store.load(&id, &headers)?;
        if let Some(cached) = store.cached(&id, &key, &fingerprint)? {
            return Ok(Json(cached));
        }
        validate(&run, &req)?;
        if store.busy.contains(&id) {
            return Err(ApiError(409, "动作正在执行，请等待".into()));
        }
        if run.sdk_version != arc.manifest.sdk_version
            || run.engine_version != arc.manifest.engine_version
        {
            return Err(ApiError(
                409,
                "运行时版本已改变，请恢复原版本或新建运行".into(),
            ));
        }
        store.busy.insert(id.clone());
        run
    };
    let _busy = BusyRun {
        store: arc.store.clone(),
        id: id.clone(),
    };
    run.actions.push(req.action.clone());
    let result = arc
        .transition(
            &id,
            &run.game,
            run.seed,
            &run.actions,
            Some(&run.observation),
        )
        .await;
    let mut store = arc.store.lock().map_err(|_| internal())?;
    let current = store.load(&id, &headers)?;
    if current.seq != req.observation_seq || current.status != "RUNNING" {
        return Err(ApiError(409, "运行状态已变化，本次动作未保存".into()));
    }
    // A native checkpoint is permanent story evidence, even after RESET.
    run.accept_observation(result?);
    run.seq += 1;
    run.updated = now();
    if run.observation.state == "WIN" {
        run.status = "FINISHED".into();
    } else if run.actions.len() >= run.max_actions {
        run.status = "BUDGET_EXHAUSTED".into();
    }
    store.save(&run, Some(&req.action), Some(&key), &fingerprint)?;
    Ok(Json(run.public()))
}
async fn finish(State(app): State<App>, Path(id): Path<String>, headers: HeaderMap) -> ApiResult {
    let mut store = app.arcade.store.lock().map_err(|_| internal())?;
    let mut run = store.load(&id, &headers)?;
    if run.status == "RUNNING" {
        run.status = "STOPPED".into();
        run.seq += 1;
        run.updated = now();
        store.save(&run, None, None, "")?;
    }
    Ok(Json(run.public()))
}
async fn replay(State(app): State<App>, Path(id): Path<String>, headers: HeaderMap) -> ApiResult {
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    let run = store.load(&id, &headers)?;
    let mut stmt = store
        .conn
        .prepare("SELECT payload,hash FROM arc_frames WHERE run_id=?1 ORDER BY seq")
        .map_err(|_| internal())?;
    let rows = stmt
        .query_map([&id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(|_| internal())?;
    let mut previous = String::new();
    let mut frames = vec![];
    for row in rows {
        let (payload, hash) = row.map_err(|_| internal())?;
        let expected = format!("{:x}", Sha256::digest(format!("{previous}{payload}")));
        if hash != expected {
            return Err(ApiError(500, "ARC 回放完整性校验失败".into()));
        }
        previous = hash;
        frames.push(serde_json::from_str::<Value>(&payload).map_err(|_| internal())?);
    }
    Ok(Json(
        json!({"run":run.public(),"frames":frames,"integrity":"sha256-chain-valid","head_hash":previous}),
    ))
}
pub fn routes() -> Router<App> {
    Router::new()
        .merge(journey::routes())
        .route("/api/v1/arc3/environments", get(catalog))
        .route("/api/v1/arc3/runs", post(create))
        .route("/api/v1/arc3/runs/{id}", get(observation))
        .route("/api/v1/arc3/runs/{id}/actions", post(actions))
        .route("/api/v1/arc3/runs/{id}/finish", post(finish))
        .route("/api/v1/arc3/runs/{id}/replay", get(replay))
}
