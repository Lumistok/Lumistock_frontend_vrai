//! Sync engine: keeps the local SQLite database (`lumistok.db`, shared with the
//! local backend sidecar) in step with the remote API (`/sync/*` routes).
//!
//! - Every 30 s (10 s while offline), on `trigger()`, and when the connection
//!   comes back: push local changes, then pull remote changes.
//! - Online means `GET {remote}/sync/health` answers 200 within 5 s.
//! - Cursors live in `sync.json` in the data dir.
//! - `_sync_base(table, id, column, value)` keeps the last synced value of each
//!   counter column, sent as `base` so the server merges counters by delta.
//! - `_sync_rows(table, id, updated_at)` remembers the `updated_at` of the last
//!   version received from the server for each row. A row whose `updated_at`
//!   differs from it (and is newer than `last_push`) has unsent local changes.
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

use std::collections::{HashMap, HashSet};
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
}

#[derive(Deserialize)]
struct TableRow {
    table: String,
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
    rejected: Vec<Value>,
}

/// Contents of `sync.json`. Unknown keys are kept as they are.
#[derive(Default, Serialize, Deserialize)]
struct SyncState {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_pull: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_push: Option<String>,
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
        let last_sync = load_state(&data_dir).last_pull;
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
        let last_sync = self.last_sync.lock().unwrap().clone();
        let event = StatusEvent { state, last_sync, pending };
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
        let since = sqlite_cursor(load_state(&self.data_dir).last_push.as_deref());
        blocking(move || {
            let conn = open_db(&db)?;
            let mut total = 0u64;
            for spec in specs.iter().filter(|s| s.pushes()) {
                if table_columns(&conn, &spec.name)?.is_none() {
                    continue;
                }
                let sql = format!(
                    "SELECT COUNT(*) FROM {t} AS t WHERE t.updated_at > ?1 AND NOT EXISTS \
                     (SELECT 1 FROM _sync_rows r WHERE r.\"table\" = ?2 AND r.id = t._id AND r.updated_at = t.updated_at)",
                    t = quote(&spec.name)
                );
                let n: i64 = conn
                    .query_row(&sql, params![since, spec.name], |r| r.get(0))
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
                self.emit("online").await;
                return Ok(());
            }
            return Err("Aucune session distante".into());
        }
        self.emit("syncing").await;
        let specs = self.schema(full).await?;
        let mut state = load_state(&self.data_dir);
        if full {
            state.last_pull = None;
        } else {
            self.push(&specs, &mut state).await?;
            save_state(&self.data_dir, &state)?;
        }
        self.pull(&specs, &mut state).await?;
        if unlinked {
            self.link(state.magasin_id.as_deref()).await?;
        }
        save_state(&self.data_dir, &state)?;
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
            let fresh = {
                let mut guard = self.session.write().await;
                let session = guard.as_mut().ok_or_else(|| "Aucune session distante".to_string())?;
                // Another task may already have refreshed it.
                if session.access_token == token {
                    crate::session::refresh(&self.remote, session).await?;
                }
                session.access_token.clone()
            };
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

    async fn push(&self, specs: &[TableSpec], state: &mut SyncState) -> Result<(), String> {
        let push_specs: Vec<TableSpec> = specs.iter().filter(|s| s.pushes()).cloned().collect();
        if push_specs.is_empty() {
            return Ok(());
        }
        let db = self.db_path();
        let since = sqlite_cursor(state.last_push.as_deref());
        let outgoing = blocking(move || collect_push(&db, &push_specs, &since)).await?;
        if outgoing.is_empty() {
            return Ok(());
        }
        let mut max_sent: Option<String> = None;
        for batch in outgoing.chunks(PUSH_BATCH) {
            let body = json!({ "rows": batch.iter().map(|o| o.item.clone()).collect::<Vec<_>>() });
            let value = self.request(reqwest::Method::POST, "/sync/push", &[], Some(&body)).await?;
            let resp: PushResp = serde_json::from_value(value).map_err(|e| format!("/sync/push: {e}"))?;
            for r in &resp.rejected {
                tracing::warn!("sync: row rejected by server: {r}");
            }
            // `updated_at` sent for each row, so a row edited again meanwhile is not overwritten.
            let sent: HashMap<(String, String), String> = batch
                .iter()
                .map(|o| ((o.table.clone(), o.id.clone()), o.updated_at.clone()))
                .collect();
            let db = self.db_path();
            let specs_all = specs.to_vec();
            let applied = resp.applied;
            blocking(move || write_applied(&db, &specs_all, applied, &sent)).await?;
            for o in batch {
                if max_sent.as_deref().map_or(true, |m| o.updated_at.as_str() > m) {
                    max_sent = Some(o.updated_at.clone());
                }
            }
        }
        if let Some(max) = max_sent {
            let iso = parse_dt(&max)
                .map(|d| d.format(ISO_DT).to_string())
                .unwrap_or(max);
            state.last_push = Some(iso);
        }
        Ok(())
    }

    async fn pull(&self, specs: &[TableSpec], state: &mut SyncState) -> Result<(), String> {
        let since = state.last_pull.clone().unwrap_or_default();
        let mut cursor: Option<String> = None;
        let mut first_server_time: Option<String> = None;
        loop {
            let mut query = vec![("since", since.clone()), ("limit", PULL_LIMIT.to_string())];
            if let Some(c) = &cursor {
                query.push(("cursor", c.clone()));
            }
            let value = self.request(reqwest::Method::GET, "/sync/pull", &query, None).await?;
            let resp: PullResp = serde_json::from_value(value).map_err(|e| format!("/sync/pull: {e}"))?;
            if first_server_time.is_none() {
                first_server_time = resp.server_time.clone();
            }
            let empty = resp.rows.is_empty();
            if !empty {
                let db = self.db_path();
                let specs_all = specs.to_vec();
                let last_push = sqlite_cursor(state.last_push.as_deref());
                let rows = resp.rows;
                if let Some(id) = blocking(move || apply_pull_page(&db, &specs_all, rows, &last_push)).await? {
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
            state.last_pull = Some(t);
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

/// `last_push` in the SQLite storage form, for string comparison with `updated_at`.
fn sqlite_cursor(last_push: Option<&str>) -> String {
    match last_push {
        Some(s) if !s.is_empty() => parse_dt(s)
            .map(|d| d.format(SQLITE_DT).to_string())
            .unwrap_or_else(|| s.to_string()),
        _ => String::new(),
    }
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
           \"table\" TEXT NOT NULL, id TEXT NOT NULL, updated_at TEXT, \
           PRIMARY KEY (\"table\", id));",
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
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

struct Outgoing {
    table: String,
    id: String,
    /// `updated_at` as stored locally (SQLite form).
    updated_at: String,
    item: Value,
}

fn collect_push(db: &Path, specs: &[TableSpec], since: &str) -> Result<Vec<Outgoing>, String> {
    let conn = open_db(db)?;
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
            "SELECT t.* FROM {t} AS t WHERE t.updated_at > ?1 AND NOT EXISTS \
             (SELECT 1 FROM _sync_rows r WHERE r.\"table\" = ?2 AND r.id = t.{pk} AND r.updated_at = t.updated_at) \
             ORDER BY t.updated_at",
            t = quote(&spec.name),
            pk = quote(&pk)
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let mut rows = stmt.query(params![since, spec.name]).map_err(|e| e.to_string())?;
        let mut base_stmt = conn
            .prepare_cached("SELECT value FROM _sync_base WHERE \"table\" = ?1 AND id = ?2 AND \"column\" = ?3")
            .map_err(|e| e.to_string())?;
        while let Some(r) = rows.next().map_err(|e| e.to_string())? {
            let mut obj = Map::new();
            let mut stored_updated_at = String::new();
            for (i, c) in cols.iter().enumerate() {
                let v = r.get_ref(i).map_err(|e| e.to_string())?;
                if c.name == "updated_at" {
                    if let ValueRef::Text(t) = v {
                        stored_updated_at = String::from_utf8_lossy(t).into_owned();
                    }
                }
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
            let mut item = json!({ "table": spec.name, "row": Value::Object(obj) });
            if !base.is_empty() {
                item["base"] = Value::Object(base);
            }
            out.push(Outgoing { table: spec.name.clone(), id, updated_at: stored_updated_at, item });
        }
    }
    Ok(out)
}

fn write_applied(
    db: &Path,
    specs: &[TableSpec],
    applied: Vec<TableRow>,
    sent: &HashMap<(String, String), String>,
) -> Result<(), String> {
    let mut conn = open_db(db)?;
    let counters = counters_by_table(specs);
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    {
        let mut tables = Tables::new(&tx);
        for item in applied {
            let Value::Object(row) = item.row else { continue };
            let Some(meta) = tables.get(&item.table)? else { continue };
            let Some(id) = row_id(&row, &meta.pk) else { continue };
            // Skip if the row was edited again locally since it was sent.
            if let Some(sent_at) = sent.get(&(item.table.clone(), id.clone())) {
                if let Some(local) = local_updated_at(&tx, &item.table, &meta.pk, &id)? {
                    if &local != sent_at {
                        continue;
                    }
                }
            }
            upsert(&tx, &item.table, meta, &id, &row)?;
            remember(&tx, &item.table, &id, &row, counters.get(item.table.as_str()))?;
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

// ---------------------------------------------------------------- pull

/// Upserts one page of pulled rows in a single transaction. Returns the store
/// id when the page holds the `magasin` row.
fn apply_pull_page(
    db: &Path,
    specs: &[TableSpec],
    rows: Vec<TableRow>,
    last_push: &str,
) -> Result<Option<String>, String> {
    let mut conn = open_db(db)?;
    let counters = counters_by_table(specs);
    let pulled: HashSet<&str> = specs.iter().filter(|s| s.pulls()).map(|s| s.name.as_str()).collect();
    let mut magasin_id = None;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    {
        let mut tables = Tables::new(&tx);
        for item in rows {
            if !pulled.contains(item.table.as_str()) {
                continue;
            }
            let Value::Object(row) = item.row else { continue };
            let Some(meta) = tables.get(&item.table)? else { continue };
            let Some(id) = row_id(&row, &meta.pk) else { continue };
            if item.table == "magasin" && row.get("deleted_at").map_or(true, Value::is_null) {
                magasin_id = Some(id.clone());
            }
            if item.deleted {
                if let Some(local) = local_updated_at(&tx, &item.table, &meta.pk, &id)? {
                    let synced = synced_updated_at(&tx, &item.table, &id)?;
                    // Unsent local edits win: the next push sends the row again.
                    if local.as_str() > last_push && synced.as_deref() != Some(local.as_str()) {
                        continue;
                    }
                }
                let sql = format!("DELETE FROM {} WHERE {} = ?1", quote(&item.table), quote(&meta.pk));
                tx.execute(&sql, [id.as_str()]).map_err(|e| e.to_string())?;
                tx.execute("DELETE FROM _sync_rows WHERE \"table\" = ?1 AND id = ?2", [item.table.as_str(), id.as_str()]).map_err(|e| e.to_string())?;
                tx.execute("DELETE FROM _sync_base WHERE \"table\" = ?1 AND id = ?2", [item.table.as_str(), id.as_str()]).map_err(|e| e.to_string())?;
                continue;
            }
            let incoming = row.get("updated_at").and_then(norm_dt).unwrap_or_default();
            if let Some(local) = local_updated_at(&tx, &item.table, &meta.pk, &id)? {
                let synced = synced_updated_at(&tx, &item.table, &id)?;
                let unsent = local.as_str() > last_push && synced.as_deref() != Some(local.as_str());
                // Local unsent changes win until pushed; otherwise the newest wins.
                if unsent || (!incoming.is_empty() && local > incoming) {
                    continue;
                }
            }
            upsert(&tx, &item.table, meta, &id, &row)?;
            remember(&tx, &item.table, &id, &row, counters.get(item.table.as_str()))?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(magasin_id)
}

fn counters_by_table(specs: &[TableSpec]) -> HashMap<String, Vec<String>> {
    specs.iter().map(|s| (s.name.clone(), s.counters.clone())).collect()
}

fn local_updated_at(conn: &Connection, table: &str, pk: &str, id: &str) -> Result<Option<String>, String> {
    let sql = format!("SELECT updated_at FROM {} WHERE {} = ?1", quote(table), quote(pk));
    let found: Option<Option<String>> = conn
        .prepare_cached(&sql)
        .and_then(|mut s| s.query_row([id], |r| r.get::<_, Option<String>>(0)).optional())
        .map_err(|e| e.to_string())?;
    // A row without `updated_at` counts as existing and older than anything.
    Ok(found.map(|u| u.unwrap_or_default()))
}

fn synced_updated_at(conn: &Connection, table: &str, id: &str) -> Result<Option<String>, String> {
    conn.prepare_cached("SELECT updated_at FROM _sync_rows WHERE \"table\" = ?1 AND id = ?2")
        .and_then(|mut s| s.query_row([table, id], |r| r.get::<_, Option<String>>(0)).optional())
        .map(|o| o.flatten())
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
    let mut stmt = conn.prepare_cached(&sql).map_err(|e| format!("{table}: {e}"))?;
    stmt.execute(rusqlite::params_from_iter(values.iter()))
        .map_err(|e| format!("{table} {id}: {e}"))?;
    Ok(())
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

/// Records the synced version of a row: its `updated_at` and its counter values.
fn remember(
    conn: &Connection,
    table: &str,
    id: &str,
    row: &Map<String, Value>,
    counters: Option<&Vec<String>>,
) -> Result<(), String> {
    let updated_at = row.get("updated_at").and_then(norm_dt);
    conn.prepare_cached("INSERT OR REPLACE INTO _sync_rows (\"table\", id, updated_at) VALUES (?1, ?2, ?3)")
        .and_then(|mut s| s.execute(params![table, id, updated_at]))
        .map_err(|e| e.to_string())?;
    for counter in counters.into_iter().flatten() {
        let Some(v) = row.get(counter) else { continue };
        conn.prepare_cached(
            "INSERT OR REPLACE INTO _sync_base (\"table\", id, \"column\", value) VALUES (?1, ?2, ?3, ?4)",
        )
        .and_then(|mut s| s.execute(params![table, id, counter, to_sql(Kind::Num, v)]))
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}
