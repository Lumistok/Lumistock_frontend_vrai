//! Passerelle locale (127.0.0.1:47306) entre l'interface et les deux backends.
//!
//! - préfixes « en ligne seulement » (ONLINE_ONLY.txt) → api distante avec le
//!   jeton distant ; hors ligne : 503 `{"erreur":"hors_ligne"}` ;
//! - `POST /auth/login` (et `/auth/login/2fa`) → connexion distante, jetons
//!   enregistrés, pull complet si le magasin change, puis connexion locale ;
//! - deux sortes de jetons distants : celui de la synchronisation (admin,
//!   manager, gérant ou livreur, gardé sur le disque) et celui de chaque
//!   personne connectée, seul utilisé pour ses routes en ligne ;
//! - photos : dossier local, sinon api distante puis copie gardée hors ligne ;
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
    /// Jetons distants des personnes connectées depuis le lancement, par identifiant.
    connectes: Mutex<HashMap<String, session::RemoteSession>>,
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
    let ctx = Arc::new(Ctx { g, client, online_only, connectes: Mutex::default(), attente_2fa: Mutex::default() });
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
        if req.method() == Method::POST && path == "/auth/change_password" {
            return change_password(&ctx, &sync, req).await;
        }
        return en_ligne(&ctx, &sync, req).await;
    }
    if req.method() == Method::GET {
        if let Some(nom) = path.strip_prefix("/uploads/images/").filter(|n| nom_image(n)) {
            return image(&ctx, &sync, nom).await;
        }
    }
    vers_local(&ctx, req).await
}

fn nom_image(nom: &str) -> bool {
    !nom.starts_with('.') && nom.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

/// Photo d'un article, d'un client ou logo. Celles ajoutées en ligne sont
/// gardées dans `uploads/recues` pour rester visibles sans internet.
async fn image(ctx: &Ctx, sync: &SyncHandle, nom: &str) -> Response {
    let dossier = ctx.g.data_dir.join("uploads");
    for origine in ["images", "recues"] {
        if let Ok(contenu) = tokio::fs::read(dossier.join(origine).join(nom)).await {
            return image_resp(nom, contenu.into());
        }
    }
    let introuvable = || json_resp(StatusCode::NOT_FOUND, json!({"msg": "Image introuvable."}));
    if compte_local(ctx).await.is_some() || !sync.is_online().await {
        return introuvable();
    }
    let cible = format!("{}/uploads/images/{nom}", ctx.g.remote.trim_end_matches('/'));
    let Ok(r) = ctx.client.get(cible).timeout(Duration::from_secs(30)).send().await else { return introuvable() };
    let est_image = r
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|t| t.to_str().ok())
        .is_some_and(|t| t.starts_with("image/"));
    if !r.status().is_success() || !est_image {
        return introuvable();
    }
    let Ok(contenu) = r.bytes().await else { return introuvable() };
    let recues = dossier.join("recues");
    let provisoire = recues.join(format!(".{nom}.{:08x}", rand::random::<u32>()));
    let gardee = async {
        tokio::fs::create_dir_all(&recues).await?;
        tokio::fs::write(&provisoire, &contenu).await?;
        tokio::fs::rename(&provisoire, recues.join(nom)).await
    };
    if let Err(e) = gardee.await {
        tracing::warn!("image {nom} non gardée : {e}");
    }
    image_resp(nom, contenu)
}

