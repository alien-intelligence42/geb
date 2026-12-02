//! Continuous on-foot motion. The server accepts a bounded input interval,
//! never a position; the browser predicts the same swept circle collisions.
use super::*;

pub(super) const SPEED: f64 = 1.15;
const RADIUS: f64 = 0.14;
const ENTITY_CLEARANCE: f64 = 0.50;

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub(super) struct Point {
    pub x: f64,
    pub y: f64,
}

pub(super) fn position(c: &Corridor) -> Point {
    c.position.unwrap_or(Point {
        x: c.x as f64,
        y: c.y as f64,
    })
}

fn free(map: &[Vec<u8>], p: Point) -> bool {
    if p.x - RADIUS < -0.5 || p.y - RADIUS < -0.5 || p.x + RADIUS > 15.5 || p.y + RADIUS > 11.5 {
        return false;
    }
    for y in ((p.y - RADIUS + 0.5).floor() as i32)..=((p.y + RADIUS + 0.5).floor() as i32) {
        for x in ((p.x - RADIUS + 0.5).floor() as i32)..=((p.x + RADIUS + 0.5).floor() as i32) {
            if y < 0 || x < 0 || y >= map.len() as i32 || x >= map[0].len() as i32 {
                return false;
            }
            if map[y as usize][x as usize] == 3 {
                continue;
            }
            let closest_x = p.x.clamp(x as f64 - 0.5, x as f64 + 0.5);
            let closest_y = p.y.clamp(y as f64 - 0.5, y as f64 + 0.5);
            if (p.x - closest_x).hypot(p.y - closest_y) < RADIUS - 1e-9 {
                return false;
            }
        }
    }
    !SEALS
        .iter()
        .chain(GATES.iter())
        .chain([BELL, GUIDE, GARDEN, CAMPFIRE].iter())
        .chain(optics::POSITIONS.iter())
        .any(|&(x, y)| (p.x - x as f64).hypot(p.y - y as f64) < ENTITY_CLEARANCE - 1e-9)
}

fn integrate(c: &mut Corridor, nodes: &[Value], dx: f64, dy: f64) {
    let map = tiles(recovered_nodes(nodes), c.optics.restored);
    let before = position(c);
    let mut p = before;
    let steps = (dx.hypot(dy) / 0.04).ceil().max(1.0) as u32;
    for _ in 0..steps {
        let next = Point {
            x: p.x + dx / steps as f64,
            y: p.y,
        };
        if free(&map, next) {
            p = next;
        }
        let next = Point {
            x: p.x,
            y: p.y + dy / steps as f64,
        };
        if free(&map, next) {
            p = next;
        }
    }
    c.walk_distance += (p.x - before.x).hypot(p.y - before.y);
    let whole = c.walk_distance.floor() as u32;
    c.steps_today = c.steps_today.saturating_add(whole);
    c.walk_distance -= whole as f64;
    c.x = p.x.round() as i32;
    c.y = p.y.round() as i32;
    c.position = Some(p);
}

pub(super) fn walk(
    c: &mut Corridor,
    nodes: &[Value],
    dx: f64,
    dy: f64,
    dt_ms: u32,
) -> Result<(), ApiError> {
    if c.active.is_some() || !dx.is_finite() || !dy.is_finite() || !(1..=150).contains(&dt_ms) {
        return Err(ApiError(
            422,
            "先收起石板；行走输入需要在 1–150 毫秒之间".into(),
        ));
    }
    let scale = SPEED * dt_ms as f64 / 1000.0 / dx.hypot(dy).max(1.0);
    integrate(c, nodes, dx * scale, dy * scale);
    Ok(())
}

// Legacy API agents retain their cardinal action without snapping a human
// player's fractional position or bypassing the continuous collision rules.
pub(super) fn legacy_step(
    c: &mut Corridor,
    nodes: &[Value],
    dx: i32,
    dy: i32,
) -> Result<(), ApiError> {
    let before = position(c);
    integrate(c, nodes, dx as f64, dy as f64);
    let after = position(c);
    if (before.x - after.x).hypot(before.y - after.y) < 1e-8 {
        return Err(ApiError(422, "前方没有可以落脚的道路".into()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn nodes() -> Vec<Value> {
        (0..3)
            .map(|i| json!({"unlocked":i==0,"recovered":false}))
            .collect()
    }
    #[test]
    fn fractional_and_diagonal_speed_match_and_persist() {
        let mut a = Corridor::default();
        let mut b = a.clone();
        walk(&mut a, &nodes(), 1.0, 0.0, 100).unwrap();
        walk(&mut b, &nodes(), 1.0, -1.0, 100).unwrap();
        let a = position(&a);
        let b = position(&b);
        assert!((a.x - 2.115).abs() < 1e-9);
        assert!(((b.x - 2.0).hypot(b.y - 9.0) - 0.115).abs() < 1e-9);
        let mut c = Corridor::default();
        c.position = Some(b);
        let decoded: Corridor = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(position(&decoded).x, b.x);
    }
    #[test]
    fn shoreline_and_entities_stop_the_body_and_slide() {
        let mut c = Corridor::default();
        c.x = 1;
        c.y = 9;
        for _ in 0..30 {
            walk(&mut c, &nodes(), -1.0, 0.0, 100).unwrap();
        }
        assert!(position(&c).x >= 0.64 && position(&c).x < 0.68);
        c.position = Some(Point { x: 2.0, y: 8.0 });
        for _ in 0..20 {
            walk(&mut c, &nodes(), 1.0, 0.0, 100).unwrap();
        }
        assert!(position(&c).x <= 2.5);
        let before = position(&c);
        for _ in 0..8 {
            walk(&mut c, &nodes(), 1.0, 1.0, 100).unwrap();
        }
        assert!(
            position(&c).y > before.y + 0.3,
            "walks around pedestal instead of sticking"
        );
    }
    #[test]
    fn duration_study_and_input_validation_do_not_move_player() {
        let mut c = Corridor::default();
        for dt in [0, 151, u32::MAX] {
            assert!(walk(&mut c, &nodes(), 1.0, 0.0, dt).is_err());
        }
        assert!(walk(&mut c, &nodes(), f64::INFINITY, 0.0, 100).is_err());
        c.active = Some(0);
        assert!(walk(&mut c, &nodes(), 1.0, 0.0, 100).is_err());
        assert!(c.position.is_none());
    }
    #[test]
    fn old_save_defaults_and_fractional_interactions() {
        let mut value = serde_json::to_value(Corridor::default()).unwrap();
        value.as_object_mut().unwrap().remove("position");
        value.as_object_mut().unwrap().remove("walk_distance");
        let mut c: Corridor = serde_json::from_value(value).unwrap();
        assert!(c.position.is_none());
        c.position = Some(Point { x: 2.3, y: 5.3 });
        assert!(near(&c, GUIDE));
        c.position = Some(Point { x: 2.1, y: 5.1 });
        assert!(!near(&c, GUIDE));
    }
}
