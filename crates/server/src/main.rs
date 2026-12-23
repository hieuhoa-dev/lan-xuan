#[tokio::main]
async fn main() -> std::io::Result<()> {
    let port = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080u16);
    let web = std::env::var("WEB_DIR").unwrap_or_else(|_| "web/dist".into());
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    println!("Lân Xuân: http://localhost:{port}");
    axum::serve(listener, server::app(&web))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
}
