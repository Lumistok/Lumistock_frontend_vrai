//! Mises à jour automatiques de Lumistok Desktop.
//!
//! Vingt secondes après le démarrage, puis toutes les six heures, Lumistok
//! lit le manifeste publié par la CI (release `desktop-updates`). Si une
//! version plus récente existe, il propose de l'installer. Le fichier est
//! signé : sans la bonne signature, l'installation est refusée.

use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

const PREMIERE_VERIFICATION: Duration = Duration::from_secs(20);
const INTERVALLE: Duration = Duration::from_secs(6 * 3600);

pub fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PREMIERE_VERIFICATION).await;
        loop {
            if let Err(e) = verifier(&app).await {
                tracing::warn!("mise à jour : {e}");
            }
            tokio::time::sleep(INTERVALLE).await;
        }
    });
}

async fn verifier(app: &AppHandle) -> Result<(), String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(());
    };
    let version = update.version.clone();
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .message(format!(
            "Une nouvelle version de Lumistok ({version}) est disponible.\n\n\
             Vos données restent sur cet ordinateur. Lumistok redémarre après l'installation."
        ))
        .title("Mise à jour de Lumistok")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Installer maintenant".into(),
            "Plus tard".into(),
        ))
        .show(move |ok| {
            let _ = tx.send(ok);
        });
    if !rx.await.unwrap_or(false) {
        return Ok(());
    }
    let paquet = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    // Le backend local tient ses fichiers ouverts : on l'arrête avant d'installer.
    crate::arreter_sidecar(app);
    if let Err(e) = update.install(paquet) {
        tracing::error!("installation de la mise à jour : {e}");
        app.dialog()
            .message("La mise à jour n'a pas pu être installée. Lumistok redémarre avec la version actuelle.")
            .title("Mise à jour de Lumistok")
            .kind(MessageDialogKind::Warning)
            .blocking_show();
    }
    app.restart();
}
