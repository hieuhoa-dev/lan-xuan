//! Luật chơi thuần của Lân Xuân: không I/O, không đồng hồ hệ thống.
//! Mọi mốc thời gian là mili-giây tính từ lúc trận bắt đầu (âm = đang đếm ngược).

pub mod bot;
pub mod lion;
pub mod race;
pub mod rng;
pub mod track;

pub use bot::Difficulty;
pub use lion::{Jump, Lion, Miss, Phase, PoleRef, Role};
pub use race::{Race, Rules};
pub use track::{Pole, Track};

/// Một nhịp trống (100 BPM).
pub const BEAT_MS: i32 = 600;
/// Thả lệch nhịp tối đa chừng này vẫn tính là đúng nhịp.
pub const BEAT_WINDOW_MS: i32 = 95;
/// Giữ bao lâu thì đầy lực.
pub const CHARGE_MS: i32 = 900;
pub const FLIGHT_MS: i32 = 450;
pub const FLIGHT_BOOST_MS: i32 = 330;
/// Chuỗi đúng nhịp để vào trạng thái "Đồng điệu".
pub const BOOST_STREAK: u32 = 4;
pub const BOOST_TOLERANCE: f32 = 1.3;
pub const FALL_MS: i32 = 1500;
/// Thả sớm hơn lúc bạn cùng lân tiếp đất chừng này vẫn được nhận.
pub const EARLY_GRACE_MS: i32 = 120;

/// Hái lộc: đuôi nâng dần, giữ quá lâu thì mỏi.
pub const LIFT_MS: i32 = 1000;
pub const LIFT_TIRED_MS: i32 = 3200;
pub const LIFT_NEEDED: f32 = 0.7;
pub const SWING_MS: i32 = 2000;
pub const SWING_WINDOW: f32 = 0.4;
pub const BITE_COOLDOWN_MS: i32 = 600;

pub const TIME_LIMIT_MS: i32 = 240_000;
pub const LIXI_POINTS: u32 = 15;
pub const SYNC_POINTS: u32 = 2;
pub const RANK_POINTS: [u32; 4] = [300, 200, 120, 60];
