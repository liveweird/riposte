//! The authoritative Riposte server.
//!
//! Milestone 0 provides the HTTP/WebSocket surface and a health check; the full
//! tick loop and state broadcast are wired in Milestone 1.

use axum::Router;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use riposte_protocol::{ClientMessage, ServerMessage};

/// Build the server's router.
pub fn router() -> Router {
    Router::new()
        .route("/healthz", get(healthz))
        .route("/ws", get(ws_upgrade))
}

/// Liveness probe.
async fn healthz() -> StatusCode {
    StatusCode::OK
}

/// Upgrade an HTTP request to a WebSocket connection.
async fn ws_upgrade(ws: WebSocketUpgrade) -> impl IntoResponse {
    ws.on_upgrade(handle_socket)
}

/// Handle one client connection.
///
/// Milestone 0 stub: answer `Ping` with `Pong` until the client disconnects.
async fn handle_socket(mut socket: WebSocket) {
    while let Some(Ok(message)) = socket.recv().await {
        let Message::Text(text) = message else {
            break;
        };
        match serde_json::from_str::<ClientMessage>(&text) {
            Ok(ClientMessage::Ping { t }) => {
                let Ok(json) = serde_json::to_string(&ServerMessage::Pong { t }) else {
                    continue;
                };
                if socket.send(Message::Text(json.into())).await.is_err() {
                    break;
                }
            }
            Ok(_) => {}
            Err(_) => break,
        }
    }
}
