//! Binary entrypoint: spawn the tick loop, then bind and serve.

use std::net::SocketAddr;

use riposte_server::{Shared, router};

#[tokio::main]
async fn main() {
    let shared = Shared::new();
    tokio::spawn(shared.clone().run_tick_loop());

    let app = router(shared);
    // The bind address is configurable so the server can listen on all
    // interfaces inside a container; it defaults to loopback for local dev.
    let bind = std::env::var("RIPOSTE_BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:3000".to_string());
    let addr = bind
        .parse::<SocketAddr>()
        .expect("RIPOSTE_BIND_ADDR must be a valid socket address");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    axum::serve(listener, app).await.expect("server error");
}
