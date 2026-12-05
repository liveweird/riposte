//! Binary entrypoint: spawn the tick loop, then bind and serve.

use std::net::SocketAddr;

use riposte_server::{Shared, router};

#[tokio::main]
async fn main() {
    let shared = Shared::new();
    tokio::spawn(shared.clone().run_tick_loop());

    let app = router(shared);
    let addr = SocketAddr::from(([127, 0, 0, 1], 3000));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    axum::serve(listener, app).await.expect("server error");
}
