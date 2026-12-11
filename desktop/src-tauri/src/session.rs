//! Jetons du compte distant (api.lumistok.com).
//!
//! Rangés dans le coffre de Windows quand il est disponible, sinon dans
//! `session.json` (mode 600) dans le dossier de données.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RemoteSession {
    pub access_token: String,
    pub refresh_token: String,
}

/// Session partagée entre la passerelle et la synchronisation.
pub type SharedSession = Arc<RwLock<Option<RemoteSession>>>;

const FICHIER: &str = "session.json";

fn chemin(data_dir: &Path) -> PathBuf {
    data_dir.join(FICHIER)
}

/// Session enregistrée, s'il y en a une.
pub fn load(data_dir: &Path) -> Option<RemoteSession> {
    #[cfg(all(windows, feature = "keyring"))]
    if let Some(s) = coffre::load() {
        return Some(s);
    }
    let texte = std::fs::read_to_string(chemin(data_dir)).ok()?;
    serde_json::from_str(&texte).ok()
}

/// Enregistre la session (coffre, sinon fichier mode 600).
pub fn save(data_dir: &Path, s: &RemoteSession) -> Result<(), String> {
    #[cfg(all(windows, feature = "keyring"))]
    match coffre::save(s) {
        Ok(()) => {
            let _ = std::fs::remove_file(chemin(data_dir));
            return Ok(());
        }
        Err(e) => tracing::warn!("coffre Windows indisponible, repli sur session.json : {e}"),
    }
    let texte = serde_json::to_string(s).map_err(|e| e.to_string())?;
    ecrire_prive(&chemin(data_dir), texte.as_bytes())
}

/// Oublie la session distante.
pub fn clear(data_dir: &Path) {
    #[cfg(all(windows, feature = "keyring"))]
    coffre::clear();
    let _ = std::fs::remove_file(chemin(data_dir));
}

/// Écrit un fichier lisible par son seul propriétaire.
pub fn ecrire_prive(path: &Path, data: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(path).map_err(|e| e.to_string())?;
    f.write_all(data).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

/// Nouveau jeton d'accès par la route existante `POST /auth/refresh`
/// (jeton de rafraîchissement en `Authorization: Bearer`). Le serveur renvoie
/// parfois aussi un nouveau jeton de rafraîchissement (session glissante).
pub async fn refresh(remote: &str, s: &mut RemoteSession) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let url = format!("{}/auth/refresh", remote.trim_end_matches('/'));
    let resp = client
        .post(url)
        .bearer_auth(&s.refresh_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    if !status.is_success() {
        let corps = resp.text().await.unwrap_or_default();
        return Err(format!("refresh refusé ({status}) : {corps}"));
    }
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let access = v
        .get("access_token")
        .and_then(|x| x.as_str())
        .ok_or("réponse de refresh sans access_token")?;
    s.access_token = access.to_string();
    if let Some(r) = v.get("refresh_token").and_then(|x| x.as_str()) {
        s.refresh_token = r.to_string();
    }
    Ok(())
}

/// Rafraîchit la session partagée, l'enregistre et renvoie le nouveau jeton
/// d'accès. Si le refresh est refusé (401/422), la session est oubliée :
/// il faudra se reconnecter en ligne.
pub async fn refresh_shared(
    remote: &str,
    data_dir: &Path,
    shared: &SharedSession,
) -> Result<String, String> {
    let mut garde = shared.write().await;
    let Some(mut s) = garde.clone() else {
        return Err("aucune session distante".into());
    };
    match refresh(remote, &mut s).await {
        Ok(()) => {
            if let Err(e) = save(data_dir, &s) {
                tracing::warn!("session non enregistrée : {e}");
            }
            let jeton = s.access_token.clone();
            *garde = Some(s);
            Ok(jeton)
        }
        Err(e) => {
            if e.starts_with("refresh refusé (401") || e.starts_with("refresh refusé (422") {
                *garde = None;
                clear(data_dir);
            }
            Err(e)
        }
    }
}

#[cfg(all(windows, feature = "keyring"))]
mod coffre {
    //! Coffre de Windows. Deux entrées séparées : une entrée est limitée à
    //! 2 560 octets, les deux jetons ensemble peuvent la dépasser.
    use super::RemoteSession;

    const SERVICE: &str = "com.lumistok.desktop";

    fn entree(nom: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, nom).map_err(|e| e.to_string())
    }

    pub fn load() -> Option<RemoteSession> {
        let access_token = entree("access_token").ok()?.get_password().ok()?;
        let refresh_token = entree("refresh_token").ok()?.get_password().ok()?;
        Some(RemoteSession { access_token, refresh_token })
    }

    pub fn save(s: &RemoteSession) -> Result<(), String> {
        entree("access_token")?.set_password(&s.access_token).map_err(|e| e.to_string())?;
        entree("refresh_token")?.set_password(&s.refresh_token).map_err(|e| e.to_string())
    }

    pub fn clear() {
        for nom in ["access_token", "refresh_token"] {
            if let Ok(e) = entree(nom) {
                let _ = e.delete_credential();
            }
        }
    }
}
