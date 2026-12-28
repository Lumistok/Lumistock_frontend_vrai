//! Sync engine: keeps the local SQLite database (`lumistok.db`, shared with the
//! local backend sidecar) in step with the remote API (`/sync/*` routes).
//!
//! - Every 30 s (10 s while offline), on `trigger()`, and when the connection
//!   comes back: push local changes, then pull remote changes.
//! - Online means `GET {remote}/sync/health` answers 200 within 5 s.
//! - Cursors live in `sync.json` in the data dir.
//! - `_sync_base(table, id, column, value)` keeps the last synced value of each
//!   counter column, sent as `base` so the server merges counters by delta.
//! - `_sync_rows(table, id, updated_at, ligne)` remembers the last version received
//!   from the server for each row. A row whose `updated_at` differs from it has
//!   unsent local changes, whatever the computer's clock says. The old values of the
//!   columns it changed are sent as `avant`: the server then keeps a price changed
//!   online in the meantime.
//! - `_sync_envoi` holds the batch being sent, with its `push_id`. When the answer
//!   is lost, the same batch is sent again under the same id and the server does
//!   not count it twice.
//! - `_sync_refus` holds the rows the server refused: they stay pending and are
//!   tried again later, or as soon as somebody else signs in.
//! - `_sync_comptes` holds the version of each password. The server never sends
//!   passwords: one is recorded here when its owner signs in online, and forgotten
//!   when its version changes.
//! - `_sync_images` holds the pictures already sent.
//!
//! A computer used before any online sign-in has a local store ("non relié", see
//! `/local/*` in the backend). Nothing is synced then; the first online sign-in
//! pulls the online store, moves the local rows into it (`/local/relier`) and
//! the next cycle pushes them.
//!
//! Rows are written generically: the columns of each table come from
//! `PRAGMA table_info`, only known columns are written, and values follow the
//! storage form of SQLAlchemy on SQLite (JSON columns as JSON text, booleans as
//! 0/1, datetimes as naive UTC `YYYY-MM-DD HH:MM:SS.ffffff`).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, Notify, RwLock};

use crate::session::RemoteSession;

const DB_FILE: &str = "lumistok.db";
const STATE_FILE: &str = "sync.json";
const PUSH_BATCH: usize = 200;
/// Size of a batch, in bytes of JSON: a slow connection must get through one.
const PUSH_BYTES: usize = 600_000;
/// Seconds before a refused row is sent again.
const REFUS_DELAI: i64 = 600;
/// Version of what `sync.json` means. Version 2 pulls everything once more:
/// earlier versions could skip rows changed online.
const STATE_VERSION: u32 = 2;
const PULL_LIMIT: usize = 500;
const ONLINE_INTERVAL: Duration = Duration::from_secs(30);
const OFFLINE_INTERVAL: Duration = Duration::from_secs(10);
const HEALTH_TIMEOUT: Duration = Duration::from_secs(5);
const LOCAL_TIMEOUT: Duration = Duration::from_secs(20);
const ONLINE_CACHE: Duration = Duration::from_secs(10);
const OFFLINE_CACHE: Duration = Duration::from_secs(5);
const SCHEMA_TTL: Duration = Duration::from_secs(3600);
/// Format SQLAlchemy uses for `DateTime` columns on SQLite.
const SQLITE_DT: &str = "%Y-%m-%d %H:%M:%S%.6f";
/// Format sent to the server (naive UTC, ISO 8601).
const ISO_DT: &str = "%Y-%m-%dT%H:%M:%S%.6f";

#[derive(Clone)]
pub struct SyncHandle {
    inner: Arc<Inner>,
}

struct Inner {
    app: AppHandle,
    data_dir: PathBuf,
    remote: String,
    /// Local backend, and the key of `local.env` it asks for in `/local/relier`.
    local: String,
    local_key: String,
    session: Arc<RwLock<Option<RemoteSession>>>,
    http: reqwest::Client,
    wake: Notify,
    run_lock: Mutex<()>,
    schema: Mutex<Option<(Instant, Vec<TableSpec>)>>,
    online: std::sync::Mutex<Option<(Instant, bool)>>,
    last_sync: std::sync::Mutex<Option<String>>,
}

#[derive(Clone, Debug, Deserialize)]
struct TableSpec {
    name: String,
    #[serde(default = "default_direction")]
    direction: String,
    #[serde(default)]
    counters: Vec<String>,
    #[serde(default)]
    merge_lists: Vec<String>,
}

fn default_direction() -> String {
    "both".into()
}

impl TableSpec {
    fn pushes(&self) -> bool {
        self.direction == "both" || self.direction == "push"
    }
    fn pulls(&self) -> bool {
        self.direction == "both" || self.direction == "pull"
    }
}

#[derive(Deserialize)]
struct SchemaResp {
    #[serde(default)]
    tables: Vec<TableSpec>,
}

#[derive(Deserialize)]
struct PullResp {
    #[serde(default)]
    rows: Vec<TableRow>,
    #[serde(default)]
    next: Option<Value>,
    #[serde(default)]
    server_time: Option<String>,
    /// The account does not receive the tables reserved for managers.
    #[serde(default)]
    restreint: bool,
}

#[derive(Deserialize)]
struct TableRow {
    table: String,
    /// Id that was pushed; the server may answer with another row (same stock
    /// created on both sides).
    #[serde(default)]
    id: Option<String>,
    row: Value,
    /// Hard delete sent by `/sync/pull`: remove the row locally, never upsert it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    deleted: bool,
}

#[derive(Deserialize)]
struct PushResp {
    #[serde(default)]
    applied: Vec<TableRow>,
    #[serde(default)]
    rejected: Vec<Refus>,
}

#[derive(Deserialize)]
struct Refus {
    #[serde(default)]
    table: Option<String>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    reason: String,
}

/// Contents of `sync.json`. Unknown keys are kept as they are.
#[derive(Default, Serialize, Deserialize)]
struct SyncState {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_pull: Option<String>,
    /// Cursor of the accounts that receive only part of the tables. `last_pull` does
    /// not move with them, so that a manager still receives the rest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_pull_restreint: Option<String>,
    #[serde(default)]
    version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    magasin_id: Option<String>,
    #[serde(flatten)]
    other: Map<String, Value>,
}

#[derive(Clone, Serialize)]
struct StatusEvent {
    state: &'static str,
    last_sync: Option<String>,
    pending: u64,
    /// Rows the server refused, and why (`droits_insuffisants`, `periode_cloturee`…).
    refused: u64,
    refused_reason: Option<String>,
}

