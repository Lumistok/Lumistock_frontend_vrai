// Pas de console sous Windows en version publiée.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod gateway;
mod session;
mod sync;
mod updater;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Manager, RunEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;
use tokio::sync::{watch, RwLock};

const REMOTE_PAR_DEFAUT: &str = "https://api.lumistok.com";
const PORT_LOCAL: u16 = 47307;
/// Un ordinateur lent, avec un antivirus qui examine tout, dépasse la minute.
const ATTENTE_BACKEND: Duration = Duration::from_secs(180);

/// Arrêts imprévus du backend, en moins d'une minute chacun, avant d'abandonner.
const RELANCES: u32 = 5;

/// Processus du backend local, arrêté à la fermeture. `arret` : fermeture
/// demandée, le backend n'est plus relancé.
#[derive(Default)]
struct Sidecar {
    processus: Mutex<Option<CommandChild>>,
    arret: AtomicBool,
}

fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,lumistok_desktop=debug".into()),
        )
        .init();

    let data_dir = dossier_donnees();
    if let Err(e) = std::fs::create_dir_all(data_dir.join("uploads")) {
        panic!("dossier de données {} : {e}", data_dir.display());
    }
    let secrets = local_env(&data_dir).expect("local.env");
    let remote = std::env::var("LUMISTOK_REMOTE")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| REMOTE_PAR_DEFAUT.to_string())
        .trim_end_matches('/')
        .to_string();
    let session: session::SharedSession = Arc::new(RwLock::new(session::load(&data_dir)));

    let app = tauri::Builder::default()
        // En premier : une seconde ouverture remet la fenêtre existante devant.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(liens_externes())
        .setup(move |app| {
            demarrer(app.handle().clone(), data_dir, secrets, remote, session)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("démarrage de Lumistok");

    app.run(|app, ev| {
        if let RunEvent::Exit = ev {
            arreter_sidecar(app);
        }
    });
}

/// Un lien vers un autre site (lumistok.com, paiement…) s'ouvre dans le
/// navigateur : la fenêtre de Lumistok n'a pas de bouton « Retour ».
fn liens_externes<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("liens-externes")
        .on_navigation(|webview, url| {
            let interne = matches!(url.host_str(), Some("tauri.localhost" | "localhost" | "127.0.0.1"));
            if interne || !matches!(url.scheme(), "http" | "https") {
                return true;
            }
            #[allow(deprecated)]
            if let Err(e) = webview.shell().open(url.as_str(), None) {
                tracing::warn!("lien non ouvert : {e}");
            }
            false
        })
        .build()
}

/// Backend local, passerelle, puis synchronisation une fois le backend prêt.
fn demarrer(
    app: tauri::AppHandle,
    data_dir: PathBuf,
    secrets: BTreeMap<String, String>,
    remote: String,
    session: session::SharedSession,
) -> Result<(), Box<dyn std::error::Error>> {
    let cle_locale = secrets.get("SECRET_KEY").cloned().unwrap_or_default();
    app.manage(Sidecar::default());
    let termine = Arc::new(AtomicBool::new(false));
    tauri::async_runtime::spawn(surveiller_backend(app.clone(), data_dir.clone(), secrets, termine.clone()));

    // Passerelle tout de suite : elle fait patienter l'interface jusqu'au backend.
    let (pret_tx, pret_rx) = watch::channel(None);
    let gw = gateway::Gateway {
        local: format!("http://127.0.0.1:{PORT_LOCAL}"),
        remote: remote.clone(),
        data_dir: data_dir.clone(),
        session: session.clone(),
        ready: pret_rx,
    };
    let app_gw = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = gateway::serve(gw).await {
            tracing::error!("passerelle : {e}");
            erreur_fatale(
                &app_gw,
                format!("Lumistok n'a pas pu ouvrir son port local 47306 ({e}). Une autre copie est peut-être déjà ouverte."),
            )
            .await;
        }
    });

    tauri::async_runtime::spawn(async move {
        if attendre_backend(&termine).await {
            tracing::info!("backend local prêt");
            let sync = sync::SyncHandle::spawn(
                app.clone(),
                data_dir,
                remote,
                session,
                format!("http://127.0.0.1:{PORT_LOCAL}"),
                cle_locale,
            );
            app.manage(sync.clone());
            let _ = pret_tx.send(Some(sync));
            updater::spawn(app.clone());
        } else {
            erreur_fatale(
                &app,
                "Le service local de Lumistok n'a pas démarré. Fermez Lumistok et rouvrez-le ; si le problème continue, redémarrez l'ordinateur.".into(),
            )
            .await;
        }
    });
    Ok(())
}

type Evenements = tauri::async_runtime::Receiver<CommandEvent>;

fn lancer_backend(app: &tauri::AppHandle, data_dir: &Path, secrets: &BTreeMap<String, String>) -> Result<Evenements, String> {
    let base = data_dir.to_string_lossy().replace('\\', "/");
    let mut cmd = app
        .shell()
        .sidecar("lumistok-backend")
        .map_err(|e| e.to_string())?
        .current_dir(data_dir)
        .env("LUMISTOK_LOCAL", "1")
        .env("DATABASE_URL", format!("sqlite:///{base}/lumistok.db"))
        .env("LUMISTOK_DATA_DIR", data_dir.to_string_lossy().to_string())
        .env("LUMISTOK_PORT", PORT_LOCAL.to_string())
        .env("LUMISTOK_PARENT_PID", std::process::id().to_string());
    for (k, v) in secrets {
        cmd = cmd.env(k, v);
    }
    let (rx, child) = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(s) = app.try_state::<Sidecar>() {
        if let Ok(mut p) = s.processus.lock() {
            *p = Some(child);
        }
        // Fermeture demandée pendant le lancement.
        if s.arret.load(Ordering::SeqCst) {
            arreter_sidecar(app);
        }
    }
    Ok(rx)
}

