use crate::bot::{Action, Bot, Difficulty};
use crate::lion::{Lion, Phase, Role};
use crate::track::Track;
use crate::*;
use serde::Serialize;

/// Hằng số client cần để vẽ đúng (không để client tự chép lại luật).
#[derive(Clone, Debug, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct Rules {
    pub beat_ms: i32,
    pub beat_window_ms: i32,
    pub charge_ms: i32,
    pub flight_ms: i32,
    pub flight_boost_ms: i32,
    pub boost_streak: u32,
    pub boost_tolerance: f32,
    pub lift_ms: i32,
    pub lift_tired_ms: i32,
    pub lift_needed: f32,
    pub swing_ms: i32,
    pub swing_window: f32,
    pub time_limit_ms: i32,
}

impl Default for Rules {
    fn default() -> Self {
        Self {
            beat_ms: BEAT_MS,
            beat_window_ms: BEAT_WINDOW_MS,
            charge_ms: CHARGE_MS,
            flight_ms: FLIGHT_MS,
            flight_boost_ms: FLIGHT_BOOST_MS,
            boost_streak: BOOST_STREAK,
            boost_tolerance: BOOST_TOLERANCE,
            lift_ms: LIFT_MS,
            lift_tired_ms: LIFT_TIRED_MS,
            lift_needed: LIFT_NEEDED,
            swing_ms: SWING_MS,
            swing_window: SWING_WINDOW,
            time_limit_ms: TIME_LIMIT_MS,
        }
    }
}

#[derive(Debug)]
pub struct Race {
    pub track: Track,
    pub lions: Vec<Lion>,
    bots: Vec<[Option<Bot>; 2]>,
    difficulty: Difficulty,
    seed: u64,
    dirty: Vec<bool>,
    over: bool,
}

impl Race {
    /// Trận mới với toàn bộ chỗ do máy điều khiển.
    pub fn new(seed: u64, lions: usize, rows: usize, difficulty: Difficulty) -> Self {
        let mut race = Self {
            track: Track::generate(seed, rows),
            lions: vec![Lion::default(); lions],
            bots: (0..lions).map(|_| [None, None]).collect(),
            difficulty,
            seed,
            dirty: vec![false; lions],
            over: false,
        };
        for lion in 0..lions {
            for role in Role::ALL {
                race.set_bot(lion, role, true);
            }
        }
        race
    }