impl SyncHandle {
    pub fn spawn(
        app: AppHandle,
        data_dir: PathBuf,
        remote: String,
        session: Arc<RwLock<Option<RemoteSession>>>,
        local: String,
        local_key: String,
    ) -> SyncHandle {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(120))
            .connect_timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let state = load_state(&data_dir);
        let last_sync = state.last_pull.max(state.last_pull_restreint);
        let inner = Arc::new(Inner {
            app,
            data_dir,
            remote: remote.trim_end_matches('/').to_string(),
            local: local.trim_end_matches('/').to_string(),
            local_key,
            session,
            http,
            wake: Notify::new(),
            run_lock: Mutex::new(()),
            schema: Mutex::new(None),
            online: std::sync::Mutex::new(None),
            last_sync: std::sync::Mutex::new(last_sync),
        });
        let worker = inner.clone();
        tauri::async_runtime::spawn(async move { worker.run().await });
        SyncHandle { inner }
    }

    /// Runs a sync cycle as soon as possible.
    pub fn trigger(&self) {
        self.inner.wake.notify_one();
    }

    /// Pulls everything from the server (first login or store change).
    pub async fn full_pull(&self) -> Result<(), String> {
        let res = self.inner.cycle(true).await;
        if let Err(e) = &res {
            tracing::warn!("sync: full pull failed: {e}");
            self.inner.emit("error").await;
        }
        res
    }

    /// Runs a cycle now and waits for its end.
    pub async fn sync_now(&self) -> Result<(), String> {
        self.inner.cycle(false).await
    }

    /// Records the password that `user_id` just used online, so that it also opens a
    /// session without internet. `version` comes from `/sync/compte`.
    pub async fn record_password(&self, user_id: &str, password: &str, version: &str) -> Result<(), String> {
        let (db, id, v) = (self.inner.db_path(), user_id.to_string(), version.to_string());
        let known = blocking(move || {
            let conn = open_db(&db)?;
            let known = password_version(&conn, &id)?.is_some_and(|k| k == v);
            store_password_version(&conn, &id, &v)?;
            Ok(known)
        })
        .await?;
        // A password changed elsewhere, or a new account: its other details are late too.
        if !known {
            if let Err(e) = self.sync_now().await {
                tracing::warn!("sync: before recording a password: {e}");
            }
        }
        self.inner.local_password(user_id, password).await
    }

    /// Email of a user, from the local database.
    pub async fn email(&self, user_id: String) -> Option<String> {
        let db = self.inner.db_path();
        blocking(move || {
            open_db(&db)?
                .query_row("SELECT email FROM users WHERE _id = ?1", [user_id], |r| r.get(0))
                .map_err(|e| e.to_string())
        })
        .await
        .ok()
    }

    pub async fn is_online(&self) -> bool {
        let cached = *self.inner.online.lock().unwrap();
        if let Some((at, online)) = cached {
            let ttl = if online { ONLINE_CACHE } else { OFFLINE_CACHE };
            if at.elapsed() < ttl {
                return online;
            }
        }
        self.inner.check_online(true).await
    }
}

impl Inner {
    async fn run(self: Arc<Self>) {
        loop {
            let online = self.check_online(false).await;
            if online {
                if let Err(e) = self.cycle(false).await {
                    tracing::warn!("sync: cycle failed: {e}");
                    // A failure may mean the connection just dropped.
                    let state = if self.check_online(false).await { "error" } else { "offline" };
                    self.emit(state).await;
                }
            } else {
                let state = if self.unlinked().await.unwrap_or(false) { "local" } else { "offline" };
                self.emit(state).await;
            }
            let wait = if online { ONLINE_INTERVAL } else { OFFLINE_INTERVAL };
            tokio::select! {
                _ = tokio::time::sleep(wait) => {}
                _ = self.wake.notified() => {}
            }
        }
    }

    /// Live health check of the remote; updates the cache. When `wake` is set
    /// and the connection just came back, the sync loop is woken up.
    async fn check_online(&self, wake: bool) -> bool {
        let url = format!("{}/sync/health", self.remote);
        let online = matches!(
            self.http.get(&url).timeout(HEALTH_TIMEOUT).send().await,
            Ok(r) if r.status() == reqwest::StatusCode::OK
        );
        let previous = {
            let mut guard = self.online.lock().unwrap();
            let previous = guard.map(|(_, o)| o);
            *guard = Some((Instant::now(), online));
            previous
        };
        if wake && online && previous == Some(false) {
            self.wake.notify_one();
        }
        online
    }

    async fn emit(&self, state: &'static str) {
        let pending = self.pending().await;
        let db = self.db_path();
        let (refused, refused_reason) = blocking(move || refusals(&db)).await.unwrap_or_default();
        let last_sync = self.last_sync.lock().unwrap().clone();
        let event = StatusEvent { state, last_sync, pending, refused, refused_reason };
        if let Err(e) = self.app.emit("sync-status", event) {
            tracing::warn!("sync: cannot emit sync-status: {e}");
        }
    }

    async fn pending(&self) -> u64 {
        let specs = match self.schema.lock().await.as_ref() {
            Some((_, specs)) => specs.clone(),
            None => return 0,
        };
        let db = self.db_path();
        blocking(move || {
            let conn = open_db(&db)?;
            let mut total = 0u64;
            for spec in specs.iter().filter(|s| s.pushes()) {
                if table_columns(&conn, &spec.name)?.is_none() {
                    continue;
                }
                let sql = format!("SELECT COUNT(*) FROM {} AS t WHERE {}", quote(&spec.name), unsent_sql("_id"));
                let n: i64 = conn
                    .query_row(&sql, params![spec.name], |r| r.get(0))
                    .map_err(|e| e.to_string())?;
                total += n.max(0) as u64;
            }
            Ok(total)
        })
        .await
        .unwrap_or(0)
    }

    fn db_path(&self) -> PathBuf {
        self.data_dir.join(DB_FILE)
    }

    async fn cycle(&self, full: bool) -> Result<(), String> {
        let _guard = self.run_lock.lock().await;
        let unlinked = self.unlinked().await?;
        if unlinked && !full {
            // Local store only: it is linked by an online sign-in, never in the background.
            self.emit("local").await;
            return Ok(());
        }
        if self.session.read().await.is_none() {
            // Not signed in to the remote yet: nothing to sync.
            if !full {
                self.emit("session").await;
                return Ok(());
            }
            return Err("Aucune session distante".into());
        }
        self.emit("syncing").await;
        let specs = self.schema(full).await?;
        let mut state = load_state(&self.data_dir);
        if full || state.version < STATE_VERSION {
            state.last_pull = None;
            state.last_pull_restreint = None;
        }
        // Changes from the server still arrive when a push fails.
        let pushed = if full { Ok(()) } else { self.push(&specs).await };
        self.pull(&specs, &mut state).await?;
        if unlinked {
            self.link(state.magasin_id.as_deref()).await?;
        }
        state.version = STATE_VERSION;
        save_state(&self.data_dir, &state)?;
        pushed?;
        if !full {
            if let Err(e) = self.push_images().await {
                tracing::warn!("sync: pictures not sent: {e}");
            }
        }
        *self.last_sync.lock().unwrap() = Some(Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string());
        self.emit("online").await;
        Ok(())
    }

    /// True while this computer only has its local store.
    async fn unlinked(&self) -> Result<bool, String> {
        let url = format!("{}/local/etat", self.local);
        let resp = self.http.get(&url).timeout(LOCAL_TIMEOUT).send().await.map_err(|e| format!("{url}: {e}"))?;
        let value: Value = resp.json().await.map_err(|e| format!("{url}: {e}"))?;
        Ok(value.get("non_relie").and_then(Value::as_bool).unwrap_or(false))
    }

    async fn local_password(&self, user_id: &str, password: &str) -> Result<(), String> {
        let url = format!("{}/local/mot-de-passe", self.local);
        let resp = self
            .http
            .put(&url)
            .timeout(LOCAL_TIMEOUT)
            .header("X-Lumistok-Cle", &self.local_key)
            .json(&json!({ "user_id": user_id, "mot_de_passe": password }))
            .send()
            .await
            .map_err(|e| format!("{url}: {e}"))?;
        match resp.status() {
            s if s.is_success() => Ok(()),
            s => Err(format!("{url}: HTTP {s}")),
        }
    }

