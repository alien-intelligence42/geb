//! The maintenance pier is an original, spatial light puzzle. Its persistent
//! reward is separate from native ARC checkpoints and the camp's repair tasks.
use super::*;

pub(super) const SOURCE: (i32, i32) = (1, 4);
pub(super) const MIRRORS: [(i32, i32); 3] = [(4, 4), (4, 1), (1, 1)];
pub(super) const RECEIVER: (i32, i32) = (1, 3);
pub(super) const POSITIONS: [(i32, i32); 5] =
    [SOURCE, MIRRORS[0], MIRRORS[1], MIRRORS[2], RECEIVER];
// Diagonal normals have squared length 2, so reflection is d - (d · n)n.
// The bright face receives light only when d · n < 0; the black back absorbs it.
const NORMALS: [(i32, i32); 4] = [(1, -1), (1, 1), (-1, 1), (-1, -1)];

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Optics {
    powered: bool,
    mirrors: [u8; 3],
    pub(super) restored: bool,
    turns: u32,
}

impl Default for Optics {
    fn default() -> Self {
        Self {
            powered: false,
            mirrors: [0, 0, 2],
            restored: false,
            turns: 0,
        }
    }
}

#[derive(Debug, PartialEq, Serialize)]
struct Point {
    x: i32,
    y: i32,
}
impl From<(i32, i32)> for Point {
    fn from((x, y): (i32, i32)) -> Self {
        Self { x, y }
    }
}
#[derive(Debug, PartialEq, Serialize)]
struct Segment {
    from: Point,
    to: Point,
}
#[derive(Default)]
struct Trace {
    segments: Vec<Segment>,
    hit: Option<String>,
    aligned: usize,
    lit: bool,
}
impl Trace {
    fn segment(&mut self, from: (i32, i32), to: (i32, i32)) {
        if from != to {
            self.segments.push(Segment {
                from: from.into(),
                to: to.into(),
            });
        }
    }
}

fn trace(optics: &Optics) -> Trace {
    let mut result = Trace::default();
    if !optics.powered {
        return result;
    }
    let mut from = SOURCE;
    let mut at = SOURCE;
    let mut direction = (1, 0);
    let mut visited = HashSet::new();
    let mut reflected = HashSet::new();
    // The bound and repeated-ray check also terminate future layouts with loops.
    for _ in 0..16 * 12 * 4 {
        at = (at.0 + direction.0, at.1 + direction.1);
        if !(0..16).contains(&at.0) || !(0..12).contains(&at.1) || !visited.insert((at, direction))
        {
            result.segment(from, at);
            break;
        }
        if at == RECEIVER {
            result.segment(from, at);
            result.hit = Some("dock-lamp".into());
            result.lit = true;
            break;
        }
        if let Some(index) = MIRRORS.iter().position(|position| *position == at) {
            result.segment(from, at);
            let normal = NORMALS[usize::from(optics.mirrors[index] % 4)];
            let dot = direction.0 * normal.0 + direction.1 * normal.1;
            if dot >= 0 {
                result.hit = Some(format!("mirror-{index}"));
                break;
            }
            direction = (direction.0 - dot * normal.0, direction.1 - dot * normal.1);
            from = at;
            reflected.insert(index);
            result.aligned = reflected.len();
            continue;
        }
        let blocker = [
            ("lamp-source", SOURCE),
            ("guide", GUIDE),
            ("garden", GARDEN),
            ("campfire", CAMPFIRE),
            ("bell", BELL),
        ]
        .into_iter()
        .find(|(_, position)| *position == at)
        .map(|(id, _)| id.to_string())
        .or_else(|| {
            SEALS
                .iter()
                .position(|position| *position == at)
                .map(|i| format!("seal-{i}"))
        })
        .or_else(|| {
            GATES
                .iter()
                .position(|position| *position == at)
                .map(|i| format!("gate-{i}"))
        });
        if let Some(id) = blocker {
            result.segment(from, at);
            result.hit = Some(id);
            break;
        }
        // These are the first island's solid walls, not the open lake surface.
        if [(1, 5), (2, 5), (1, 6), (14, 5)].contains(&at) {
            result.segment(from, at);
            break;
        }
    }
    result
}

pub(super) fn public(optics: &Optics) -> Value {
    let ray = trace(optics);
    json!({"powered":optics.powered,"mirrors":optics.mirrors,"restored":optics.restored,
        "lit":ray.lit,"segments":ray.segments,"hit":ray.hit,"aligned":ray.aligned,"turns":optics.turns})
}

pub(super) fn entities(optics: &Optics) -> Vec<Value> {
    let mut entities = vec![
        json!({"id":"lamp-source","name":"检修光源","kind":"light_source",
            "position":{"x":SOURCE.0,"y":SOURCE.1},"completed":optics.powered,"locked":false}),
        json!({"id":"dock-lamp","name":"码头航灯","kind":"light_receiver",
            "position":{"x":RECEIVER.0,"y":RECEIVER.1},"completed":trace(optics).lit,"locked":false}),
    ];
    entities.extend(MIRRORS.iter().enumerate().map(|(i, position)| {
        json!({"id":format!("mirror-{i}"),"name":format!("{}号反光镜",i+1),"kind":"mirror",
            "position":{"x":position.0,"y":position.1},"completed":false,"locked":false})
    }));
    entities
}