fn image_resp(nom: &str, contenu: Bytes) -> Response {
    let genre = match nom.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "application/octet-stream",
    };
    Response::builder()
        .header(header::CONTENT_TYPE, genre)
        .header(header::CACHE_CONTROL, "private, max-age=86400")
        .body(Body::from(contenu))
        .unwrap_or_else(|_| erreur_locale())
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
    let mut entetes = entetes_requete(&parts.headers, false);
    // Le backend construit l'adresse des photos avec cet hôte : elles passent par la passerelle.
    entetes.insert(header::HOST, HeaderValue::from_static(GATEWAY_ADDR));
    match ctx
        .client
        .request(parts.method.clone(), url(&ctx.g.local, &parts.uri))
        .headers(entetes)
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
    let publique = est_publique(parts.uri.path());
    let qui = utilisateur_local(&parts.headers);
    let mut jeton = if publique { None } else { jeton_distant(ctx, qui.as_deref()).await };
    if jeton.is_none() && !publique {
        return session_distante_requise();
    }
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
                let refuse = jeton.take().unwrap_or_default();
                match renouveler(ctx, qui.as_deref(), &refuse).await {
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

/// Identifiant de la personne connectée dans l'interface (jeton local).
fn utilisateur_local(entetes: &HeaderMap) -> Option<String> {
    let jeton = entetes.get(header::AUTHORIZATION)?.to_str().ok()?.strip_prefix("Bearer ")?;
    session::champ_jeton(jeton, "sub")
}

/// Jeton distant de cette personne : ses droits en ligne sont les siens.
async fn jeton_distant(ctx: &Ctx, qui: Option<&str>) -> Option<String> {
    let qui = qui?;
    if let Some(s) = ctx.g.session.read().await.as_ref().filter(|s| s.utilisateur().as_deref() == Some(qui)) {
        return Some(s.access_token.clone());
    }
    ctx.connectes.lock().await.get(qui).map(|s| s.access_token.clone())
}

async fn renouveler(ctx: &Ctx, qui: Option<&str>, refuse: &str) -> Result<String, String> {
    let qui = qui.ok_or("personne inconnue")?;
    if ctx.g.session.read().await.as_ref().is_some_and(|s| s.utilisateur().as_deref() == Some(qui)) {
        return session::refresh_shared(&ctx.g.remote, &ctx.g.data_dir, &ctx.g.session, refuse).await;
    }
    let mut connectes = ctx.connectes.lock().await;
    let s = connectes.get_mut(qui).ok_or("aucune session distante")?;
    if s.access_token != refuse {
        return Ok(s.access_token.clone());
    }
    match session::refresh(&ctx.g.remote, s).await {
        Ok(()) => Ok(s.access_token.clone()),
        Err(e) => {
            if session::refusee(&e) {
                connectes.remove(qui);
            }
            Err(e)
        }
    }
}

/// Garde les jetons d'une personne, et en fait la session de synchronisation
/// si son rôle le permet.
async fn garder_session(ctx: &Ctx, s: session::RemoteSession) {
    if s.synchronise() {
        if let Err(e) = session::save(&ctx.g.data_dir, &s) {
            tracing::warn!("session distante non enregistrée : {e}");
        }
        *ctx.g.session.write().await = Some(s.clone());
    }
    if let Some(qui) = s.utilisateur() {
        ctx.connectes.lock().await.insert(qui, s);
    }
}

/// Mot de passe changé en ligne depuis cet ordinateur : le serveur ferme les
/// anciennes sessions et en donne une nouvelle, gardée ici. L'interface reçoit
/// des jetons de l'ordinateur, les seuls que le backend local accepte.
async fn change_password(ctx: &Ctx, sync: &SyncHandle, req: Request) -> Response {
    let (parts, body) = req.into_parts();
    let Ok(corps) = to_bytes(body, LIMITE_LOGIN).await else {
        return json_resp(StatusCode::PAYLOAD_TOO_LARGE, json!({"msg": "Requête trop volumineuse."}));
    };
    let qui = utilisateur_local(&parts.headers);
    let nouveau = serde_json::from_slice::<Value>(&corps)
        .ok()
        .and_then(|v| v.get("new_password").and_then(Value::as_str).map(str::to_string));
    let entetes = parts.headers.clone();
    let resp = en_ligne(ctx, sync, Request::from_parts(parts, Body::from(corps))).await;
    if !resp.status().is_success() {
        return resp;
    }
    let (tete, brut) = resp.into_parts();
    let brut = to_bytes(brut, LIMITE_LOGIN).await.unwrap_or_default();
    let mut v: Value = serde_json::from_slice(&brut).unwrap_or(Value::Null);
    if let (Some(a), Some(r)) = (texte(&v, "access_token"), texte(&v, "refresh_token")) {
        garder_session(ctx, session::RemoteSession { access_token: a, refresh_token: r }).await;
    }
    // La fiche locale prend le nouveau mot de passe, puis s'ouvre avec lui.
    if let (Some(jeton), Some(passe)) = (jeton_distant(ctx, qui.as_deref()).await, &nouveau) {
        if !enregistrer_mot_de_passe(ctx, sync, &jeton, passe).await {
            if let Err(e) = sync.sync_now().await {
                tracing::warn!("synchronisation après le changement de mot de passe : {e}");
            }
        }
    }
    if let (Some(qui), Some(passe), Some(objet)) = (qui, nouveau, v.as_object_mut()) {
        objet.remove("access_token");
        objet.remove("refresh_token");
        if let Some(email) = sync.email(qui).await {
            let corps = json!({"email": email, "password": passe}).to_string();
            let (statut, _, brut) = decomposer(login_local(ctx, &entetes, corps.into()).await).await;
            let local: Value = serde_json::from_slice(&brut).unwrap_or(Value::Null);
            for cle in ["access_token", "refresh_token"] {
                if let (true, Some(j)) = (statut.is_success(), texte(&local, cle)) {
                    objet.insert(cle.into(), j.into());
                }
            }
        }
    }
    json_resp(tete.status, v)
}

fn texte(v: &Value, cle: &str) -> Option<String> {
    v.get(cle).and_then(Value::as_str).map(str::to_string)
}

async fn decomposer(r: Response) -> (StatusCode, Option<HeaderValue>, Bytes) {
    let (tete, corps) = r.into_parts();
    let brut = to_bytes(corps, LIMITE_LOGIN).await.unwrap_or_default();
    (tete.status, tete.headers.get(header::CONTENT_TYPE).cloned(), brut)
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
                if status.is_server_error() && local.is_none() {
                    // Serveur en panne ou en maintenance : l'ordinateur continue de vendre.
                    tracing::warn!("connexion distante : HTTP {status}, connexion locale");
                    return login_local(ctx, &parts.headers, corps).await;
                }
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
                if let Err(resp) = fin_connexion_distante(ctx, sync, &v, &corps).await {
                    return resp;
                }
                return login_verifie(ctx, sync, &parts.headers, corps).await;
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
    if let Err(resp) = fin_connexion_distante(ctx, sync, &v, &identifiants).await {
        return resp;
    }
    login_verifie(ctx, sync, &parts.headers, identifiants).await
}

/// Jetons distants enregistrés, pull complet si ce magasin n'est pas encore
/// (ou plus) celui de cet ordinateur, mot de passe gardé pour les connexions
/// sans internet, puis cycle de synchronisation.
async fn fin_connexion_distante(ctx: &Ctx, sync: &SyncHandle, v: &Value, identifiants: &Bytes) -> Result<(), Response> {
    let access = v.get("access_token").and_then(Value::as_str);
    let refresh = v.get("refresh_token").and_then(Value::as_str);
    if compte_local(ctx).await.is_some() {
        relier(ctx, sync, v, access, refresh).await?;
    } else {
        preparer_magasin(ctx, sync, v, access, refresh).await?;
    }
    let passe = serde_json::from_slice::<Value>(identifiants).ok().and_then(|i| texte(&i, "password"));
    if let (Some(jeton), Some(passe)) = (access, passe) {
        enregistrer_mot_de_passe(ctx, sync, jeton, &passe).await;
    }
    sync.trigger();
    Ok(())
}

/// Le serveur n'envoie pas les mots de passe avec les comptes : celui qu'il vient
/// d'accepter est gardé ici (chiffré). Faux s'il ne l'a pas été : un serveur plus
/// ancien les envoie encore, par la synchronisation.
async fn enregistrer_mot_de_passe(ctx: &Ctx, sync: &SyncHandle, jeton: &str, passe: &str) -> bool {
    let url = format!("{}/sync/compte", ctx.g.remote.trim_end_matches('/'));
    let compte: Value = match ctx.client.get(&url).bearer_auth(jeton).timeout(Duration::from_secs(15)).send().await {
        Ok(r) if r.status().is_success() => r.json().await.unwrap_or(Value::Null),
        Ok(r) => {
            tracing::warn!("{url} : HTTP {}", r.status());
            return false;
        }
        Err(e) => {
            tracing::warn!("{url} : {e}");
            return false;
        }
    };
    let (Some(qui), Some(version)) = (texte(&compte, "_id"), texte(&compte, "version_mot_de_passe")) else { return false };
    match sync.record_password(&qui, passe, &version).await {
        Ok(()) => true,
        Err(e) => {
            tracing::warn!("mot de passe non gardé pour les connexions sans internet : {e}");
            false
        }
    }
}

async fn preparer_magasin(
    ctx: &Ctx,
    sync: &SyncHandle,
    v: &Value,
    access: Option<&str>,
    refresh: Option<&str>,
) -> Result<(), Response> {
    let mut peut_synchroniser = false;
    if let (Some(a), Some(r)) = (access, refresh) {
        let s = session::RemoteSession { access_token: a.to_string(), refresh_token: r.to_string() };
        peut_synchroniser = s.synchronise();
        garder_session(ctx, s).await;
    }
    if let Some(magasin) = v.get("magasin_id").and_then(Value::as_str) {
        let actuel = magasin_sync(&ctx.g.data_dir);
        if actuel.as_deref() != Some(magasin) {
            if !peut_synchroniser {
                return Err(json_resp(
                    StatusCode::FORBIDDEN,
                    json!({
                        "msg": "L'administrateur ou un manager de ce magasin doit se connecter en premier sur cet ordinateur.",
                        "erreur": "liaison_admin",
                    }),
                ));
            }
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
    let s = ctx.g.session.read().await.clone();
    if let Some(s) = s {
        garder_session(ctx, s).await;
    }
    if let Some(magasin) = v.get("magasin_id").and_then(Value::as_str) {
        ecrire_magasin_sync(&ctx.g.data_dir, magasin);
    }
    Ok(())
}

/// Connexion locale après l'accord du serveur. Si l'ordinateur la refuse, sa
/// copie du compte est en retard (mot de passe changé ailleurs, compte tout
/// neuf) : on synchronise, puis on réessaie.
async fn login_verifie(ctx: &Ctx, sync: &SyncHandle, entetes: &HeaderMap, corps: Bytes) -> Response {
    let r = login_local(ctx, entetes, corps.clone()).await;
    if !r.status().is_client_error() {
        return r;
    }
    if let Err(e) = sync.sync_now().await {
        tracing::warn!("synchronisation avant la connexion : {e}");
    }
    let r = login_local(ctx, entetes, corps).await;
    if r.status() != StatusCode::UNAUTHORIZED {
        return r;
    }
    // Le serveur a accepté ce mot de passe : c'est l'ordinateur qui n'a pas reçu le compte.
    json_resp(
        StatusCode::FORBIDDEN,
        json!({
            "msg": "Ce compte n'est pas encore arrivé sur cet ordinateur. L'administrateur ou un manager doit d'abord s'y connecter avec internet.",
            "erreur": "liaison_admin",
        }),
    )
}

async fn login_local(ctx: &Ctx, entetes: &HeaderMap, corps: Bytes) -> Response {
    let mut entetes = entetes_requete(entetes, false);
    entetes.remove(header::CONTENT_LENGTH);
    entetes.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
    entetes.insert(header::HOST, HeaderValue::from_static(GATEWAY_ADDR));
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
            "msg": "Déconnectez-vous puis reconnectez-vous avec internet pour utiliser cette fonction.",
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