    /// Moves the local rows into the online store that was just pulled.
    async fn link(&self, magasin_id: Option<&str>) -> Result<(), String> {
        let magasin_id = magasin_id.ok_or("Magasin en ligne non reçu")?;
        let url = format!("{}/local/relier", self.local);
        let resp = self
            .http
            .post(&url)
            .header("X-Lumistok-Cle", &self.local_key)
            .json(&json!({ "magasin_id": magasin_id }))
            .send()
            .await
            .map_err(|e| format!("{url}: {e}"))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(format!("{url}: HTTP {status}: {text}"));
        }
        tracing::info!("sync: computer linked to store {magasin_id}: {text}");
        Ok(())
    }

    async fn schema(&self, refresh: bool) -> Result<Vec<TableSpec>, String> {
        {
            let cached = self.schema.lock().await;
            if let Some((at, specs)) = cached.as_ref() {
                if !refresh && at.elapsed() < SCHEMA_TTL {
                    return Ok(specs.clone());
                }
            }
        }
        let value = self.request(reqwest::Method::GET, "/sync/schema", &[], None).await?;
        let resp: SchemaResp = serde_json::from_value(value).map_err(|e| format!("/sync/schema: {e}"))?;
        let specs = resp.tables;
        *self.schema.lock().await = Some((Instant::now(), specs.clone()));
        Ok(specs)
    }

    /// Authenticated request to the remote. On 401 the access token is
    /// refreshed once and the request retried.
    async fn request(
        &self,
        method: reqwest::Method,
        path: &str,
        query: &[(&str, String)],
        body: Option<&Value>,
    ) -> Result<Value, String> {
        let url = format!("{}{}", self.remote, path);
        let token = self
            .session
            .read()
            .await
            .as_ref()
            .map(|s| s.access_token.clone())
            .ok_or_else(|| "Aucune session distante".to_string())?;
        let mut resp = self.send(&method, &url, query, body, &token).await?;
        if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
            let fresh = crate::session::refresh_shared(&self.remote, &self.data_dir, &self.session, &token).await?;
            resp = self.send(&method, &url, query, body, &fresh).await?;
        }
        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            let text: String = text.chars().take(300).collect();
            return Err(format!("{method} {path}: HTTP {status}: {text}"));
        }
        resp.json::<Value>().await.map_err(|e| format!("{method} {path}: {e}"))
    }

    async fn send(
        &self,
        method: &reqwest::Method,
        url: &str,
        query: &[(&str, String)],
        body: Option<&Value>,
        token: &str,
    ) -> Result<reqwest::Response, String> {
        let mut req = self.http.request(method.clone(), url).bearer_auth(token);
        if !query.is_empty() {
            req = req.query(query);
        }
        if let Some(body) = body {
            req = req.json(body);
        }
        req.send().await.map_err(|e| format!("{url}: {e}"))
    }

    async fn push(&self, specs: &[TableSpec]) -> Result<(), String> {
        // A batch whose answer never came goes first, unchanged.
        let db = self.db_path();
        if let Some(envoi) = blocking(move || load_envoi(&db)).await? {
            self.send_batch(specs, envoi).await?;
        }
        let push_specs: Vec<TableSpec> = specs.iter().filter(|s| s.pushes()).cloned().collect();
        let (db, account) = (self.db_path(), self.account().await);
        let outgoing = blocking(move || collect_push(&db, &push_specs, &account)).await?;
        for rows in batches(outgoing) {
            let db = self.db_path();
            let envoi = blocking(move || store_envoi(&db, rows)).await?;
            self.send_batch(specs, envoi).await?;
        }
        Ok(())
    }

    /// Who is signed in for the synchronisation.
    async fn account(&self) -> String {
        self.session.read().await.as_ref().and_then(RemoteSession::utilisateur).unwrap_or_default()
    }

    async fn send_batch(&self, specs: &[TableSpec], envoi: Envoi) -> Result<(), String> {
        let body = json!({ "rows": envoi.rows, "push_id": envoi.id });
        let account = self.account().await;
        let answer = self.request(reqwest::Method::POST, "/sync/push", &[], Some(&body)).await;
        let db = self.db_path();
        let value = match answer {
            Ok(v) => v,
            Err(e) => {
                // Unreadable or too large: this batch can never have been applied, its rows
                // are collected again. Any other refusal (401, 403, 429…) may follow a lost
                // answer: the batch keeps its id, so that it never counts twice.
                if ["400", "413"].iter().any(|s| e.starts_with(&format!("POST /sync/push: HTTP {s}"))) {
                    blocking(move || clear_envoi(&open_db(&db)?)).await?;
                }
                return Err(e);
            }
        };
        let resp: PushResp = serde_json::from_value(value).map_err(|e| format!("/sync/push: {e}"))?;
        for r in &resp.rejected {
            tracing::warn!("sync: row refused by server: {:?} {:?}: {}", r.table, r.id, r.reason);
        }
        let specs = specs.to_vec();
        blocking(move || write_applied(&db, &specs, &envoi, resp, &account)).await
    }

    /// Sends the pictures added on this computer (products, customers, logo).
    async fn push_images(&self) -> Result<(), String> {
        let (db, dir) = (self.db_path(), self.data_dir.join("uploads").join("images"));
        let dossier = dir.clone();
        let names = blocking(move || images_to_send(&db, &dossier)).await?;
        for name in names {
            let Ok(content) = tokio::fs::read(dir.join(&name)).await else { continue };
            let token = self.session.read().await.as_ref().map(|s| s.access_token.clone()).ok_or("Aucune session distante")?;
            let url = format!("{}/sync/images/{name}", self.remote);
            let resp = self.http.put(&url).bearer_auth(token).body(content).send().await.map_err(|e| format!("{url}: {e}"))?;
            let status = resp.status().as_u16();
            // 400 / 413: this file will never be accepted. Anything else (an older
            // server answers 404) is tried again at the next cycle.
            if !resp.status().is_success() && !matches!(status, 400 | 413) {
                return Err(format!("{url}: HTTP {status}"));
            }
            let db = self.db_path();
            blocking(move || {
                open_db(&db)?
                    .execute("INSERT OR IGNORE INTO _sync_images (nom) VALUES (?1)", [name])
                    .map(|_| ())
                    .map_err(|e| e.to_string())
            })
            .await?;
        }
        Ok(())
    }

    async fn pull(&self, specs: &[TableSpec], state: &mut SyncState) -> Result<(), String> {
        let restricted = self.session.read().await.as_ref().is_some_and(RemoteSession::restreinte);
        // Text dates of one format: the greatest is the latest.
        let since = if restricted { state.last_pull.clone().max(state.last_pull_restreint.clone()) } else { state.last_pull.clone() };
        let since = since.unwrap_or_default();
        let mut partial = false;
        let mut cursor: Option<String> = None;
        let mut first_server_time: Option<String> = None;
        loop {
            let mut query = vec![("since", since.clone()), ("limit", PULL_LIMIT.to_string()), ("v", "2".into())];
            if let Some(c) = &cursor {
                query.push(("cursor", c.clone()));
            }
            let asked_at = Utc::now().timestamp_millis();
            let value = self.request(reqwest::Method::GET, "/sync/pull", &query, None).await?;
            let resp: PullResp = serde_json::from_value(value).map_err(|e| format!("/sync/pull: {e}"))?;
            if first_server_time.is_none() {
                first_server_time = resp.server_time.clone();
            }
            partial |= resp.restreint;
            let empty = resp.rows.is_empty();
            if !empty {
                let db = self.db_path();
                let specs_all = specs.to_vec();
                let rows = resp.rows;
                if let Some(id) = blocking(move || apply_pull_page(&db, &specs_all, rows, asked_at)).await? {
                    state.magasin_id = Some(id);
                }
            }
            let next = match resp.next {
                Some(Value::String(s)) if !s.is_empty() => Some(s),
                Some(Value::Number(n)) => Some(n.to_string()),
                _ => None,
            };
            match next {
                Some(n) if !empty && cursor.as_deref() != Some(n.as_str()) => cursor = Some(n),
                _ => break,
            }
        }
        // The time of the first page: rows changed while paging are fetched next time.
        if let Some(t) = first_server_time {
            if partial {
                state.last_pull_restreint = Some(t);
            } else {
                state.last_pull = Some(t);
            }
        }
        Ok(())
    }
}

