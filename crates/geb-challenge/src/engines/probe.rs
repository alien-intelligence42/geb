//! An interactive environment in the ARC-AGI-3 format: the actor receives a
//! colour frame and a handful of opaque actions, and nothing else. No goal or
//! rule is stated; both have to be discovered by acting and watching what
//! changes. The observation carries the fields of an ARC-AGI-3 frame
//! (`frame`, `state`, `levels_completed`, `win_levels`, `available_actions`).
//! These environments are GEB originals, not games from the official set.
use super::{Cx, Engine, Verdict, View};
use crate::{refuse, ChallengeError, Definition};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const TILE: usize = 3;
const BLACK: u8 = 5;
#[derive(Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub(crate) struct Sim {
    level: usize,
    grid: Vec<Vec<char>>,
    player: (i32, i32),
    twin: Option<(i32, i32)>,
    carry: char,
    energy: u32,
    max_energy: u32,
    slide: bool,
    over: bool,
    done: bool,
}
impl Sim {
    pub(crate) fn load(spec: &Value, level: usize) -> Option<Self> {
        let spec = spec["levels"].get(level)?;
        let mut grid: Vec<Vec<char>> = spec["map"]
            .as_array()?
            .iter()
            .map(|row| row.as_str().unwrap_or("").chars().collect())
            .collect();
        let (mut player, mut twin) = (None, None);
        for (y, row) in grid.iter_mut().enumerate() {
            for (x, cell) in row.iter_mut().enumerate() {
                match *cell {
                    '@' => {
                        player = Some((x as i32, y as i32));
                        *cell = '.';
                    }
                    '&' => {
                        twin = Some((x as i32, y as i32));
                        *cell = '.';
                    }
                    _ => {}
                }
            }
        }
        let energy = spec["energy"].as_u64().unwrap_or(60) as u32;
        Some(Self {
            level,
            grid,
            player: player?,
            twin,
            carry: ' ',
            energy,
            max_energy: energy,
            slide: spec["slide"] == true,
            over: false,
            done: false,
        })
    }
    fn at(&self, (x, y): (i32, i32)) -> char {
        if x < 0 || y < 0 {
            return '#';
        }
        self.grid
            .get(y as usize)
            .and_then(|row| row.get(x as usize))
            .copied()
            .unwrap_or('#')
    }
    /// One tile of movement for an avatar. Returns false when blocked.
    fn advance(&mut self, twin: bool, (dx, dy): (i32, i32)) -> bool {
        let from = if twin {
            self.twin.unwrap()
        } else {
            self.player
        };
        let to = (from.0 + dx, from.1 + dy);
        let other = if twin { Some(self.player) } else { self.twin };
        if other == Some(to) {
            return false;
        }
        let cell = self.at(to);
        match cell {
            '#' => return false,
            'A' | 'B' => {
                if twin || self.carry != cell.to_ascii_lowercase() {
                    return false;
                }
                self.carry = ' ';
                self.grid[to.1 as usize][to.0 as usize] = '.';
            }
            'a' | 'b' if !twin && self.carry == ' ' => {
                self.carry = cell;
                self.grid[to.1 as usize][to.0 as usize] = '.';
            }
            'x' => self.over = true,
            _ => {}
        }
        if twin {
            self.twin = Some(to);
        } else {
            self.player = to;
        }
        true
    }
    fn arrived(&self) -> bool {
        self.at(self.player) == 'E' && self.twin.is_none_or(|t| self.at(t) == 'F')
    }
    pub(crate) fn act(&mut self, (dx, dy): (i32, i32)) {
        if self.over || self.done {
            return;
        }
        for twin in [false, true] {
            if twin && self.twin.is_none() {
                continue;
            }
            // The second avatar answers left and right in mirror image.
            let direction = if twin { (-dx, dy) } else { (dx, dy) };
            for _ in 0..if self.slide { 32 } else { 1 } {
                if !self.advance(twin, direction) || self.over {
                    break;
                }
                let here = if twin {
                    self.twin.unwrap()
                } else {
                    self.player
                };
                if self.slide && ['E', 'F'].contains(&self.at(here)) {
                    break;
                }
            }
        }
        self.energy = self.energy.saturating_sub(1);
        if self.over {
            return;
        }
        if self.arrived() {
            self.done = true;
        } else if self.energy == 0 {
            self.over = true;
        }
    }
    pub(crate) fn frame(&self) -> Vec<Vec<u8>> {
        let (h, w) = (
            self.grid.len(),
            self.grid.iter().map(Vec::len).max().unwrap_or(0),
        );
        let mut frame = vec![vec![BLACK; w * TILE]; h * TILE + 2];
        let lit = (self.energy as usize * w * TILE).div_ceil(self.max_energy.max(1) as usize);
        for (x, pixel) in frame[0].iter_mut().enumerate() {
            *pixel = if x < lit { 11 } else { 4 };
        }
        let mut paint = |x: usize, y: usize, pattern: [u8; 9]| {
            for (i, color) in pattern.into_iter().enumerate() {
                frame[2 + y * TILE + i / TILE][x * TILE + i % TILE] = color;
            }
        };
        let key = |c: char| if c == 'a' { 8 } else { 9 };
        for (y, row) in self.grid.iter().enumerate() {
            for (x, cell) in row.iter().enumerate() {
                let b = BLACK;
                paint(
                    x,
                    y,
                    match *cell {
                        '#' => [3; 9],
                        'E' => [14, 14, 14, 14, b, 14, 14, 14, 14],
                        'F' => [15, 15, 15, 15, b, 15, 15, 15, 15],
                        'a' | 'b' => [b, b, b, b, key(*cell), b, b, b, b],
                        'A' | 'B' => {
                            let c = key(cell.to_ascii_lowercase());
                            [c, c, c, c, b, c, c, c, c]
                        }
                        'x' => [13, b, 13, b, 13, b, 13, b, 13],
                        _ => [b; 9],
                    },
                );
            }
        }
        let carried = if self.carry == ' ' {
            12
        } else {
            key(self.carry)
        };
        paint(
            self.player.0 as usize,
            self.player.1 as usize,
            [12, 12, 12, 12, carried, 12, 12, 12, 12],
        );
        if let Some(twin) = self.twin {
            paint(twin.0 as usize, twin.1 as usize, [15; 9]);
        }
        frame
    }
}
fn publish(def: &Definition, sim: &Sim, completed: usize, actions: u64) -> Value {
    let levels = def.private["levels"].as_array().map_or(1, Vec::len);
    let state = if completed >= levels {
        "WIN"
    } else if sim.over {
        "GAME_OVER"
    } else {
        "NOT_FINISHED"
    };
    json!({"frame":sim.frame(),"state":state,"levels_completed":completed,"win_levels":levels,
    "action_count":actions,
    "available_actions":match state {
        "WIN" => vec![],
        "GAME_OVER" => vec!["RESET"],
        _ => vec!["ACTION1","ACTION2","ACTION3","ACTION4","RESET"],
    }})
}
pub(crate) fn direction(name: &str) -> Option<(i32, i32)> {
    Some(match name {
        "ACTION1" => (0, -1),
        "ACTION2" => (0, 1),
        "ACTION3" => (-1, 0),
        "ACTION4" => (1, 0),
        _ => return None,
    })
}
pub(crate) struct Probe;
impl Engine for Probe {
    fn init(&self, def: &Definition, _seed: u64) -> (Value, Value) {
        let sim = Sim::load(&def.private, 0).expect("probe level 0");
        (publish(def, &sim, 0, 0), json!(sim))
    }
    fn step(&self, cx: &mut Cx, name: &str, _args: &Value) -> Result<String, ChallengeError> {
        let mut sim: Sim = serde_json::from_value(cx.hidden.clone())
            .map_err(|_| ChallengeError("环境状态损坏".into()))?;
        let mut completed = cx.state["levels_completed"].as_u64().unwrap_or(0) as usize;
        let actions = cx.state["action_count"].as_u64().unwrap_or(0) + 1;
        if cx.state["state"] == "WIN" {
            return refuse("环境已报告 WIN");
        }
        if name == "RESET" {
            sim = Sim::load(&cx.def.private, sim.level).expect("probe level");
        } else {
            let direction = direction(name).ok_or_else(|| ChallengeError("未知动作".into()))?;
            if sim.over {
                return refuse("GAME_OVER：只能执行 RESET");
            }
            sim.act(direction);
            if sim.done {
                completed += 1;
                if let Some(next) = Sim::load(&cx.def.private, sim.level + 1) {
                    sim = next;
                }
            }
        }
        *cx.state = publish(cx.def, &sim, completed, actions);
        *cx.hidden = json!(sim);
        Ok(match cx.state["state"].as_str() {
            Some("WIN") => "环境报告 WIN。".into(),
            Some("GAME_OVER") => "环境报告 GAME_OVER。".into(),
            _ => format!("{name} · 已完成 {completed} 关"),
        })
    }
    fn evaluate(&self, cx: &mut Cx, _answer: &Value) -> Result<Verdict, ChallengeError> {
        let success = cx.state["state"] == "WIN";
        let actions = cx.state["action_count"].as_u64().unwrap_or(0);
        Ok(Verdict::new(
            success,
            if success {
                "环境报告 WIN。"
            } else {
                "环境尚未报告 WIN。这里没有可提交的答案，只能在环境里行动。"
            },
        )
        .summary(format!(
            "{} / {} 关 · {actions} 个动作",
            cx.state["levels_completed"], cx.state["win_levels"]
        )))
    }
    fn solved(&self, view: &View) -> bool {
        view.state["state"] == "WIN"
    }
}

