use crate::track::Track;
use crate::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Head,
    Tail,
}

impl Role {
    pub const ALL: [Role; 2] = [Role::Head, Role::Tail];

    pub fn other(self) -> Self {
        match self {
            Role::Head => Role::Tail,
            Role::Tail => Role::Head,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct PoleRef {
    pub row: usize,
    pub lane: usize,
}

/// Vì sao trượt chân.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum Miss {
    Short,
    Long,
    NoPole,
    WrongLane,
}

#[derive(Clone, Debug, PartialEq, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct Jump {
    pub role: Role,
    pub from: PoleRef,
    /// `lane` có thể trỏ vào chỗ không có cọc khi nhảy trượt.
    pub to_row: usize,
    pub to_lane: i32,
    pub start: i32,
    pub land: i32,
    /// Lúc lân sẵn sàng nhảy tiếp (bằng `land`, hoặc sau khi leo lại cọc).
    pub end: i32,
    pub miss: Option<Miss>,
    pub on_beat: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Racing,
    /// Đã tới cuối đường, đang hái lộc.
    Loc,
    Finished,
}

#[derive(Clone, Debug, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct Lion {
    pub head: PoleRef,
    pub tail: PoleRef,
    /// Làn của cọc nằm giữa đầu và đuôi: nơi đuôi phải bước tới.
    pub vacated: Option<usize>,
    pub jump: Option<Jump>,
    pub phase: Phase,
    pub charging: [bool; 2],
    pub streak: u32,
    pub best_streak: u32,
    pub synced: u32,
    pub falls: u32,
    /// Các hàng đã nhặt lì xì (mỗi hàng đầu lân chỉ đáp một cọc).
    pub lixi: Vec<usize>,
    pub lift_since: Option<i32>,
    pub bite_ready: i32,
    pub finish: Option<i32>,
    pub rank: Option<usize>,
    pub score: u32,
}

impl Default for Lion {
    fn default() -> Self {
        Self {
            head: PoleRef { row: 1, lane: 1 },
            tail: PoleRef { row: 0, lane: 1 },
            vacated: None,
            jump: None,
            phase: Phase::Racing,
            charging: [false; 2],
            streak: 0,
            best_streak: 0,
            synced: 0,
            falls: 0,
            lixi: Vec::new(),
            lift_since: None,
            bite_ready: 0,
            finish: None,
            rank: None,
            score: 0,
        }
    }
}

pub fn on_beat(t: i32) -> bool {
    let off = t.rem_euclid(BEAT_MS);
    off.min(BEAT_MS - off) <= BEAT_WINDOW_MS
}

/// Vị trí đung đưa của chùm lộc, -1..1.
pub fn swing(t: i32) -> f32 {
    (t as f32 / SWING_MS as f32 * std::f32::consts::TAU).sin()
}

impl Lion {
    /// Thân lân chỉ giãn 1–2 hàng, nên đầu và đuôi luôn phải thay phiên.
    pub fn turn(&self) -> Role {
        if self.head.row - self.tail.row <= 1 {
            Role::Head
        } else {
            Role::Tail
        }
    }

    pub fn boosted(&self) -> bool {
        self.streak >= BOOST_STREAK
    }

    pub fn lift(&self, t: i32) -> f32 {
        match self.lift_since {
            Some(s) if t - s <= LIFT_TIRED_MS => ((t - s) as f32 / LIFT_MS as f32).clamp(0.0, 1.0),
            _ => 0.0,
        }
    }

    pub fn progress(&self) -> usize {
        self.head.row + self.tail.row
    }

    /// Áp dụng cú nhảy đã xong tại thời điểm `t`. Trả về true nếu có thay đổi.
    pub fn settle(&mut self, t: i32, track: &Track) -> bool {
        if self.jump.as_ref().is_some_and(|j| t >= j.end) {
            self.land(track);
            return true;
        }
        false
    }

    fn land(&mut self, track: &Track) {
        let Some(j) = self.jump.take() else { return };
        if j.miss.is_some() {
            return;
        }
        let to = PoleRef { row: j.to_row, lane: j.to_lane as usize };
        match j.role {
            Role::Head => {
                self.head = to;
                if track.pole(to.row, to.lane).is_some_and(|p| p.lixi) {
                    self.lixi.push(to.row);
                }
            }
            Role::Tail => self.tail = to,
        }
        if self.head.row + 1 == track.len() && self.tail.row + 2 == track.len() {
            self.phase = Phase::Loc;
            self.charging = [false; 2];
        }
    }

    /// Thả nút nhảy. Trả về false nếu chưa tới lượt.
    pub fn release(&mut self, role: Role, hold: i32, at: i32, dir: i32, track: &Track) -> bool {
        self.charging[role as usize] = false;
        if self.phase != Phase::Racing || at < 0 {
            return false;
        }
        self.settle(at, track);
        let mut start = at;
        if let Some(j) = &self.jump {
            if j.miss.is_some() || j.role == role || j.land - at > EARLY_GRACE_MS {
                return false;
            }
            start = j.land;
            self.land(track);
        }
        if self.phase != Phase::Racing || self.turn() != role {
            return false;
        }

        let from = if role == Role::Head { self.head } else { self.tail };
        let dir = dir.clamp(-1, 1);
        let to_lane = from.lane as i32 + dir;
        let power = (hold as f32 / CHARGE_MS as f32).clamp(0.0, 1.0);
        let need = track.pole(from.row, from.lane).and_then(|p| p.need[(dir + 1) as usize]);
        let miss = match need {
            None => Some(Miss::NoPole),
            // Đuôi phải bước đúng cọc đầu vừa rời.
            Some(_) if role == Role::Tail && Some(to_lane as usize) != self.vacated => Some(Miss::WrongLane),
            Some(need) => {
                let base = track.pole(from.row + 1, to_lane as usize).map_or(0.0, |p| p.tolerance);
                let tol = if self.boosted() { base * BOOST_TOLERANCE } else { base };
                if power < need - tol {
                    Some(Miss::Short)
                } else if power > need + tol {
                    Some(Miss::Long)
                } else {
                    None
                }
            }
        };

        let beat = on_beat(at);
        let flight = if self.boosted() { FLIGHT_BOOST_MS } else { FLIGHT_MS };
        let land = start + flight;
        if miss.is_some() {
            self.falls += 1;
            self.streak = 0;
        } else {
            if beat {
                self.streak += 1;
                self.synced += 1;
                self.best_streak = self.best_streak.max(self.streak);
            } else {
                self.streak = 0;
            }
            if role == Role::Head {
                self.vacated = Some(from.lane);
            }
        }
        self.jump = Some(Jump {
            role,
            from,
            to_row: from.row + 1,
            to_lane,
            start,
            land,
            end: if miss.is_some() { land + FALL_MS } else { land },
            miss,
            on_beat: beat,
        });
        true
    }

    /// Đầu lân ngoạm lộc. Trả về true nếu hái được.
    pub fn bite(&mut self, t: i32) -> bool {
        if self.phase != Phase::Loc || t < self.bite_ready {
            return false;
        }
        if self.lift(t) >= LIFT_NEEDED && swing(t).abs() <= SWING_WINDOW {
            self.phase = Phase::Finished;
            self.finish = Some(t);
            return true;
        }
        self.bite_ready = t + BITE_COOLDOWN_MS;
        false
    }
}
