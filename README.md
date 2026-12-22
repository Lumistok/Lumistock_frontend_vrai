# Lumistok · Application

Gestion de stock, de ventes et de caisse pour les commerces : [app.lumistok.com](https://app.lumistok.com). La même interface sert le web et l'application pour ordinateur, qui fonctionne hors ligne.

**React · TypeScript · Vite · Tailwind CSS · Tauri 2 (Rust)**

## Télécharger

| Système | Fichier |
|---|---|
| Windows 10 et 11, x64 | `.exe` |
| Ubuntu 22.04+, Debian 12+ et dérivés, x64 | `.deb` |
| Android 8+ (internet nécessaire) | `.apk` |

Les fichiers sont sur [lumistok.com/telecharger](https://lumistok.com/telecharger) et dans les [versions](https://github.com/Lumistok/Lumistock_frontend_vrai/releases).

## Démarrer

```bash
pnpm install
cp .env.example .env
pnpm dev          # http://localhost:5173
```

| Variable | Rôle |
|---|---|
| `VITE_BACKEND_URL` | Adresse de l'API |
| `VITE_SITE_URL` | Adresse du site public |

`pnpm lint` vérifie le code, `pnpm build` produit la version web dans `dist/`.

## Structure

| Chemin | Contenu |
|---|---|
| `src/Modules` | Écrans par domaine : caisse, produits, rapports, finance… |
| `src/Components` | Éléments partagés |
| `src/locales` | Traductions (6 langues) |
| `desktop` | Application pour ordinateur, voir [son README](desktop/README.md) |
| `android` | Application Android, voir [son README](android/README.md) |

## Dépôts liés

- [API](https://github.com/Lumistok/Lumistock_Backend_vrai)
- Site public : [lumistok.com](https://lumistok.com)
