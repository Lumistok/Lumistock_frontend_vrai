//! Passerelle locale (127.0.0.1:47306) entre l'interface et les deux backends.
//!
//! - préfixes « en ligne seulement » (ONLINE_ONLY.txt) → api distante avec le
//!   jeton distant ; hors ligne : 503 `{"erreur":"hors_ligne"}` ;
//! - `POST /auth/login` (et `/auth/login/2fa`) → connexion distante, jetons
//!   enregistrés, pull complet si le magasin change, puis connexion locale ;
//! - ordinateur « non relié » (magasin créé sur place, jamais connecté en ligne) :
//!   le compte local se connecte et se modifie sans internet ; la première
//!   connexion en ligne d'un administrateur relie l'ordinateur ;
//! - tout le reste → backend local (47307), en flux, en-têtes conservés.

use crate::session::{self, SharedSession};
use crate::sync::SyncHandle;
use axum::body::{to_bytes, Body};
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::Response;
use axum::Router;
use bytes::Bytes;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{watch, Mutex};

pub const GATEWAY_ADDR: &str = "127.0.0.1:47306";

/// Préfixes servis uniquement en ligne, un par ligne (# = commentaire).
const ONLINE_ONLY: &str = include_str!("../../ONLINE_ONLY.txt");

/// Origines de la webview (Windows, Linux) et du serveur de dev.
const ORIGINES: &[&str] = &[
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "http://localhost:1420",
    "http://127.0.0.1:1420",
    "http://localhost:5173",
];

/// Routes de l'api distante appelées sans être connecté.
const PUBLIQUES: &[&str] = &[
    "/magasin/register",
    "/auth/forgot_password",
    "/auth/reset_password",
    "/auth/activate_account",
    "/auth/verify_link",
    "/contact",
];

const LIMITE_LOGIN: usize = 1024 * 1024;
const LIMITE_EN_LIGNE: usize = 100 * 1024 * 1024;

pub struct Gateway {
    /// Backend local, ex. `http://127.0.0.1:47307`.
    pub local: String,
    /// Api distante, ex. `https://api.lumistok.com`.
    pub remote: String,
    pub data_dir: PathBuf,
    pub session: SharedSession,
    /// `Some(sync)` dès que le backend local répond.
    pub ready: watch::Receiver<Option<SyncHandle>>,
}

struct Ctx {
    g: Gateway,
    client: reqwest::Client,
    online_only: Vec<String>,
    /// Corps de /auth/login en attente du code 2FA, par jeton_2fa.
    attente_2fa: Mutex<HashMap<String, (Bytes, Instant)>>,
}

pub async fn serve(g: Gateway) -> anyhow::Result<()> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .pool_idle_timeout(Duration::from_secs(30))
        .build()?;
    let online_only = ONLINE_ONLY
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| l.trim_end_matches('/').to_string())
        .collect();
    let ctx = Arc::new(Ctx { g, client, online_only, attente_2fa: Mutex::new(HashMap::new()) });
    let app = Router::new().fallback(handle).with_state(ctx);
    let listener = tokio::net::TcpListener::bind(GATEWAY_ADDR).await?;
    tracing::info!("passerelle sur http://{GATEWAY_ADDR}");
    axum::serve(listener, app).await?;
    Ok(())
}

async fn handle(State(ctx): State<Arc<Ctx>>, req: Request) -> Response {
    let origine = req.headers().get(header::ORIGIN).cloned();
    let mut resp = if req.method() == Method::OPTIONS {
        preflight(req.headers())
    } else {
        route(ctx, req).await
    };
    cors(resp.headers_mut(), origine.as_ref());
    resp
}

async fn route(ctx: Arc<Ctx>, req: Request) -> Response {
    let Some(sync) = pret(&ctx).await else {
        return json_resp(
            StatusCode::SERVICE_UNAVAILABLE,
            json!({"msg": "Lumistok démarre, réessayez dans un instant.", "erreur": "demarrage"}),
        );
    };
    let path = req.uri().path().to_string();
    if req.method() == Method::POST && path == "/auth/login" {
        return login(&ctx, &sync, req).await;
    }
    if req.method() == Method::POST && path == "/auth/login/2fa" {
        return login_2fa(&ctx, &sync, req).await;
    }
    // Users are pull-only on the device: every change to them goes to the server.
    let modifie_utilisateur = req.method() != Method::GET && path.starts_with("/users/");
    let distante = en_ligne_seulement(&ctx.online_only, &path);
    if modifie_utilisateur || distante {
        if !est_publique(&path) && compte_local(&ctx).await.is_some() {
            // Not linked yet: the local administrator changes their own account here.
            let fiche = !distante && (req.method() == Method::PUT || req.method() == Method::PATCH);
            if path == "/auth/change_password" || fiche {
                return vers_local(&ctx, req).await;
            }
            return non_relie();
        }
        return en_ligne(&ctx, &sync, req).await;
    }
    vers_local(&ctx, req).await
}

