//! Binary entrypoint: bind and serve the Riposte server.

use std::net::SocketAddr;

use riposte_server::router;

#[tokio::main]
async fn main() {
    let app = router();
    let addr = SocketAddr::from(([127, 0, 0, 1], 3000));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    axum::serve(listener, app).await.expect("server error");
}
