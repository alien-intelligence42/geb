use geb_challenge::{definition, packs, Challenge, NativeChallenge};
use serde_json::Value;
use geb_protocol::*;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::BTreeMap;
mod walking;

#[derive(Debug, thiserror::Error)]
#[error("{message}")]
pub struct CoreError {
    pub code: u16,
    pub message: String,
}
/// A fact established outside the deterministic core and fed back into it.
enum Outside {
    None,
    /// The static worker graded an imported task.
    Verdict(bool),
    /// The sandbox ran code for the active level.
    Report(Value),
}
fn invalid(message: &str) -> CoreError {
    CoreError {
        code: 422,
        message: message.into(),
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Game {
    pub config: SessionConfig,
    pub id: String,
    pub seq: u64,
    pub status: String,
    world: WorldView,
    progress: Progress,
    budget: BudgetView,
    active: Option<NativeChallenge>,
    /// Leaving a workbench parks its exact state; returning never grants a reset.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    suspended: BTreeMap<String, NativeChallenge>,
    #[serde(default)]
    external_definition: Option<geb_challenge::Definition>,
    #[serde(default)]
    native_definitions: Vec<geb_challenge::Definition>,
    message: String,
}
#[derive(Deserialize)]
struct Region {
    id: String,
    area: String,
    tiles: Vec<Vec<u8>>,
    spawn: Position,
    mentor: Position,
    portal: Position,
    stations: Vec<Position>,
}

fn regional_resident(world: &str) -> Option<(&'static str, &'static str, &'static str)> {
    Some(match world {
        "gsm8k" => ("米洛", "杂货铺掌柜", "小摊要重新开张，账房却忙不过来。帮我核对几份订单练习，我把备好的招牌、价目牌和铜铃交给你。"),
        "arc12" => ("芙萝", "花园管护人", "花圃需要一位看得懂图案的帮手。观察输入和输出，自己找出变化规律；复原第一幅后，我会交给你一份花圃纹样。这里也保存着旧航路的三段拓印。"),
        "webarena" => ("柯拉", "河畔集市账房", "集市要添一个花种摊。先到示例店铺查查畅销榜、理清订单，再把我准备好的清单和陈列用品带回去。"),
        "bfcl" => ("阿榛", "谷仓工具管理员", "水渠要修，工具总得交给会用的人。读一读这些调用样例，选对工具、填好参数，我就放心把工具箱交给你。"),
        "swebench" => ("布兰", "修补工坊师傅", "工坊在清点修水渠用的备件。先修好清单项目的故障，通过测试后，我备一箱水泵零件交给你。修补时记得保留原本正常的功能。"),
        "livecodebench" => ("阿禾", "风车看守人", "风车工房在找细心的学徒。先读懂一段程序，再尝试编写和修补。第一项完成后，我把留好的风车传动带送给你，用来带动水泵。"),
        "math" => ("星禾", "观测塔守望人", "星灯、桌布和风铃都备好了，就等聚会开场。来试试塔里的数学练习吧，每解出一题，就带一份布置回去。"),
        "osworld" => ("诺瓦", "温室记录员", "春日照片散得满桌都是。先在这台练习桌面上试试查找和归档，完成后，带上我准备好的相册和记录用品。"),
        "gaia" => ("知秋", "林间图书管理员", "聚会还缺一面欢迎旗。先沿着档案线索找出任务要的答案，完成第一项后，旗子就交给你。档案里的记录要如实查证，别只凭猜测。"),
        "arc3" => ("艾琳", "矿洞探索向导", "矿洞里有几台没有说明书的装置。先观察，再尝试，从变化里找规则；弄懂第一台后，我会送你一盏矿晶灯，为聚会照明。"),
        _ => return None,
    })
}

impl Game {
    pub fn new(id: String, config: SessionConfig) -> Result<Self, CoreError> {
        if !["human", "agent"].contains(&config.actor.as_str()) {
            return Err(invalid("会话操作者必须为 human 或 agent；观战使用只读回放"));
        }
        if !["adventure", "challenge"].contains(&config.mode.as_str()) {
            return Err(invalid(
                "当前只支持 Adventure / Challenge；正式评测 Runner 未配置",
            ));
        }
        if !(10..=5000).contains(&config.max_actions) || !(30..=7200).contains(&config.max_seconds)
        {
            return Err(invalid("动作预算应为 10–5000，时间预算应为 30–7200 秒"));
        }
        if !config.max_cost_usd.is_finite()
            || config.max_cost_usd <= 0.0
            || config.max_cost_usd > 100.0
        {
            return Err(invalid("费用预算应在 0–100 美元之间"));
        }
        let pack = packs().into_iter().find(|p| p.id == config.world);
        if config.world != "guild" && pack.is_none() {
            return Err(invalid("未知世界"));
        }
        let entity = |id: &str, name: &str, kind: &str, x, y, c: Option<&str>| Entity {
            id: id.into(),
            name: name.into(),
            kind: kind.into(),
            position: Position { x, y },
            challenge_id: c.map(String::from),
            completed: false,
        };
        let mut entities = vec![
            entity("mentor", "公会导师 · 艾琳", "mentor", 7, 5, None),
            entity("guild_portal", "公会传送门", "portal", 7, 2, None),
        ];
        if let Some(p) = &pack {
            entities.push(entity(
                &p.challenge.id,
                &p.challenge.title,
                "station",
                12,
                6,
                Some(&p.challenge.id),
            ));
        } else {
            entities.extend([
                entity("supply", "补给官 · 米洛", "merchant", 3, 4, Some("supply")),
                entity("runes", "符文研究台", "rune", 12, 4, Some("runes")),
                entity(
                    "control",
                    "工程师 · 诺瓦",
                    "engineer",
                    12,
                    8,
                    Some("control"),
                ),
            ]);
        }
        let tiles: Vec<Vec<u8>> =
            serde_json::from_str(include_str!("../../../worlds/guild/tilemap.json"))
                .expect("valid tilemap");
        let mut game = Self {
            id,
            seq: 0,
            status: "RUNNING".into(),
            world: WorldView {
                id: config.world.clone(),
                name: pack.map(|p| p.zone).unwrap_or("The Guild".into()),
                width: 16,
                height: 12,
                tiles,
                player: Position { x: 7, y: 9 },
                walk_position: None,
                facing: "down".into(),
                entities,
                quest_order: vec![],
                area: if config.world == "guild" {
                    "晨光庭院"
                } else {
                    "源任务营地"
                }
                .into(),
                version: "0.1.0".into(),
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
            budget: BudgetView {
                max_actions: config.max_actions,
                actions: 0,
                max_submissions: if config.mode == "adventure" { 100 } else { 3 },
                submissions: 0,
                tool_calls: 0,
                max_tools: 3,
                max_seconds: config.max_seconds,
            },
            config,
            active: None,
            suspended: BTreeMap::new(),
            external_definition: None,
            native_definitions: vec![],
            message: "欢迎来到公会。走近导师，按 E 接受任务。".into(),
        };
        if game.config.world != "guild" && game.config.task_id.is_none() {
            let regions: Vec<Region> =
                serde_json::from_str(include_str!("../../../worlds/regions.json"))
                    .expect("valid region maps");
            let region = regions
                .into_iter()
                .find(|r| r.id == game.config.world)
                .expect("region exists");
            game.native_definitions = geb_challenge::quest_chain(&game.config.world);
            game.world.tiles = region.tiles;
            game.world.area = region.area;
            game.world.version = "0.5.0".into();
            game.world.player = region.spawn;
            game.world.entities[0].position = region.mentor;
            if let Some((resident, role, _)) = regional_resident(&game.config.world) {
                game.world.entities[0].name = format!("{role} · {resident}");
            }
            game.world.entities[1].position = region.portal;
            game.world.entities.truncate(2);
            for (def, pos) in game.native_definitions.iter().zip(region.stations) {
                game.world.quest_order.push(def.id.clone());
                game.world.entities.push(entity(
                    &def.id,
                    &def.title,
                    "station",
                    pos.x,
                    pos.y,
                    Some(&def.id),
                ));
            }
            let resident = regional_resident(&game.config.world).map(|(name, _, _)| name).unwrap_or("居民");
            game.message = format!("{resident}正在门口等你。聊聊这里需要什么帮助，完成委托后把成果带回农场。");
        }
        Ok(game)
    }
    pub fn attach_task(&mut self, definition: geb_challenge::Definition) -> Result<(), CoreError> {
        if self.seq != 0
            || self.config.world == "guild"
            || definition.pack != self.config.world
            || !definition.external
            || !definition.answer.is_null()
        {
            return Err(invalid("无效的外部任务配置"));
        }
        self.config.task_id = Some(definition.id.clone());
        // Imported tasks retain their single-station staging map and budgets.
        self.world.tiles =
            serde_json::from_str(include_str!("../../../worlds/guild/tilemap.json")).unwrap();
        self.world.player = Position { x: 7, y: 9 };
        self.world.entities[0].position = Position { x: 7, y: 5 };
        self.world.entities[1].position = Position { x: 7, y: 2 };
        self.world.entities.truncate(3);
        self.world.entities[2].position = Position { x: 12, y: 6 };
        self.world.quest_order.clear();
        self.world.area = "源任务营地".into();
        self.world.version = "0.1.0".into();
        self.native_definitions.clear();
        let station = self
            .world
            .entities
            .iter_mut()
            .find(|e| e.challenge_id.is_some())
            .ok_or_else(|| invalid("任务站点不存在"))?;
        station.id = definition.id.clone();
        station.challenge_id = Some(definition.id.clone());
        station.name = definition.title.clone();
        self.budget.max_submissions = 3;
        self.budget.max_tools = 0;
        self.external_definition = Some(definition);
        Ok(())
    }
    pub fn validate_external_submission(&self, req: &ActionRequest) -> Result<(), CoreError> {
        if req.observation_seq != self.seq {
            return Err(CoreError {
                code: 409,
                message: "观察已过期，请刷新后重试".into(),
            });
        }
        if self.status != "RUNNING"
            || self.external_definition.is_none()
            || self.active.is_none()
            || !matches!(req.action, Action::SubmitAnswer { .. })
        {
            return Err(invalid("当前状态不接受外部任务答案"));
        }
        if self.budget.submissions >= self.budget.max_submissions
            || self.budget.actions >= self.budget.max_actions
        {
            return Err(CoreError {
                code: 429,
                message: "任务预算已耗尽".into(),
            });
        }
        Ok(())
    }
    pub fn step_evaluated(
        &mut self,
        req: ActionRequest,
        success: bool,
    ) -> Result<StepResult, CoreError> {
        self.validate_external_submission(&req)?;
        self.step_with(req, Outside::Verdict(success))
    }
    fn ready(&self, req: &ActionRequest) -> Result<(), CoreError> {
        if req.observation_seq != self.seq {
            return Err(CoreError {
                code: 409,
                message: "观察已过期，请刷新后重试".into(),
            });
        }
        if self.status != "RUNNING" {
            return Err(invalid("会话当前不可执行动作"));
        }
        if self.budget.actions >= self.budget.max_actions {
            return Err(CoreError {
                code: 429,
                message: "动作预算已耗尽".into(),
            });
        }
        Ok(())
    }
    /// The sandbox request this action needs before it can be applied, if any.
    /// Levels that run code (tests, submitted programs) execute it out of
    /// process; the report then enters the game through `step_executed`.
    pub fn execution_request(&self, req: &ActionRequest) -> Result<Option<Value>, CoreError> {
        let Some(c) = self.active.as_ref() else {
            return Ok(None);
        };
        let request = match &req.action {
            Action::TaskAction { name, args } if name != "leave" => c.execution(Some(name), args),
            Action::SubmitAnswer { answer } => c.execution(None, answer),
            _ => return Ok(None),
        }
        .map_err(|e| invalid(&e.0))?;
        if request.is_some() {
            self.ready(req)?;
            if matches!(req.action, Action::SubmitAnswer { .. })
                && self.budget.submissions >= self.budget.max_submissions
            {
                return Err(CoreError {
                    code: 429,
                    message: "提交预算已耗尽".into(),
                });
            }
        }
        Ok(request)
    }
    pub fn step_executed(
        &mut self,
        req: ActionRequest,
        report: Value,
    ) -> Result<StepResult, CoreError> {
        self.step_with(req, Outside::Report(report))
    }
    /// Next action of the active level's scripted reference solution. It reads
    /// private level data, so it is a demonstration, not an agent.
    pub fn reference_action(&self) -> Option<Action> {
        self.active.as_ref()?.reference_action()
    }
    pub fn observe(&self) -> Observation {
        Observation {
            protocol_version: VERSION.into(),
            run_id: self.id.clone(),
            seq: self.seq,
            world_view: self.world.clone(),
            challenge: self.active.as_ref().map(Challenge::observe),
            available_actions: if self.status != "RUNNING" {
                vec![]
            } else if self.active.is_some() {
                vec![
                    "submit_answer".into(),
                    "task_action".into(),
                    "use_tool".into(),
                ]
            } else {
                vec!["move".into(), "walk".into(), "interact".into()]
            },
            remaining_budget: self.budget.clone(),
            progress: self.progress.clone(),
            status: self.status.clone(),
            actor: self.config.actor.clone(),
            mode: self.config.mode.clone(),
            message: self.message.clone(),
            evaluation_label: if self.external_definition.is_some()
                || self.native_definitions.iter().any(|d| d.upstream())
            {
                "UNVERIFIED"
            } else {
                "GEB_NATIVE"
            }
            .into(),
            task: self.external_definition.as_ref().map(|t|json!({"id":t.id,"title":t.title,"pack":t.pack,"provenance":t.data["provenance"],"task_sha256":t.data["task_sha256"]})),
        }
    }
    /// Record orchestration events without changing deterministic game rules.
    pub fn note(&mut self, kind: &str, message: &str) -> StepResult {
        self.seq += 1;
        self.message = message.into();
        self.result(vec![GameEvent {
            kind: kind.into(),
            message: message.into(),
            data: json!({}),
        }])
    }
    pub fn control(&mut self, operation: &str) -> Result<StepResult, CoreError> {
        match operation {
            "pause" if self.status == "RUNNING" => self.status = "PAUSED".into(),
            "resume" if self.status == "PAUSED" => self.status = "RUNNING".into(),
            "cancel" if ["RUNNING", "PAUSED"].contains(&self.status.as_str()) => {
                self.status = "CANCELLED".into();
                if let Some(c) = self.active.as_mut() {
                    c.close();
                }
            }
            "timeout" if ["RUNNING", "PAUSED"].contains(&self.status.as_str()) => {
                self.status = "FAILED".into();
                self.message = "已达到时间预算".into();
            }
            "takeover"
                if ["RUNNING", "PAUSED"].contains(&self.status.as_str())
                    && self.config.actor == "agent"
                    && self.active.is_none() =>
            {
                self.config.actor = "human".into();
                self.progress.assisted = true;
                self.message = "已由真人接管，运行标记为 assisted".into();
            }
            _ => return Err(invalid("当前状态无法执行此操作；接管需要在挑战外的检查点")),
        }
        self.seq += 1;
        Ok(self.result(vec![GameEvent {
            kind: format!("run.{operation}"),
            message: self.message.clone(),
            data: json!({"status":self.status}),
        }]))
    }
    pub fn step(&mut self, req: ActionRequest) -> Result<StepResult, CoreError> {
        self.step_with(req, Outside::None)
    }
    fn step_with(&mut self, req: ActionRequest, outside: Outside) -> Result<StepResult, CoreError> {
        self.ready(&req)?;
        // Validate on a clone so rejected actions never mutate authoritative state.
        let mut next = self.clone();
        let events = next.apply(req.action, outside)?;
        next.seq += 1;
        next.budget.actions += 1;
        if next.budget.actions >= next.budget.max_actions && next.status == "RUNNING" {
            next.status = "FAILED".into();
            next.message = "动作预算已耗尽".into();
        }
        *self = next;
        Ok(self.result(events))
    }
    fn result(&self, events: Vec<GameEvent>) -> StepResult {
        StepResult {
            seq: self.seq,
            observation: self.observe(),
            events,
            status: self.status.clone(),
        }
    }
    /// Reward a solved level and free its station.
    fn complete(&mut self) -> (String, Value) {
        let c = self.active.take().expect("active challenge");
        let view = c.observe();
        self.progress.completed.push(view.id.clone());
        self.progress.inventory.push(match c.summary() {
            Some(metric) => format!("{} · {metric}", view.title),
            None => view.title.clone(),
        });
        self.progress.xp += 100;
        self.progress.coins += 25;
        for e in &mut self.world.entities {
            if e.challenge_id.as_deref() == Some(&view.id) {
                e.completed = true;
            }
        }
        self.message = format!("{} 已完成！获得一枚符文、100 XP 和 25 金币。", view.title);
        (view.id, json!(c.summary()))
    }
    fn apply(&mut self, action: Action, outside: Outside) -> Result<Vec<GameEvent>, CoreError> {
        let mut kind = "action.accepted";
        let mut data = json!({});
        match action {
            Action::Move { dx, dy } => {
                if self.active.is_some() {
                    return Err(invalid("请先完成或离开挑战"));
                }
                if (dx as i16).abs() + (dy as i16).abs() != 1 {
                    return Err(invalid("每次只能沿一个方向移动一格"));
                }
                let p = Position {
                    x: self.world.player.x + dx as i16,
                    y: self.world.player.y + dy as i16,
                };
                if p.x < 0
                    || p.y < 0
                    || p.x as usize >= self.world.width
                    || p.y as usize >= self.world.height
                    || self.world.tiles[p.y as usize][p.x as usize] == 1
                    || self.world.tiles[p.y as usize][p.x as usize] == 2
                    || self.world.entities.iter().any(|e| e.position == p)
                {
                    return Err(invalid("目标位置不可通行"));
                }
                self.world.player = p;
                if self.world.walk_position.is_some() {
                    self.world.walk_position = Some(p.into());
                }
                self.world.facing = if dx == 1 {
                    "right"
                } else if dx == -1 {
                    "left"
                } else if dy == 1 {
                    "down"
                } else {
                    "up"
                }
                .into();
                self.message = "向前探索，寻找可交互的伙伴与机关。".into();
                data = json!({"position":p});
            }
            Action::Walk { dx, dy, dt_ms } => {
                if self.active.is_some() {
                    return Err(invalid("请先完成或离开挑战"));
                }
                let start = self.world.walk_position.unwrap_or(self.world.player.into());
                let position = walking::advance(&self.world, start, dx, dy, dt_ms)
                    .map_err(invalid)?;
                self.world.walk_position = Some(position);
                let anchor = Position { x: position.x.round() as i16, y: position.y.round() as i16 };
                // A footbox may approach an NPC slightly inside its logical tile.
                // Preserve the last free integer anchor for legacy Move agents.
                if walking::free_tile(&self.world, anchor) {
                    self.world.player = anchor;
                }
                if dx != 0.0 || dy != 0.0 {
                    self.world.facing = if dx.abs() > dy.abs() {
                        if dx < 0.0 { "left" } else { "right" }
                    } else if dy < 0.0 { "up" } else { "down" }.into();
                }
                self.message = "向前探索，寻找可交互的伙伴与机关。".into();
                data = json!({"position":self.world.player,"walk_position":position});
            }
            Action::Interact { entity_id } => {
                if self.active.is_some() {
                    return Err(invalid("已有进行中的挑战"));
                }
                let e = self
                    .world
                    .entities
                    .iter()
                    .find(|e| e.id == entity_id)
                    .cloned()
                    .ok_or_else(|| invalid("实体不存在"))?;
                let close = self.world.walk_position.map_or_else(
                    || self.world.player.distance(e.position) <= 1,
                    |p| (p.x - f64::from(e.position.x)).hypot(p.y - f64::from(e.position.y)) <= 1.1,
                );
                if !close {
                    return Err(invalid("请靠近目标后再交互"));
                }
                if e.id == "mentor" {
                    self.progress.quest_started = true;
                    self.message=if self.config.world=="guild"{"艾琳：远征队的回讯中断了，传送门也失去了能量。先帮米洛筹齐补给，解读研究台的镜像符文，再让诺瓦的设备恢复运转。集齐三枚符文，重启传送门，我们才能追查失联的航路。"}else{"艾琳：完成本区域的原创试炼，获得符文，然后激活传送门结束远征。"}.into();
                    if self.external_definition.is_some() {
                        self.message="艾琳：这次挑战使用已导入的源任务。前往试炼站提交答案；结果由独立 Worker 验证，来源和证据会随运行保存。".into();
                    } else if !self.world.quest_order.is_empty() && self.config.mode == "adventure" {
                        if let Some((resident, _, request)) = regional_resident(&self.config.world) {
                            self.message = format!("{resident}：{request} 每项委托都要通过对应工作台的判定；完成一项后下一项才开放。你可以先把已经获得的成果带回农场，也可以留下继续帮忙。");
                        }
                    } else if !self.world.quest_order.is_empty() {
                        if let Some((resident, _, _)) = regional_resident(&self.config.world) {
                            self.message = format!("{resident}：这是限次挑战。依次完成这里的三项任务，通过工作台判定后前往出口，保存本次挑战结果。");
                        }
                    }
                    kind = "quest.started";
                } else if e.id == "guild_portal" {
                    let required = self
                        .world
                        .entities
                        .iter()
                        .filter(|e| e.challenge_id.is_some())
                        .count();
                    if self.progress.completed.len() < required {
                        return Err(invalid("符文尚未集齐，传送门仍然沉睡"));
                    }
                    self.progress.portal_open = true;
                    self.progress.xp += 150;
                    self.progress.coins += 50;
                    self.status = "FINISHED".into();
                    self.message = match self.config.world.as_str() {
                        "guild" => "传送门已重启，但远征队仍未回应。艾琳请你前往符文遗迹，追查失联的航路。打开主线日志继续。",
                        "arc12" if self.external_definition.is_none() => "三段航路拓印已复原。返回主线日志，将拓印交给艾琳，开启未知迷宫的信标委托。",
                        _ => "传送门已重启！本区域的远征记录已经保存。",
                    }.into();
                    kind = "run.finished";
                } else {
                    if !self.progress.quest_started {
                        return Err(invalid(if self.world.quest_order.is_empty() {
                            "请先与公会导师交谈并接受任务"
                        } else {
                            "请先与这里的居民交谈并接受委托"
                        }));
                    }
                    if e.completed {
                        return Err(invalid("这个挑战已经完成"));
                    }
                    if let Some(index) = self
                        .world
                        .quest_order
                        .iter()
                        .position(|id| Some(id) == e.challenge_id.as_ref())
                    {
                        if self.world.quest_order[..index]
                            .iter()
                            .any(|id| !self.progress.completed.contains(id))
                        {
                            return Err(invalid("这处试炼尚未解锁，请先完成任务列表中的前置试炼"));
                        }
                    }
                    let challenge_id = e.challenge_id.as_deref().unwrap_or("");
                    if let Some(challenge) = self.suspended.remove(challenge_id) {
                        self.message = format!("继续任务：{}。此前的操作与尝试次数已保留。", challenge.definition().title);
                        data = json!({"challenge_id":challenge_id});
                        self.active = Some(challenge);
                        kind = "challenge.resumed";
                    } else {
                        let def = self
                            .external_definition
                            .clone()
                            .or_else(|| {
                                self.native_definitions
                                    .iter()
                                    .find(|d| Some(&d.id) == e.challenge_id.as_ref())
                                    .cloned()
                            })
                            .or_else(|| definition(challenge_id))
                            .ok_or_else(|| invalid("挑战不存在"))?;
                        self.message = format!("开始挑战：{}", def.title);
                        data = json!({"challenge_id":def.id});
                        self.active = Some(NativeChallenge::new(def, self.config.seed));
                        kind = "challenge.started";
                    }
                }
            }
            Action::SubmitAnswer { answer } => {
                if self.budget.submissions >= self.budget.max_submissions {
                    return Err(CoreError {
                        code: 429,
                        message: "提交预算已耗尽".into(),
                    });
                }
                let c = self
                    .active
                    .as_mut()
                    .ok_or_else(|| invalid("当前没有挑战"))?;
                let success = match &outside {
                    Outside::Verdict(v) => c.evaluate_external(*v),
                    Outside::Report(report) => c.evaluate_executed(&answer, report),
                    Outside::None => c.evaluate(&answer),
                }
                .map_err(|e| invalid(&e.0))?;
                self.budget.submissions += 1;
                let view = c.observe();
                let feedback = c.feedback().map(String::from);
                data = json!({"challenge_id":view.id,"success":success,"evaluator":if self.external_definition.is_some(){"geb-static-v2"}else{"geb-native-v1"},"evaluation_label":view.evaluation_label,"verdict":view.state.get("verdict")});
                if success {
                    c.close();
                    self.complete();
                    if let Some(feedback) = feedback {
                        self.message = format!("{feedback} {}", self.message);
                    }
                    kind = "challenge.finished";
                } else {
                    self.message = feedback
                        .unwrap_or_else(|| "验证未通过。检查任务条件后再试一次。".into());
                    kind = "challenge.failed";
                    if self.budget.submissions >= self.budget.max_submissions {
                        self.status = "FAILED".into();
                        self.message = "提交次数已达上限，本次挑战结束。".into();
                    }
                }
            }
            Action::TaskAction { name, args } => {
                if name == "leave" {
                    let challenge = self.active.take().ok_or_else(|| invalid("当前没有挑战"))?;
                    let id = challenge.definition().id.clone();
                    data = json!({"challenge_id":id});
                    self.suspended.insert(id, challenge);
                    self.message = "已离开任务，可以继续探索。回到这里会保留此前的操作与尝试次数。".into();
                    kind = "challenge.left";
                } else {
                    let c = self
                        .active
                        .as_mut()
                        .ok_or_else(|| invalid("当前没有挑战"))?;
                    self.message = match &outside {
                        Outside::Report(report) => c.step_executed(&name, &args, report),
                        _ => c.step(&name, &args),
                    }
                    .map_err(|e| invalid(&e.0))?;
                    kind = "task.updated";
                    // An interactive environment that reports its own win needs no submission.
                    if c.accept_state() {
                        let view = c.observe();
                        c.close();
                        let said = std::mem::take(&mut self.message);
                        let (id, metric) = self.complete();
                        self.message = format!("{said} {}", self.message);
                        data = json!({"challenge_id":id,"success":true,"evaluator":"geb-native-v1","evaluation_label":view.evaluation_label,"metric":metric,"verdict":view.state.get("verdict")});
                        kind = "challenge.finished";
                    }
                }
            }
            Action::UseTool { tool_id, args: _ } => {
                if tool_id != "hint"
                    || self.config.mode != "adventure"
                    || self.external_definition.is_some()
                {
                    return Err(invalid("工具不在本次运行的许可名单内"));
                }
                if self.budget.tool_calls >= self.budget.max_tools {
                    return Err(CoreError {
                        code: 429,
                        message: "本次运行的三次提示已用完".into(),
                    });
                }
                let c = self
                    .active
                    .as_mut()
                    .ok_or_else(|| invalid("当前没有挑战"))?;
                self.message = c.hint().map_err(|e| invalid(&e.0))?;
                self.budget.tool_calls += 1;
                self.progress.assisted = true;
                kind = "tool.used";
            }
        }
        Ok(vec![GameEvent {
            kind: kind.into(),
            message: self.message.clone(),
            data,
        }])
    }
}
