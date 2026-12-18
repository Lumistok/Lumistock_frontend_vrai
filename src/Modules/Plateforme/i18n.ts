// Textes des écrans « Plateforme », du bandeau de support, de la maintenance et
// de l'annonce : un fichier par langue dans ./locales, ajouté sous la clé
// « plateforme » des traductions de l'application (hors des gros fichiers
// translation.json, pour limiter les conflits de fusion).
import i18n from "../../i18n";
import fr from "./locales/fr.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import de from "./locales/de.json";
import zh from "./locales/zh.json";
import ar from "./locales/ar.json";

const LANGUES = { fr, en, es, de, zh, ar };

(Object.keys(LANGUES) as (keyof typeof LANGUES)[]).forEach((code) => {
  i18n.addResourceBundle(code, "translation", { plateforme: LANGUES[code] }, true, true);
});

export default i18n;
