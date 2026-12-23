use serde::{Deserialize, Serialize};
use sim::{Difficulty, Lion, Role, Rules, Track};
use ts_rs::TS;

pub const MAX_NAME_CHARS: usize = 16;
pub const EMOTES: u8 = 5;

/// `at` luôn là đồng hồ máy chủ (ms) do client ước lượng qua ping/pong.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMsg {
    Create { name: String },
    Join { code: String, name: String },
    Resume { token: String },
    Seat { lion: usize, role: Role },
    Settings { lions: usize, difficulty: Difficulty },
    Start,
    ToLobby,
    Press { at: f64 },
    Release { hold: f64, at: f64, dir: i32 },
    Emote { id: u8 },
    Leave,
    Ping { t: f64 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    Lobby,
    Racing,
    Results,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PlayerView {
    pub id: u32,
    pub name: String,
    pub lion: usize,
    pub role: Role,
    pub connected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RoomView {
    pub code: String,
    pub stage: Stage,
    pub host: u32,
    pub lions: usize,
    pub difficulty: Difficulty,
    pub players: Vec<PlayerView>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    NoRoom,
    RoomFull,
    ServerFull,
    Expired,
    BadMessage,
    SeatTaken,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMsg {
    Welcome { token: String, id: u32 },
    Room { room: RoomView },
    Race { track: Track, rules: Rules, start_at: f64, lions: Vec<Lion> },
    Lion { index: usize, lion: Lion },
    /// Cú nhảy vừa gửi không hợp lệ (chưa tới lượt).
    Rejected,
    Emote { lion: usize, role: Role, id: u8 },
    Error { code: ErrorCode },
    Pong { t: f64, server: f64 },
}

/// Bỏ ký tự điều khiển, gộp khoảng trắng, cắt độ dài.
pub fn clean_name(raw: &str) -> String {
    let visible: String = raw
        .chars()
        .map(|c| if c.is_whitespace() { ' ' } else { c })
        // Ký tự đổi hướng chữ và độ rộng 0 có thể làm hỏng giao diện của người khác.
        .filter(|c| !c.is_control() && !matches!(*c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2069}' | '\u{FEFF}'))
        .collect();
    let joined = visible.split_whitespace().collect::<Vec<_>>().join(" ");
    let name: String = joined.chars().take(MAX_NAME_CHARS).collect();
    if name.is_empty() { "Khách".into() } else { name.trim_end().to_string() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_cleaned() {
        assert_eq!(clean_name("  Bé   Na\n"), "Bé Na");
        assert_eq!(clean_name("\u{202E}\u{200B} "), "Khách");
        assert_eq!(clean_name(&"ă".repeat(50)).chars().count(), MAX_NAME_CHARS);
    }
}
