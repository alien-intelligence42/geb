use axum::{
    extract::{ws::Message, Path, State, WebSocketUpgrade},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use geb_agent::ModelConnector;
use geb_core::{CoreError, Game};
use geb_eval::Usage;
use geb_protocol::*;
use geb_replay::Store;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tokio::sync::broadcast;
use tower_http::{
    limit::RequestBodyLimitLayer, services::ServeDir, set_header::SetResponseHeaderLayer,
};
use uuid::Uuid;
mod arc3;
mod tasks;
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64
}
#[derive(Debug)]
struct ApiError(u16, String);
impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            StatusCode::from_u16(self.0).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
            Json(json!({"error":{"code":self.0,"message":self.1}})),
        )
            .into_response()
    }
}
impl From<CoreError> for ApiError {
    fn from(e: CoreError) -> Self {
        Self(e.code, e.message)
    }
}
fn internal() -> ApiError {
    ApiError(500, "服务器存储失败".into())
}
type ApiResult = Result<Json<Value>, ApiError>;
#[derive(Clone, Serialize, Deserialize)]
struct CachedAction {
    fingerprint: String,
    result: Value,
}
#[derive(Clone, Serialize, Deserialize)]
struct Session {
    game: Game,
    #[serde(default)]
    benchmark_task: Option<geb_runner::Task>,
    #[serde(default)]
    evaluations: Vec<geb_runner::Evaluation>,
    token: String,
    started: u64,
    updated: u64,
    ended: Option<u64>,
    #[serde(default)]
    paused_ms: u64,
    usage: Usage,
    #[serde(default)]
    model_id: String,
    #[serde(default)]
    model_fingerprint: String,
    #[serde(default)]
    prompt_hash: String,
    #[serde(default)]
    original_actor: String,
    idempotency: HashMap<String, CachedAction>,
    #[serde(skip)]
    in_flight: bool,
}
impl Session {
    fn clock_paused(&self) -> bool {
        self.game.status == "PAUSED"
            && self.original_actor == "human"
            && self.game.config.mode == "adventure"
            && self.game.config.task_id.is_none()
            && self.benchmark_task.is_none()
    }

    fn uses_active_slot(&self) -> bool {
        matches!(self.game.status.as_str(), "RUNNING" | "PAUSED") && !self.clock_paused()
    }

    fn elapsed_ms(&self, at: u64) -> u64 {
        let end = if self.clock_paused() {
            self.updated
        } else {
            self.ended.unwrap_or(at)
        };
        end.saturating_sub(self.started)
            .saturating_sub(self.paused_ms)
    }

    fn expired(&self, at: u64) -> bool {
        matches!(self.game.status.as_str(), "RUNNING" | "PAUSED")
            && self.elapsed_ms(at) >= self.game.config.max_seconds * 1000
    }