    pub fn set_bot(&mut self, lion: usize, role: Role, bot: bool) {
        self.bots[lion][role as usize] = bot.then(|| {
            self.seed = self.seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1442);
            Bot::new(self.difficulty, self.seed)
        });
        // Người vừa rời đi có thể đang giữ nút dở.
        let l = &mut self.lions[lion];
        l.charging[role as usize] = false;
        if role == Role::Tail {
            l.lift_since = None;
        }
        self.dirty[lion] = true;
    }

    pub fn press(&mut self, lion: usize, role: Role, t: i32) {
        let l = &mut self.lions[lion];
        match (l.phase, role) {
            (Phase::Racing, _) => l.charging[role as usize] = true,
            (Phase::Loc, Role::Tail) => l.lift_since = Some(t),
            (Phase::Loc, Role::Head) => {
                if l.bite(t) {
                    self.settle_ranks();
                }
            }
            (Phase::Finished, _) => return,
        }
        self.dirty[lion] = true;
    }

    /// Trả về false nếu cú nhảy bị từ chối (chưa tới lượt).
    pub fn release(&mut self, lion: usize, role: Role, hold: i32, at: i32, dir: i32) -> bool {
        self.dirty[lion] = true;
        let l = &mut self.lions[lion];
        if l.phase == Phase::Loc {
            if role == Role::Tail {
                l.lift_since = None;
            }
            return true;
        }
        let ok = l.release(role, hold, at, dir, &self.track);
        l.score = base_score(l);
        ok
    }

    pub fn step(&mut self, t: i32) {
        if self.over {
            return;
        }
        for i in 0..self.lions.len() {
            if self.lions[i].settle(t, &self.track) {
                self.lions[i].score = base_score(&self.lions[i]);
                self.dirty[i] = true;
            }
            for role in Role::ALL {
                let Some(mut bot) = self.bots[i][role as usize].take() else { continue };
                match bot.think(t, role, &self.lions[i], &self.track) {
                    Some(Action::Press) => self.press(i, role, t),
                    Some(Action::Release { hold, at, dir }) => {
                        self.release(i, role, hold, at, dir);
                    }
                    None => {}
                }
                self.bots[i][role as usize] = Some(bot);
            }
        }
        // Không bắt người chơi ngồi chờ các đội toàn máy.
        let has_human = |i: &usize| self.bots[*i].iter().any(Option::is_none);
        let done = |i: usize| self.lions[i].phase == Phase::Finished;
        let humans: Vec<usize> = (0..self.lions.len()).filter(has_human).collect();
        let all_done = if humans.is_empty() {
            (0..self.lions.len()).all(done)
        } else {
            humans.iter().all(|&i| done(i))
        };
        if t >= TIME_LIMIT_MS || all_done {
            self.over = true;
            self.settle_ranks();
            self.dirty.fill(true);
        }
    }

    pub fn is_over(&self) -> bool {
        self.over
    }

    /// Lấy danh sách lân vừa thay đổi và xóa cờ.
    pub fn take_dirty(&mut self) -> Vec<usize> {
        let out = (0..self.dirty.len()).filter(|&i| self.dirty[i]).collect();
        self.dirty.fill(false);
        out
    }

    /// Về đích trước xếp trước; chưa về thì xếp theo quãng đường (chỉ khi trận kết thúc).
    fn settle_ranks(&mut self) {
        let mut order: Vec<usize> = (0..self.lions.len()).collect();
        order.sort_by_key(|&i| {
            let l = &self.lions[i];
            (l.finish.unwrap_or(i32::MAX), std::cmp::Reverse(l.progress()))
        });
        for (rank, i) in order.into_iter().enumerate() {
            let l = &mut self.lions[i];
            if l.finish.is_some() || self.over {
                l.rank = Some(rank);
                l.score = base_score(l) + if l.finish.is_some() { RANK_POINTS[rank.min(3)] } else { 0 };
            }
        }
    }
}