// ---------------------------------------------------------------- state file

fn load_state(dir: &Path) -> SyncState {
    std::fs::read(dir.join(STATE_FILE))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_state(dir: &Path, state: &SyncState) -> Result<(), String> {
    let data = serde_json::to_vec_pretty(state).map_err(|e| e.to_string())?;
    let tmp = dir.join(format!("{STATE_FILE}.tmp"));
    std::fs::write(&tmp, data).map_err(|e| format!("{}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, dir.join(STATE_FILE)).map_err(|e| format!("{STATE_FILE}: {e}"))
}

// ---------------------------------------------------------------- database

async fn blocking<T, F>(f: F) -> Result<T, String>
where
    F: FnOnce() -> Result<T, String> + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("sync task: {e}"))?
}

fn open_db(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    conn.busy_timeout(Duration::from_secs(15)).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS _sync_base (\
           \"table\" TEXT NOT NULL, id TEXT NOT NULL, \"column\" TEXT NOT NULL, value, \
           PRIMARY KEY (\"table\", id, \"column\"));\
         CREATE TABLE IF NOT EXISTS _sync_rows (\
           \"table\" TEXT NOT NULL, id TEXT NOT NULL, updated_at TEXT, ligne TEXT, \
           PRIMARY KEY (\"table\", id));\
         CREATE TABLE IF NOT EXISTS _sync_envoi (id TEXT PRIMARY KEY, lignes TEXT NOT NULL);\
         CREATE TABLE IF NOT EXISTS _sync_refus (\
           \"table\" TEXT NOT NULL, id TEXT NOT NULL, updated_at TEXT, raison TEXT, essai INTEGER NOT NULL, \
           compte TEXT, \
           PRIMARY KEY (\"table\", id));\
         CREATE TABLE IF NOT EXISTS _sync_images (nom TEXT PRIMARY KEY);\
         CREATE TABLE IF NOT EXISTS _sync_comptes (id TEXT PRIMARY KEY, version TEXT, enregistre INTEGER);",
    )
    .map_err(|e| e.to_string())?;
    // Databases of version 1.1.0 and earlier.
    if table_columns(&conn, "_sync_rows")?.is_some_and(|cols| cols.iter().all(|c| c.name != "ligne")) {
        conn.execute_batch("ALTER TABLE _sync_rows ADD COLUMN ligne TEXT").map_err(|e| e.to_string())?;
    }
    Ok(conn)
}

/// Condition on `t` (its table name is `?1`): the row has changes the server has not acknowledged.
fn unsent_sql(pk: &str) -> String {
    format!(
        "NOT EXISTS (SELECT 1 FROM _sync_rows r WHERE r.\"table\" = ?1 AND r.id = t.{} AND r.updated_at IS t.updated_at)",
        quote(pk)
    )
}

#[derive(Clone)]
struct ColumnInfo {
    name: String,
    kind: Kind,
    notnull: bool,
    pk: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Json,
    DateTime,
    Bool,
    Int,
    Num,
    Text,
}

fn kind_of(decl: &str) -> Kind {
    let d = decl.to_ascii_uppercase();
    if d.contains("JSON") {
        Kind::Json
    } else if d.contains("DATE") || d.contains("TIME") {
        Kind::DateTime
    } else if d.contains("BOOL") {
        Kind::Bool
    } else if d.contains("INT") {
        Kind::Int
    } else if d.contains("NUM") || d.contains("DEC") || d.contains("REAL") || d.contains("FLOA") || d.contains("DOUB") {
        Kind::Num
    } else {
        Kind::Text
    }
}

fn quote(ident: &str) -> String {
    format!("\"{}\"", ident.replace('"', "\"\""))
}

/// Columns of a table, or `None` when the table does not exist locally.
fn table_columns(conn: &Connection, table: &str) -> Result<Option<Vec<ColumnInfo>>, String> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({})", quote(table)))
        .map_err(|e| e.to_string())?;
    let cols = stmt
        .query_map([], |r| {
            let decl: Option<String> = r.get(2)?;
            Ok(ColumnInfo {
                name: r.get(1)?,
                kind: kind_of(decl.as_deref().unwrap_or("")),
                notnull: r.get::<_, i64>(3)? != 0,
                pk: r.get::<_, i64>(5)? != 0,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(if cols.is_empty() { None } else { Some(cols) })
}

struct TableMeta {
    cols: Vec<ColumnInfo>,
    pk: String,
}

impl TableMeta {
    fn col(&self, name: &str) -> Option<&ColumnInfo> {
        self.cols.iter().find(|c| c.name == name)
    }
}

/// Cache of `PRAGMA table_info` for one database operation.
struct Tables<'c> {
    conn: &'c Connection,
    cache: HashMap<String, Option<TableMeta>>,
}

impl<'c> Tables<'c> {
    fn new(conn: &'c Connection) -> Self {
        Tables { conn, cache: HashMap::new() }
    }

    fn get(&mut self, table: &str) -> Result<Option<&TableMeta>, String> {
        if !self.cache.contains_key(table) {
            let meta = table_columns(self.conn, table)?.map(|cols| {
                let pk = cols
                    .iter()
                    .find(|c| c.pk)
                    .map(|c| c.name.clone())
                    .unwrap_or_else(|| "_id".into());
                TableMeta { cols, pk }
            });
            if meta.is_none() {
                tracing::warn!("sync: table {table} does not exist locally, rows skipped");
            }
            self.cache.insert(table.to_string(), meta);
        }
        Ok(self.cache.get(table).and_then(|m| m.as_ref()))
    }
}

// ---------------------------------------------------------------- value conversion

/// Parses the datetime forms the server or the local backend may produce and
/// returns it as naive UTC.
fn parse_dt(s: &str) -> Option<NaiveDateTime> {
    let s = s.trim();
    if s.is_empty() {
        return None;
    }
    if let Ok(d) = DateTime::parse_from_rfc3339(s) {
        return Some(d.with_timezone(&Utc).naive_utc());
    }
    for fmt in ["%Y-%m-%dT%H:%M:%S%.f%:z", "%Y-%m-%d %H:%M:%S%.f%:z", "%Y-%m-%dT%H:%M:%S%.f%z", "%Y-%m-%d %H:%M:%S%.f%z"] {
        if let Ok(d) = DateTime::parse_from_str(s, fmt) {
            return Some(d.with_timezone(&Utc).naive_utc());
        }
    }
    for fmt in ["%Y-%m-%dT%H:%M:%S%.f", "%Y-%m-%d %H:%M:%S%.f", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M"] {
        if let Ok(d) = NaiveDateTime::parse_from_str(s, fmt) {
            return Some(d);
        }
    }
    // Flask's default JSON form: "Wed, 11 Dec 2026 10:00:00 GMT".
    if let Ok(d) = DateTime::parse_from_rfc2822(s) {
        return Some(d.with_timezone(&Utc).naive_utc());
    }
    if let Ok(d) = NaiveDate::parse_from_str(s, "%Y-%m-%d") {
        return d.and_hms_opt(0, 0, 0);
    }
    None
}

fn dt_string(v: &Value) -> Option<String> {
    match v {
        Value::String(s) => Some(s.clone()),
        // Tagged forms: codec.encode {"datetime": ...} or extended JSON {"$date": ...}.
        Value::Object(o) => o
            .get("datetime")
            .or_else(|| o.get("$date"))
            .and_then(|d| match d {
                Value::String(s) => Some(s.clone()),
                Value::Object(inner) => inner.get("$numberLong").and_then(|n| n.as_str()).and_then(|ms| {
                    ms.parse::<i64>()
                        .ok()
                        .and_then(DateTime::<Utc>::from_timestamp_millis)
                        .map(|d| d.to_rfc3339())
                }),
                Value::Number(n) => n
                    .as_i64()
                    .and_then(DateTime::<Utc>::from_timestamp_millis)
                    .map(|d| d.to_rfc3339()),
                _ => None,
            }),
        _ => None,
    }
}

/// Normalised SQLite storage form of a datetime, or `None` if unparseable.
fn norm_dt(v: &Value) -> Option<String> {
    dt_string(v).and_then(|s| parse_dt(&s)).map(|d| d.format(SQLITE_DT).to_string())
}

fn number_to_sql(n: &serde_json::Number) -> SqlValue {
    if let Some(i) = n.as_i64() {
        SqlValue::Integer(i)
    } else if let Some(f) = n.as_f64() {
        SqlValue::Real(f)
    } else {
        SqlValue::Text(n.to_string())
    }
}

/// JSON value from the server → SQLite value for a column of this kind.
fn to_sql(kind: Kind, v: &Value) -> SqlValue {
    if v.is_null() {
        return SqlValue::Null;
    }
    match kind {
        Kind::Json => SqlValue::Text(v.to_string()),
        Kind::DateTime => match norm_dt(v) {
            Some(s) => SqlValue::Text(s),
            None => match v {
                Value::String(s) => SqlValue::Text(s.clone()),
                other => SqlValue::Text(other.to_string()),
            },
        },
        Kind::Bool => match v {
            Value::Bool(b) => SqlValue::Integer(*b as i64),
            Value::Number(n) => SqlValue::Integer((n.as_f64().unwrap_or(0.0) != 0.0) as i64),
            Value::String(s) => match s.to_ascii_lowercase().as_str() {
                "true" | "1" | "yes" | "oui" => SqlValue::Integer(1),
                "false" | "0" | "no" | "non" | "" => SqlValue::Integer(0),
                _ => SqlValue::Text(s.clone()),
            },
            other => SqlValue::Text(other.to_string()),
        },
        Kind::Int | Kind::Num => match v {
            Value::Bool(b) => SqlValue::Integer(*b as i64),
            Value::Number(n) => number_to_sql(n),
            Value::String(s) => {
                if let Ok(i) = s.trim().parse::<i64>() {
                    SqlValue::Integer(i)
                } else if let Ok(f) = s.trim().parse::<f64>() {
                    SqlValue::Real(f)
                } else {
                    SqlValue::Text(s.clone())
                }
            }
            other => SqlValue::Text(other.to_string()),
        },
        Kind::Text => match v {
            Value::String(s) => SqlValue::Text(s.clone()),
            Value::Bool(b) => SqlValue::Integer(*b as i64),
            Value::Number(n) => SqlValue::Text(n.to_string()),
            other => SqlValue::Text(other.to_string()),
        },
    }
}

/// SQLite value → JSON value sent to the server.
fn from_sql(kind: Kind, v: ValueRef<'_>) -> Value {
    match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => match kind {
            Kind::Bool => Value::Bool(i != 0),
            _ => Value::from(i),
        },
        ValueRef::Real(f) => serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null),
        ValueRef::Text(t) => {
            let s = String::from_utf8_lossy(t).into_owned();
            match kind {
                Kind::Json => serde_json::from_str(&s).unwrap_or(Value::String(s)),
                Kind::DateTime => match parse_dt(&s) {
                    Some(d) => Value::String(d.format(ISO_DT).to_string()),
                    None => Value::String(s),
                },
                Kind::Bool => match s.as_str() {
                    "1" | "true" => Value::Bool(true),
                    "0" | "false" => Value::Bool(false),
                    _ => Value::String(s),
                },
                Kind::Int | Kind::Num => {
                    if let Ok(i) = s.trim().parse::<i64>() {
                        Value::from(i)
                    } else if let Some(n) = s.trim().parse::<f64>().ok().and_then(serde_json::Number::from_f64) {
                        Value::Number(n)
                    } else {
                        Value::String(s)
                    }
                }
                Kind::Text => Value::String(s),
            }
        }
        ValueRef::Blob(b) => Value::String(String::from_utf8_lossy(b).into_owned()),
    }
}

fn sql_to_json(v: SqlValue) -> Value {
    match v {
        SqlValue::Null => Value::Null,
        SqlValue::Integer(i) => Value::from(i),
        SqlValue::Real(f) => serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null),
        SqlValue::Text(s) => s
            .trim()
            .parse::<f64>()
            .ok()
            .and_then(serde_json::Number::from_f64)
            .map(Value::Number)
            .unwrap_or(Value::String(s)),
        SqlValue::Blob(_) => Value::Null,
    }
}