    fn record_time(&mut self, previous: Option<&Session>, at: u64) {
        // The interval belongs to the previous state, including a cancellation
        // while paused. Keep start and replay timestamps on the wall clock.
        if let Some(paused) = previous.filter(|s| s.clock_paused()) {
            self.paused_ms = paused
                .paused_ms
                .saturating_add(at.saturating_sub(paused.updated));
        }
        self.updated = at;
        if !matches!(self.game.status.as_str(), "RUNNING" | "PAUSED") && self.ended.is_none() {
            self.ended = Some(at);
        }
    }
}
struct Data {
    sessions: HashMap<String, Session>,
    store: Store,
    streams: HashMap<String, broadcast::Sender<Value>>,
}
#[derive(Clone)]
struct App {
    data: Arc<Mutex<Data>>,
    model: Option<Arc<ModelConnector>>,
    catalog: Arc<geb_runner::Catalog>,
    source_report: Arc<Vec<Value>>,
    worker: geb_runner::WorkerClient,
    arcade: arc3::Arcade,
}
fn authorize<'a>(d: &'a Data, id: &str, h: &HeaderMap) -> Result<&'a Session, ApiError> {
    let s = d
        .sessions
        .get(id)
        .ok_or_else(|| ApiError(404, "会话不存在".into()))?;
    if h.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok())
        != Some(&format!("Bearer {}", s.token))
    {
        return Err(ApiError(403, "缺少有效会话凭据".into()));
    }
    Ok(s)
}
fn record(
    d: &mut Data,
    mut s: Session,
    action: Option<Action>,
    events: Vec<GameEvent>,
) -> Result<(), ApiError> {
    let previous = d.sessions.get(&s.game.id);
    // A frozen save can outlive its browser credentials. Check capacity on
    // both creation and resume, before writing a frame or changing the save.
    if s.uses_active_slot()
        && !previous.is_some_and(Session::uses_active_slot)
        && d.sessions.values().filter(|s| s.uses_active_slot()).count() >= 32
    {
        return Err(ApiError(
            429,
            "活跃会话已达到 32 个上限，请先结束已有运行".into(),
        ));
    }
    s.record_time(previous, now());
    let o = s.game.observe();
    let frame = ReplayFrame {
        seq: o.seq,
        timestamp_ms: s.updated,
        action,
        events,
        observation: o.clone(),
    };
    d.store
        .save(
            &s.game.id,
            &serde_json::to_value(&s).map_err(|_| internal())?,
            &frame,
        )
        .map_err(|e| {
            eprintln!("Store error: {e}");
            internal()
        })?;
    if let Some(tx) = d.streams.get(&s.game.id) {
        let _ = tx.send(json!({"type":"observation.updated","frame":frame}));
    }
    d.sessions.insert(s.game.id.clone(), s);
    Ok(())
}
async fn health(State(app): State<App>) -> Json<Value> {
    Json(
        json!({"status":"ok","version":env!("CARGO_PKG_VERSION"),"protocol_version":"1","model_configured":app.model.is_some(),"model_id":app.model.as_ref().map(|m|m.model()),"official_runners":"NOT_CONFIGURED","arc3_ready":app.arcade.ready(),"static_worker_ready":app.worker.ready(),"imported_tasks":app.catalog.tasks.len()}),
    )
}
async fn worlds() -> Json<Value> {
    let mut worlds = vec![
        json!({"id":"guild","name":"The Guild","subtitle":"公会大厅 · 重启传送门","color":"#a9e5bd"}),
    ];
    worlds.extend(
        geb_challenge::packs()
            .into_iter()
            .map(|p| json!({"id":p.id,"name":p.zone,"subtitle":p.subtitle,"color":p.color})),
    );
    Json(json!(worlds))
}
async fn benchmarks(State(app): State<App>) -> Json<Value> {
    Json(json!(geb_challenge::packs().into_iter().map(|p| {
        let tasks: Vec<_> = app.catalog.tasks.values().filter(|t| t.pack == p.id).collect();
        let count = tasks.len();
        let playable = tasks.iter().filter(|t| t.is_playable()).count();
        let source = app.source_report.iter().find(|source| source["pack"] == p.id);
        json!({"id":p.id,"name":p.name,"zone":p.zone,"subtitle":p.subtitle,"color":p.color,
            "pack_version":p.version,"upstream_url":p.upstream_url,
            "runner_status":if playable>0 && app.worker.ready(){"STATIC_READY"}else{p.runner_status.as_str()},
            "interactive_ready":p.id=="arc3"&&app.arcade.ready(),"imported_tasks":count,
            "interactive_tasks":if p.id=="arc3" {app.arcade.environment_count()} else {0},
            "playable_tasks":playable,"catalog_only_tasks":count-playable,
            "source_status":source.and_then(|s|s["status"].as_str()),
            "source_reason":source.and_then(|s|s["reason"].as_str()),
            "official_verified":false,"requirement":p.requirement,"native_ready":true,
            "evaluation_label":"GEB_NATIVE","challenge_title":p.challenge.title})
    }).collect::<Vec<_>>()))
}
async fn create(State(app): State<App>, Json(config): Json<SessionConfig>) -> ApiResult {
    if config.model != "builtin" && (config.model != "configured" || app.model.is_none()) {
        return Err(ApiError(422, "服务端尚未配置模型连接器与计费费率".into()));
    }
    let id = format!("run_{}", Uuid::new_v4().simple());
    let token = Uuid::new_v4().to_string();
    let task = config
        .task_id
        .as_ref()
        .map(|id| {
            app.catalog
                .tasks
                .get(id)
                .cloned()
                .ok_or_else(|| ApiError(422, "导入任务不存在，请检查任务目录并重启服务".into()))
        })
        .transpose()?;
    if let Some(t) = &task {
        if !t.is_playable() {
            return Err(ApiError(
                422,
                "此题已收录；需要对应的原生环境或验证器才能开始挑战".into(),
            ));
        }
        if config.world != t.pack || config.mode != "challenge" {
            return Err(ApiError(
                422,
                "导入任务必须在对应区域的 Challenge 模式运行".into(),
            ));
        }
        if config.actor == "agent" && config.model != "configured" {
            return Err(ApiError(
                422,
                "源任务不使用预设答案基线；请配置模型或选择真人".into(),
            ));
        }
        if !app.worker.ready() {
            return Err(ApiError(503, "静态 Worker 尚未编译或配置".into()));
        }
    }
    let mut game = Game::new(id.clone(), config)?;
    if let Some(task) = &task {
        game.attach_task(task.public_definition())?;
    }
    let o = game.observe();
    let original_actor = game.config.actor.clone();
    let model_id = if original_actor == "human" {
        "human".into()
    } else if game.config.model == "builtin" {
        "builtin-rule-agent-v1".into()
    } else {
        app.model.as_ref().unwrap().model().into()
    };
    let model_fingerprint = if game.config.model == "configured" {
        app.model.as_ref().unwrap().fingerprint()
    } else {
        String::new()
    };
    let s = Session {
        benchmark_task: task,
        evaluations: vec![],
        model_id,
        model_fingerprint,
        prompt_hash: if game.config.model == "configured" {
            geb_agent::prompt_hash()
        } else {
            String::new()
        },
        original_actor,
        game,
        token: token.clone(),
        started: now(),
        updated: now(),
        ended: None,
        paused_ms: 0,
        usage: Usage::default(),
        idempotency: HashMap::new(),
        in_flight: false,
    };
    let mut d = app.data.lock().map_err(|_| internal())?;
    record(&mut d, s, None, vec![])?;
    let (tx, _) = broadcast::channel(64);
    d.streams.insert(id.clone(), tx);
    Ok(Json(json!({"run_id":id,"token":token,"observation":o})))
}
async fn observation(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult {
    let d = app.data.lock().map_err(|_| internal())?;
    Ok(Json(json!(authorize(&d, &id, &headers)?.game.observe())))
}
async fn actions(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(req): Json<ActionRequest>,
) -> ApiResult {
    let key = headers
        .get("idempotency-key")
        .and_then(|v| v.to_str().ok())
        .filter(|s| !s.is_empty() && s.len() < 128)
        .ok_or_else(|| ApiError(422, "请提供 Idempotency-Key（1–127 字符）".into()))?
        .to_owned();
    {
        let d = app.data.lock().map_err(|_| internal())?;
        let s = authorize(&d, &id, &headers)?;
        if s.game.config.actor != "human" {
            return Err(ApiError(
                403,
                "Agent 会话只能由 Agent 执行动作；请先在检查点接管".into(),
            ));
        }
    }
    perform_action(&app, &id, req, Some(key)).await
}
async fn perform_action(app: &App, id: &str, req: ActionRequest, key: Option<String>) -> ApiResult {
    let fingerprint = serde_json::to_string(&req).map_err(|_| internal())?;
    let task = {
        let mut d = app.data.lock().map_err(|_| internal())?;
        let mut s = d
            .sessions
            .get(id)
            .cloned()
            .ok_or_else(|| ApiError(404, "会话不存在".into()))?;
        if let Some(cached) = key.as_ref().and_then(|key| s.idempotency.get(key)) {
            if cached.fingerprint != fingerprint {
                return Err(ApiError(409, "幂等键已被另一动作使用".into()));
            }
            return Ok(Json(cached.result.clone()));
        }
        if s.in_flight {
            return Err(ApiError(409, "当前有一个动作正在执行".into()));
        }
        if s.benchmark_task.is_some() && matches!(req.action, Action::SubmitAnswer { .. }) {
            s.game.validate_external_submission(&req)?;
            s.in_flight = true;
            let task = s.benchmark_task.clone().unwrap();
            d.store.checkpoint(id, &json!(s)).map_err(|_| internal())?;
            d.sessions.insert(id.into(), s);
            task
        } else {
            let result = s.game.step(req.clone())?;
            let value = json!(result);
            if let Some(key) = key {
                s.idempotency.insert(
                    key,
                    CachedAction {
                        fingerprint,
                        result: value.clone(),
                    },
                );
            }
            record(&mut d, s, Some(req.action), result.events)?;
            return Ok(Json(value));
        }
    };
    let Action::SubmitAnswer { ref answer } = req.action else {
        unreachable!()
    };
    let evaluation = app.worker.evaluate(&task, answer).await;
    let mut d = app.data.lock().map_err(|_| internal())?;
    let mut s = d
        .sessions
        .get(id)
        .cloned()
        .ok_or_else(|| ApiError(404, "会话不存在".into()))?;
    s.in_flight = false;
    let result = match evaluation {
        Err(e) => {
            let noted = s.game.note("runner.error", &e.0);
            record(&mut d, s, None, noted.events)?;
            return Err(ApiError(502, e.0));
        }
        Ok(evaluation) => match s.game.step_evaluated(req.clone(), evaluation.success) {
            Ok(mut result) => {
                s.evaluations.push(evaluation.clone());
                result.events.push(GameEvent {
                    kind: "runner.evaluated".into(),
                    message: "独立静态 Worker 已完成验证".into(),
                    data: json!(evaluation),
                });
                result
            }
            Err(e) => {
                let noted = s.game.note("action.rejected", &e.message);
                record(&mut d, s, None, noted.events)?;
                return Err(e.into());
            }
        },
    };
    let value = json!(result);
    if let Some(key) = key {
        s.idempotency.insert(
            key,
            CachedAction {
                fingerprint,
                result: value.clone(),
            },
        );
    }
    record(&mut d, s, Some(req.action), result.events)?;
    Ok(Json(value))
}
async fn control(
    State(app): State<App>,
    Path((id, op)): Path<(String, String)>,
    headers: HeaderMap,
) -> ApiResult {
    if !["pause", "resume", "cancel", "takeover"].contains(&op.as_str()) {
        return Err(ApiError(404, "接口不存在".into()));
    }
    let mut d = app.data.lock().map_err(|_| internal())?;
    let mut s = authorize(&d, &id, &headers)?.clone();
    let result = s.game.control(&op)?;
    record(&mut d, s, None, result.events.clone())?;
    Ok(Json(json!(result)))
}
async fn agent_step(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult {
    let (o, reserved) = {
        let mut d = app.data.lock().map_err(|_| internal())?;
        let mut s = authorize(&d, &id, &headers)?.clone();
        if s.game.config.actor != "agent" || s.game.status != "RUNNING" {
            return Err(ApiError(422, "当前会话不处于 Agent 运行状态".into()));
        }
        if s.in_flight {
            return Err(ApiError(409, "已有一个模型请求正在执行".into()));
        }
        let o = s.game.observe();
        let configured = s.game.config.model == "configured";
        if !configured {
            let action = geb_agent::decide(&o)
                .ok_or_else(|| ApiError(422, "基线无法为当前状态选择动作".into()))?;
            let result = s.game.step(ActionRequest {
                observation_seq: o.seq,
                action: action.clone(),
            })?;
            record(&mut d, s, Some(action), result.events.clone())?;
            return Ok(Json(json!(result)));
        }
        let model = app
            .model
            .as_ref()
            .ok_or_else(|| ApiError(503, "模型连接器未配置".into()))?;
        if s.model_fingerprint != model.fingerprint() {
            return Err(ApiError(
                409,
                "模型或费率配置已变化，请创建新运行以保持评测配置一致".into(),
            ));
        }
        let reserved = model.reserved_cost(&o);
        if s.usage.cost_usd + s.usage.reserved_usd + reserved > s.game.config.max_cost_usd {
            return Err(ApiError(
                429,
                "下一次模型调用可能超出费用预算，已停止".into(),
            ));
        }
        s.in_flight = true;
        s.usage.reserved_usd += reserved;
        s.usage.model_calls += 1;
        d.store.checkpoint(&id, &json!(s)).map_err(|_| internal())?;
        d.sessions.insert(id.clone(), s);
        (o, reserved)
    };
    // Network I/O happens without holding any game or database lock.
    let decision = app.model.as_ref().unwrap().decide(&o).await;
    let action = {
        let mut d = app.data.lock().map_err(|_| internal())?;
        let mut s = d
            .sessions
            .get(&id)
            .cloned()
            .ok_or_else(|| ApiError(404, "会话不存在".into()))?;
        s.in_flight = false;
        let decision = match decision {
            Ok(v) => v,
            Err(e) => {
                // Keep the reservation: an interrupted request may still have incurred a charge.
                let message = format!("INFRA_ERROR: {}；费用预留已保留", e.0);
                let noted = s.game.note("runner.error", &message);
                record(&mut d, s, None, noted.events)?;
                return Err(ApiError(502, message));
            }
        };
        s.usage.reserved_usd = (s.usage.reserved_usd - reserved).max(0.0);
        s.usage.cost_usd += decision.cost_usd;
        s.usage.input_tokens += decision.input_tokens;
        s.usage.output_tokens += decision.output_tokens;
        let action = match decision.action {
            Ok(a) => a,
            Err(message) => {
                let noted = s.game.note("agent.invalid_action", &message);
                record(&mut d, s, None, noted.events)?;
                return Err(ApiError(422, message));
            }
        };
        d.store.checkpoint(&id, &json!(s)).map_err(|_| internal())?;
        d.sessions.insert(id.clone(), s);
        action
    };
    let req = ActionRequest {
        observation_seq: o.seq,
        action,
    };
    perform_action(&app, &id, req, None).await
}

async fn results(State(app): State<App>, Path(id): Path<String>, headers: HeaderMap) -> ApiResult {
    let d = app.data.lock().map_err(|_| internal())?;
    let s = authorize(&d, &id, &headers)?;
    let mut result = geb_eval::evaluate(
        &s.game.observe(),
        &s.model_id,
        &s.usage,
        s.elapsed_ms(now()),
    );
    result["provenance"]["initial_actor"] = json!(s.original_actor);
    result["provenance"]["seed"] = json!(s.game.config.seed);
    result["provenance"]["agent_harness"] =
        json!(concat!("geb-agent-v", env!("CARGO_PKG_VERSION")));
    result["provenance"]["prompt_hash"] = if s.game.config.model == "configured" {
        json!(s.prompt_hash)
    } else {
        Value::Null
    };
    result["provenance"]["model_configuration_hash"] = json!(s.model_fingerprint);
    result["metrics"]["cost_source"] =
        json!("provider-reported tokens × configured rates; not a billing receipt");
    if let Some(task) = &s.benchmark_task {
        result["evaluation_label"] = json!("UNVERIFIED");
        result["task"] = task.summary();
        result["provenance"]["source"] = json!(task.provenance);
        result["provenance"]["evaluator_version"] = json!(geb_runner::EVALUATOR_VERSION);
        result["metrics"]["benchmark_success"] = json!(s.evaluations.iter().any(|e| e.success));
        result["evidence"]["evaluations"] = json!(s.evaluations);
    }
    Ok(Json(result))
}
async fn replay(State(app): State<App>, Path(id): Path<String>, headers: HeaderMap) -> ApiResult {
    let d = app.data.lock().map_err(|_| internal())?;
    let s = authorize(&d, &id, &headers)?;
    let mut replay = d.store.replay(&id).map_err(|e| ApiError(500, e))?;
    replay["configuration"] = json!({"session":s.game.config,"initial_actor":s.original_actor,"model_id":s.model_id,"model_configuration_hash":s.model_fingerprint,"usage":s.usage});
    replay["benchmark_task"] = s
        .benchmark_task
        .as_ref()
        .map(geb_runner::Task::summary)
        .unwrap_or(Value::Null);
    replay["evaluations"] = json!(s.evaluations);
    Ok(Json(replay))
}
async fn runs(State(app): State<App>) -> Json<Value> {
    let d = app.data.lock().unwrap();
    let mut runs:Vec<_>=d.sessions.values().map(|s|json!({"run_id":s.game.id,"world":s.game.config.world,"actor":s.game.config.actor,"status":s.game.status,"actions":s.game.observe().remaining_budget.actions,"xp":s.game.observe().progress.xp,"started_at":s.started,"evaluation_label":if s.benchmark_task.is_some(){"UNVERIFIED"}else{"GEB_NATIVE"},"task_id":s.game.config.task_id})).collect();
    runs.sort_by_key(|v| std::cmp::Reverse(v["started_at"].as_u64().unwrap_or(0)));
    Json(json!(runs))
}
async fn stream(State(app): State<App>, Path(id): Path<String>, ws: WebSocketUpgrade) -> Response {
    ws.on_upgrade(move |mut socket|async move{
        // Authenticate in the first frame, keeping tokens out of URLs and access logs.
        let auth=tokio::time::timeout(std::time::Duration::from_secs(5),socket.recv()).await;
        let Some(Ok(Message::Text(text)))=auth.ok().flatten() else{return;};
        let Ok(v)=serde_json::from_str::<Value>(&text)else{return;};
        let setup=(||{
            let mut d=app.data.lock().ok()?;let s=d.sessions.get(&id)?;
            if v["token"].as_str()!=Some(s.token.as_str()){return None;}
            let last=v["last_seq"].as_u64();let replay=d.store.replay(&id).ok()?;
            let frames:Vec<Value>=replay["frames"].as_array()?.iter().filter(|f|last.is_none_or(|n|f["seq"].as_u64().unwrap_or(0)>n)).cloned().collect();
            let tx=d.streams.entry(id.clone()).or_insert_with(||broadcast::channel(64).0);Some((frames,tx.subscribe()))
        })();
        let Some((frames,mut rx))=setup else{return;};
        if socket.send(Message::Text(json!({"type":"replay.sync","frames":frames}).to_string().into())).await.is_err(){return;}
        loop {tokio::select! {
            event=rx.recv()=>match event {Ok(v)=>if socket.send(Message::Text(v.to_string().into())).await.is_err(){break;},Err(_)=>break},
            inbound=socket.recv()=>match inbound {Some(Ok(Message::Ping(p)))=>{if socket.send(Message::Pong(p)).await.is_err(){break;}},Some(Ok(Message::Close(_)))|None|Some(Err(_))=>break,_=>{}}
        }}
    })
}
#[tokio::main]
async fn main() {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let data_dir = std::env::var("GEB_DATA_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| root.join("data"));
    std::fs::create_dir_all(&data_dir).expect("create data directory");
    let store = Store::open(data_dir.join("geb.sqlite3")).expect("open SQLite");
    let sessions = store
        .load()
        .expect("load sessions")
        .into_iter()
        .map(|s| {
            let session: Session = serde_json::from_str(&s).expect("valid persisted session");
            (session.game.id.clone(), session)
        })
        .collect();
    let app = App {
        data: Arc::new(Mutex::new(Data {
            sessions,
            store,
            streams: HashMap::new(),
        })),
        model: ModelConnector::from_env().map(Arc::new),
        catalog: Arc::new(geb_runner::Catalog::load(
            &std::env::var_os("GEB_TASK_DIR")
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|| data_dir.join("tasks")),
        )),
        source_report: Arc::new(tasks::load_source_report(&data_dir)),
        worker: geb_runner::WorkerClient::discover(),
        arcade: arc3::Arcade::new(&root, &data_dir),
    };
    for error in &app.catalog.errors {
        eprintln!("Task import error: {error}");
    }
    let reap = app.clone();
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            let mut d = reap.data.lock().unwrap();
            let at = now();
            let expired: Vec<_> = d
                .sessions
                .values()
                .filter(|s| s.expired(at))
                .cloned()
                .collect();
            for mut s in expired {
                if let Ok(result) = s.game.control("timeout") {
                    let _ = record(&mut d, s, None, result.events);
                }
            }
        }
    });
    let router=Router::new().route("/api/v1/health",get(health)).route("/api/v1/worlds",get(worlds)).route("/api/v1/benchmarks",get(benchmarks)).route("/api/v1/tasks",get(tasks::list)).route("/api/v1/tasks/{id}",get(tasks::detail)).route("/api/v1/sessions",post(create)).route("/api/v1/runs",get(runs)).route("/api/v1/sessions/{id}/observation",get(observation)).route("/api/v1/sessions/{id}/actions",post(actions)).route("/api/v1/sessions/{id}/agent-step",post(agent_step)).route("/api/v1/sessions/{id}/results",get(results)).route("/api/v1/sessions/{id}/replay",get(replay)).route("/api/v1/sessions/{id}/stream",get(stream)).route("/api/v1/sessions/{id}/{op}",post(control))
        .merge(arc3::routes())
        .fallback_service(ServeDir::new(root.join("apps/web/dist")))
        .layer(RequestBodyLimitLayer::new(64*1024))
        .layer(SetResponseHeaderLayer::if_not_present(header::X_CONTENT_TYPE_OPTIONS,header::HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::if_not_present(header::CONTENT_SECURITY_POLICY,header::HeaderValue::from_static("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'")))
        .with_state(app);
    let port = std::env::var("GEB_PORT").unwrap_or("3000".into());
    let address = format!("127.0.0.1:{port}");
    let listener = tokio::net::TcpListener::bind(&address)
        .await
        .expect("bind local server");
    println!("GEB local server: http://{address}");
    axum::serve(listener, router)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .unwrap();
}