pub(super) fn owns(id: &str) -> bool {
    matches!(id, "lamp-source" | "dock-lamp") || id.starts_with("mirror-")
}

fn require_near(c: &Corridor, position: (i32, i32)) -> Result<(), ApiError> {
    if c.active.is_some() || !near(c, position) {
        return Err(ApiError(
            422,
            "先放下石板，走近检修栈桥上的这处装置。".into(),
        ));
    }
    Ok(())
}

fn response(c: &mut Corridor) -> String {
    let ray = trace(&c.optics);
    if ray.lit && !c.optics.restored {
        c.optics.restored = true;
        let message = "光穿过三面镜子，码头航灯亮了。灯下的检修踏板缓缓落下，西侧观景台已经可以走上去。你亲手接通了这条光路。".to_string();
        c.journal.push(message.clone());
        return message;
    }
    if !c.optics.powered {
        "光源已关闭，光束和航灯一同熄灭。镜子的方向会保留。".into()
    } else if ray.lit {
        "光束重新进入接收器，码头航灯再次亮起。".into()
    } else if let Some(id) = ray.hit.as_deref().and_then(|id| id.strip_prefix("mirror-")) {
        let number = id.parse::<usize>().unwrap_or(0) + 1;
        format!("光停在{number}号镜子的黑色背板上。绕到旁边，转动镜面，让亮面接住光。")
    } else {
        "镜面转动了，光束也改变了方向。沿着光，看看它照到了哪里。".into()
    }
}

pub(super) fn rotate(c: &mut Corridor, index: usize, delta: i32) -> Result<String, ApiError> {
    if index >= MIRRORS.len() || !matches!(delta, -1 | 1) {
        return Err(ApiError(
            422,
            "请选择一面镜子，每次只能向左或向右转一档。".into(),
        ));
    }
    require_near(c, MIRRORS[index])?;
    c.optics.mirrors[index] = (i32::from(c.optics.mirrors[index]) + delta).rem_euclid(4) as u8;
    c.optics.turns = c.optics.turns.saturating_add(1);
    Ok(response(c))
}

pub(super) fn interact(c: &mut Corridor, id: &str) -> Result<String, ApiError> {
    if id == "lamp-source" {
        require_near(c, SOURCE)?;
        c.optics.powered = !c.optics.powered;
        return Ok(response(c));
    }
    if id == "dock-lamp" {
        require_near(c, RECEIVER)?;
        return Ok(if trace(&c.optics).lit {
            "暖光落在湖面。观景台就在灯的西侧，走过去看看你接通的光路。"
        } else {
            "接收器没有光。沿栈桥找到光束，把它从镜面送到这里。"
        }
        .into());
    }
    let index = id
        .strip_prefix("mirror-")
        .and_then(|index| index.parse::<usize>().ok())
        .ok_or_else(|| ApiError(422, "未知反光镜。".into()))?;
    rotate(c, index, 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ray_follows_the_mirrors_and_absorbing_backs() {
        let mut optics = Optics::default();
        assert!(trace(&optics).segments.is_empty());
        optics.powered = true;
        let blocked = trace(&optics);
        assert_eq!(blocked.hit.as_deref(), Some("mirror-0"));
        assert_eq!(blocked.aligned, 0);
        assert_eq!(
            blocked.segments,
            vec![Segment {
                from: SOURCE.into(),
                to: MIRRORS[0].into()
            }]
        );
        optics.mirrors[0] = 3;
        assert_eq!(trace(&optics).hit.as_deref(), Some("mirror-1"));
        assert_eq!(trace(&optics).aligned, 1);
        optics.mirrors[1] = 2;
        assert_eq!(trace(&optics).hit.as_deref(), Some("mirror-2"));
        assert_eq!(trace(&optics).aligned, 2);
        optics.mirrors[2] = 1;
        let solved = trace(&optics);
        assert!(solved.lit);
        assert_eq!(solved.aligned, 3);
        assert_eq!(solved.hit.as_deref(), Some("dock-lamp"));
        assert_eq!(
            solved.segments,
            vec![
                Segment {
                    from: SOURCE.into(),
                    to: MIRRORS[0].into()
                },
                Segment {
                    from: MIRRORS[0].into(),
                    to: MIRRORS[1].into()
                },
                Segment {
                    from: MIRRORS[1].into(),
                    to: MIRRORS[2].into()
                },
                Segment {
                    from: MIRRORS[2].into(),
                    to: RECEIVER.into()
                },
            ]
        );
    }

    #[test]
    fn every_configuration_has_a_bounded_geometric_trace() {
        let mut solutions = vec![];
        for a in 0..4 {
            for b in 0..4 {
                for c in 0..4 {
                    let mirrors = [a, b, c];
                    let ray = trace(&Optics {
                        powered: true,
                        mirrors,
                        ..Optics::default()
                    });
                    assert!(ray.segments.len() <= 16 * 12 * 4);
                    assert!(ray.aligned <= 3);
                    if ray.lit {
                        solutions.push(mirrors);
                    }
                }
            }
        }
        assert_eq!(solutions, vec![[3, 2, 1]]);
        let wrong_turn = trace(&Optics {
            powered: true,
            mirrors: [2, 2, 0],
            ..Optics::default()
        });
        assert!(!wrong_turn.lit);
        assert_eq!(wrong_turn.hit.as_deref(), Some("garden"));
        assert_eq!(wrong_turn.segments.last().unwrap().to, GARDEN.into());
    }
}
