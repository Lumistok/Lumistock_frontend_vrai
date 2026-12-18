// Ouvre la page imprimable d'une facture dans un nouvel onglet. La route exige
// l'en-tête d'authentification : la page est donc lue par l'application, puis
// affichée par une adresse blob. Une règle de sécurité (CSP) retire tout script
// venant de la page ; seul le déclenchement de l'impression est ajouté ici.
import { getFacturePageImprimable } from "./api";

const CSP = (nonce: string) =>
  `default-src 'none'; img-src data: https:; style-src 'unsafe-inline' https:; font-src data: https:; script-src 'nonce-${nonce}'`;

export const preparerPageImprimable = (html: string, nonce: string): string => {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP(nonce)}">`;
  const script = `<script nonce="${nonce}">window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})</script>`;
  let doc = html;
  // La règle doit être la première balise du <head>.
  if (/<head[^>]*>/i.test(doc)) doc = doc.replace(/<head[^>]*>/i, (m) => `${m}${meta}`);
  else if (/<html[^>]*>/i.test(doc)) doc = doc.replace(/<html[^>]*>/i, (m) => `${m}<head>${meta}</head>`);
  else doc = `<!doctype html><html><head>${meta}<meta charset="utf-8"></head><body>${doc}</body></html>`;
  return /<\/body>/i.test(doc) ? doc.replace(/<\/body>/i, `${script}</body>`) : doc + script;
};

/** @returns false si le navigateur a bloqué l'ouverture de la fenêtre (le fichier est alors téléchargé). */
export const ouvrirFacture = async (id: string, nom: string): Promise<boolean> => {
  // Fenêtre ouverte tout de suite (clic) : après l'attente réseau, elle serait bloquée.
  const fenetre = window.open("about:blank", "_blank");
  if (fenetre) fenetre.opener = null;
  try {
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
    const html = preparerPageImprimable(await getFacturePageImprimable(id), nonce);
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
    if (fenetre) {
      fenetre.location.href = url;
      return true;
    }
    // Fenêtre bloquée : téléchargement du fichier HTML (ouvrable puis imprimable).
    const lien = document.createElement("a");
    lien.href = url;
    lien.download = `${nom}.html`;
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    return false;
  } catch (e) {
    fenetre?.close();
    throw e;
  }
};
