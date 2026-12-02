//! A playable GEB overworld around native ARC chambers. Its original seal
//! puzzles have their own validator; they never count as native ARC success.
use super::*;
#[path = "camp.rs"]
mod camp;
#[path = "ferry.rs"]
mod ferry;
#[path = "motion.rs"]
mod motion;
#[path = "optics.rs"]
mod optics;

const SEALS: [(i32, i32); 3] = [(3, 8), (9, 7), (12, 3)];
const GATES: [(i32, i32); 3] = [(5, 8), (9, 5), (13, 2)];
const BELL: (i32, i32) = (2, 10);
const GUIDE: (i32, i32) = (3, 6);
const GARDEN: (i32, i32) = (4, 6);
const CAMPFIRE: (i32, i32) = (2, 6);
const TITLES: [&str; 3] = ["镜面石碑", "迁徙石碑", "补全石碑"];

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Corridor {
    seq: u64,
    x: i32,
    y: i32,
    #[serde(default)]
    position: Option<motion::Point>,
    #[serde(default)]
    walk_distance: f64,
    seals: [bool; 3],
    active: Option<usize>,
    attempts: [u32; 3],
    journal: Vec<String>,
    #[serde(default = "first_day")]
    day: u32,
    #[serde(default)]
    steps_today: u32,
    #[serde(default)]
    garden: Garden,
    #[serde(default)]
    flowers: u32,
    #[serde(default)]
    gifted: bool,
    #[serde(default)]
    projects: camp::Projects,
    #[serde(default)]
    optics: optics::Optics,
    #[serde(default)]
    ferry: ferry::Ferry,
}
fn first_day() -> u32 {
    1
}
#[derive(Clone, Default, Serialize, Deserialize)]
struct Garden {
    planted: bool,
    watered: bool,
    growth: u8,
}
impl Default for Corridor {
    fn default() -> Self {
        Self {
            seq: 0,
            x: 2,
            y: 9,
            position: None,
            walk_distance: 0.0,
            seals: [false; 3],
            active: None,
            attempts: [0; 3],
            journal: vec![
                "艾琳：桥断了，回声却还在。走进湖边的回声门，把一次行动前后的变化带回来，我们一起寻找归途。".into(),
            ],
            day: 1,
            steps_today: 0,
            garden: Garden::default(),
            flowers: 0,
            gifted: false,
            projects: camp::Projects::default(),
            optics: optics::Optics::default(),
            ferry: ferry::Ferry::default(),
        }
    }
}

pub(super) fn load(store: &Store, id: &str) -> Result<Option<Corridor>, ApiError> {
    let raw: Option<String> = store
        .conn
        .query_row("SELECT state FROM corridors WHERE id=?1", [id], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|_| internal())?;
    raw.map(|s| serde_json::from_str(&s).map_err(|_| internal()))
        .transpose()
}
fn save(store: &Store, id: &str, c: &Corridor) -> Result<(), ApiError> {
    store
        .conn
        .execute(
            "UPDATE corridors SET state=?2 WHERE id=?1",
            params![id, serde_json::to_string(c).map_err(|_| internal())?],
        )
        .map_err(|_| internal())?;
    Ok(())
}
pub(super) fn authorize_trial(
    store: &Store,
    id: &str,
    headers: &HeaderMap,
) -> Result<(), ApiError> {
    let token: Option<String> = store
        .conn
        .query_row("SELECT token FROM corridors WHERE id=?1", [id], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|_| internal())?;
    let token = token.ok_or_else(|| ApiError(404, "回廊远征不存在".into()))?;
    if headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        != Some(&format!("Bearer {token}"))
    {
        return Err(ApiError(403, "缺少有效的回廊远征凭据".into()));
    }
    Ok(())
}
fn near(c: &Corridor, p: (i32, i32)) -> bool {
    if c.ferry.aboard {
        return false;
    }
    let at = motion::position(c);
    (at.x - p.0 as f64).hypot(at.y - p.1 as f64) <= 1.05
}
pub(super) fn at_voyage_shore(c: &Corridor) -> bool {
    c.active.is_none() && near(c, (4, 9))
}
pub(super) fn can_enter(c: &Corridor, index: usize) -> Result<(), ApiError> {
    if c.active.is_some() || !near(c, GATES[index]) {
        return Err(ApiError(422, "先放下石板，再走近这扇回声门".into()));
    }
    Ok(())
}
pub(super) fn at_bell(c: &Corridor) -> Result<(), ApiError> {
    if c.active.is_some() || !near(c, BELL) {
        return Err(ApiError(422, "带着三段回声，回营地敲响归航钟".into()));
    }
    Ok(())
}
fn tiles(recovered: [bool; 3], light_restored: bool) -> Vec<Vec<u8>> {
    let mut tiles = vec![vec![2; 16]; 12];
    for (x1, y1, x2, y2) in [(1, 6, 5, 10), (8, 5, 10, 9), (11, 1, 14, 4)] {
        for y in y1..=y2 {
            for x in x1..=x2 {
                tiles[y][x] = 3;
            }
        }
    }
    // A maintenance pier on the first island. It never reaches the next island.
    for row in tiles.iter_mut().take(5).skip(1) {
        for tile in row.iter_mut().take(6).skip(1) {
            *tile = 3;
        }
    }
    tiles[5][5] = 3;
    tiles[6][5] = 3;
    if light_restored {
        tiles[2][0] = 3;
        tiles[3][0] = 3;
    }
    // New shoreline tiles never obstruct positions from older saves.
    for (x, y) in [
        (3, 5),
        (4, 5),
        (7, 6),
        (7, 7),
        (7, 8),
        (11, 6),
        (11, 7),
        (12, 5),
        (13, 5),
    ] {
        tiles[y][x] = 3;
    }
    for (x, y) in [(1, 5), (2, 5), (1, 6), (14, 5)] {
        tiles[y][x] = 1;
    }
    if recovered[0] {
        tiles[9][6] = 3;
        tiles[9][7] = 3;
    }
    if recovered[1] {
        tiles[4][9] = 3;
        tiles[4][10] = 3;
    }
    tiles
}
fn recovered_nodes(nodes: &[Value]) -> [bool; 3] {
    std::array::from_fn(|i| nodes[i]["recovered"] == true)
}

