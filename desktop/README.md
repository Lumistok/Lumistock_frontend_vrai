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
  local, attente de `/sync/health` (3 minutes au plus, sinon message d'erreur), puis
  démarrage de la synchronisation. Le backend est arrêté à la fermeture. Une
  seule fenêtre Lumistok à la fois.
- Installation neuve : un magasin et un administrateur locaux sont prêts, sans
  internet ; la page de connexion affiche leur mot de passe tant qu'il n'a pas
  été changé. Rien n'est synchronisé.
- Première connexion d'un administrateur en ligne : pull complet, puis
  `/local/relier` déplace les données locales dans son magasin et la
  synchronisation les envoie. En cas d'échec, l'ordinateur reste non relié.
- Les magasins créés en ligne gardent la validation par l'équipe Lumistok.
- Coupure pendant un envoi : le même envoi repart avec le même `push_id`, le
  serveur ne le compte qu'une fois. Une ligne refusée (droits du compte, période
  clôturée) reste en attente ; la pastille dit pourquoi. Elle repart toutes les dix
  minutes, ou dès qu'un autre compte se connecte.
- Une fiche changée des deux côtés : l'ordinateur envoie les anciennes valeurs de
  ce qu'il a changé (`avant`), le serveur garde les autres changements.
- Mots de passe : le serveur ne les envoie pas. Chaque personne se connecte une
  première fois avec internet sur l'ordinateur, puis aussi sans internet. Un mot de
  passe changé ailleurs est oublié ici à la synchronisation suivante.
- La synchronisation garde la dernière session d'un administrateur, manager,
  gérant ou livreur ; un caissier peut se connecter sans l'arrêter. Au-delà de
  7 jours sans internet, cette session expire : la pastille demande de se reconnecter.
- Photos : celles de l'ordinateur sont envoyées, celles en ligne sont gardées
  dans `uploads/recues` dès leur premier affichage.
- Si le backend local s'arrête tout seul, il est relancé.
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

Chaque pull request qui touche `desktop/` compile l'application et l'essaie en
vrai contre un serveur de test (`desktop/tests/bout_en_bout.py`, puis
`coupures.py` : réseau coupé, ventes pendant l'envoi, caissier, mots de passe, photos).

Les icônes viennent de `src/assets/logo-lumistok-icone.png` :
`npx @tauri-apps/cli@2 icon ../../src/assets/logo-lumistok-icone.png` depuis `desktop/src-tauri`.

La publication passe par le workflow `.github/workflows/desktop.yml` sur un tag
`desktop-v*`.
