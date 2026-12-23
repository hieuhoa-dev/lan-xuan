pub mod protocol;
pub mod room;
pub mod ws;

use axum::{routing::get, Router};
use tower_http::{compression::CompressionLayer, services::ServeDir};

pub fn app(web_dir: &str) -> Router {
    Router::new()
        .route("/ws", get(ws::upgrade))
        .route("/health", get(|| async { "ok" }))
        .fallback_service(ServeDir::new(web_dir))
        .layer(CompressionLayer::new())
        .with_state(ws::App::default())
}