/// Attend le backend local (60 s au plus).
async fn pret(ctx: &Ctx) -> Option<SyncHandle> {
    let mut rx = ctx.g.ready.clone();
    let attente = async { rx.wait_for(|v| v.is_some()).await.ok().and_then(|v| v.clone()) };
    tokio::time::timeout(Duration::from_secs(60), attente).await.ok().flatten()
}

fn est_publique(path: &str) -> bool {
    PUBLIQUES.iter().any(|p| path == *p || path.strip_prefix(p).is_some_and(|r| r.starts_with('/')))
}

/// État du compte local (`email`, `vide`…) si l'ordinateur n'est pas relié.
async fn compte_local(ctx: &Ctx) -> Option<Value> {
    let r = ctx
        .client
        .get(format!("{}/local/etat", ctx.g.local.trim_end_matches('/')))
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .ok()?;
    let v: Value = r.json().await.ok()?;
    (v.get("non_relie").and_then(Value::as_bool) == Some(true)).then_some(v)
}

fn en_ligne_seulement(prefixes: &[String], path: &str) -> bool {
    prefixes.iter().any(|p| {
        // A prefix ending with '/', '_' or '-' matches anything that starts with it
        // (e.g. `/users/create_` covers `/users/create_staff`).
        if p.ends_with('/') || p.ends_with('_') || p.ends_with('-') {
            return path.starts_with(p.as_str());
        }
        path == p || (path.starts_with(p.as_str()) && path.as_bytes().get(p.len()) == Some(&b'/'))
    })
}

// ---------------------------------------------------------------------------
// Relais
// ---------------------------------------------------------------------------

const SAUT_A_SAUT: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "host",
];

fn entetes_requete(src: &HeaderMap, distant: bool) -> HeaderMap {
    let mut h = HeaderMap::new();
    for (k, v) in src {
        let n = k.as_str();
        if SAUT_A_SAUT.contains(&n) {
            continue;
        }
        // Vers l'api distante : ni origine de la webview ni jeton local.
        if distant && (n == "origin" || n == "referer" || n == "authorization" || n == "cookie") {
            continue;
        }
        h.append(k.clone(), v.clone());
    }
    h
}

fn reponse(r: reqwest::Response) -> Response {
    let mut b = Response::builder().status(r.status());
    if let Some(h) = b.headers_mut() {
        for (k, v) in r.headers() {
            let n = k.as_str();
            if SAUT_A_SAUT.contains(&n) || n.starts_with("access-control-") {
                continue;
            }
            h.append(k.clone(), v.clone());
        }
    }
    b.body(Body::from_stream(r.bytes_stream())).unwrap_or_else(|_| erreur_locale())
}

fn url(base: &str, uri: &axum::http::Uri) -> String {
    let pq = uri.path_and_query().map(|p| p.as_str()).unwrap_or("/");
    format!("{}{}", base.trim_end_matches('/'), pq)
}

/// Tout le reste : backend local, corps en flux dans les deux sens.
async fn vers_local(ctx: &Ctx, req: Request) -> Response {
    let (parts, body) = req.into_parts();
    let corps = reqwest::Body::wrap_stream(body.into_data_stream());
    match ctx
        .client
        .request(parts.method.clone(), url(&ctx.g.local, &parts.uri))
        .headers(entetes_requete(&parts.headers, false))
        .body(corps)
        .send()
        .await
    {
        Ok(r) => reponse(r),
        Err(e) => {
            tracing::error!("backend local injoignable : {e}");
            erreur_locale()
        }
    }
}

