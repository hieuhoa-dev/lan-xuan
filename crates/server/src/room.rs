use crate::protocol::*;
use axum::extract::ws::Utf8Bytes;
use rand::Rng;
use sim::{Difficulty, Race, Role, Rules};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, oneshot};

const TICK: Duration = Duration::from_millis(50);
const COUNTDOWN_MS: f64 = 4000.0;
const RECONNECT: Duration = Duration::from_secs(60);
const MAX_ROOMS: usize = 500;
/// Mốc thời gian client gửi chỉ được lùi tối đa chừng này so với lúc nhận.
const MAX_LAG_MS: f64 = 250.0;
const CODE_CHARS: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";

pub type Outbox = mpsc::Sender<Utf8Bytes>;

pub enum Entry {
    New { name: String },
    Resume { token: String },
}

pub enum Cmd {
    Enter { entry: Entry, conn: u64, out: Outbox, reply: oneshot::Sender<Result<u32, ErrorCode>> },
    Msg { player: u32, conn: u64, msg: ClientMsg },
    Gone { player: u32, conn: u64 },
}

#[derive(Clone)]
pub struct Rooms {
    /// Độ dài đường đua; đổi bằng biến môi trường ROWS.
    rows: usize,
    epoch: Instant,
    map: Arc<Mutex<HashMap<String, mpsc::Sender<Cmd>>>>,
}

impl Default for Rooms {
    fn default() -> Self {
        let rows = std::env::var("ROWS").ok().and_then(|r| r.parse().ok()).unwrap_or(sim::track::DEFAULT_ROWS);
        Self { rows: rows.clamp(8, 80), epoch: Instant::now(), map: Arc::default() }
    }
}

impl Rooms {
    /// Đồng hồ máy chủ, ms.
    pub fn now(&self) -> f64 {
        self.epoch.elapsed().as_secs_f64() * 1000.0
    }

    pub fn find(&self, code: &str) -> Option<mpsc::Sender<Cmd>> {
        self.map.lock().unwrap().get(&code.trim().to_ascii_uppercase()).cloned()
    }

    pub fn create(&self) -> Option<mpsc::Sender<Cmd>> {
        let mut map = self.map.lock().unwrap();
        if map.len() >= MAX_ROOMS {
            return None;
        }
        let mut rng = rand::rng();
        let code = loop {
            let code: String = (0..5).map(|_| CODE_CHARS[rng.random_range(0..CODE_CHARS.len())] as char).collect();
            if !map.contains_key(&code) {
                break code;
            }
        };
        let (tx, rx) = mpsc::channel(256);
        map.insert(code.clone(), tx.clone());
        let rooms = self.clone();
        tokio::spawn(async move {
            // Gỡ phòng khỏi danh bạ kể cả khi task phòng bị panic.
            let _guard = Unlist { rooms: rooms.clone(), code: code.clone() };
            Room::new(code, rooms).run(rx).await;
        });
        Some(tx)
    }
}

struct Unlist {
    rooms: Rooms,
    code: String,
}

impl Drop for Unlist {
    fn drop(&mut self) {
        if let Ok(mut map) = self.rooms.map.lock() {
            map.remove(&self.code);
        }
    }
}

struct Player {
    id: u32,
    name: String,
    token: String,
    lion: usize,
    role: Role,
    conn: u64,
    out: Option<Outbox>,
    lost_at: Instant,
}

struct Running {
    race: Race,
    start_at: f64,
}

struct Room {
    code: String,
    rooms: Rooms,
    stage: Stage,
    host: u32,
    lions: usize,
    difficulty: Difficulty,
    players: Vec<Player>,
    next_id: u32,
    running: Option<Running>,
    empty_since: Instant,
}

fn encode(msg: &ServerMsg) -> Utf8Bytes {
    serde_json::to_string(msg).expect("ServerMsg luôn mã hóa được").into()
}

impl Room {
    fn new(code: String, rooms: Rooms) -> Self {
        Self {
            code,
            rooms,
            stage: Stage::Lobby,
            host: 0,
            lions: 3,
            difficulty: Difficulty::Normal,
            players: Vec::new(),
            next_id: 1,
            running: None,
            empty_since: Instant::now(),
        }
    }

