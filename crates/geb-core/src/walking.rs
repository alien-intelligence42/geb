use geb_protocol::{Position, WalkPosition, WorldView};

const SPEED: f64 = 3.0;
const FOOT_X: f64 = 0.18;
const FOOT_Y: f64 = 0.12;
const ENTITY_X: f64 = 0.38;
const ENTITY_Y: f64 = 0.35;
const EPSILON: f64 = 1e-9;

pub(super) fn free_tile(world: &WorldView, p: Position) -> bool {
    p.x >= 0
        && p.y >= 0
        && (p.x as usize) < world.width
        && (p.y as usize) < world.height
        && world
            .tiles
            .get(p.y as usize)
            .and_then(|row| row.get(p.x as usize))
            .is_some_and(|tile| *tile != 1 && *tile != 2)
        && !world.entities.iter().any(|e| e.position == p)
}

/// Feet collide with terrain, not the tall artwork above them. Horizontal and
/// vertical sweeps separately permit natural sliding along walls and corners.
fn can_stand(world: &WorldView, p: WalkPosition) -> bool {
    if !p.x.is_finite()
        || !p.y.is_finite()
        || p.x - FOOT_X < -0.5
        || p.y - FOOT_Y < -0.5
        || p.x + FOOT_X > world.width as f64 - 0.5
        || p.y + FOOT_Y > world.height as f64 - 0.5
    {
        return false;
    }
    for y in (p.y - FOOT_Y + 0.5).floor() as i16..=(p.y + FOOT_Y + 0.5).floor() as i16 {
        for x in (p.x - FOOT_X + 0.5).floor() as i16..=(p.x + FOOT_X + 0.5).floor() as i16 {
            let Some(tile) = world
                .tiles
                .get(y as usize)
                .and_then(|row| row.get(x as usize))
            else {
                return false;
            };
            if (*tile == 1 || *tile == 2)
                && (p.x - f64::from(x)).abs() < FOOT_X + 0.5 - EPSILON
                && (p.y - f64::from(y)).abs() < FOOT_Y + 0.5 - EPSILON
            {
                return false;
            }
        }
    }
    !world.entities.iter().any(|e| {
        (p.x - f64::from(e.position.x)).abs() < FOOT_X + ENTITY_X - EPSILON
            && (p.y - f64::from(e.position.y)).abs() < FOOT_Y + ENTITY_Y - EPSILON
    })
}

pub(super) fn advance(
    world: &WorldView,
    start: WalkPosition,
    mut dx: f64,
    mut dy: f64,
    dt_ms: u32,
) -> Result<WalkPosition, &'static str> {
    if !dx.is_finite()
        || !dy.is_finite()
        || dx.abs() > 1.0
        || dy.abs() > 1.0
        || !(1..=200).contains(&dt_ms)
    {
        return Err("行走方向须为 -1 到 1，时长须为 1–200 毫秒");
    }
    if !can_stand(world, start) {
        return Err("当前行走位置不可通行");
    }
    let length = dx.hypot(dy);
    if length > 1.0 {
        dx /= length;
        dy /= length;
    }
    let distance = SPEED * f64::from(dt_ms) / 1000.0;
    let steps = ((distance * length.min(1.0) / 0.04).ceil() as usize).max(1);
    let x = dx * distance / steps as f64;
    let y = dy * distance / steps as f64;
    let mut p = start;
    for _ in 0..steps {
        let horizontal = WalkPosition { x: p.x + x, y: p.y };
        if can_stand(world, horizontal) {
            p = horizontal;
        }
        let vertical = WalkPosition { x: p.x, y: p.y + y };
        if can_stand(world, vertical) {
            p = vertical;
        }
    }
    Ok(p)
}