/// Routes en ligne seulement : api distante avec le jeton distant, un refresh
/// puis un nouvel essai si le jeton a expiré.
async fn en_ligne(ctx: &Ctx, sync: &SyncHandle, req: Request) -> Response {
    if !sync.is_online().await {
        return hors_ligne();
    }
    let (parts, body) = req.into_parts();
    let Ok(corps) = to_bytes(body, LIMITE_EN_LIGNE).await else {
        return json_resp(StatusCode::PAYLOAD_TOO_LARGE, json!({"msg": "Requête trop volumineuse."}));
    };
    let jeton = ctx.g.session.read().await.as_ref().map(|s| s.access_token.clone());
    let publique = est_publique(parts.uri.path());
    if jeton.is_none() && !publique {
        return session_distante_requise();
    }
    let mut jeton = jeton.filter(|_| !publique);
    let cible = url(&ctx.g.remote, &parts.uri);
    let mut entetes = entetes_requete(&parts.headers, true);
    entetes.remove(header::CONTENT_LENGTH);
    let mut essai = 0;
    loop {
        let mut requete = ctx.client.request(parts.method.clone(), &cible).headers(entetes.clone());
        if let Some(j) = &jeton {
            requete = requete.bearer_auth(j);
        }
        let r = requete.body(corps.clone()).send().await;
        match r {
            Ok(r) if r.status() == StatusCode::UNAUTHORIZED && essai == 0 && !publique => {
                essai += 1;
                match session::refresh_shared(&ctx.g.remote, &ctx.g.data_dir, &ctx.g.session).await {
                    Ok(nouveau) => jeton = Some(nouveau),
                    Err(e) => {
                        tracing::warn!("refresh distant impossible : {e}");
                        return session_distante_requise();
                    }
                }
            }
            Ok(r) => return reponse(r),
            Err(e) => {
                tracing::warn!("api distante injoignable : {e}");
                sync.trigger();
                return hors_ligne();
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------

async fn login(ctx: &Ctx, sync: &SyncHandle, req: Request) -> Response {
    let (parts, body) = req.into_parts();
    let Ok(corps) = to_bytes(body, LIMITE_LOGIN).await else {
        return json_resp(StatusCode::PAYLOAD_TOO_LARGE, json!({"msg": "Requête trop volumineuse."}));
    };
    let local = compte_local(ctx).await;
    if let Some(l) = &local {
        // Le mot de passe du compte local ne quitte jamais l'ordinateur.
        let email = serde_json::from_slice::<Value>(&corps)
            .ok()
            .and_then(|v| v.get("email").and_then(Value::as_str).map(|e| e.trim().to_lowercase()));
        if email.is_some() && email.as_deref() == l.get("email").and_then(Value::as_str) {
            return login_local(ctx, &parts.headers, corps).await;
        }
    }
    if sync.is_online().await {
        let r = ctx
            .client
            .post(format!("{}/auth/login", ctx.g.remote.trim_end_matches('/')))
            .header(header::CONTENT_TYPE, "application/json")
            .body(corps.clone())
            .timeout(Duration::from_secs(30))
            .send()
            .await;
        match r {
            Ok(r) => {
                let (status, ct, brut) = lire(r).await;
                if !status.is_success() {
                    return brut_resp(status, ct, brut);
                }
                let v: Value = serde_json::from_slice(&brut).unwrap_or(Value::Null);
                if v.get("deux_facteurs_requis").and_then(Value::as_bool) == Some(true) {
                    if let Some(j) = v.get("jeton_2fa").and_then(Value::as_str) {
                        let mut a = ctx.attente_2fa.lock().await;
                        a.retain(|_, (_, t)| t.elapsed() < Duration::from_secs(600));
                        a.insert(j.to_string(), (corps, Instant::now()));
                    }
                    return brut_resp(status, ct, brut);
                }
                if let Err(resp) = fin_connexion_distante(ctx, sync, &v).await {
                    return resp;
                }
            }
            Err(e) => {
                tracing::warn!("connexion distante impossible, connexion locale : {e}");
                if local.is_some() {
                    return liaison_hors_ligne();
                }
            }
        }
    } else if local.is_some() {
        return liaison_hors_ligne();
    }
    login_local(ctx, &parts.headers, corps).await
}

/// Seconde étape de la double authentification : toujours en ligne. Le corps
/// de la première étape (identifiants) sert ensuite à la connexion locale.
async fn login_2fa(ctx: &Ctx, sync: &SyncHandle, req: Request) -> Response {
    if !sync.is_online().await {
        return hors_ligne();
    }
    let (parts, body) = req.into_parts();
    let Ok(corps) = to_bytes(body, LIMITE_LOGIN).await else {
        return json_resp(StatusCode::PAYLOAD_TOO_LARGE, json!({"msg": "Requête trop volumineuse."}));
    };
    let jeton_2fa = serde_json::from_slice::<Value>(&corps)
        .ok()
        .and_then(|v| v.get("jeton_2fa").and_then(Value::as_str).map(str::to_string));
    let r = ctx
        .client
        .post(format!("{}/auth/login/2fa", ctx.g.remote.trim_end_matches('/')))
        .header(header::CONTENT_TYPE, "application/json")
        .body(corps)
        .timeout(Duration::from_secs(30))
        .send()
        .await;
    let r = match r {
        Ok(r) => r,
        Err(_) => return hors_ligne(),
    };
    let (status, ct, brut) = lire(r).await;
    let v: Value = serde_json::from_slice(&brut).unwrap_or(Value::Null);
    if !status.is_success() || v.get("access_token").is_none() {
        return brut_resp(status, ct, brut);
    }
    let identifiants = match jeton_2fa {
        Some(j) => ctx.attente_2fa.lock().await.remove(&j).map(|(b, _)| b),
        None => None,
    };
    let Some(identifiants) = identifiants else {
        return json_resp(
            StatusCode::UNAUTHORIZED,
            json!({"msg": "Session expirée, reconnectez-vous.", "erreur": "session_expiree"}),
        );
    };
    if let Err(resp) = fin_connexion_distante(ctx, sync, &v).await {
        return resp;
    }
    login_local(ctx, &parts.headers, identifiants).await
}

/// Jetons distants enregistrés, pull complet si ce magasin n'est pas encore
/// (ou plus) celui de cet ordinateur, puis cycle de synchronisation.
async fn fin_connexion_distante(ctx: &Ctx, sync: &SyncHandle, v: &Value) -> Result<(), Response> {
    let access = v.get("access_token").and_then(Value::as_str);
    let refresh = v.get("refresh_token").and_then(Value::as_str);
    if compte_local(ctx).await.is_some() {
        return relier(ctx, sync, v, access, refresh).await;
    }
    if let (Some(a), Some(r)) = (access, refresh) {
        let s = session::RemoteSession { access_token: a.to_string(), refresh_token: r.to_string() };
        if let Err(e) = session::save(&ctx.g.data_dir, &s) {
            tracing::warn!("session distante non enregistrée : {e}");
        }
        *ctx.g.session.write().await = Some(s);
    }
    if let Some(magasin) = v.get("magasin_id").and_then(Value::as_str) {
        let actuel = magasin_sync(&ctx.g.data_dir);
        if actuel.as_deref() != Some(magasin) {
            tracing::info!("pull complet pour le magasin {magasin}");
            if let Err(e) = sync.full_pull().await {
                tracing::error!("pull complet impossible : {e}");
                return Err(json_resp(
                    StatusCode::SERVICE_UNAVAILABLE,
                    json!({
                        "msg": "Première synchronisation impossible. Vérifiez votre connexion et réessayez.",
                        "erreur": "synchronisation",
                    }),
                ));
            }
            ecrire_magasin_sync(&ctx.g.data_dir, magasin);
        }
    }
    sync.trigger();
    Ok(())
}

/// Première connexion en ligne d'un ordinateur qui a son propre magasin : les
/// données en ligne arrivent, les données locales les rejoignent. En cas
/// d'échec l'ordinateur reste non relié, sans session distante.
async fn relier(
    ctx: &Ctx,
    sync: &SyncHandle,
    v: &Value,
    access: Option<&str>,
    refresh: Option<&str>,
) -> Result<(), Response> {
    if v.get("role").and_then(Value::as_str) != Some("admin") {
        return Err(json_resp(
            StatusCode::FORBIDDEN,
            json!({
                "msg": "Seul l'administrateur du magasin peut relier cet ordinateur. Il doit se connecter en premier.",
                "erreur": "liaison_admin",
            }),
        ));
    }
    let (Some(a), Some(r)) = (access, refresh) else {
        return Err(session_distante_requise());
    };
    let s = session::RemoteSession { access_token: a.to_string(), refresh_token: r.to_string() };
    *ctx.g.session.write().await = Some(s);
    if let Err(e) = sync.full_pull().await {
        tracing::error!("liaison impossible : {e}");
        *ctx.g.session.write().await = None;
        return Err(json_resp(
            StatusCode::SERVICE_UNAVAILABLE,
            json!({
                "msg": "Cet ordinateur n'a pas pu être relié. Vos données sont intactes : vérifiez votre connexion et réessayez.",
                "erreur": "synchronisation",
            }),
        ));
    }
    // Le jeton a pu être renouvelé pendant la récupération.
    if let Some(s) = ctx.g.session.read().await.as_ref() {
        if let Err(e) = session::save(&ctx.g.data_dir, s) {
            tracing::warn!("session distante non enregistrée : {e}");
        }
    }
    if let Some(magasin) = v.get("magasin_id").and_then(Value::as_str) {
        ecrire_magasin_sync(&ctx.g.data_dir, magasin);
    }
    sync.trigger();
    Ok(())
}

async fn login_local(ctx: &Ctx, entetes: &HeaderMap, corps: Bytes) -> Response {
    let mut entetes = entetes_requete(entetes, false);
    entetes.remove(header::CONTENT_LENGTH);
    entetes.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
    match ctx
        .client
        .post(format!("{}/auth/login", ctx.g.local.trim_end_matches('/')))
        .headers(entetes)
        .body(corps)
        .send()
        .await
    {
        Ok(r) => reponse(r),
        Err(e) => {
            tracing::error!("connexion locale impossible : {e}");
            erreur_locale()
        }
    }
}

/// `magasin_id` de sync.json.
fn magasin_sync(data_dir: &std::path::Path) -> Option<String> {
    let texte = std::fs::read_to_string(data_dir.join("sync.json")).ok()?;
    let v: Value = serde_json::from_str(&texte).ok()?;
    v.get("magasin_id").and_then(Value::as_str).map(str::to_string)
}

/// Écrit `magasin_id` dans sync.json en gardant les autres clés.
fn ecrire_magasin_sync(data_dir: &std::path::Path, magasin: &str) {
    let chemin = data_dir.join("sync.json");
    let mut v: Value = std::fs::read_to_string(&chemin)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}));
    v["magasin_id"] = Value::String(magasin.to_string());
    if let Err(e) = std::fs::write(&chemin, v.to_string()) {
        tracing::warn!("sync.json non écrit : {e}");
    }
}

// ---------------------------------------------------------------------------
// Réponses
// ---------------------------------------------------------------------------

async fn lire(r: reqwest::Response) -> (StatusCode, Option<HeaderValue>, Bytes) {
    let status = r.status();
    let ct = r.headers().get(header::CONTENT_TYPE).cloned();
    let brut = r.bytes().await.unwrap_or_default();
    (status, ct, brut)
}

fn brut_resp(status: StatusCode, ct: Option<HeaderValue>, brut: Bytes) -> Response {
    let mut b = Response::builder().status(status);
    if let Some(ct) = ct {
        b = b.header(header::CONTENT_TYPE, ct);
    }
    b.body(Body::from(brut)).unwrap_or_else(|_| erreur_locale())
}

fn json_resp(status: StatusCode, v: Value) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(v.to_string()))
        .expect("réponse json")
}