    async fn run(mut self, mut rx: mpsc::Receiver<Cmd>) {
        let mut tick = tokio::time::interval(TICK);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                cmd = rx.recv() => match cmd {
                    Some(cmd) => self.handle(cmd),
                    None => return,
                },
                _ = tick.tick() => {
                    self.tick();
                    if self.players.is_empty() && self.empty_since.elapsed() > Duration::from_secs(5) {
                        return;
                    }
                }
            }
        }
    }

    fn handle(&mut self, cmd: Cmd) {
        match cmd {
            Cmd::Enter { entry, conn, out, reply } => {
                let result = match entry {
                    Entry::New { name } => self.enter(name, conn, out),
                    Entry::Resume { token } => self.resume(&token, conn, out),
                };
                // Kết nối có thể đã đứt trong lúc chờ.
                if let Err(Ok(id)) = reply.send(result) {
                    self.gone(id, conn);
                }
            }
            Cmd::Gone { player, conn } => self.gone(player, conn),
            Cmd::Msg { player, conn, msg } => {
                // Bỏ qua tin từ kết nối cũ sau khi người chơi đã vào lại.
                if let Some(i) = self.players.iter().position(|p| p.id == player && p.conn == conn) {
                    self.message(i, msg);
                }
            }
        }
    }

    fn enter(&mut self, name: String, conn: u64, out: Outbox) -> Result<u32, ErrorCode> {
        let (lion, role) = self.best_free_seat().ok_or(ErrorCode::RoomFull)?;
        let id = self.next_id;
        self.next_id += 1;
        let secret: u128 = rand::rng().random();
        self.players.push(Player {
            id,
            name: clean_name(&name),
            token: format!("{}-{secret:032x}", self.code),
            lion,
            role,
            conn,
            out: Some(out),
            lost_at: Instant::now(),
        });
        self.admit(self.players.len() - 1);
        Ok(id)
    }

    fn resume(&mut self, token: &str, conn: u64, out: Outbox) -> Result<u32, ErrorCode> {
        let i = self.players.iter().position(|p| p.token == token).ok_or(ErrorCode::Expired)?;
        self.players[i].conn = conn;
        self.players[i].out = Some(out);
        self.admit(i);
        Ok(self.players[i].id)
    }

    fn admit(&mut self, i: usize) {
        let (id, lion, role) = (self.players[i].id, self.players[i].lion, self.players[i].role);
        self.send(i, &ServerMsg::Welcome { token: self.players[i].token.clone(), id });
        if let (Stage::Racing, Some(r)) = (self.stage, &mut self.running) {
            r.race.set_bot(lion, role, false);
        }
        self.pick_host();
        self.broadcast_room();
        if self.stage != Stage::Lobby {
            if let Some(msg) = self.race_msg() {
                self.send(i, &msg);
            }
        }
    }

    fn gone(&mut self, player: u32, conn: u64) {
        if let Some(i) = self.players.iter().position(|p| p.id == player && p.conn == conn) {
            self.players[i].out = None;
            self.players[i].lost_at = Instant::now();
            self.hand_to_bot(i);
            self.pick_host();
            self.broadcast_room();
        }
    }

    fn hand_to_bot(&mut self, i: usize) {
        let (lion, role) = (self.players[i].lion, self.players[i].role);
        if let (Stage::Racing, Some(r)) = (self.stage, &mut self.running) {
            r.race.set_bot(lion, role, true);
        }
    }

    fn remove(&mut self, i: usize) {
        self.hand_to_bot(i);
        self.players.remove(i);
        if self.players.is_empty() {
            self.empty_since = Instant::now();
        }
        self.pick_host();
        self.broadcast_room();
    }

    fn pick_host(&mut self) {
        let online = |p: &&Player| p.out.is_some();
        if !self.players.iter().filter(online).any(|p| p.id == self.host) {
            if let Some(p) = self.players.iter().find(online) {
                self.host = p.id;
            }
        }
    }

    fn seat_free(&self, lion: usize, role: Role) -> bool {
        !self.players.iter().any(|p| p.lion == lion && p.role == role)
    }

    /// Ưu tiên ghép cặp với người đang chơi cùng máy.
    fn best_free_seat(&self) -> Option<(usize, Role)> {
        let free = || {
            (0..self.lions)
                .flat_map(|l| Role::ALL.map(|r| (l, r)))
                .filter(|&(l, r)| self.seat_free(l, r))
        };
        free().find(|&(l, r)| !self.seat_free(l, r.other())).or_else(|| free().next())
    }

    fn message(&mut self, i: usize, msg: ClientMsg) {
        let is_host = self.players[i].id == self.host;
        let (lion, role) = (self.players[i].lion, self.players[i].role);
        match msg {
            ClientMsg::Seat { lion, role } if self.stage == Stage::Lobby && lion < self.lions => {
                if self.seat_free(lion, role) {
                    self.players[i].lion = lion;
                    self.players[i].role = role;
                    self.broadcast_room();
                } else if (lion, role) != (self.players[i].lion, self.players[i].role) {
                    self.send(i, &ServerMsg::Error { code: ErrorCode::SeatTaken });
                }
            }
            ClientMsg::Settings { lions, difficulty } if is_host && self.stage == Stage::Lobby => {
                let used = self.players.iter().map(|p| p.lion + 1).max().unwrap_or(0);
                self.lions = lions.clamp(2, 4).max(used);
                self.difficulty = difficulty;
                self.broadcast_room();
            }
            ClientMsg::Start if is_host && self.stage != Stage::Racing => self.start(),
            ClientMsg::ToLobby if is_host && self.stage == Stage::Results => {
                self.stage = Stage::Lobby;
                self.running = None;
                self.broadcast_room();
            }
            ClientMsg::Press { at } => {
                let Some(t) = self.race_time(at) else { return };
                if let Some(r) = &mut self.running {
                    r.race.press(lion, role, t);
                }
                self.flush();
            }
            ClientMsg::Release { hold, at, dir } => {
                let Some(t) = self.race_time(at) else { return };
                let hold = hold.clamp(0.0, 5000.0) as i32;
                let ok = self.running.as_mut().is_none_or(|r| r.race.release(lion, role, hold, t, dir));
                if !ok {
                    self.send(i, &ServerMsg::Rejected);
                }
                self.flush();
            }
            ClientMsg::Emote { id } if id < EMOTES => self.broadcast(&ServerMsg::Emote { lion, role, id }),
            ClientMsg::Leave => self.remove(i),
            _ => {}
        }
    }

    /// Đổi mốc của client sang giờ trận đấu, chặn khai gian thời điểm.
    fn race_time(&self, at: f64) -> Option<i32> {
        let r = self.running.as_ref().filter(|_| self.stage == Stage::Racing)?;
        let now = self.rooms.now();
        Some((at.clamp(now - MAX_LAG_MS, now) - r.start_at) as i32)
    }

    fn start(&mut self) {
        let mut race = Race::new(rand::rng().random(), self.lions, self.rooms.rows, self.difficulty);
        for p in self.players.iter().filter(|p| p.out.is_some()) {
            race.set_bot(p.lion, p.role, false);
        }
        race.take_dirty();
        self.running = Some(Running { race, start_at: self.rooms.now() + COUNTDOWN_MS });
        self.stage = Stage::Racing;
        self.broadcast_room();
        if let Some(msg) = self.race_msg() {
            self.broadcast(&msg);
        }
    }

    fn race_msg(&self) -> Option<ServerMsg> {
        self.running.as_ref().map(|r| ServerMsg::Race {
            track: r.race.track.clone(),
            rules: Rules::default(),
            start_at: r.start_at,
            lions: r.race.lions.clone(),
        })
    }

    fn tick(&mut self) {
        while let Some(i) = self.players.iter().position(|p| p.out.is_none() && p.lost_at.elapsed() > RECONNECT) {
            self.remove(i);
        }
        if self.stage != Stage::Racing {
            return;
        }
        let now = self.rooms.now();
        let over = self.running.as_mut().is_some_and(|r| {
            r.race.step((now - r.start_at) as i32);
            r.race.is_over()
        });
        self.flush();
        if over {
            self.stage = Stage::Results;
            self.broadcast_room();
        }
    }

    fn flush(&mut self) {
        let Some(r) = &mut self.running else { return };
        let msgs: Vec<ServerMsg> = r
            .race
            .take_dirty()
            .into_iter()
            .map(|index| ServerMsg::Lion { index, lion: r.race.lions[index].clone() })
            .collect();
        for m in &msgs {
            self.broadcast(m);
        }
    }

    fn broadcast_room(&self) {
        self.broadcast(&ServerMsg::Room {
            room: RoomView {
                code: self.code.clone(),
                stage: self.stage,
                host: self.host,
                lions: self.lions,
                difficulty: self.difficulty,
                players: self
                    .players
                    .iter()
                    .map(|p| PlayerView {
                        id: p.id,
                        name: p.name.clone(),
                        lion: p.lion,
                        role: p.role,
                        connected: p.out.is_some(),
                    })
                    .collect(),
            },
        });
    }

    // Hàng đợi đầy nghĩa là client quá chậm; ws.rs tự đóng kết nối đó và phòng nhận `Gone`.
    fn broadcast(&self, msg: &ServerMsg) {
        let text = encode(msg);
        for out in self.players.iter().filter_map(|p| p.out.as_ref()) {
            let _ = out.try_send(text.clone());
        }
    }

    fn send(&self, i: usize, msg: &ServerMsg) {
        if let Some(out) = &self.players[i].out {
            let _ = out.try_send(encode(msg));
        }
    }
}