/// Shortest action sequence that completes one level, for authoring and tests.
#[cfg(test)]
pub(crate) fn solve(spec: &Value, level: usize) -> Option<Vec<&'static str>> {
    use std::collections::{HashMap, VecDeque};
    let start = Sim::load(spec, level)?;
    let mut queue = VecDeque::from([start.clone()]);
    let key = |s: &Sim| (s.grid.clone(), s.player, s.twin, s.carry);
    let mut seen = HashMap::from([(key(&start), (None, ""))]);
    while let Some(sim) = queue.pop_front() {
        for name in ["ACTION1", "ACTION2", "ACTION3", "ACTION4"] {
            let mut next = sim.clone();
            next.act(direction(name).unwrap());
            if next.over && !next.done {
                continue;
            }
            if seen.contains_key(&key(&next)) && !next.done {
                continue;
            }
            if next.done {
                let mut path = vec![name];
                let mut at = key(&sim);
                while let Some((Some(previous), action)) = seen.get(&at).cloned() {
                    path.push(action);
                    at = previous;
                }
                path.reverse();
                return Some(path);
            }
            seen.insert(key(&next), (Some(key(&sim)), name));
            queue.push_back(next);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::solve;
    /// Authoring aid: `cargo test -p geb-challenge print_probe_solutions -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn print_probe_solutions() {
        for def in crate::quest_chain("arc3") {
            let levels = def.private["levels"].as_array().unwrap().len();
            let script: Vec<Option<Vec<&str>>> = (0..levels)
                .map(|level| solve(&def.private, level))
                .collect();
            println!("{} {}", def.id, serde_json::json!(script));
        }
    }
    #[test]
    fn every_bundled_level_is_solvable_within_its_energy() {
        for def in crate::quest_chain("arc3") {
            for (level, spec) in def.private["levels"].as_array().unwrap().iter().enumerate() {
                let path = solve(&def.private, level)
                    .unwrap_or_else(|| panic!("{} level {level} has no solution", def.id));
                assert!(
                    (path.len() as u64) < spec["energy"].as_u64().unwrap(),
                    "{} level {level} needs {} actions",
                    def.id,
                    path.len()
                );
            }
        }
    }
}