#[cfg(test)]
mod clock_tests {
    use super::*;

    fn session(actor: &str, mode: &str) -> Session {
        let config = SessionConfig {
            actor: actor.into(),
            mode: mode.into(),
            max_seconds: 30,
            ..SessionConfig::default()
        };
        // Legacy saves have no accumulated pause duration.
        serde_json::from_value(json!({
            "game": Game::new("test".into(), config).unwrap(),
            "original_actor": actor, "token": "test", "idempotency": {},
            "usage": Usage::default(), "started": 1_000, "updated": 1_000
        }))
        .unwrap()
    }

    fn transition(s: &mut Session, operation: &str, at: u64) {
        let previous = s.clone();
        s.game.control(operation).unwrap();
        s.record_time(Some(&previous), at);
    }

    #[test]
    fn human_adventure_keeps_remaining_time_across_pauses_and_reload() {
        let mut s = session("human", "adventure");
        transition(&mut s, "pause", 6_000);
        assert_eq!(s.elapsed_ms(90_000), 5_000);
        assert!(!s.expired(90_000));
        transition(&mut s, "resume", 90_000);
        transition(&mut s, "pause", 92_000);
        let mut s: Session = serde_json::from_value(json!(s)).unwrap();
        assert_eq!(s.elapsed_ms(200_000), 7_000);
        transition(&mut s, "resume", 200_000);
        assert_eq!(s.started, 1_000);
        assert_eq!(s.updated, 200_000);
        assert!(!s.expired(222_999));
        assert!(s.expired(223_000));
    }

