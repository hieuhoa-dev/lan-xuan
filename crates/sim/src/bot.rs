use crate::lion::{swing, Lion, Phase, Role};
use crate::rng::Rng;
use crate::track::Track;
use crate::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum Difficulty {
    Easy,
    Normal,
    Hard,
}

struct Skill {
    /// Độ lệch chuẩn của lực nhảy.
    power: f32,
    /// Độ lệch chuẩn của nhịp (ms).
    beat: f32,
    /// Số nhịp chần chừ thêm tối đa.
    dawdle: usize,
    /// Xác suất rẽ sang cọc lì xì.
    greed: f32,
    /// Xác suất ngoạm đúng lúc, tính theo mỗi tick.
    bite: f32,
}

impl Difficulty {
    fn skill(self) -> Skill {
        match self {
            Self::Easy => Skill { power: 0.095, beat: 100.0, dawdle: 4, greed: 0.2, bite: 0.05 },
            Self::Normal => Skill { power: 0.08, beat: 70.0, dawdle: 3, greed: 0.4, bite: 0.12 },
            Self::Hard => Skill { power: 0.062, beat: 45.0, dawdle: 1, greed: 0.7, bite: 0.3 },
        }
    }
}

#[derive(Clone, Debug)]
struct Plan {
    dir: i32,
    hold: i32,
    at: i32,
}

/// Lệnh mà máy đưa ra; đi qua đúng API như người chơi.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Action {
    Press,
    Release { hold: i32, at: i32, dir: i32 },
}

#[derive(Clone, Debug)]
pub struct Bot {
    difficulty: Difficulty,
    rng: Rng,
    plan: Option<Plan>,
    rest_until: i32,
}

impl Bot {
    pub fn new(difficulty: Difficulty, seed: u64) -> Self {
        Self { difficulty, rng: Rng::new(seed), plan: None, rest_until: 0 }
    }

    pub fn think(&mut self, t: i32, role: Role, lion: &Lion, track: &Track) -> Option<Action> {
        match lion.phase {
            Phase::Finished => None,
            Phase::Loc => self.think_loc(t, role, lion),
            Phase::Racing => self.think_jump(t, role, lion, track),
        }
    }

    fn think_jump(&mut self, t: i32, role: Role, lion: &Lion, track: &Track) -> Option<Action> {
        if self.plan.is_none() {
            // Bạn cùng lân đang bay thì lấy đà trước; lân vừa ngã thì chờ.
            let ready = match &lion.jump {
                None if lion.turn() == role => t,
                Some(j) if j.miss.is_none() && j.role != role => j.land,
                _ => return None,
            };
            self.plan = self.make_plan(t.max(0), ready.max(0), role, lion, track);
        }
        let plan = self.plan.clone()?;
        if t >= plan.at {
            self.plan = None;
            return Some(Action::Release { hold: plan.hold, at: plan.at, dir: plan.dir });
        }
        (t >= plan.at - plan.hold && !lion.charging[role as usize]).then_some(Action::Press)
    }

    fn make_plan(&mut self, t: i32, ready: i32, role: Role, lion: &Lion, track: &Track) -> Option<Plan> {
        let skill = self.difficulty.skill();
        // Khi đầu còn đang bay, `head` vẫn là cọc sẽ bỏ lại: chính là đích của đuôi.
        let from = if role == Role::Head { lion.head } else { lion.tail };
        let need = track.pole(from.row, from.lane)?.need;
        let dir = match role {
            Role::Tail => lion.vacated? as i32 - from.lane as i32,
            Role::Head => {
                let options: Vec<i32> = (-1..=1).filter(|d| need[(d + 1) as usize].is_some()).collect();
                let pole = |d: i32| track.pole(from.row + 1, (from.lane as i32 + d) as usize);
                let rich = options.iter().copied().find(|&d| pole(d).is_some_and(|p| p.lixi));
                let safe = options.iter().copied().find(|&d| pole(d).is_some_and(|p| !p.lixi));
                match rich {
                    Some(d) if self.rng.chance(skill.greed) => d,
                    _ => safe.or(rich)?,
                }
            }
        };
        let need = need.get((dir + 1) as usize).copied().flatten()?;
        let power = (need + self.rng.gauss() * skill.power).clamp(0.1, 1.0);
        let hold = (power * CHARGE_MS as f32) as i32;
        let earliest = (t + hold).max(ready + 40);
        let beats = (earliest + BEAT_MS - 1) / BEAT_MS + self.rng.below(skill.dawdle + 1) as i32;
        let at = beats * BEAT_MS + (self.rng.gauss() * skill.beat) as i32;
        Some(Plan { dir, hold, at: at.max(earliest) })
    }

    fn think_loc(&mut self, t: i32, role: Role, lion: &Lion) -> Option<Action> {
        self.plan = None;
        if t < self.rest_until {
            return None;
        }
        match role {
            Role::Tail => match lion.lift_since {
                None => Some(Action::Press),
                Some(s) if t - s > LIFT_TIRED_MS => {
                    self.rest_until = t + 400;
                    Some(Action::Release { hold: 0, at: t, dir: 0 })
                }
                _ => None,
            },
            Role::Head => {
                let good = lion.lift(t) >= LIFT_NEEDED && swing(t).abs() <= SWING_WINDOW * 0.8;
                (good && self.rng.chance(self.difficulty.skill().bite)).then_some(Action::Press)
            }
        }
    }
}