// These are small, authored GEB puzzles. Only examples and test inputs leave
// the server. Three distinct transformations teach observation and transfer.
fn puzzle(index: usize) -> (Value, Value) {
    match index {
        0 => (
            json!({"examples":[
            {"input":[[1,0,0],[1,1,0],[0,0,0]],"output":[[0,0,1],[0,1,1],[0,0,0]]},
            {"input":[[0,0,0],[2,0,0],[2,2,0]],"output":[[0,0,0],[0,0,2],[0,2,2]]}],
            "inputs":[[[1,0,0],[0,1,0],[1,1,0]]]}),
            json!([[[0, 0, 1], [0, 1, 0], [0, 1, 1]]]),
        ),
        1 => (
            json!({"examples":[
            {"input":[[0,0,0,0],[2,2,0,0],[0,2,0,0],[0,0,0,0]],"output":[[0,0,0,0],[0,0,2,2],[0,0,0,2],[0,0,0,0]]},
            {"input":[[3,0,0,0],[3,3,0,0],[0,0,0,0],[0,0,0,0]],"output":[[0,0,3,0],[0,0,3,3],[0,0,0,0],[0,0,0,0]]}],
            "inputs":[[[0,1,0,0],[1,1,0,0],[1,0,0,0],[0,0,0,0]]]}),
            json!([[[0, 0, 0, 1], [0, 0, 1, 1], [0, 0, 1, 0], [0, 0, 0, 0]]]),
        ),
        _ => (
            json!({"examples":[
            {"input":[[2,2,2],[2,0,2],[2,2,2]],"output":[[2,2,2],[2,2,2],[2,2,2]]},
            {"input":[[0,0,0,0],[0,3,3,3],[0,3,0,3],[0,3,3,3]],"output":[[0,0,0,0],[0,3,3,3],[0,3,3,3],[0,3,3,3]]}],
            "inputs":[[[1,1,1,0],[1,0,1,0],[1,1,1,0],[0,0,0,0]]]}),
            json!([[[1, 1, 1, 0], [1, 1, 1, 0], [1, 1, 1, 0], [0, 0, 0, 0]]]),
        ),
    }
}
pub(super) fn public(c: &Corridor, id: &str, nodes: &[Value], restored: bool) -> Value {
    let recovered = recovered_nodes(nodes);
    let mut entities = vec![
        json!({"id":"bell","name":"归航钟","kind":"bell","position":{"x":BELL.0,"y":BELL.1},"completed":restored,"locked":false}),
        json!({"id":"guide","name":"艾琳","kind":"guide","position":{"x":GUIDE.0,"y":GUIDE.1},"completed":c.gifted,"locked":false}),
        json!({"id":"garden","name":"回声花圃","kind":"garden","position":{"x":GARDEN.0,"y":GARDEN.1},"completed":c.garden.growth>=2,"locked":false}),
        json!({"id":"campfire","name":"营火","kind":"campfire","position":{"x":CAMPFIRE.0,"y":CAMPFIRE.1},"completed":false,"locked":false}),
    ];
    for i in 0..3 {
        let locked = nodes[i]["unlocked"] != true;
        entities.push(json!({"id":format!("seal-{i}"),"name":TITLES[i],"kind":"seal","position":{"x":SEALS[i].0,"y":SEALS[i].1},"completed":c.seals[i],"locked":locked}));
        entities.push(json!({"id":format!("gate-{i}"),"name":NODES[i].1,"kind":"gate","position":{"x":GATES[i].0,"y":GATES[i].1},"completed":recovered[i],"locked":locked}));
    }
    entities.extend(camp::entities(c, nodes));
    entities.extend(optics::entities(&c.optics));
    let challenge=c.active.map(|i|json!({"id":format!("{id}:seal-v1:{i}"),"title":TITLES[i],"kind":"arc","pack":"geb-seals",
        "prompt":"这是一处可选的观察练习。比较两次变化，在空白石板上补出第三次变化；也可以暂时放下石板，直接探索回声门。",
        "data":puzzle(i).0,"state":{},"attempts":c.attempts[i],"evaluation_label":"GEB_NATIVE","hint_level":0}));
    let current = recovered.iter().position(|v| !*v);
    let objective = match current {
        _ if !c.optics.restored => "北边检修栈桥的航灯熄了。打开光源，转动三面镜子，把光送进岸边的接收器。观察亮面和黑色背板，沿着光束找下一步。".into(),
        _ if ferry::public(c)["phase"] != "returned" => "灯已修好。去西侧码头驾驶小艇，找到西北礁湾的勘测艇，减速系上拖缆，再带它回到航灯下靠泊。".into(),
        Some(2) => "进入归航核心，找回最后一段回声，再回营地敲响归航钟。".into(),
        Some(i) => format!(
            "走进{}，观察行动留下的变化。找回信标，就能接通下一段木桥；石碑可以留待闲暇时研究。",
            NODES[i].1
        ),
        None if restored => "归航钟已经响起。远征完成，可以重访各岛继续深入。".into(),
        None => "三段回声已经齐备。沿接通的木桥回营地，敲响归航钟。".into(),
    };
    let player = if c.ferry.aboard {
        let (x, y) = ferry::position(&c.ferry);
        json!({"x":x,"y":y})
    } else {
        c.position
            .map(|p| json!(p))
            .unwrap_or_else(|| json!({"x":c.x,"y":c.y}))
    };
    json!({"seq":c.seq,"player":player,"tiles":tiles(recovered,c.optics.restored),"entities":entities,
        "seals":c.seals,"active":challenge,"journal":c.journal,"objective":objective,
        "optics":optics::public(&c.optics),
        "ferry":ferry::public(c),"navigation":ferry::navigation(),
        "bridges":[recovered[0],recovered[1]],"restored":restored,"community":camp::public(c,nodes),
        "life":{"day":c.day,"phase":if c.steps_today<18 {"morning"} else if c.steps_today<42 {"afternoon"} else {"evening"},
            "garden":c.garden,"flowers":c.flowers,"gifted":c.gifted,"improvements":c.projects.built,
            "objective":if c.gifted {"艾琳把你送的回声花放在了小屋门口。"} else if c.projects.built[1] {"花架已搭好，种花浇水后过夜一次就能采摘，再把花送给艾琳。"} else {"种一朵回声花，浇水照料两天，再把它送给艾琳。"}}})
}

