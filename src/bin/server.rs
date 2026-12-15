//! Internal service. The Worker is the only public HTTP endpoint.
use axum::{
    extract::{rejection::JsonRejection, DefaultBodyLimit, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use std::{
    env,
    sync::Arc,
    time::{Duration, Instant},
};
use sudachi::dic::dictionary::JapaneseDictionary;
use tokio::{net::TcpListener, sync::Semaphore, task, time::timeout};
use vertical_writing::{convert, server_dictionary, Invalid, Result, LIMITS};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    text: String,
    height: usize,
}

#[derive(Clone)]
struct App {
    dictionary: Arc<JapaneseDictionary>,
    slots: Arc<Semaphore>,
}

async fn handle(
    State(app): State<App>,
    body: std::result::Result<Json<Input>, JsonRejection>,
) -> Response {
    let input = match body {
        Ok(Json(value)) => value,
        Err(err) => {
            return match err.status() {
                StatusCode::PAYLOAD_TOO_LARGE => StatusCode::PAYLOAD_TOO_LARGE,
                StatusCode::UNSUPPORTED_MEDIA_TYPE => StatusCode::UNSUPPORTED_MEDIA_TYPE,
                _ => StatusCode::BAD_REQUEST,
            }
            .into_response()
        }
    };
    let Ok(slot) = app.slots.try_acquire_owned() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    let work = task::spawn_blocking(move || {
        // Retain the permit even if the caller disconnects or times out.
        let _slot = slot;
        let start = Instant::now();
        let result = convert(&input.text, input.height, &app.dictionary);
        (result, start.elapsed())
    });
    match timeout(Duration::from_secs(2), work).await {
        Ok(Ok((Ok(output), elapsed))) => {
            let timing = format!("convert;dur={:.3}", elapsed.as_secs_f64() * 1000.0);
            let mut response = output.into_response();
            response
                .headers_mut()
                .insert("server-timing", timing.parse().unwrap());
            response
        }
        Ok(Ok((Err(Invalid::TooLarge), _))) => StatusCode::PAYLOAD_TOO_LARGE.into_response(),
        Ok(Ok((Err(Invalid::Input), _))) => StatusCode::BAD_REQUEST.into_response(),
        _ => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    // Do not leak text from a third-party parser panic to container logs.
    std::panic::set_hook(Box::new(|_| eprintln!("Internal service error")));
    let state = App {
        dictionary: Arc::new(server_dictionary()?),
        slots: Arc::new(Semaphore::new(2)),
    };
    let app = Router::new()
        .route("/health", get(|| async { StatusCode::NO_CONTENT }))
        .route("/api/convert", post(handle))
        .layer(DefaultBodyLimit::max(LIMITS.bytes))
        .layer(axum::middleware::map_response(
            |mut response: Response| async move {
                response
                    .headers_mut()
                    .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
                response
            },
        ))
        .with_state(state);
    let bind = env::var("BIND_ADDRESS").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let listener = TcpListener::bind(bind).await?;
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown())
        .await?;
    Ok(())
}

#[cfg(unix)]
async fn shutdown() {
    use tokio::signal::unix::{signal, SignalKind};
    let mut term = signal(SignalKind::terminate()).expect("SIGTERM");
    tokio::select! {
        _ = term.recv() => (),
        _ = tokio::signal::ctrl_c() => (),
    }
}

#[cfg(not(unix))]
async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}
