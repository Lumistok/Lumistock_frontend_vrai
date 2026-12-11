# Lumistok pour ordinateur

Application Windows (.exe) et Linux (.deb) qui fonctionne sans internet et se
synchronise avec `https://api.lumistok.com` dès que la connexion revient.

## Fonctionnement

```
Interface React (mêmes écrans, build « desktop »)
   │ http://127.0.0.1:47306
Passerelle Rust (axum, dans le processus Tauri)
   ├─ routes en ligne seulement (ONLINE_ONLY.txt) → api distante
   ├─ POST /auth/login → connexion distante si en ligne, puis connexion locale
   └─ tout le reste → backend local :47307
Backend local = backend Flask figé avec PyInstaller (binaries/lumistok-backend)
Synchronisation Rust ⇄ api distante /sync/pull et /sync/push, toutes les 30 s
```

- Dossier de données : `%APPDATA%\Lumistok` (Windows), `~/.local/share/lumistok` (Linux).
  Il contient `lumistok.db` (SQLite), `uploads/`, `local.env` (secrets créés au
  premier lancement), `sync.json` (curseurs) et, à défaut du coffre Windows,
  `session.json` (jetons distants, mode 600).
- Au lancement : création du dossier et de `local.env`, démarrage du backend
  local, attente de `/sync/health` (60 s au plus, sinon message d'erreur), puis
  démarrage de la synchronisation. Le backend est arrêté à la fermeture. Une
  seule fenêtre Lumistok à la fois.
- Première connexion sur un ordinateur : il faut internet (pull complet du
  magasin). Ensuite la connexion marche hors ligne.
- Hors ligne, les routes en ligne seulement répondent
  `503 {"msg":"Disponible seulement en ligne","erreur":"hors_ligne"}`.
- `LUMISTOK_REMOTE` remplace l'adresse de l'api distante (tests).

## Construire

Prérequis : Rust (rustup), Node + pnpm, et sous Linux
`libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev build-essential pkg-config libssl-dev`.

1. Backend local : dans le dépôt backend, `pyinstaller --onefile desktop_entry.py`,
   puis copier le binaire en
   `desktop/src-tauri/binaries/lumistok-backend-<triplet Rust>[.exe]`
   (triplet : `rustc -vV | grep host`). Ce dossier n'est pas versionné.
2. Interface : à la racine, `pnpm build --mode desktop` (sortie `dist-desktop/`).
3. Application : `cd desktop/src-tauri && cargo tauri build`
   (ou `npx @tauri-apps/cli@2 build`). Les paquets sont dans
   `target/release/bundle/nsis/` et `target/release/bundle/deb/`.

Vérification rapide du code Rust : `cargo check` dans `desktop/src-tauri`
(il faut un fichier quelconque à la place du binaire du backend et un dossier
`dist-desktop/`).

Les icônes viennent de `src/assets/logo-lumistok-icone.png` :
`npx @tauri-apps/cli@2 icon ../../src/assets/logo-lumistok-icone.png` depuis `desktop/src-tauri`.

La publication passe par le workflow `.github/workflows/desktop.yml` sur un tag
`desktop-v*`.