/// Lance le backend, écrit son journal, et le relance s'il s'arrête tout seul
/// (antivirus, mémoire…) : la caisse reprend sans rouvrir Lumistok.
async fn surveiller_backend(app: tauri::AppHandle, data_dir: PathBuf, secrets: BTreeMap<String, String>, termine: Arc<AtomicBool>) {
    attendre_port_libre().await;
    let mut echecs = 0;
    loop {
        let debut = std::time::Instant::now();
        match lancer_backend(&app, &data_dir, &secrets) {
            Ok(mut rx) => {
                while let Some(ev) = rx.recv().await {
                    match ev {
                        CommandEvent::Stdout(l) | CommandEvent::Stderr(l) => {
                            tracing::info!(target: "backend", "{}", String::from_utf8_lossy(&l).trim_end())
                        }
                        CommandEvent::Error(e) => tracing::error!(target: "backend", "{e}"),
                        CommandEvent::Terminated(p) => {
                            tracing::error!(target: "backend", "arrêté (code {:?}, signal {:?})", p.code, p.signal)
                        }
                        _ => {}
                    }
                }
            }
            Err(e) => tracing::error!(target: "backend", "non lancé : {e}"),
        }
        if app.try_state::<Sidecar>().map_or(true, |s| s.arret.load(Ordering::SeqCst)) {
            return;
        }
        echecs = if debut.elapsed() > Duration::from_secs(60) { 1 } else { echecs + 1 };
        if echecs >= RELANCES {
            termine.store(true, Ordering::SeqCst);
            return;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

/// Après un arrêt brutal de Lumistok, l'ancien backend met quelques secondes à
/// s'arrêter de lui-même : le nouveau attend que le port soit libre.
async fn attendre_port_libre() {
    for _ in 0..40 {
        if tokio::net::TcpStream::connect(("127.0.0.1", PORT_LOCAL)).await.is_err() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    tracing::warn!("port {PORT_LOCAL} toujours occupé");
}

/// `GET /sync/health` du backend local répond 200, en 3 minutes au plus.
async fn attendre_backend(termine: &AtomicBool) -> bool {
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(2)).build() {
        Ok(c) => c,
        Err(_) => return false,
    };
    let url = format!("http://127.0.0.1:{PORT_LOCAL}/sync/health");
    let debut = std::time::Instant::now();
    while debut.elapsed() < ATTENTE_BACKEND {
        if let Ok(r) = client.get(&url).send().await {
            if r.status().is_success() {
                return true;
            }
        }
        if termine.load(Ordering::SeqCst) {
            return false;
        }
        tokio::time::sleep(Duration::from_millis(400)).await;
    }
    false
}

async fn erreur_fatale(app: &tauri::AppHandle, message: String) {
    let a = app.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        a.dialog()
            .message(message)
            .title("Lumistok")
            .kind(MessageDialogKind::Error)
            .blocking_show();
    })
    .await;
    app.exit(1);
}

/// Arrête le backend. PyInstaller `--onefile` lance un second processus :
/// sous Windows on tue l'arbre, ailleurs SIGTERM (relayé par le chargeur).
fn arreter_sidecar(app: &tauri::AppHandle) {
    let Some(etat) = app.try_state::<Sidecar>() else { return };
    etat.arret.store(true, Ordering::SeqCst);
    let Some(child) = etat.processus.lock().ok().and_then(|mut g| g.take()) else { return };
    let pid = child.pid();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
    #[cfg(unix)]
    {
        let _ = std::process::Command::new("kill").args(["-TERM", &pid.to_string()]).status();
        let debut = std::time::Instant::now();
        while debut.elapsed() < Duration::from_secs(3) {
            let vivant = std::process::Command::new("kill")
                .args(["-0", &pid.to_string()])
                .stderr(std::process::Stdio::null())
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            if !vivant {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    let _ = child.kill();
}

/// `%APPDATA%\Lumistok` sous Windows, `~/.local/share/lumistok` sous Linux.
fn dossier_donnees() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    if cfg!(target_os = "linux") {
        base.join("lumistok")
    } else {
        base.join("Lumistok")
    }
}

/// Lit `local.env` et y ajoute les secrets manquants (valeurs aléatoires,
/// créées au premier lancement).
fn local_env(data_dir: &Path) -> Result<BTreeMap<String, String>, String> {
    let chemin = data_dir.join("local.env");
    let mut vals = BTreeMap::new();
    if let Ok(texte) = std::fs::read_to_string(&chemin) {
        for ligne in texte.lines() {
            let ligne = ligne.trim();
            if ligne.is_empty() || ligne.starts_with('#') {
                continue;
            }
            if let Some((k, v)) = ligne.split_once('=') {
                vals.insert(k.trim().to_string(), v.trim().to_string());
            }
        }
    }
    let mut change = false;
    for cle in ["JWT_SECRET_KEY", "SECRET_KEY"] {
        if vals.get(cle).map_or(true, |v| v.is_empty()) {
            vals.insert(cle.to_string(), secret_aleatoire());
            change = true;
        }
    }
    if change {
        let texte: String = vals.iter().map(|(k, v)| format!("{k}={v}\n")).collect();
        session::ecrire_prive(&chemin, texte.as_bytes())?;
    }
    Ok(vals)
}

fn secret_aleatoire() -> String {
    use rand::RngCore;
    let mut octets = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut octets);
    octets.iter().map(|b| format!("{b:02x}")).collect()
}