fn row_id(row: &Map<String, Value>, pk: &str) -> Option<String> {
    let v = row.get(pk).or_else(|| row.get("_id")).or_else(|| row.get("id"))?;
    match v {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Object(o) => o.get("oid").or_else(|| o.get("$oid")).and_then(|x| x.as_str()).map(String::from),
        _ => None,
    }
}

// ---------------------------------------------------------------- push

/// A batch and the id under which the server remembers it.
struct Envoi {
    id: String,
    rows: Vec<Value>,
}

fn batches(rows: Vec<Value>) -> Vec<Vec<Value>> {
    let mut out: Vec<Vec<Value>> = Vec::new();
    let mut size = 0;
    for row in rows {
        let len = row.to_string().len();
        match out.last_mut() {
            Some(batch) if batch.len() < PUSH_BATCH && size + len <= PUSH_BYTES => {
                size += len;
                batch.push(row);
            }
            _ => {
                size = len;
                out.push(vec![row]);
            }
        }
    }
    out
}

fn store_envoi(db: &Path, rows: Vec<Value>) -> Result<Envoi, String> {
    let id = format!("{:024x}", rand::random::<u128>() >> 32);
    let text = serde_json::to_string(&rows).map_err(|e| e.to_string())?;
    open_db(db)?
        .execute("INSERT INTO _sync_envoi (id, lignes) VALUES (?1, ?2)", params![id, text])
        .map_err(|e| e.to_string())?;
    Ok(Envoi { id, rows })
}

