use crate::rng::Rng;
use serde::Serialize;
use ts_rs::TS;

pub const LANES: usize = 3;
pub const DEFAULT_ROWS: usize = 36;
const LANE_WIDTH: f32 = 1.8;

#[derive(Clone, Debug, Serialize, TS)]
#[ts(export)]
pub struct Pole {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    /// Sai số lực cho phép khi đáp xuống cọc này.
    pub tolerance: f32,
    pub lixi: bool,
    /// Lực cần để nhảy sang trái / thẳng / phải ở hàng kế; None = không có cọc.
    pub need: [Option<f32>; 3],
}

#[derive(Clone, Debug, Serialize, TS)]
#[ts(export)]
pub struct Track {
    pub rows: Vec<[Option<Pole>; LANES]>,
}

impl Track {
    pub fn generate(seed: u64, rows: usize) -> Self {
        assert!(rows >= 4);
        let mut rng = Rng::new(seed);
        let mut out: Vec<[Option<Pole>; LANES]> = Vec::with_capacity(rows);
        let mut main = 1usize;
        let (mut z, mut base) = (0.0f32, 1.6f32);

        for r in 0..rows {
            let progress = r as f32 / (rows - 1) as f32;
            let flat = r < 3 || r + 2 >= rows;
            let mut row: [Option<Pole>; LANES] = Default::default();
            if r > 0 {
                z += 2.2 + progress * 0.7 + if flat { 0.0 } else { rng.range(0.0, 0.5) };
            }
            if flat {
                // Vài hàng đầu và hai hàng cuối chỉ có cọc giữa.
                if r >= 3 {
                    main = 1;
                }
            } else {
                let step = rng.below(3) as i32 - 1;
                main = (main as i32 + step).clamp(0, 2) as usize;
                base = (base + rng.range(-0.25, 0.35) * (0.5 + progress)).clamp(1.2, 3.2);
            }
            let tolerance = 0.17 - 0.05 * progress;
            let pole = |y: f32, tolerance: f32, lixi: bool, lane: usize| Pole {
                x: (lane as f32 - 1.0) * LANE_WIDTH,
                y,
                z,
                tolerance,
                lixi,
                need: [None; 3],
            };
            row[main] = Some(pole(base, tolerance, false, main));
            // Hàng áp chót của đoạn rẽ nhánh luôn có cọc giữa để nối về đích.
            if r + 3 == rows && main != 1 {
                row[1] = Some(pole(base, tolerance, false, 1));
            }
            if !flat {
                for (lane, slot) in row.iter_mut().enumerate() {
                    if slot.is_none() && rng.chance(0.45) {
                        // Cọc phụ khó hơn; phần lớn có lì xì.
                        let y = base + rng.range(0.1, 0.5);
                        *slot = Some(pole(y, tolerance * 0.75, rng.chance(0.75), lane));
                    }
                }
            }
            // Không để ngõ cụt: mỗi cọc hàng trước phải có ít nhất một cọc kế trong tầm.
            if let Some(prev) = out.last() {
                for (lane, from) in prev.iter().enumerate() {
                    let reachable = (lane.saturating_sub(1)..=(lane + 1).min(2)).any(|l| row[l].is_some());
                    if from.is_some() && !reachable {
                        row[1] = Some(pole(base, tolerance, false, 1));
                    }
                }
            }
            out.push(row);
        }

        for r in 0..rows - 1 {
            for lane in 0..LANES {
                let Some(from) = out[r][lane].clone() else { continue };
                for dir in -1i32..=1 {
                    let to = lane as i32 + dir;
                    if !(0..LANES as i32).contains(&to) {
                        continue;
                    }
                    let need = out[r + 1][to as usize].as_ref().map(|p| power_needed(&from, p));
                    if let Some(p) = out[r][lane].as_mut() {
                        p.need[(dir + 1) as usize] = need;
                    }
                }
            }
        }
        Self { rows: out }
    }

    pub fn len(&self) -> usize {
        self.rows.len()
    }

    pub fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }

    pub fn pole(&self, row: usize, lane: usize) -> Option<&Pole> {
        self.rows.get(row)?.get(lane)?.as_ref()
    }
}

fn power_needed(from: &Pole, to: &Pole) -> f32 {
    let d = (to.x - from.x).hypot(to.z - from.z);
    (0.40 + (d - 2.2) * 0.27 + (to.y - from.y) * 0.15).clamp(0.32, 0.9)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_track_has_no_dead_end() {
        for seed in 0..2000 {
            let t = Track::generate(seed, DEFAULT_ROWS);
            assert!(t.pole(0, 1).is_some() && t.pole(1, 1).is_some());
            for r in 0..t.len() - 1 {
                assert!(t.rows[r].iter().any(Option::is_some));
                for p in t.rows[r].iter().flatten() {
                    assert!(p.need.iter().any(Option::is_some), "ngõ cụt: seed {seed}, hàng {r}");
                }
            }
        }
    }

    #[test]
    fn same_seed_same_track() {
        let (a, b) = (Track::generate(7, 30), Track::generate(7, 30));
        assert_eq!(format!("{a:?}"), format!("{b:?}"));
    }
}
