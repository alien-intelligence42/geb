//! A local rescue voyage. Inputs, current, collision and the tow are simulated
//! here; no boat pose or rescue outcome is accepted from the browser.
use super::*;

const HOME: (f64, f64) = (-1.2, 2.0);
const TARGET: (f64, f64) = (-16.0, -29.0);
const BOAT_RADIUS: f64 = 0.45;
const SKIFF_RADIUS: f64 = 0.4;
const TOW_LENGTH: f64 = 1.65;
const MAX_SPEED: f64 = 1.25;
const TOW_SPEED: f64 = 0.85;
const REVERSE_SPEED: f64 = 0.65;
const MANEUVER_SPEED: f64 = 0.45;
const ATTACH_REACH: f64 = 1.9;
const MOOR_REACH: f64 = 1.5;

#[derive(Clone, Copy, Serialize)]
struct Rock {
    id: &'static str,
    x: f64,
    y: f64,
    r: f64,
}
const ROCKS: [Rock; 3] = [
    Rock {
        id: "central-shoal",
        x: -9.0,
        y: -16.0,
        r: 3.6,
    },
    Rock {
        id: "east-shoal",
        x: -3.0,
        y: -12.0,
        r: 2.0,
    },
    Rock {
        id: "west-shoal",
        x: -17.0,
        y: -17.0,
        r: 3.0,
    },
];
#[derive(Clone, Copy, Serialize)]
struct Rect {
    min_x: f64,
    max_x: f64,
    min_y: f64,
    max_y: f64,
}
const BOUNDS: Rect = Rect {
    min_x: -24.0,
    max_x: 9.0,
    min_y: -38.0,
    max_y: 6.0,
};
#[derive(Clone, Copy, Serialize)]
struct Land {
    id: &'static str,
    #[serde(flatten)]
    bounds: Rect,
}
// These rectangles cover the existing first and second islands within the bay.
// The lookout already exists whenever boarding is permitted.
const LAND: [Land; 5] = [
    Land {
        id: "maintenance-pier",
        bounds: Rect {
            min_x: 0.5,
            max_x: 5.5,
            min_y: 0.5,
            max_y: 4.5,
        },
    },
    Land {
        id: "lookout",
        bounds: Rect {
            min_x: -0.5,
            max_x: 0.5,
            min_y: 1.5,
            max_y: 3.5,
        },
    },
    Land {
        id: "camp",
        bounds: Rect {
            min_x: 0.5,
            max_x: 5.5,
            min_y: 4.5,
            max_y: 10.5,
        },
    },
    Land {
        id: "island-two",
        bounds: Rect {
            min_x: 7.5,
            max_x: 10.5,
            min_y: 4.5,
            max_y: 9.5,
        },
    },
    Land {
        id: "island-two-shore",
        bounds: Rect {
            min_x: 6.5,
            max_x: 7.5,
            min_y: 5.5,
            max_y: 8.5,
        },
    },
];

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Phase {
    Moored,
    Outbound,
    Towing,
    Returned,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
struct Body {
    x: f64,
    y: f64,
    heading: f64,
    vx: f64,
    vy: f64,
    turn_rate: f64,
}
impl Body {
    fn new((x, y): (f64, f64)) -> Self {
        Self {
            x,
            y,
            heading: 0.0,
            vx: 0.0,
            vy: 0.0,
            turn_rate: 0.0,
        }
    }
    fn speed(&self) -> f64 {
        self.vx.hypot(self.vy)
    }
    fn distance(&self, p: (f64, f64)) -> f64 {
        (self.x - p.0).hypot(self.y - p.1)
    }
    fn at(&self) -> (f64, f64) {
        (self.x, self.y)
    }
}
#[derive(Clone, Serialize, Deserialize)]
struct Skiff {
    #[serde(flatten)]
    body: Body,
    attached: bool,
    recovered: bool,
}
#[derive(Clone, Serialize, Deserialize)]
struct TrackPoint {
    x: f64,
    y: f64,
    leg: Phase,
}
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Ferry {
    phase: Phase,
    pub(super) aboard: bool,
    boat: Body,
    skiff: Skiff,
    elapsed: f64,
    distance: f64,
    collisions: u32,
    route: Vec<TrackPoint>,
    #[serde(default)]
    contact: bool,
}
impl Default for Ferry {
    fn default() -> Self {
        Self {
            phase: Phase::Moored,
            aboard: false,
            boat: Body::new(HOME),
            skiff: Skiff {
                body: Body::new(TARGET),
                attached: false,
                recovered: false,
            },
            elapsed: 0.0,
            distance: 0.0,
            collisions: 0,
            route: vec![],
            contact: false,
        }
    }
}

pub(super) fn navigation() -> Value {
    json!({"bounds":BOUNDS,"rocks":ROCKS,"land":LAND,
        "buoys":[{"id":"inner-channel","x":-13.2,"y":-14.0,"color":"#e7c77a"},
            {"id":"outer-channel","x":0.5,"y":-18.0,"color":"#8cc9bd"},
            {"id":"survey-mooring","x":-16.0,"y":-26.5,"color":"#e7c77a"}],
        "berth":{"x":HOME.0,"y":HOME.1,"heading":0.0,"r":MOOR_REACH},
        "skiff_start":{"x":TARGET.0,"y":TARGET.1,"heading":0.0},
        "physics":{"boat_radius":BOAT_RADIUS,"skiff_radius":SKIFF_RADIUS,"tow_length":TOW_LENGTH,
            "max_speed":MAX_SPEED,"tow_speed":TOW_SPEED,"reverse_speed":REVERSE_SPEED}})
}
pub(super) fn position(f: &Ferry) -> (f64, f64) {
    f.boat.at()
}

fn current_at(x: f64, y: f64, elapsed: f64) -> (f64, f64) {
    let deep = ((-y - 3.0) / 12.0).clamp(0.0, 1.0);
    let exposed = ((x + 15.0) / 14.0).clamp(0.0, 1.0);
    let cross = (0.035 + 0.18 * exposed) * deep;
    (cross * (0.9 + 0.1 * (elapsed * 0.09).sin()), 0.035 * deep)
}
fn can_attach(f: &Ferry) -> bool {
    f.aboard
        && !f.skiff.attached
        && !f.skiff.recovered
        && f.boat.distance(f.skiff.body.at()) <= ATTACH_REACH
        && f.boat.speed() <= MANEUVER_SPEED
}
fn can_moor(f: &Ferry) -> bool {
    f.aboard
        && f.boat.distance(HOME) <= MOOR_REACH
        && f.boat.speed() <= MANEUVER_SPEED
        && (!f.skiff.attached || f.skiff.body.distance(HOME) <= MOOR_REACH + TOW_LENGTH)
}
pub(super) fn public(c: &Corridor) -> Value {
    let f = &c.ferry;
    let foot = motion::position(c);
    let flow = current_at(f.boat.x, f.boat.y, f.elapsed);
    json!({"phase":f.phase,"aboard":f.aboard,"boat":f.boat,"skiff":f.skiff,
        "current":{"x":flow.0,"y":flow.1},"elapsed":f.elapsed,"distance":f.distance,
        "collisions":f.collisions,"route":f.route,
        "can_board":!f.aboard && c.active.is_none() && c.optics.restored
            && f.boat.distance((foot.x,foot.y))<=1.7,
        "can_attach":can_attach(f),"can_detach":f.aboard&&f.skiff.attached,
        "can_moor":can_moor(f)})
}
fn require_aboard(c: &Corridor) -> Result<(), ApiError> {
    if !c.ferry.aboard || c.active.is_some() {
        return Err(ApiError(422, "先登上小艇，再操作船上的设备。".into()));
    }
    Ok(())
}
fn record(f: &mut Ferry, force: bool) {
    let leg = if f.skiff.attached {
        Phase::Towing
    } else {
        Phase::Outbound
    };
    let needed = force
        || f.route
            .last()
            .is_none_or(|p| (p.x - f.boat.x).hypot(p.y - f.boat.y) >= 1.2 || p.leg != leg);
    if !needed {
        return;
    }
    // Thin older samples uniformly if necessary; preserve both legs and endpoints.
    if f.route.len() >= 400 {
        let last = f.route.len() - 1;
        f.route = f
            .route
            .iter()
            .enumerate()
            .filter(|(i, _)| i % 2 == 0 || *i == last)
            .map(|(_, p)| p.clone())
            .collect();
    }
    f.route.push(TrackPoint {
        x: f.boat.x,
        y: f.boat.y,
        leg,
    });
}
pub(super) fn board(c: &mut Corridor) -> Result<String, ApiError> {
    let p = motion::position(c);
    if c.active.is_some()
        || c.ferry.aboard
        || !c.optics.restored
        || c.ferry.boat.distance((p.x, p.y)) > 1.7
    {
        return Err(ApiError(422, "先点亮渡口灯，走到灯西侧的登船处。".into()));
    }
    c.ferry.aboard = true;
    if c.ferry.phase == Phase::Moored {
        c.ferry.phase = Phase::Outbound;
    }
    record(&mut c.ferry, true);
    Ok(if c.ferry.skiff.recovered {
        "你解开缆绳，再次登船。带回的调查艇还停在渡口，可以自由巡视这片湖。"
    } else {
        "你解开缆绳。W 前进，S 倒车，A / D 掌舵；松开油门后船还会滑行。失联的调查艇在西北方红色无线电灯旁。"
    }.into())
}

fn angle(value: f64) -> f64 {
    (value + std::f64::consts::PI).rem_euclid(std::f64::consts::TAU) - std::f64::consts::PI
}
fn push(body: &mut Body, dx: f64, dy: f64) {
    body.x += dx;
    body.y += dy;
    let length = dx.hypot(dy);
    if length < 1e-9 {
        return;
    }
    let (nx, ny) = (dx / length, dy / length);
    let inward = body.vx * nx + body.vy * ny;
    if inward < 0.0 {
        body.vx -= inward * nx;
        body.vy -= inward * ny;
    }
    body.vx *= 0.65;
    body.vy *= 0.65;
}
fn circle_contact(body: &mut Body, x: f64, y: f64, r: f64) -> bool {
    let (dx, dy) = (body.x - x, body.y - y);
    let d = dx.hypot(dy);
    if d >= r {
        return false;
    }
    let (nx, ny) = if d > 1e-9 {
        (dx / d, dy / d)
    } else {
        (0.0, -1.0)
    };
    push(body, nx * (r - d + 1e-6), ny * (r - d + 1e-6));
    true
}
fn land_contact(body: &mut Body, radius: f64, rect: Rect) -> bool {
    let (qx, qy) = (
        body.x.clamp(rect.min_x, rect.max_x),
        body.y.clamp(rect.min_y, rect.max_y),
    );
    let (dx, dy) = (body.x - qx, body.y - qy);
    let d = dx.hypot(dy);
    if d >= radius {
        return false;
    }
    if d > 1e-9 {
        push(
            body,
            dx / d * (radius - d + 1e-6),
            dy / d * (radius - d + 1e-6),
        );
    } else {
        let options = [
            (body.x - rect.min_x, -1.0, 0.0),
            (rect.max_x - body.x, 1.0, 0.0),
            (body.y - rect.min_y, 0.0, -1.0),
            (rect.max_y - body.y, 0.0, 1.0),
        ];
        let (distance, nx, ny) = options
            .into_iter()
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .unwrap();
        push(
            body,
            nx * (distance + radius + 1e-6),
            ny * (distance + radius + 1e-6),
        );
    }
    true
}
fn collide(body: &mut Body, radius: f64) -> bool {
    let mut hit = false;
    // Multiple passes resolve corners where a coast meets the bay boundary.
    for _ in 0..3 {
        let x = body.x.clamp(BOUNDS.min_x + radius, BOUNDS.max_x - radius);
        let y = body.y.clamp(BOUNDS.min_y + radius, BOUNDS.max_y - radius);
        if (x - body.x).abs() + (y - body.y).abs() > 1e-9 {
            push(body, x - body.x, y - body.y);
            hit = true;
        }
        for rock in ROCKS {
            hit |= circle_contact(body, rock.x, rock.y, rock.r + radius);
        }
        for land in LAND {
            hit |= land_contact(body, radius, land.bounds);
        }
    }
    hit
}

fn simulate(f: &mut Ferry, throttle: f64, steer: f64, dt: f64) -> bool {
    let towing = f.skiff.attached;
    let flow = current_at(f.boat.x, f.boat.y, f.elapsed);
    let speed = f.boat.speed();
    // Some low-speed turning remains available for recovering from a quay.
    let authority = 0.22 + 0.78 * (speed / 0.65).clamp(0.0, 1.0);
    let desired = steer * (if towing { 0.68 } else { 1.1 }) * authority;
    f.boat.turn_rate += (desired - f.boat.turn_rate) * (1.0 - (-dt * 5.0).exp());
    f.boat.heading = angle(f.boat.heading + f.boat.turn_rate * dt);
    let (fx, fy) = (f.boat.heading.sin(), -f.boat.heading.cos());
    let (rx, ry) = (f.boat.heading.cos(), f.boat.heading.sin());
    let (vx, vy) = (f.boat.vx - flow.0, f.boat.vy - flow.1);
    let forward = vx * fx + vy * fy;
    let sideways = vx * rx + vy * ry;
    let drag = if towing { 0.8 } else { 0.62 };
    let thrust = if throttle >= 0.0 { 1.1 } else { 0.85 };
    let along = (forward * (-drag * dt).exp() + throttle * thrust * dt)
        .clamp(-REVERSE_SPEED, if towing { TOW_SPEED } else { MAX_SPEED });
    let across = sideways * (-2.5 * dt).exp();
    f.boat.vx = fx * along + rx * across + flow.0;
    f.boat.vy = fy * along + ry * across + flow.1;
    if towing {
        let (dx, dy) = (f.boat.x - f.skiff.body.x, f.boat.y - f.skiff.body.y);
        let d = dx.hypot(dy);
        if d > 1.2 {
            let (nx, ny) = (dx / d, dy / d);
            let separating =
                (f.boat.vx - f.skiff.body.vx) * nx + (f.boat.vy - f.skiff.body.vy) * ny;
            let tension = ((d - 1.2) * 4.0 + separating * 1.6).max(0.0);
            f.skiff.body.vx += nx * tension * dt;
            f.skiff.body.vy += ny * tension * dt;
            f.boat.vx -= nx * tension * 0.18 * dt;
            f.boat.vy -= ny * tension * 0.18 * dt;
        }
        let skiff_flow = current_at(f.skiff.body.x, f.skiff.body.y, f.elapsed);
        f.skiff.body.vx = skiff_flow.0 + (f.skiff.body.vx - skiff_flow.0) * (-0.7 * dt).exp();
        f.skiff.body.vy = skiff_flow.1 + (f.skiff.body.vy - skiff_flow.1) * (-0.7 * dt).exp();
        f.skiff.body.x += f.skiff.body.vx * dt;
        f.skiff.body.y += f.skiff.body.vy * dt;
    }
    f.boat.x += f.boat.vx * dt;
    f.boat.y += f.boat.vy * dt;
    let mut hit = collide(&mut f.boat, BOAT_RADIUS);
    if towing {
        hit |= collide(&mut f.skiff.body, SKIFF_RADIUS);
        for _ in 0..3 {
            let (dx, dy) = (f.boat.x - f.skiff.body.x, f.boat.y - f.skiff.body.y);
            let d = dx.hypot(dy);
            if d > TOW_LENGTH {
                let excess = d - TOW_LENGTH;
                f.skiff.body.x += dx / d * excess * 0.75;
                f.skiff.body.y += dy / d * excess * 0.75;
                f.boat.x -= dx / d * excess * 0.25;
                f.boat.y -= dy / d * excess * 0.25;
                hit |= collide(&mut f.skiff.body, SKIFF_RADIUS);
                hit |= collide(&mut f.boat, BOAT_RADIUS);
            }
        }
        // Boats still have solid hulls when the line goes slack during a reverse.
        hit |= circle_contact(
            &mut f.boat,
            f.skiff.body.x,
            f.skiff.body.y,
            BOAT_RADIUS + SKIFF_RADIUS,
        );
        hit |= collide(&mut f.boat, BOAT_RADIUS);
        let target = (f.boat.x - f.skiff.body.x).atan2(-(f.boat.y - f.skiff.body.y));
        f.skiff.body.heading = angle(
            f.skiff.body.heading + angle(target - f.skiff.body.heading) * (1.0 - (-dt * 2.5).exp()),
        );
    } else {
        hit |= circle_contact(
            &mut f.boat,
            f.skiff.body.x,
            f.skiff.body.y,
            BOAT_RADIUS + SKIFF_RADIUS,
        );
        hit |= collide(&mut f.boat, BOAT_RADIUS);
    }
    f.elapsed += dt;
    hit
}

pub(super) fn helm(
    c: &mut Corridor,
    throttle: f64,
    steer: f64,
    dt_ms: u32,
) -> Result<String, ApiError> {
    require_aboard(c)?;
    if !throttle.is_finite()
        || !steer.is_finite()
        || !(-1.0..=1.0).contains(&throttle)
        || !(-1.0..=1.0).contains(&steer)
        || !(50..=200).contains(&dt_ms)
    {
        return Err(ApiError(
            422,
            "船舵和油门须在 -1 到 1 之间，每次模拟 50–200 毫秒。".into(),
        ));
    }
    let f = &mut c.ferry;
    let steps = dt_ms.div_ceil(25);
    let dt = f64::from(dt_ms) / 1000.0 / f64::from(steps);
    let mut hit = false;
    for _ in 0..steps {
        let before = f.boat.at();
        hit |= simulate(f, throttle, steer, dt);
        f.distance += f.boat.distance(before);
        record(f, false);
    }
    let impact = hit && !f.contact;
    if impact {
        f.collisions = f.collisions.saturating_add(1);
    }
    f.contact = hit;
    Ok(if impact {
        "船身擦过了浅滩或船沿。松开油门，倒车并转舵，留出船尾的空间。"
    } else {
        ""
    }
    .into())
}
pub(super) fn tow(c: &mut Corridor, attach: bool) -> Result<String, ApiError> {
    require_aboard(c)?;
    if attach {
        if !can_attach(&c.ferry) {
            return Err(ApiError(422, "贴近调查艇，并收油减速后再接上拖缆。".into()));
        }
        c.ferry.skiff.attached = true;
        c.ferry.phase = Phase::Towing;
        record(&mut c.ferry, true);
        Ok("拖缆绷紧了。带着调查艇，转弯需要更大的空间。穿过近处的窄航道，还是绕行外湾，由你掌舵；渡口灯是回家的方向。".into())
    } else {
        if !c.ferry.skiff.attached {
            return Err(ApiError(422, "目前没有接着拖缆。".into()));
        }
        c.ferry.skiff.attached = false;
        c.ferry.phase = Phase::Outbound;
        c.ferry.skiff.body.vx = 0.0;
        c.ferry.skiff.body.vy = 0.0;
        record(&mut c.ferry, true);
        Ok("你松开拖缆，调查艇在这里下锚。可以绕到另一侧，再慢慢靠近接上。".into())
    }
}
pub(super) fn moor(c: &mut Corridor) -> Result<String, ApiError> {
    require_aboard(c)?;
    if !can_moor(&c.ferry) {
        return Err(ApiError(
            422,
            "回到渡口灯西侧，先收油减速，再系上缆绳。".into(),
        ));
    }
    let rescued = c.ferry.skiff.attached && !c.ferry.skiff.recovered;
    record(&mut c.ferry, true);
    c.ferry.boat = Body::new(HOME);
    c.ferry.aboard = false;
    c.ferry.contact = false;
    c.position = Some(motion::Point { x: 0.0, y: 2.0 });
    c.x = 0;
    c.y = 2;
    if rescued {
        c.ferry.skiff = Skiff {
            body: Body::new((-2.1, 2.6)),
            attached: false,
            recovered: true,
        };
        c.ferry.phase = Phase::Returned;
        let message="调查艇稳稳靠上渡口。艾琳接住缆绳，把艇里的航图铺在灯下——上面留下了你真正走过的去路和归途。船回来了，这片湖也有了第一条由你试出的航线。";
        c.journal.push(message.into());
        Ok(message.into())
    } else {
        Ok(if c.ferry.skiff.recovered {
            "小艇重新系好。调查艇安静地停在旁边，你带回的航图还在。"
        } else {
            "小艇已系在渡口。调查艇仍在湖上，下次可以从这里再出发。"
        }
        .into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn underway() -> Corridor {
        let mut c = Corridor::default();
        c.ferry.aboard = true;
        c.ferry.phase = Phase::Outbound;
        c
    }
    #[test]
    fn rejects_unboarded_invalid_and_remote_actions_without_mutation() {
        let mut c = Corridor::default();
        assert!(board(&mut c).is_err());
        assert!(helm(&mut c, 1.0, 0.0, 100).is_err());
        let mut c = underway();
        for (throttle, steer, dt) in [
            (2.0, 0.0, 100),
            (0.0, f64::NAN, 100),
            (0.0, 0.0, 49),
            (0.0, 0.0, 201),
        ] {
            let before = serde_json::to_value(&c.ferry).unwrap();
            assert!(helm(&mut c, throttle, steer, dt).is_err());
            assert_eq!(serde_json::to_value(&c.ferry).unwrap(), before);
        }
        assert!(tow(&mut c, true).is_err());
        c.ferry.boat = Body::new(TARGET);
        assert!(moor(&mut c).is_err());
        c.active = Some(0);
        assert!(helm(&mut c, 0.0, 0.0, 100).is_err());
    }
    #[test]
    fn boarding_requires_the_repaired_dock_and_old_saves_gain_a_moored_boat() {
        let mut saved = serde_json::to_value(Corridor::default()).unwrap();
        saved.as_object_mut().unwrap().remove("ferry");
        let mut c: Corridor = serde_json::from_value(saved).unwrap();
        assert_eq!(public(&c)["phase"], "moored");
        c.position = Some(motion::Point { x: 0.0, y: 2.0 });
        assert!(!public(&c)["can_board"].as_bool().unwrap());
        assert!(board(&mut c).is_err());
        c.optics.restored = true;
        assert!(public(&c)["can_board"].as_bool().unwrap());
        board(&mut c).unwrap();
        assert_eq!(public(&c)["phase"], "outbound");
        assert!(board(&mut c).is_err());
        moor(&mut c).unwrap();
        let foot = motion::position(&c);
        assert_eq!((foot.x, foot.y), (0.0, 2.0));
        assert!(!c.ferry.skiff.recovered);
        assert_eq!(c.journal.len(), 1);
    }
    #[test]
    fn helm_has_inertia_reverse_current_and_bounded_contacts() {
        let mut c = underway();
        for _ in 0..20 {
            helm(&mut c, 1.0, 0.0, 100).unwrap();
        }
        let before = c.ferry.boat.y;
        let speed = c.ferry.boat.speed();
        helm(&mut c, 0.0, 0.0, 100).unwrap();
        assert!(c.ferry.boat.y < before);
        assert!(c.ferry.boat.speed() < speed);
        for _ in 0..45 {
            helm(&mut c, -1.0, 0.0, 100).unwrap();
        }
        assert!(c.ferry.boat.vy > 0.0);
        let sheltered = current_at(-20.0, -20.0, 0.0);
        let exposed = current_at(2.0, -20.0, 0.0);
        assert!(exposed.0 > sheltered.0 * 3.0);
        c.ferry.boat = Body::new((-9.0, -11.7));
        let before_contacts = c.ferry.collisions;
        for _ in 0..80 {
            helm(&mut c, 1.0, 0.0, 100).unwrap();
        }
        assert!(c.ferry.boat.distance((-9.0, -16.0)) >= 3.6 + BOAT_RADIUS - 1e-4);
        assert!(c.ferry.collisions > before_contacts);
        assert!(c.ferry.collisions - before_contacts < 8);
        for _ in 0..35 {
            helm(&mut c, -1.0, 0.0, 100).unwrap();
        }
        assert!(c.ferry.boat.distance((-9.0, -16.0)) > 4.5);
    }
    fn navigate(c: &mut Corridor, target: (f64, f64), slow: bool) {
        for _ in 0..2500 {
            let distance = c.ferry.boat.distance(target);
            if distance < (if slow { 1.15 } else { 1.5 }) && (!slow || c.ferry.boat.speed() < 0.35)
            {
                return;
            }
            let desired = (target.0 - c.ferry.boat.x).atan2(-(target.1 - c.ferry.boat.y));
            let difference = angle(desired - c.ferry.boat.heading);
            let steer = (difference * 2.2 - c.ferry.boat.turn_rate * 0.45).clamp(-1.0, 1.0);
            let forward = c.ferry.boat.vx * c.ferry.boat.heading.sin()
                - c.ferry.boat.vy * c.ferry.boat.heading.cos();
            let desired_speed = if slow {
                (distance * 0.35).clamp(0.08, 0.85)
            } else {
                0.9
            };
            let throttle = if difference.abs() > 1.0 {
                0.0
            } else {
                ((desired_speed - forward) * 1.8).clamp(-0.8, 1.0)
            };
            helm(c, throttle, steer, 100).unwrap();
        }
        panic!(
            "did not reach {:?}; at {:?}, heading {}, speed {}",
            target,
            c.ferry.boat.at(),
            c.ferry.boat.heading,
            c.ferry.boat.speed()
        );
    }
    #[test]
    fn real_helm_traversal_recovers_and_preserves_a_towed_skiff_without_native_rewards() {
        let mut c = underway();
        record(&mut c.ferry, true);
        // Outer passage outbound: every position is produced by actual helm inputs.
        for point in [(1.0, -6.0), (1.0, -19.0), (-7.0, -27.0), (-16.0, -27.4)] {
            navigate(&mut c, point, false);
        }
        navigate(&mut c, TARGET, true);
        assert!(can_attach(&c.ferry));
        tow(&mut c, true).unwrap();
        let parked = c.ferry.skiff.body.at();
        tow(&mut c, false).unwrap();
        assert_eq!(c.ferry.skiff.body.at(), parked);
        assert!(!c.ferry.skiff.attached);
        tow(&mut c, true).unwrap();
        // A wide return route avoids pulling the heavier tow around the tight gap.
        for point in [
            (-20.5, -27.0),
            (-22.0, -21.0),
            (-22.0, -11.0),
            (-16.0, -5.0),
            (-6.0, -2.0),
            (-2.0, 0.0),
        ] {
            navigate(&mut c, point, false);
            assert!(c.ferry.boat.distance(c.ferry.skiff.body.at()) < TOW_LENGTH + 0.15);
        }
        navigate(&mut c, HOME, true);
        assert!(can_moor(&c.ferry));
        let seals = c.seals;
        let projects = c.projects.built;
        let journal = c.journal.len();
        moor(&mut c).unwrap();
        assert!(!c.ferry.aboard);
        assert!(c.ferry.skiff.recovered);
        assert!(!c.ferry.skiff.attached);
        assert_eq!(c.seals, seals);
        assert_eq!(c.projects.built, projects);
        assert_eq!(c.journal.len(), journal + 1);
        println!(
            "outer voyage: {:.1} simulated seconds, {:.1} world units, {} contacts",
            c.ferry.elapsed, c.ferry.distance, c.ferry.collisions
        );
        assert!(c.ferry.distance > 75.0);
        assert!(c.ferry.route.iter().any(|p| p.leg == Phase::Towing));
        let before = serde_json::to_value(&c.ferry).unwrap();
        c.ferry = serde_json::from_value(before.clone()).unwrap();
        assert_eq!(serde_json::to_value(&c.ferry).unwrap(), before);
        assert!(moor(&mut c).is_err());
        assert_eq!(c.journal.len(), journal + 1);
    }
    #[test]
    fn shores_are_solid_and_bay_bounds_match_public_geometry() {
        let mut body = Body::new((-0.6, 2.0));
        assert!(collide(&mut body, BOAT_RADIUS));
        assert!(
            body.x <= -0.5 - BOAT_RADIUS
                || body.x >= 5.5 + BOAT_RADIUS
                || body.y <= 0.5 - BOAT_RADIUS
                || body.y >= 4.5 + BOAT_RADIUS
        );
        let mut body = Body::new((-100.0, 20.0));
        assert!(collide(&mut body, BOAT_RADIUS));
        assert!(body.x >= BOUNDS.min_x + BOAT_RADIUS);
        assert!(body.y <= BOUNDS.max_y - BOAT_RADIUS + 1e-9);
        assert_eq!(navigation()["physics"]["boat_radius"], BOAT_RADIUS);
    }

    #[test]
    fn narrow_channel_is_a_real_shortcut_and_passable_with_the_tow() {
        let mut c = underway();
        for target in [
            (-6.0, -5.0),
            (-13.2, -10.0),
            (-13.2, -15.0),
            (-13.2, -21.5),
            (-16.0, -27.2),
        ] {
            navigate(&mut c, target, false);
        }
        navigate(&mut c, TARGET, true);
        tow(&mut c, true).unwrap();
        for target in [
            (-13.2, -25.0),
            (-13.2, -20.0),
            (-13.2, -15.0),
            (-12.0, -9.0),
            (-6.0, -3.0),
            (-2.0, 0.0),
        ] {
            navigate(&mut c, target, false);
        }
        navigate(&mut c, HOME, true);
        moor(&mut c).unwrap();
        println!(
            "inner voyage: {:.1} simulated seconds, {:.1} world units, {} contacts",
            c.ferry.elapsed, c.ferry.distance, c.ferry.collisions
        );
        assert!(c.ferry.skiff.recovered);
        assert!(c.ferry.distance < 90.0);
    }
}