fn load_envoi(db: &Path) -> Result<Option<Envoi>, String> {
    let conn = open_db(db)?;
    let found: Option<(String, String)> = conn
        .query_row("SELECT id, lignes FROM _sync_envoi LIMIT 1", [], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(|e| e.to_string())?;
    let Some((id, text)) = found else { return Ok(None) };
    match serde_json::from_str(&text) {
        Ok(rows) => Ok(Some(Envoi { id, rows })),
        Err(_) => clear_envoi(&conn).map(|()| None),
    }
}

fn clear_envoi(conn: &Connection) -> Result<(), String> {
    conn.execute("DELETE FROM _sync_envoi", []).map(|_| ()).map_err(|e| e.to_string())
}

/// Pictures saved by the local backend (`<uuid>.<ext>`) and not sent yet.
fn images_to_send(db: &Path, dir: &Path) -> Result<Vec<String>, String> {
    let conn = open_db(db)?;
    let Ok(files) = std::fs::read_dir(dir) else { return Ok(Vec::new()) };
    let mut names = Vec::new();
    for name in files.flatten().filter_map(|f| f.file_name().into_string().ok()) {
        let (stem, ext) = name.split_once('.').unwrap_or((&name, ""));
        if stem.len() != 32 || !stem.bytes().all(|b| b.is_ascii_hexdigit()) || !matches!(ext, "png" | "jpg" | "gif" | "webp") {
            continue;
        }
        let sent = conn
            .query_row("SELECT 1 FROM _sync_images WHERE nom = ?1", [&name], |_| Ok(()))
            .optional()
            .map_err(|e| e.to_string())?;
        if sent.is_none() {
            names.push(name);
        }
    }
    Ok(names)
}

/// Rows to send, as `/sync/push` expects them. One read transaction, so that a
/// sale and the stock it moved are read together.
fn collect_push(db: &Path, specs: &[TableSpec], account: &str) -> Result<Vec<Value>, String> {
    let mut conn = open_db(db)?;
    let conn = conn.transaction().map_err(|e| e.to_string())?;
    let now = Utc::now().timestamp();
    let mut tables = Tables::new(&conn);
    let mut out = Vec::new();
    for spec in specs {
        let Some(meta) = tables.get(&spec.name)? else { continue };
        if meta.col("updated_at").is_none() {
            continue;
        }
        let cols = meta.cols.clone();
        let pk = meta.pk.clone();
        let sql = format!(
            "SELECT t.*, (SELECT ligne FROM _sync_rows r WHERE r.\"table\" = ?1 AND r.id = t.{pk}) FROM {t} AS t WHERE {unsent} AND NOT EXISTS \
             (SELECT 1 FROM _sync_refus f WHERE f.\"table\" = ?1 AND f.id = t.{pk} AND f.updated_at IS t.updated_at \
              AND f.compte IS ?3 AND abs(?2 - f.essai) < {REFUS_DELAI}) \
             ORDER BY t.updated_at",
            t = quote(&spec.name),
            unsent = unsent_sql(&pk),
            pk = quote(&pk)
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let mut rows = stmt.query(params![spec.name, now, account]).map_err(|e| e.to_string())?;
        let mut base_stmt = conn
            .prepare_cached("SELECT value FROM _sync_base WHERE \"table\" = ?1 AND id = ?2 AND \"column\" = ?3")
            .map_err(|e| e.to_string())?;
        while let Some(r) = rows.next().map_err(|e| e.to_string())? {
            let mut obj = Map::new();
            for (i, c) in cols.iter().enumerate() {
                let v = r.get_ref(i).map_err(|e| e.to_string())?;
                obj.insert(c.name.clone(), from_sql(c.kind, v));
            }
            let Some(id) = row_id(&obj, &pk) else { continue };
            let mut base = Map::new();
            for counter in &spec.counters {
                let value: Option<SqlValue> = base_stmt
                    .query_row(params![spec.name, id, counter], |r| r.get(0))
                    .optional()
                    .map_err(|e| e.to_string())?;
                // No base: the row was never synced, the server inserts it as is.
                if let Some(v) = value {
                    base.insert(counter.clone(), sql_to_json(v));
                }
            }
            let received: Option<String> = r.get(cols.len()).map_err(|e| e.to_string())?;
            let before = received
                .and_then(|text| serde_json::from_str::<Map<String, Value>>(&text).ok())
                .map(|received| before_changes(&obj, &received, spec));
            let mut item = json!({ "table": spec.name, "row": Value::Object(obj) });
            if let Some(before) = before {
                item["avant"] = Value::Object(before);
            }
            if !base.is_empty() {
                item["base"] = Value::Object(base);
            }
            out.push(item);
        }
    }
    Ok(out)
}

/// Old values, as received from the server, of the columns changed on this computer.
fn before_changes(row: &Map<String, Value>, received: &Map<String, Value>, spec: &TableSpec) -> Map<String, Value> {
    row.iter()
        .filter(|(name, _)| !spec.merge_lists.contains(name))
        .filter_map(|(name, value)| {
            let old = received.get(name).unwrap_or(&Value::Null);
            (old != value).then(|| (name.clone(), old.clone()))
        })
        .collect()
}

/// Writes the server's answer to a batch, and forgets the batch, in one transaction.
fn write_applied(db: &Path, specs: &[TableSpec], envoi: &Envoi, resp: PushResp, account: &str) -> Result<(), String> {
    let mut conn = open_db(db)?;
    let specs_by_name = specs_by_name(specs);
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    {
        let mut tables = Tables::new(&tx);
        // What was sent for each row, by table and id.
        let mut sent: HashMap<(String, String), &Map<String, Value>> = HashMap::new();
        for item in &envoi.rows {
            let (Some(table), Some(row)) = (item["table"].as_str(), item["row"].as_object()) else { continue };
            let Some(meta) = tables.get(table)? else { continue };
            if let Some(id) = row_id(row, &meta.pk) {
                sent.insert((table.to_string(), id), row);
            }
        }
        for item in resp.applied {
            let Value::Object(row) = item.row else { continue };
            let Some(meta) = tables.get(&item.table)? else { continue };
            let Some(id) = row_id(&row, &meta.pk) else { continue };
            let sent_id = item.id.filter(|i| !i.is_empty()).unwrap_or_else(|| id.clone());
            let Some(spec) = specs_by_name.get(item.table.as_str()) else { continue };
            forget_refusal(&tx, &item.table, &sent_id)?;
            if let Some(sent_row) = sent.get(&(item.table.clone(), sent_id.clone())) {
                let sent_at = sent_row.get("updated_at").and_then(norm_dt).unwrap_or_default();
                let local = local_updated_at(&tx, &item.table, &meta.pk, &sent_id)?;
                if local.is_some_and(|l| l != sent_at) {
                    // Edited again since it was sent: the row stays unsent, but the server
                    // already has what was sent.
                    remember_counters(&tx, spec, &sent_id, sent_row)?;
                    remember_row(&tx, spec, &sent_id, sent_row)?;
                    continue;
                }
            }
            if sent_id != id {
                // The server kept its own row instead of this one.
                delete_row(&tx, &item.table, &meta.pk, &sent_id)?;
            }
            upsert(&tx, &item.table, meta, &id, &row)?;
            remember(&tx, spec, meta, &id, &row)?;
        }
        for refus in resp.rejected {
            let (Some(table), Some(id)) = (refus.table, refus.id) else { continue };
            let Some(row) = sent.get(&(table.clone(), id.clone())) else { continue };
            let updated_at = row.get("updated_at").and_then(norm_dt);
            if let (Some(spec), Some(meta)) = (specs_by_name.get(table.as_str()).filter(|s| !s.pulls()), tables.get(&table)?) {
                // A log line of no store: nobody waits for it.
                remember(&tx, spec, meta, &id, row)?;
                continue;
            }
            tx.execute(
                "INSERT OR REPLACE INTO _sync_refus (\"table\", id, updated_at, raison, essai, compte) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![table, id, updated_at, refus.reason, Utc::now().timestamp(), account],
            )
            .map_err(|e| e.to_string())?;
        }
        clear_envoi(&tx)?;
    }
    tx.commit().map_err(|e| e.to_string())
}

fn forget_refusal(conn: &Connection, table: &str, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM _sync_refus WHERE \"table\" = ?1 AND id = ?2", [table, id])
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn delete_row(conn: &Connection, table: &str, pk: &str, id: &str) -> Result<(), String> {
    conn.execute(&format!("DELETE FROM {} WHERE {} = ?1", quote(table), quote(pk)), [id]).map_err(|e| e.to_string())?;
    for suivi in ["_sync_rows", "_sync_base", "_sync_refus"] {
        conn.execute(&format!("DELETE FROM {suivi} WHERE \"table\" = ?1 AND id = ?2"), [table, id]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ---------------------------------------------------------------- pull

/// Upserts one page of pulled rows in a single transaction. Returns the store
/// id when the page holds the `magasin` row.
fn apply_pull_page(
    db: &Path,
    specs: &[TableSpec],
    rows: Vec<TableRow>,
    asked_at: i64,
) -> Result<Option<String>, String> {
    let mut conn = open_db(db)?;
    let specs_by_name = specs_by_name(specs);
    let mut magasin_id = None;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    {
        let mut tables = Tables::new(&tx);
        for item in rows {
            let Some(spec) = specs_by_name.get(item.table.as_str()).filter(|s| s.pulls()) else { continue };
            let Value::Object(row) = item.row else { continue };
            let Some(meta) = tables.get(&item.table)? else { continue };
            let Some(id) = row_id(&row, &meta.pk) else { continue };
            if item.table == "magasin" && row.get("deleted_at").map_or(true, Value::is_null) {
                magasin_id = Some(id.clone());
            }
            // Unsent local changes win until they are pushed. The server alone decides for
            // pull-only tables (accounts, licence): a local change there, like a failed
            // sign-in, never hides what it sends.
            if spec.pushes() {
                if let Some(local) = local_updated_at(&tx, &item.table, &meta.pk, &id)? {
                    if synced_updated_at(&tx, &item.table, &id)?.as_deref() != Some(local.as_str()) {
                        continue;
                    }
                }
            }
            if item.deleted {
                delete_row(&tx, &item.table, &meta.pk, &id)?;
                continue;
            }
            upsert(&tx, &item.table, meta, &id, &row)?;
            remember(&tx, spec, meta, &id, &row)?;
            if let (true, Some(version)) = (item.table == "users", row.get("_version_mot_de_passe").and_then(Value::as_str)) {
                check_password_version(&tx, &id, version, asked_at)?;
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(magasin_id)
}

fn specs_by_name(specs: &[TableSpec]) -> HashMap<&str, &TableSpec> {
    specs.iter().map(|s| (s.name.as_str(), s)).collect()
}

// ---------------------------------------------------------------- passwords

fn password_version(conn: &Connection, id: &str) -> Result<Option<String>, String> {
    conn.query_row("SELECT version FROM _sync_comptes WHERE id = ?1", [id], |r| r.get(0))
        .optional()
        .map_err(|e| e.to_string())
}

/// The version of the password being recorded; the previous password stops working here.
fn store_password_version(conn: &Connection, id: &str, version: &str) -> Result<(), String> {
    forget_password(conn, id, version)?;
    conn.execute(
        "INSERT OR REPLACE INTO _sync_comptes (id, version, enregistre) VALUES (?1, ?2, ?3)",
        params![id, version, Utc::now().timestamp_millis()],
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

fn forget_password(conn: &Connection, id: &str, version: &str) -> Result<(), String> {
    if password_version(conn, id)?.is_some_and(|known| known != version) {
        conn.execute("UPDATE users SET password = NULL WHERE _id = ?1", [id]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Version received with an account. Ignored when a password was recorded after the
/// page was asked for (`asked_at`): the page may be older than that password.
fn check_password_version(conn: &Connection, id: &str, version: &str, asked_at: i64) -> Result<(), String> {
    let recorded: Option<Option<i64>> = conn
        .query_row("SELECT enregistre FROM _sync_comptes WHERE id = ?1", [id], |r| r.get(0))
        .optional()
        .map_err(|e| e.to_string())?;
    if recorded.flatten().is_some_and(|at| at >= asked_at) {
        return Ok(());
    }
    forget_password(conn, id, version)?;
    conn.execute(
        "INSERT INTO _sync_comptes (id, version) VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET version = excluded.version",
        [id, version],
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

/// Number of rows the server refuses, and the reason of the latest.
fn refusals(db: &Path) -> Result<(u64, Option<String>), String> {
    let conn = open_db(db)?;
    let sql_err = |e: rusqlite::Error| e.to_string();
    let mut stmt = conn.prepare("SELECT \"table\", raison, id, updated_at FROM _sync_refus ORDER BY essai").map_err(sql_err)?;
    let rows: Vec<(String, Option<String>, String, Option<String>)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .map_err(sql_err)?
        .collect::<Result<_, _>>()
        .map_err(sql_err)?;
    let (mut count, mut reason) = (0, None);
    let mut tables = Tables::new(&conn);
    for (table, raison, id, updated_at) in rows {
        let Some(meta) = tables.get(&table)? else { continue };
        // Changed or deleted since: it will be sent again.
        if local_updated_at(&conn, &table, &meta.pk, &id)?.as_deref() == updated_at.as_deref() {
            count += 1;
            reason = raison;
        }
    }
    Ok((count, reason))
}

fn local_updated_at(conn: &Connection, table: &str, pk: &str, id: &str) -> Result<Option<String>, String> {
    let sql = format!("SELECT updated_at FROM {} WHERE {} = ?1", quote(table), quote(pk));
    let found: Option<Option<String>> = conn
        .prepare_cached(&sql)
        .and_then(|mut s| s.query_row([id], |r| r.get::<_, Option<String>>(0)).optional())
        .map_err(|e| e.to_string())?;
    Ok(found.map(|u| u.unwrap_or_default()))
}

fn synced_updated_at(conn: &Connection, table: &str, id: &str) -> Result<Option<String>, String> {
    conn.prepare_cached("SELECT updated_at FROM _sync_rows WHERE \"table\" = ?1 AND id = ?2")
        .and_then(|mut s| s.query_row([table, id], |r| r.get::<_, Option<String>>(0)).optional())
        .map(|o| o.map(|u| u.unwrap_or_default()))
        .map_err(|e| e.to_string())
}

/// Writes the known columns of `row` into `table` (insert or update by id).
fn upsert(conn: &Connection, table: &str, meta: &TableMeta, id: &str, row: &Map<String, Value>) -> Result<(), String> {
    let mut names: Vec<&str> = Vec::new();
    let mut values: Vec<SqlValue> = Vec::new();
    for c in &meta.cols {
        if c.name == meta.pk {
            names.push(&c.name);
            values.push(SqlValue::Text(id.to_string()));
            continue;
        }
        match row.get(&c.name) {
            Some(v) => {
                let mut sql = to_sql(c.kind, v);
                if matches!(sql, SqlValue::Null) && c.notnull {
                    sql = default_for(&c.name, row);
                }
                names.push(&c.name);
                values.push(sql);
            }
            None if c.notnull => {
                // Only used when inserting; an update keeps the stored value.
                names.push(&c.name);
                values.push(default_for(&c.name, row));
            }
            None => {}
        }
    }
    let cols_sql = names.iter().map(|n| quote(n)).collect::<Vec<_>>().join(", ");
    let marks = (1..=names.len()).map(|i| format!("?{i}")).collect::<Vec<_>>().join(", ");
    let updates: Vec<String> = meta
        .cols
        .iter()
        .filter(|c| c.name != meta.pk && row.contains_key(&c.name))
        .map(|c| format!("{n} = excluded.{n}", n = quote(&c.name)))
        .collect();
    let conflict = if updates.is_empty() {
        "DO NOTHING".to_string()
    } else {
        format!("DO UPDATE SET {}", updates.join(", "))
    };
    let sql = format!(
        "INSERT INTO {} ({cols_sql}) VALUES ({marks}) ON CONFLICT({}) {conflict}",
        quote(table),
        quote(&meta.pk)
    );
    let run = || conn.prepare_cached(&sql).and_then(|mut s| s.execute(rusqlite::params_from_iter(values.iter())));
    if let Err(e) = run() {
        // Another local row holds the same unique value: the server's row replaces it,
        // otherwise nothing would ever be received again.
        let taken = e.sqlite_error_code() == Some(rusqlite::ErrorCode::ConstraintViolation)
            && remove_duplicates(conn, table, meta, id, row)?;
        if !taken {
            return Err(format!("{table} {id}: {e}"));
        }
        run().map_err(|e| format!("{table} {id}: {e}"))?;
    }
    Ok(())
}

/// Deletes the other rows that hold the unique values of `row`. False if there are none.
fn remove_duplicates(conn: &Connection, table: &str, meta: &TableMeta, id: &str, row: &Map<String, Value>) -> Result<bool, String> {
    let sql_err = |e: rusqlite::Error| e.to_string();
    let mut stmt = conn
        .prepare("SELECT name FROM pragma_index_list(?1) WHERE \"unique\" = 1 AND origin <> 'pk'")
        .map_err(sql_err)?;
    let indexes: Vec<String> = stmt.query_map([table], |r| r.get(0)).map_err(sql_err)?.collect::<Result<_, _>>().map_err(sql_err)?;
    let mut removed = false;
    for index in indexes {
        let mut stmt = conn.prepare("SELECT name FROM pragma_index_info(?1)").map_err(sql_err)?;
        let names: Vec<String> = stmt.query_map([&index], |r| r.get(0)).map_err(sql_err)?.collect::<Result<_, _>>().map_err(sql_err)?;
        let mut values = vec![SqlValue::Text(id.to_string())];
        let mut test = format!("{} <> ?1", quote(&meta.pk));
        for name in &names {
            let kind = meta.col(name).map_or(Kind::Text, |c| c.kind);
            values.push(to_sql(kind, row.get(name).unwrap_or(&Value::Null)));
            test.push_str(&format!(" AND {} = ?{}", quote(name), values.len()));
        }
        let mut stmt = conn.prepare(&format!("SELECT {} FROM {} WHERE {test}", quote(&meta.pk), quote(table))).map_err(sql_err)?;
        let others: Vec<String> = stmt
            .query_map(rusqlite::params_from_iter(values.iter()), |r| r.get(0))
            .map_err(sql_err)?
            .collect::<Result<_, _>>()
            .map_err(sql_err)?;
        for other in others {
            tracing::warn!("sync: {table} {other} replaced by the server's row {id}");
            delete_row(conn, table, &meta.pk, &other)?;
            removed = true;
        }
    }
    Ok(removed)
}

/// Value for a NOT NULL column the row does not carry (`_extra` / `_meta` of
/// database/codec.py).
fn default_for(column: &str, row: &Map<String, Value>) -> SqlValue {
    match column {
        "_extra" => SqlValue::Text(json!({ "dict": {} }).to_string()),
        "_meta" => {
            let fields: Vec<&String> = row.keys().filter(|k| *k != "_extra" && *k != "_meta").collect();
            SqlValue::Text(json!({ "fields": fields, "types": {} }).to_string())
        }
        _ => SqlValue::Text(String::new()),
    }
}

/// Records the synced version of a row, once it is written in the database.
fn remember(conn: &Connection, spec: &TableSpec, meta: &TableMeta, id: &str, row: &Map<String, Value>) -> Result<(), String> {
    let updated_at = row.get("updated_at").and_then(norm_dt);
    conn.prepare_cached("INSERT OR REPLACE INTO _sync_rows (\"table\", id, updated_at) VALUES (?1, ?2, ?3)")
        .and_then(|mut s| s.execute(params![spec.name, id, updated_at]))
        .map_err(|e| e.to_string())?;
    if spec.pushes() && spec.pulls() {
        // Read back: the values must have the form they are compared in.
        remember_row(conn, spec, id, &read_row(conn, &spec.name, meta, id)?)?;
    }
    remember_counters(conn, spec, id, row)
}

/// The values the server has for this row: the next push sends only what differs.
fn remember_row(conn: &Connection, spec: &TableSpec, id: &str, row: &Map<String, Value>) -> Result<(), String> {
    let kept: Map<String, Value> = row
        .iter()
        .filter(|(name, _)| !spec.merge_lists.contains(name))
        .map(|(name, value)| (name.clone(), value.clone()))
        .collect();
    conn.prepare_cached(
        "INSERT INTO _sync_rows (\"table\", id, ligne) VALUES (?1, ?2, ?3) \
         ON CONFLICT(\"table\", id) DO UPDATE SET ligne = excluded.ligne",
    )
    .and_then(|mut s| s.execute(params![spec.name, id, Value::Object(kept).to_string()]))
    .map(|_| ())
    .map_err(|e| e.to_string())
}

fn read_row(conn: &Connection, table: &str, meta: &TableMeta, id: &str) -> Result<Map<String, Value>, String> {
    let names = meta.cols.iter().map(|c| quote(&c.name)).collect::<Vec<_>>().join(", ");
    conn.prepare_cached(&format!("SELECT {names} FROM {} WHERE {} = ?1", quote(table), quote(&meta.pk)))
        .and_then(|mut s| {
            s.query_row([id], |r| {
                meta.cols.iter().enumerate().map(|(i, c)| Ok((c.name.clone(), from_sql(c.kind, r.get_ref(i)?)))).collect()
            })
        })
        .map_err(|e| format!("{table} {id}: {e}"))
}

/// The counter values the server knows for this row: the next push sends the difference.
fn remember_counters(conn: &Connection, spec: &TableSpec, id: &str, row: &Map<String, Value>) -> Result<(), String> {
    for counter in &spec.counters {
        let Some(v) = row.get(counter) else { continue };
        conn.prepare_cached(
            "INSERT OR REPLACE INTO _sync_base (\"table\", id, \"column\", value) VALUES (?1, ?2, ?3, ?4)",
        )
        .and_then(|mut s| s.execute(params![spec.name, id, counter, to_sql(Kind::Num, v)]))
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}