    #[test]
    fn cancelling_a_paused_adventure_freezes_play_time_at_the_pause() {
        let mut s = session("human", "adventure");
        transition(&mut s, "pause", 3_500);
        transition(&mut s, "cancel", 99_000);
        assert_eq!(s.ended, Some(99_000));
        assert_eq!(s.elapsed_ms(150_000), 2_500);
    }

    #[test]
    fn frozen_save_releases_its_slot_and_a_blocked_resume_leaves_no_frame() {
        let mut data = Data {
            sessions: HashMap::new(),
            streams: HashMap::new(),
            store: Store::open(":memory:").unwrap(),
        };
        let mut saved = session("human", "adventure");
        record(&mut data, saved.clone(), None, vec![]).unwrap();
        let pause = saved.game.control("pause").unwrap();
        record(&mut data, saved.clone(), None, pause.events).unwrap();

        let mut agent = session("agent", "adventure");
        agent.game.control("pause").unwrap();
        for id in 0..32 {
            agent.game.id = id.to_string();
            record(&mut data, agent.clone(), None, vec![]).unwrap();
        }
        let resume = saved.game.control("resume").unwrap();
        let err = record(&mut data, saved.clone(), None, resume.events.clone()).unwrap_err();
        assert_eq!(err.0, 429);
        assert!(data.sessions["test"].clock_paused());
        let replay = data.store.replay("test").unwrap();
        assert_eq!(replay["frames"].as_array().unwrap().len(), 2);
        assert_eq!(replay["frames"][1]["observation"]["status"], "PAUSED");

        let cancel = agent.game.control("cancel").unwrap();
        record(&mut data, agent, None, cancel.events).unwrap();
        record(&mut data, saved, None, resume.events).unwrap();
        assert_eq!(data.sessions["test"].game.status, "RUNNING");
    }

    #[test]
    fn challenge_agent_and_takeover_still_use_wall_time() {
        let mut agent = session("agent", "adventure");
        transition(&mut agent, "pause", 3_000);
        assert!(agent.expired(31_000));
        transition(&mut agent, "takeover", 4_000);
        assert!(agent.expired(31_000));
        let mut challenge = session("human", "challenge");
        transition(&mut challenge, "pause", 3_000);
        assert!(challenge.expired(31_000));
        assert_eq!(challenge.elapsed_ms(31_000), 30_000);
    }
}
