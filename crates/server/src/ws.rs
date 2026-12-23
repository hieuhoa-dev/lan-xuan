use crate::protocol::{ClientMsg, ErrorCode, ServerMsg};
use crate::room::{Cmd, Entry, Outbox, Rooms};
use axum::extract::ws::{Message, Utf8Bytes, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::response::{IntoResponse, Response};
use futures_util::{SinkExt, StreamExt};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, oneshot, Semaphore};

const MAX_CONNECTIONS: usize = 2000;
const MAX_MESSAGE: usize = 1024;
const IDLE: Duration = Duration::from_secs(20);
const RATE_PER_SEC: f32 = 40.0;
const RATE_BURST: f32 = 80.0;

static NEXT_CONN: AtomicU64 = AtomicU64::new(1);

#[derive(Clone)]
pub struct App {
    pub rooms: Rooms,
    slots: Arc<Semaphore>,
}

impl Default for App {
    fn default() -> Self {
        Self { rooms: Rooms::default(), slots: Arc::new(Semaphore::new(MAX_CONNECTIONS)) }
    }
}

pub async fn upgrade(ws: WebSocketUpgrade, State(app): State<App>) -> Response {
    let Ok(permit) = app.slots.clone().try_acquire_owned() else {
        return axum::http::StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    ws.max_message_size(MAX_MESSAGE).max_frame_size(MAX_MESSAGE).on_upgrade(move |socket| async move {
        serve(socket, app.rooms).await;
        drop(permit);
    })
}

struct Seat {
    room: mpsc::Sender<Cmd>,
    player: u32,
}

async fn serve(socket: WebSocket, rooms: Rooms) {
    let conn = NEXT_CONN.fetch_add(1, Ordering::Relaxed);
    let (mut sink, mut stream) = socket.split();
    let (out, mut outbox) = mpsc::channel::<Utf8Bytes>(256);
    let mut seat: Option<Seat> = None;
    let mut tokens = RATE_BURST;
    let mut refilled = Instant::now();
    let mut last_seen = Instant::now();

    loop {
        // Client không đọc kịp: đóng, để nó kết nối lại với trạng thái mới.
        if out.capacity() == 0 {
            break;
        }
        tokio::select! {
            Some(text) = outbox.recv() => {
                let sent = tokio::time::timeout(Duration::from_secs(5), sink.send(Message::Text(text))).await;
                if !matches!(sent, Ok(Ok(()))) {
                    break;
                }
            }
            _ = tokio::time::sleep_until((last_seen + IDLE).into()) => break,
            incoming = stream.next() => {
                let Some(Ok(message)) = incoming else { break };
                last_seen = Instant::now();
                tokens = (tokens + refilled.elapsed().as_secs_f32() * RATE_PER_SEC).min(RATE_BURST) - 1.0;
                refilled = Instant::now();
                if tokens < 0.0 {
                    break;
                }
                let text = match message {
                    Message::Text(t) => t,
                    Message::Close(_) => break,
                    _ => continue,
                };
                match serde_json::from_str::<ClientMsg>(&text) {
                    Ok(msg) => on_message(msg, conn, &out, &mut seat, &rooms).await,
                    Err(_) => reply(&out, &ServerMsg::Error { code: ErrorCode::BadMessage }),
                }
            }
        }
    }
    if let Some(s) = seat {
        let _ = s.room.send(Cmd::Gone { player: s.player, conn }).await;
    }
}

fn reply(out: &Outbox, msg: &ServerMsg) {
    if let Ok(text) = serde_json::to_string(msg) {
        let _ = out.try_send(text.into());
    }
}

async fn on_message(msg: ClientMsg, conn: u64, out: &Outbox, seat: &mut Option<Seat>, rooms: &Rooms) {
    if let ClientMsg::Ping { t } = msg {
        return reply(out, &ServerMsg::Pong { t, server: rooms.now() });
    }
    if let Some(s) = seat {
        let leaving = matches!(msg, ClientMsg::Leave);
        let alive = s.room.send(Cmd::Msg { player: s.player, conn, msg }).await.is_ok();
        if leaving || !alive {
            *seat = None;
        }
        return;
    }
    let (room, missing, entry) = match msg {
        ClientMsg::Create { name } => (rooms.create(), ErrorCode::ServerFull, Entry::New { name }),
        ClientMsg::Join { code, name } => (rooms.find(&code), ErrorCode::NoRoom, Entry::New { name }),
        ClientMsg::Resume { token } => {
            let code = token.split('-').next().unwrap_or_default().to_string();
            (rooms.find(&code), ErrorCode::Expired, Entry::Resume { token })
        }
        _ => return,
    };
    let result = match room {
        None => Err(missing),
        Some(room) => {
            let (tx, rx) = oneshot::channel();
            let sent = room.send(Cmd::Enter { entry, conn, out: out.clone(), reply: tx }).await;
            match (sent, rx.await) {
                (Ok(()), Ok(Ok(player))) => Ok(Seat { room, player }),
                (_, Ok(Err(code))) => Err(code),
                _ => Err(missing),
            }
        }
    };
    match result {
        Ok(s) => *seat = Some(s),
        Err(code) => reply(out, &ServerMsg::Error { code }),
    }
}