fn hors_ligne() -> Response {
    json_resp(
        StatusCode::SERVICE_UNAVAILABLE,
        json!({"msg": "Disponible seulement en ligne", "erreur": "hors_ligne"}),
    )
}

fn non_relie() -> Response {
    json_resp(
        StatusCode::SERVICE_UNAVAILABLE,
        json!({
            "msg": "Connectez-vous à votre compte Lumistok en ligne pour utiliser cette fonction.",
            "erreur": "non_relie",
        }),
    )
}

fn liaison_hors_ligne() -> Response {
    json_resp(
        StatusCode::SERVICE_UNAVAILABLE,
        json!({
            "msg": "Il faut internet pour se connecter à un compte en ligne la première fois. Sans internet, utilisez le compte de cet ordinateur.",
            "erreur": "liaison_hors_ligne",
        }),
    )
}

fn session_distante_requise() -> Response {
    json_resp(
        StatusCode::UNAUTHORIZED,
        json!({
            "msg": "Reconnectez-vous en ligne pour utiliser cette fonction.",
            "erreur": "session_distante",
        }),
    )
}

fn erreur_locale() -> Response {
    json_resp(
        StatusCode::BAD_GATEWAY,
        json!({"msg": "Le service local de Lumistok ne répond pas.", "erreur": "local_indisponible"}),
    )
}

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------

fn preflight(req: &HeaderMap) -> Response {
    let mut b = Response::builder()
        .status(StatusCode::NO_CONTENT)
        .header("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        .header("access-control-max-age", "600");
    b = match req.get("access-control-request-headers") {
        Some(h) => b.header("access-control-allow-headers", h.clone()),
        None => b.header("access-control-allow-headers", "authorization, content-type"),
    };
    b.body(Body::empty()).expect("préflight")
}

fn cors(h: &mut HeaderMap, origine: Option<&HeaderValue>) {
    let Some(o) = origine else { return };
    let Ok(texte) = o.to_str() else { return };
    if !ORIGINES.contains(&texte) {
        return;
    }
    h.insert("access-control-allow-origin", o.clone());
    h.insert("access-control-allow-credentials", HeaderValue::from_static("true"));
    h.insert(
        "access-control-expose-headers",
        HeaderValue::from_static("Content-Disposition, Content-Type, Content-Length"),
    );
    h.append(header::VARY, HeaderValue::from_static("Origin"));
}
