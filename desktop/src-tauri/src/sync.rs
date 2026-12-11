//! PLACEHOLDER: the sync engine is owned by agent 3, who replaces this file.
//! Only the public API below is binding (used by main.rs and gateway.rs).

use crate::session::RemoteSession;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;

#[derive(Clone)]
pub struct SyncHandle {
    inner: Arc<Inner>,
}

#[allow(dead_code)]
struct Inner {
    app: tauri::AppHandle,
    data_dir: PathBuf,
    remote: String,
    session: Arc<RwLock<Option<RemoteSession>>>,
    client: reqwest::Client,
}

impl SyncHandle {
    /// Called from the Tauri setup hook once the local backend answers
    /// /sync/health (the SQLite schema exists). Use tauri::async_runtime::spawn
    /// for background tasks.
    pub fn spawn(
        app: tauri::AppHandle,
        data_dir: PathBuf,
        remote: String,
        session: Arc<RwLock<Option<RemoteSession>>>,
    ) -> SyncHandle {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(5))
            .build()
            .expect("client http");
        SyncHandle {
            inner: Arc::new(Inner { app, data_dir, remote, session, client }),
        }
    }

    /// Ask for a sync cycle as soon as possible.
    pub fn trigger(&self) {}

    /// Full pull of the caller's store (first login on this computer).
    pub async fn full_pull(&self) -> Result<(), String> {
        Ok(())
    }

    /// GET <remote>/sync/health answers 200 within 5 s.
    pub async fn is_online(&self) -> bool {
        let url = format!("{}/sync/health", self.inner.remote.trim_end_matches('/'));
        matches!(self.inner.client.get(url).send().await, Ok(r) if r.status().is_success())
    }
}
