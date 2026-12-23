use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio_tungstenite::{connect_async, tungstenite::Message, MaybeTlsStream, WebSocketStream};

struct Client(WebSocketStream<MaybeTlsStream<TcpStream>>);

impl Client {
    async fn connect(url: &str) -> Self {
        Self(connect_async(url).await.unwrap().0)
    }
    async fn raw(&mut self, s: &str) {
        self.0.send(Message::text(s)).await.unwrap();
    }
    async fn send(&mut self, v: Value) {
        self.raw(&v.to_string()).await;
    }
    /// Đọc tới khi gặp tin thỏa điều kiện.
    async fn until(&mut self, what: &str, f: impl Fn(&Value) -> bool) -> Value {
        tokio::time::timeout(Duration::from_secs(8), async {
            loop {
                let m = self.0.next().await.expect("đứt kết nối").unwrap();
                if let Message::Text(t) = m {
                    let v: Value = serde_json::from_str(&t).unwrap();
                    if f(&v) {
                        return v;
                    }
                }
            }
        })
        .await
        .unwrap_or_else(|_| panic!("không nhận được: {what}"))
    }
    async fn of(&mut self, ty: &str) -> Value {
        self.until(ty, |v| v["type"] == ty).await
    }
}

async fn start() -> String {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}/ws", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, server::app(".")).await.unwrap() });
    url
}

async fn create(url: &str) -> (Client, String, String) {
    let mut a = Client::connect(url).await;
    a.send(json!({"type":"create","name":"An"})).await;
    let token = a.of("welcome").await["token"].as_str().unwrap().to_string();
    let code = a.of("room").await["room"]["code"].as_str().unwrap().to_string();
    (a, code, token)
}

#[tokio::test]
async fn friends_share_a_lion_and_race() {
    let url = start().await;
    let (mut a, code, _) = create(&url).await;
    let mut b = Client::connect(&url).await;
    b.send(json!({"type":"join","code":code.to_lowercase(),"name":"Bình"})).await;
    let room = b.of("room").await;
    let p = &room["room"]["players"];
    assert_eq!((&p[0]["lion"], &p[1]["lion"]), (&json!(0), &json!(0)));
    assert_eq!((&p[0]["role"], &p[1]["role"]), (&json!("head"), &json!("tail")));

    // Khách không được bắt đầu; chủ phòng thì được.
    b.send(json!({"type":"start"})).await;
    a.send(json!({"type":"start"})).await;
    let race = b.of("race").await;
    assert_eq!(race["lions"].as_array().unwrap().len(), 3);
    // Đang đếm ngược nên cú nhảy bị từ chối.
    a.send(json!({"type":"release","hold":400,"at":0,"dir":0})).await;
    a.of("rejected").await;
    // Lân toàn máy phải tự chạy.
    a.until("máy nhảy", |v| v["type"] == "lion" && v["index"] == 1 && !v["lion"]["jump"].is_null()).await;
}

#[tokio::test]
async fn drop_mid_race_then_resume() {
    let url = start().await;
    let (mut a, code, _) = create(&url).await;
    let mut b = Client::connect(&url).await;
    b.send(json!({"type":"join","code":code,"name":"Bình"})).await;
    let token = b.of("welcome").await["token"].as_str().unwrap().to_string();
    a.send(json!({"type":"start"})).await;
    b.of("race").await;
    drop(b);
    a.until("Bình rớt mạng", |v| v["type"] == "room" && v["room"]["players"][1]["connected"] == false).await;

    let mut b = Client::connect(&url).await;
    b.send(json!({"type":"resume","token":token})).await;
    let room = b.of("room").await;
    assert_eq!(room["room"]["players"][1]["connected"], true);
    assert_eq!(room["room"]["players"][1]["role"], "tail");
    b.of("race").await;

    b.send(json!({"type":"leave"})).await;
    a.until("Bình rời", |v| v["type"] == "room" && v["room"]["players"].as_array().unwrap().len() == 1).await;
    let mut c = Client::connect(&url).await;
    c.send(json!({"type":"resume","token":token})).await;
    assert_eq!(c.of("error").await["code"], "expired");
}

#[tokio::test]
async fn bad_input_is_handled() {
    let url = start().await;
    let (mut a, code, _) = create(&url).await;
    for junk in ["", "{", "[]", r#"{"type":"seat","lion":-1,"role":"head"}"#, r#"{"type":"emote","id":999}"#] {
        a.raw(junk).await;
        assert_eq!(a.of("error").await["code"], "bad_message");
    }
    a.send(json!({"type":"seat","lion":99,"role":"head"})).await;
    a.send(json!({"type":"press","at":0})).await;
    a.send(json!({"type":"ping","t":5})).await;
    assert_eq!(a.of("pong").await["t"], 5.0);

    let mut b = Client::connect(&url).await;
    b.send(json!({"type":"join","code":"?????","name":"x"})).await;
    assert_eq!(b.of("error").await["code"], "no_room");

    // Mặc định 3 lân = 6 chỗ; người thứ 7 bị từ chối.
    let mut all = Vec::new();
    for _ in 0..5 {
        let mut c = Client::connect(&url).await;
        c.send(json!({"type":"join","code":code,"name":"y"})).await;
        c.of("welcome").await;
        all.push(c);
    }
    b.send(json!({"type":"join","code":code,"name":"z"})).await;
    assert_eq!(b.of("error").await["code"], "room_full");
}

#[tokio::test]
async fn flooding_closes_the_connection() {
    let url = start().await;
    let mut a = Client::connect(&url).await;
    for _ in 0..200 {
        if a.0.send(Message::text(r#"{"type":"ping","t":1}"#)).await.is_err() {
            break;
        }
    }
    let closed = tokio::time::timeout(Duration::from_secs(5), async {
        while let Some(Ok(m)) = a.0.next().await {
            if m.is_close() {
                break;
            }
        }
    });
    assert!(closed.await.is_ok());
}