async fn trial(State(app): State<App>) -> ApiResult {
    let id = format!("trial_{}", Uuid::new_v4().simple());
    let token = Uuid::new_v4().to_string();
    let mut store = app.arcade.store.lock().map_err(|_| internal())?;
    let tx = store.conn.transaction().map_err(|_| internal())?;
    tx.execute("INSERT INTO journeys(id) VALUES(?1)", [&id])
        .map_err(|_| internal())?;
    tx.execute(
        "INSERT INTO corridors(id,token,state) VALUES(?1,?2,?3)",
        params![
            id,
            token,
            serde_json::to_string(&Corridor::default()).map_err(|_| internal())?
        ],
    )
    .map_err(|_| internal())?;
    tx.commit().map_err(|_| internal())?;
    Ok(Json(
        json!({"id":id,"token":token,"state":snapshot(&store,&id,true,app.arcade.ready())?}),
    ))
}
async fn enter(State(app): State<App>, Path(id): Path<String>, headers: HeaderMap) -> ApiResult {
    let portal = authorize_guild(&app, &id, &headers)?;
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    let state = snapshot(&store, &id, portal, app.arcade.ready())?;
    if ["GUILD", "RUNES"].iter().any(|s| state["phase"] == *s) {
        return Err(ApiError(422, "先交回航路拓印，再进入异律回廊".into()));
    }
    if load(&store, &id)?.is_none() {
        let c = Corridor::default();
        store
            .conn
            .execute(
                "INSERT INTO corridors(id,state) VALUES(?1,?2)",
                params![id, serde_json::to_string(&c).map_err(|_| internal())?],
            )
            .map_err(|_| internal())?;
    }
    Ok(Json(snapshot(&store, &id, portal, app.arcade.ready())?))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    observation_seq: u64,
    action: CorridorAction,
}
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
enum CorridorAction {
    Move {
        dx: i32,
        dy: i32,
    },
    Walk {
        dx: f64,
        dy: f64,
        dt_ms: u32,
    },
    Board,
    Helm {
        throttle: f64,
        steer: f64,
        dt_ms: u32,
    },
    Tow {
        attach: bool,
    },
    Moor,
    Interact {
        entity_id: String,
    },
    Submit {
        answer: Value,
    },
    Leave,
    Tend {
        task: String,
    },
    Rest,
    Gift,
    Build {
        project: usize,
    },
    Rotate {
        mirror: usize,
        delta: i32,
    },
}
fn step(
    c: &mut Corridor,
    action: &CorridorAction,
    nodes: &[Value],
    ready: bool,
) -> Result<(String, Option<String>), ApiError> {
    if c.ferry.aboard
        && !matches!(
            action,
            CorridorAction::Helm { .. } | CorridorAction::Tow { .. } | CorridorAction::Moor
        )
    {
        return Err(ApiError(422, "先把船靠回码头，再下船探索".into()));
    }
    let mut enter = None;
    let message = match action {
        CorridorAction::Board => ferry::board(c)?,
        CorridorAction::Helm {
            throttle,
            steer,
            dt_ms,
        } => ferry::helm(c, *throttle, *steer, *dt_ms)?,
        CorridorAction::Tow { attach } => ferry::tow(c, *attach)?,
        CorridorAction::Moor => ferry::moor(c)?,
        CorridorAction::Walk { dx, dy, dt_ms } => {
            motion::walk(c, nodes, *dx, *dy, *dt_ms)?;
            String::new()
        }
        CorridorAction::Move { dx, dy } => {
            if c.active.is_some() || !matches!((*dx, *dy), (0, 1) | (0, -1) | (1, 0) | (-1, 0)) {
                return Err(ApiError(422, "请先离开石碑；每次只能移动一格".into()));
            }
            if c.position.is_some() {
                motion::legacy_step(c, nodes, *dx, *dy)?;
                c.seq += 1;
                return Ok((String::new(), None));
            }
            let (x, y) = (c.x + dx, c.y + dy);
            let map = tiles(recovered_nodes(nodes), c.optics.restored);
            let occupied = SEALS
                .iter()
                .chain(GATES.iter())
                .chain(std::iter::once(&BELL))
                .chain([GUIDE, GARDEN, CAMPFIRE].iter())
                .chain(optics::POSITIONS.iter())
                .any(|p| *p == (x, y));
            if !(0..16).contains(&x)
                || !(0..12).contains(&y)
                || map[y as usize][x as usize] != 3
                || occupied
            {
                return Err(ApiError(
                    422,
                    "前方没有可以落脚的道路。取回回声后，断桥会重新接通。".into(),
                ));
            }
            c.x = x;
            c.y = y;
            c.steps_today = c.steps_today.saturating_add(1);
            String::new()
        }
        CorridorAction::Interact { entity_id } => {
            if c.active.is_some() {
                return Err(ApiError(422, "先完成或离开当前石碑".into()));
            }
            if optics::owns(entity_id) {
                optics::interact(c, entity_id)?
            } else if let Some(index) = entity_id.strip_prefix("find-") {
                let i = index
                    .parse::<usize>()
                    .map_err(|_| ApiError(422, "未知材料".into()))?;
                camp::gather(c, nodes, i)?
            } else if entity_id == "guide" && near(c, GUIDE) {
                if c.projects.built[2] {
                    "艾琳：灯亮了，花也开了。我会守着这片湖，等你和远征队回家。".into()
                } else if c.gifted && nodes.iter().any(|n| n["recovered"] == true) {
                    "艾琳：你的花我一直照料着。新回声带来了远征队的来信，一起看看营地手账吧，还有一些东西等着我们修好。".into()
                } else if c.gifted {
                    "艾琳：花已经摆在门口了，远远就能看见。你去探索吧，我会照看营地，等你回来。"
                        .into()
                } else if c.flowers > 0 {
                    "艾琳：这朵花开得真好。愿意把它送给我吗？我想把它摆在小屋门口，让归来的人一眼就能看见。".into()
                } else if nodes.iter().any(|n| n["recovered"] == true) {
                    "艾琳：我听见桥那头的鸟叫了。你带回的回声，正在让岛屿重新苏醒。累了就在营火边歇一晚，花圃也等着你呢。".into()
                } else {
                    "艾琳：欢迎来到回声湖。直接去回声门看看吧，把一次行动的前后画面收进手账，我们回来一起研究。石碑是闲暇时的观察练习；想歇一会儿，也可以种下回声花。".into()
                }
            } else if entity_id == "garden" && near(c, GARDEN) {
                if c.garden.growth >= 2 {
                    "花开了。可以采下一朵回声花，送给营地里的艾琳。".into()
                } else if c.garden.watered {
                    "泥土湿润，今天已经浇过水了。休息到明天，看看花的新变化。".into()
                } else if c.garden.planted {
                    "幼苗舒展着叶子。给它浇一点水，再去营火边休息吧。".into()
                } else {
                    "这块小花圃属于你。工具篮里有回声花种子，随时可以播种。".into()
                }
            } else if entity_id == "campfire" && near(c, CAMPFIRE) {
                "营火噼啪作响。可以在这里休息到明天；浇过水的花会生长，航路与门内进度都会保留。"
                    .into()
            } else if entity_id == "bell" {
                at_bell(c)?;
                "归航钟只会回应完整的三段回声。".into()
            } else {
                let (kind, index) = entity_id
                    .split_once('-')
                    .ok_or_else(|| ApiError(422, "未知机关".into()))?;
                let i = index
                    .parse::<usize>()
                    .ok()
                    .filter(|i| *i < 3)
                    .ok_or_else(|| ApiError(422, "未知机关".into()))?;
                if nodes[i]["unlocked"] != true {
                    return Err(ApiError(422, "先恢复前一座岛的回声".into()));
                }
                match kind {
                    "seal" if near(c, SEALS[i]) => {
                        if c.seals[i] {
                            "石碑已经亮起，这份纹样可以留给营地修复。回声门随时等待你。".into()
                        } else {
                            c.active = Some(i);
                            "研究两组刻痕，找出相同的变化。这是可选练习，暂时放下也能走进回声门。"
                                .into()
                        }
                    }
                    "gate" => {
                        can_enter(c, i)?;
                        if !ready {
                            return Err(ApiError(
                                503,
                                "回声门暂时无法响应。营地与观察练习仍可探索，已有进度会保留。"
                                    .into(),
                            ));
                        }
                        enter = Some(NODES[i].0.into());
                        "穿过回声门。门后的规律，需要重新发现。".into()
                    }
                    _ => return Err(ApiError(422, "请先走近这处机关".into())),
                }
            }
        }
        CorridorAction::Submit { answer } => {
            let i = c
                .active
                .ok_or_else(|| ApiError(422, "先走近石碑并与它交互".into()))?;
            c.attempts[i] = c.attempts[i].saturating_add(1);
            if *answer == puzzle(i).1 {
                c.seals[i] = true;
                c.active = None;
                let note = format!(
                    "{}亮起，你把观察到的纹样记进手账。它可以用于营地修复，回声门仍有自己的规律。",
                    TITLES[i]
                );
                c.journal.push(note.clone());
                note
            } else {
                "刻痕还没有呼应。再比较两组示例中的位置、形状和空白，石碑允许你继续尝试。".into()
            }
        }
        CorridorAction::Leave => {
            c.active = None;
            "暂时放下石板，回到回廊。".into()
        }
        CorridorAction::Tend { task } => {
            if c.active.is_some() || !near(c, GARDEN) {
                return Err(ApiError(422, "先走近营地的回声花圃".into()));
            }
            match task.as_str() {
                "plant" if !c.garden.planted => {
                    c.garden = Garden {
                        planted: true,
                        ..Garden::default()
                    };
                    "你把一颗回声花种子埋进土里。再浇一点水，它就能在明天生长。".into()
                }
                "water" if c.garden.planted && !c.garden.watered && c.garden.growth < 2 => {
                    c.garden.watered = true;
                    "水珠落进泥土。今天的照料完成了，可以去探索，也可以在营火边休息。".into()
                }
                "harvest" if c.garden.growth >= 2 => {
                    c.garden = Garden::default();
                    c.flowers = c.flowers.saturating_add(1);
                    "你采下了一朵回声花。花圃可以重新播种，艾琳就在旁边。".into()
                }
                _ => {
                    return Err(ApiError(
                        422,
                        "花圃现在不需要这个操作。查看它的状态再试试。".into(),
                    ))
                }
            }
        }
        CorridorAction::Rest => {
            if c.active.is_some() || !near(c, CAMPFIRE) {
                return Err(ApiError(422, "先走到营火边，才能休息到明天".into()));
            }
            c.day = c.day.saturating_add(1);
            c.steps_today = 0;
            if c.garden.planted && c.garden.watered {
                c.garden.growth =
                    (c.garden.growth + if c.projects.built[1] { 2 } else { 1 }).min(2);
            }
            c.garden.watered = false;
            if c.garden.growth >= 2 {
                format!(
                    "春日，第 {} 天。鸟鸣叫醒了营地，你照料的回声花开了。",
                    c.day
                )
            } else {
                format!("春日，第 {} 天。营火熄成暖炭，新的一天开始了。", c.day)
            }
        }
        CorridorAction::Build { project } => camp::build(c, nodes, *project)?,
        CorridorAction::Rotate { mirror, delta } => optics::rotate(c, *mirror, *delta)?,
        CorridorAction::Gift => {
            if c.active.is_some() || !near(c, GUIDE) {
                return Err(ApiError(422, "先走到艾琳身旁".into()));
            }
            if c.gifted {
                "艾琳：你送的花还在门口，每天我都会照料它。".into()
            } else if c.flowers == 0 {
                return Err(ApiError(422, "先在花圃种出并采下一朵回声花".into()));
            } else {
                c.flowers -= 1;
                c.gifted = true;
                let note =
                    "艾琳把你送的回声花栽进小屋门前的花盆。营地多了一抹属于你的颜色。".to_string();
                c.journal.push(note.clone());
                note
            }
        }
    };
    c.seq += 1;
    Ok((message, enter))
}
async fn actions(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(req): Json<Request>,
) -> ApiResult {
    let portal = authorize_guild(&app, &id, &headers)?;
    let store = app.arcade.store.lock().map_err(|_| internal())?;
    let state = snapshot(&store, &id, portal, app.arcade.ready())?;
    let mut c = load(&store, &id)?.ok_or_else(|| ApiError(422, "先进入异律回廊".into()))?;
    if c.seq != req.observation_seq {
        return Err(ApiError(409, "回廊位置已变化，请刷新后重试".into()));
    }
    let (message, enter_game_id) = step(
        &mut c,
        &req.action,
        state["nodes"].as_array().unwrap(),
        app.arcade.ready(),
    )?;
    save(&store, &id, &c)?;
    Ok(Json(
        json!({"state":snapshot(&store,&id,portal,app.arcade.ready())?,"message":message,"enter_game_id":enter_game_id}),
    ))
}
pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/api/v1/arc3/trials", post(trial))
        .route("/api/v1/arc3/journeys/{id}/corridor", post(enter))
        .route("/api/v1/arc3/journeys/{id}/corridor/actions", post(actions))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn nodes(recovered: usize) -> Vec<Value> {
        (0..3)
            .map(|i| json!({"unlocked":i<=recovered,"recovered":i<recovered}))
            .collect()
    }
    fn walk(c: &mut Corridor, target: (i32, i32), nodes: &[Value]) {
        let mut queue = std::collections::VecDeque::from([(c.clone(), Vec::new())]);
        let mut seen = HashSet::new();
        let path = loop {
            let (at, path) = queue.pop_front().expect("reachable island landmark");
            if near(&at, target) {
                break path;
            }
            for (dx, dy) in [(0, -1), (-1, 0), (1, 0), (0, 1)] {
                let mut next = at.clone();
                if step(&mut next, &CorridorAction::Move { dx, dy }, nodes, true).is_ok()
                    && seen.insert((next.x, next.y))
                {
                    let mut path = path.clone();
                    path.push((dx, dy));
                    queue.push_back((next, path));
                }
            }
        };
        for (dx, dy) in path {
            step(c, &CorridorAction::Move { dx, dy }, nodes, true).unwrap();
        }
    }
    #[test]
    fn maintenance_pier_light_is_physical_persistent_and_independent_of_native_progress() {
        let mut c = Corridor::default();
        let n = nodes(0);
        let interact = |id: &str| CorridorAction::Interact {
            entity_id: id.into(),
        };
        let initial = public(&c, "optics-fixture", &n, false);
        assert_eq!(initial["optics"]["powered"], false);
        assert_eq!(initial["optics"]["mirrors"], json!([0, 0, 2]));
        assert_eq!(initial["tiles"][2][0], 2);
        walk(&mut c, optics::SOURCE, &n);
        step(&mut c, &interact("lamp-source"), &n, false).unwrap();
        assert_eq!(
            public(&c, "fixture", &n, false)["optics"]["hit"],
            "mirror-0"
        );
        for (mirror, delta, times) in [(0, -1, 1), (1, 1, 2), (2, -1, 1)] {
            walk(&mut c, optics::MIRRORS[mirror], &n);
            for _ in 0..times {
                step(&mut c, &CorridorAction::Rotate { mirror, delta }, &n, false).unwrap();
            }
        }
        let solved = public(&c, "fixture", &n, false);
        assert_eq!(solved["optics"]["lit"], true);
        assert_eq!(solved["optics"]["restored"], true);
        assert_eq!(solved["optics"]["turns"], 4);
        assert_eq!(solved["optics"]["aligned"], 3);
        assert_eq!(solved["tiles"][2][0], 3);
        assert_eq!(solved["tiles"][3][0], 3);
        assert_eq!(solved["seals"], json!([false, false, false]));
        assert_eq!(solved["bridges"], json!([false, false]));
        assert_eq!(solved["restored"], false);
        assert_eq!(c.projects.built, [false; 3]);
        assert_eq!(c.journal.len(), 2);
        assert_ne!(solved["objective"], initial["objective"]);
        assert!(solved["active"].is_null());

        // A saved latch opens the pier, but a live broken beam goes dark.
        step(&mut c, &interact("mirror-2"), &n, false).unwrap();
        c = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        let dark = public(&c, "fixture", &n, false);
        assert_eq!(dark["optics"]["lit"], false);
        assert_eq!(dark["optics"]["restored"], true);
        assert_eq!(dark["tiles"][2][0], 3);
        step(
            &mut c,
            &CorridorAction::Rotate {
                mirror: 2,
                delta: -1,
            },
            &n,
            false,
        )
        .unwrap();
        assert_eq!(public(&c, "fixture", &n, false)["optics"]["lit"], true);
        assert_eq!(c.journal.len(), 2);
        walk(&mut c, optics::SOURCE, &n);
        step(&mut c, &interact("lamp-source"), &n, false).unwrap();
        let off = public(&c, "fixture", &n, false);
        assert_eq!(off["optics"]["segments"], json!([]));
        assert_eq!(off["optics"]["lit"], false);
        assert_eq!(off["optics"]["restored"], true);
        // Opening the local pier must not create a walkable shortcut to island two.
        for y in 0..12 {
            assert_ne!(off["tiles"][y][6], 3);
        }
    }

    #[test]
    fn optics_rejects_remote_invalid_and_stone_study_actions_without_mutating_state() {
        let mut c = Corridor::default();
        let n = nodes(0);
        for action in [
            CorridorAction::Interact {
                entity_id: "lamp-source".into(),
            },
            CorridorAction::Interact {
                entity_id: "dock-lamp".into(),
            },
            CorridorAction::Interact {
                entity_id: "mirror-0".into(),
            },
            CorridorAction::Rotate {
                mirror: 0,
                delta: 1,
            },
            CorridorAction::Rotate {
                mirror: 3,
                delta: 1,
            },
            CorridorAction::Rotate {
                mirror: usize::MAX,
                delta: 1,
            },
            CorridorAction::Rotate {
                mirror: 0,
                delta: 0,
            },
            CorridorAction::Rotate {
                mirror: 0,
                delta: i32::MIN,
            },
        ] {
            let before = serde_json::to_value(&c).unwrap();
            assert!(step(&mut c, &action, &n, true).is_err());
            assert_eq!(serde_json::to_value(&c).unwrap(), before);
        }
        walk(&mut c, optics::MIRRORS[0], &n);
        let before = serde_json::to_value(&c).unwrap();
        let into_mirror = CorridorAction::Move {
            dx: optics::MIRRORS[0].0 - c.x,
            dy: optics::MIRRORS[0].1 - c.y,
        };
        assert!(step(&mut c, &into_mirror, &n, true).is_err());
        assert_eq!(serde_json::to_value(&c).unwrap(), before);
        c.active = Some(0);
        let before = serde_json::to_value(&c).unwrap();
        assert!(step(
            &mut c,
            &CorridorAction::Rotate {
                mirror: 0,
                delta: -1
            },
            &n,
            true
        )
        .is_err());
        assert_eq!(serde_json::to_value(&c).unwrap(), before);
        assert!(serde_json::from_value::<CorridorAction>(json!({
            "type":"rotate","mirror":0,"delta":1,"restored":true
        }))
        .is_err());
    }

    #[test]
    fn camp_projects_link_exploration_and_gardening_without_fabricating_signals() {
        let mut c = Corridor::default();
        let n = nodes(0);
        let action = |i| CorridorAction::Interact {
            entity_id: format!("find-{i}"),
        };
        assert!(step(&mut c, &action(0), &n, true).is_err());
        assert!(step(
            &mut c,
            &CorridorAction::Build {
                project: usize::MAX
            },
            &n,
            true
        )
        .is_err());
        walk(&mut c, camp::FINDS[0], &n);
        step(&mut c, &action(0), &n, true).unwrap();
        step(&mut c, &action(0), &n, true).unwrap();
        walk(&mut c, GUIDE, &n);
        let before = serde_json::to_value(&c).unwrap();
        assert!(step(&mut c, &CorridorAction::Build { project: 0 }, &n, true).is_err());
        assert_eq!(serde_json::to_value(&c).unwrap(), before);
        walk(&mut c, SEALS[0], &n);
        step(
            &mut c,
            &CorridorAction::Interact {
                entity_id: "seal-0".into(),
            },
            &n,
            true,
        )
        .unwrap();
        step(
            &mut c,
            &CorridorAction::Submit {
                answer: puzzle(0).1,
            },
            &n,
            true,
        )
        .unwrap();
        // Being ready never bypasses the physical hand-in.
        walk(&mut c, BELL, &n);
        assert!(step(&mut c, &CorridorAction::Build { project: 0 }, &n, true).is_err());
        walk(&mut c, GUIDE, &n);
        step(&mut c, &CorridorAction::Build { project: 0 }, &n, true).unwrap();
        assert!(step(&mut c, &CorridorAction::Build { project: 0 }, &n, true).is_err());
        assert_eq!(
            public(&c, "fixture", &n, false)["bridges"],
            json!([false, false])
        );
        assert_eq!(
            public(&c, "fixture", &n, false)["community"]["letters"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        // Saved native checkpoints are supplied as fixtures, not claimed as played wins.
        let n = nodes(1);
        walk(&mut c, camp::FINDS[1], &n);
        step(&mut c, &action(1), &n, true).unwrap();
        walk(&mut c, GUIDE, &n);
        assert!(step(&mut c, &CorridorAction::Build { project: 1 }, &n, true).is_err());
        c.flowers = 1;
        let before = serde_json::to_value(&c).unwrap();
        assert!(step(
            &mut c,
            &CorridorAction::Build { project: 1 },
            &nodes(0),
            true
        )
        .is_err());
        assert_eq!(serde_json::to_value(&c).unwrap(), before);
        step(&mut c, &CorridorAction::Build { project: 1 }, &n, true).unwrap();
        assert_eq!(c.flowers, 0);
        assert!(step(&mut c, &CorridorAction::Build { project: 1 }, &n, true).is_err());
        c = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        walk(&mut c, GARDEN, &n);
        for task in ["plant", "water"] {
            step(
                &mut c,
                &CorridorAction::Tend { task: task.into() },
                &n,
                true,
            )
            .unwrap();
        }
        walk(&mut c, CAMPFIRE, &n);
        step(&mut c, &CorridorAction::Rest, &n, true).unwrap();
        assert_eq!(c.garden.growth, 2);
        let n = nodes(2);
        walk(&mut c, camp::FINDS[2], &n);
        step(&mut c, &action(2), &n, true).unwrap();
        walk(&mut c, GUIDE, &n);
        assert!(step(&mut c, &CorridorAction::Build { project: 2 }, &n, true).is_err());
        step(
            &mut c,
            &CorridorAction::Build { project: 2 },
            &nodes(3),
            true,
        )
        .unwrap();
        assert_eq!(c.projects.built, [true; 3]);
        assert_eq!(
            public(&c, "fixture", &nodes(3), false)["community"]["letters"]
                .as_array()
                .unwrap()
                .len(),
            4
        );
        assert_eq!(public(&c, "fixture", &nodes(3), false)["restored"], false); // Bell remains a separate action.
    }
    #[test]
    fn camp_garden_requires_water_and_rest_and_keeps_adventure_independent() {
        let mut c = Corridor::default();
        let n = nodes(0);
        let tend = |task: &str| CorridorAction::Tend { task: task.into() };
        assert!(step(&mut c, &tend("plant"), &n, true).is_err());
        assert!(step(&mut c, &CorridorAction::Rest, &n, true).is_err());
        walk(&mut c, GARDEN, &n);
        step(&mut c, &tend("plant"), &n, true).unwrap();
        assert!(step(&mut c, &tend("harvest"), &n, true).is_err());
        walk(&mut c, CAMPFIRE, &n);
        step(&mut c, &CorridorAction::Rest, &n, true).unwrap();
        assert_eq!(c.garden.growth, 0); // Dry soil does not advance.
        for growth in 1..=2 {
            walk(&mut c, GARDEN, &n);
            step(&mut c, &tend("water"), &n, true).unwrap();
            assert!(step(&mut c, &tend("water"), &n, true).is_err());
            walk(&mut c, CAMPFIRE, &n);
            step(&mut c, &CorridorAction::Rest, &n, true).unwrap();
            assert_eq!(c.garden.growth, growth);
            assert!(!c.garden.watered);
            c = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        }
        walk(&mut c, GARDEN, &n);
        step(&mut c, &tend("harvest"), &n, true).unwrap();
        assert_eq!(c.flowers, 1);
        assert!(!c.garden.planted);
        walk(&mut c, GUIDE, &n);
        step(&mut c, &CorridorAction::Gift, &n, true).unwrap();
        step(&mut c, &CorridorAction::Gift, &n, true).unwrap();
        assert!(c.gifted);
        assert_eq!(c.flowers, 0);
        assert_eq!(c.journal.len(), 2); // Gift is idempotent.
        assert_eq!(c.seals, [false; 3]);
        let state = public(&c, "fixture", &n, false);
        assert_eq!(state["bridges"], json!([false, false]));
        assert_eq!(state["life"]["day"], 4);
    }
    #[test]
    fn old_corridor_saves_gain_a_fresh_camp_without_losing_position_or_seals() {
        let mut saved = serde_json::to_value(Corridor::default()).unwrap();
        let obj = saved.as_object_mut().unwrap();
        for field in [
            "day",
            "steps_today",
            "garden",
            "flowers",
            "gifted",
            "projects",
            "optics",
        ] {
            obj.remove(field);
        }
        obj.insert("x".into(), json!(9));
        obj.insert("seals".into(), json!([true, true, false]));
        let c: Corridor = serde_json::from_value(saved).unwrap();
        assert_eq!(c.x, 9);
        assert_eq!(c.seals, [true, true, false]);
        assert_eq!(c.day, 1);
        assert!(!c.garden.planted);
        assert!(!c.gifted);
        assert_eq!(c.projects.built, [false; 3]);
        assert_eq!(optics::public(&c.optics)["mirrors"], json!([0, 0, 2]));
        assert_eq!(optics::public(&c.optics)["restored"], false);
    }
    #[test]
    fn playable_route_keeps_optional_seals_separate_from_native_checkpoints() {
        let mut c = Corridor::default();
        for i in 0..3 {
            let n = nodes(i);
            walk(&mut c, GATES[i], &n);
            assert!(can_enter(&c, i).is_ok());
            walk(&mut c, SEALS[i], &n);
            step(
                &mut c,
                &CorridorAction::Interact {
                    entity_id: format!("seal-{i}"),
                },
                &n,
                true,
            )
            .unwrap();
            let before = (c.x, c.y, c.seq);
            assert!(step(&mut c, &CorridorAction::Move { dx: 1, dy: 0 }, &n, true).is_err());
            assert_eq!((c.x, c.y, c.seq), before);
            step(
                &mut c,
                &CorridorAction::Submit { answer: json!([]) },
                &n,
                true,
            )
            .unwrap();
            assert!(!c.seals[i]);
            assert_eq!(c.active, Some(i));
            let shown = public(&c, "fixture", &n, false);
            assert!(shown["active"]["answer"].is_null());
            step(
                &mut c,
                &CorridorAction::Submit {
                    answer: puzzle(i).1,
                },
                &n,
                true,
            )
            .unwrap();
            assert_eq!(c.attempts[i], 2);
            assert!(c.seals[i]);
            assert!(c.active.is_none());
            walk(&mut c, GATES[i], &n);
            assert!(step(
                &mut c,
                &CorridorAction::Interact {
                    entity_id: format!("gate-{i}")
                },
                &n,
                false
            )
            .is_err());
            let (_, enter) = step(
                &mut c,
                &CorridorAction::Interact {
                    entity_id: format!("gate-{i}"),
                },
                &n,
                true,
            )
            .unwrap();
            assert_eq!(enter.as_deref(), Some(NODES[i].0));
            if i < 2 {
                let before = public(&c, "fixture", &n, false);
                assert_eq!(before["bridges"][i], false);
                let after = public(&c, "fixture", &nodes(i + 1), false);
                assert_eq!(after["bridges"][i], true);
            }
            // Simulate a saved/reloaded corridor between native checkpoints.
            c = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        }
        assert!(at_bell(&c).is_err());
        walk(&mut c, BELL, &nodes(3));
        at_bell(&c).unwrap();
        assert_eq!(c.seals, [true; 3]);
        assert_eq!(c.journal.len(), 4);
    }
    #[test]
    fn all_three_doors_can_be_entered_without_solving_optional_seals() {
        let mut c = Corridor::default();
        for i in 0..3 {
            let n = nodes(i);
            walk(&mut c, GATES[i], &n);
            let (_, entered) = step(
                &mut c,
                &CorridorAction::Interact {
                    entity_id: format!("gate-{i}"),
                },
                &n,
                true,
            )
            .unwrap();
            assert_eq!(entered.as_deref(), Some(NODES[i].0));
            assert_eq!(c.seals, [false; 3]);
            assert_eq!(
                public(&c, "fixture", &n, false)["bridges"],
                json!([i > 0, i > 1])
            );
        }
        c.active = Some(2);
        assert!(can_enter(&c, 2).is_err());
    }

    #[test]
    fn water_remote_gates_and_out_of_order_seals_cannot_be_bypassed() {
        let mut c = Corridor::default();
        let n = nodes(0);
        for action in [
            CorridorAction::Move { dx: 99, dy: 0 },
            CorridorAction::Move {
                dx: i32::MAX,
                dy: 0,
            },
            CorridorAction::Interact {
                entity_id: "seal-1".into(),
            },
            CorridorAction::Interact {
                entity_id: "gate-0".into(),
            },
            CorridorAction::Submit {
                answer: puzzle(0).1,
            },
        ] {
            assert!(step(&mut c, &action, &n, true).is_err());
            assert_eq!(c.seq, 0);
        }
        for _ in 0..3 {
            step(&mut c, &CorridorAction::Move { dx: 1, dy: 0 }, &n, true).unwrap();
        }
        assert!(step(&mut c, &CorridorAction::Move { dx: 1, dy: 0 }, &n, true).is_err());
        assert_eq!((c.x, c.y), (5, 9));
        step(
            &mut c,
            &CorridorAction::Move { dx: 1, dy: 0 },
            &nodes(1),
            true,
        )
        .unwrap();
        assert_eq!((c.x, c.y), (6, 9));
    }
}