fn base_score(l: &Lion) -> u32 {
    l.lixi.len() as u32 * LIXI_POINTS + l.synced * SYNC_POINTS
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lion::Miss;

    fn race() -> Race {
        let mut r = Race::new(3, 2, 30, Difficulty::Normal);
        r.set_bot(0, Role::Head, false);
        r.set_bot(0, Role::Tail, false);
        r
    }

    /// Lực đúng để nhảy thẳng từ cọc hiện tại (ba hàng đầu chỉ có làn giữa).
    fn hold(r: &Race, row: usize) -> i32 {
        (r.track.pole(row, 1).unwrap().need[1].unwrap() * CHARGE_MS as f32) as i32
    }

    #[test]
    fn head_and_tail_must_alternate() {
        let mut r = race();
        let h = hold(&r, 1);
        assert!(!r.release(0, Role::Tail, h, 600, 0), "đuôi không được đi trước");
        assert!(r.release(0, Role::Head, h, 600, 0));
        r.step(1100);
        assert_eq!(r.lions[0].head.row, 2);
        assert!(!r.release(0, Role::Head, h, 1200, 0), "thân lân đã giãn hết");
        assert!(r.release(0, Role::Tail, hold(&r, 0), 1200, 0));
        r.step(1700);
        assert_eq!(r.lions[0].tail.row, 1);
    }

    #[test]
    fn cannot_jump_during_countdown() {
        let mut r = race();
        let h = hold(&r, 1);
        assert!(!r.release(0, Role::Head, h, -50, 0));
    }

    #[test]
    fn bad_power_falls_and_recovers_on_same_pole() {
        let mut r = race();
        assert!(r.release(0, Role::Head, 10, 600, 0));
        assert_eq!(r.lions[0].jump.as_ref().unwrap().miss, Some(Miss::Short));
        let h = hold(&r, 1);
        assert!(!r.release(0, Role::Head, h, 1500, 0), "đang ngã");
        r.step(600 + FLIGHT_MS + FALL_MS);
        assert_eq!(r.lions[0].head.row, 1);
        assert!(r.release(0, Role::Head, h, 3000, 0));
        assert_eq!(r.lions[0].falls, 1);
    }

    #[test]
    fn jumping_to_empty_lane_misses() {
        let mut r = race();
        let h = hold(&r, 1);
        r.release(0, Role::Head, h, 600, 1);
        assert_eq!(r.lions[0].jump.as_ref().unwrap().miss, Some(Miss::NoPole));
    }

    #[test]
    fn slightly_early_partner_is_accepted() {
        let mut r = race();
        let (h, t) = (hold(&r, 1), hold(&r, 0));
        r.release(0, Role::Head, h, 600, 0);
        assert!(!r.release(0, Role::Tail, t, 600 + FLIGHT_MS - EARLY_GRACE_MS - 1, 0));
        assert!(r.release(0, Role::Tail, t, 600 + FLIGHT_MS - EARLY_GRACE_MS, 0));
        assert_eq!(r.lions[0].jump.as_ref().unwrap().start, 600 + FLIGHT_MS);
    }

    #[test]
    fn loc_needs_both_players() {
        let mut l = Lion { phase: Phase::Loc, ..Default::default() };
        assert!(!l.bite(2000), "đuôi chưa nâng");
        l.lift_since = Some(2700);
        assert!(!l.bite(4500), "lộc đang đung đưa ra xa");
        l.bite_ready = 0;
        assert!(l.bite(4000));
    }

    fn simulate(seed: u64, d: Difficulty) -> (i32, u32, u32) {
        let mut r = Race::new(seed, 4, track::DEFAULT_ROWS, d);
        let mut t = -3000;
        while !r.is_over() {
            r.step(t);
            t += 50;
            assert!(t < TIME_LIMIT_MS + 1000);
        }
        for l in &r.lions {
            assert!(l.head.row > l.tail.row && l.head.row - l.tail.row <= 2);
            assert!(l.rank.is_some());
        }
        let win = r.lions.iter().filter_map(|l| l.finish).min().expect("không đội nào về đích");
        let n = r.lions.len() as u32;
        (win, r.lions.iter().map(|l| l.falls).sum::<u32>() / n, r.lions.iter().map(|l| l.synced).sum::<u32>() / n)
    }

    #[test]
    fn a_thousand_bot_races_finish() {
        let mut avg = Vec::new();
        for (d, n) in [(Difficulty::Easy, 300), (Difficulty::Normal, 400), (Difficulty::Hard, 300)] {
            let runs: Vec<_> = (0..n).map(|s| simulate(s, d)).collect();
            let mut wins: Vec<i32> = runs.iter().map(|r| r.0).collect();
            wins.sort();
            let mean = wins.iter().sum::<i32>() / n as i32;
            println!(
                "{d:?}: thắng TB {}s, min {}s, max {}s, ngã {}, đúng nhịp {}",
                mean / 1000,
                wins[0] / 1000,
                wins[n as usize - 1] / 1000,
                runs.iter().map(|r| r.1).sum::<u32>() / n as u32,
                runs.iter().map(|r| r.2).sum::<u32>() / n as u32
            );
            avg.push(mean);
        }
        assert!(avg[0] > avg[1] && avg[1] > avg[2], "độ khó phải tăng dần: {avg:?}");
        assert!((110_000..=180_000).contains(&avg[1]), "mức vừa nên kéo dài 2–3 phút");
    }
}
