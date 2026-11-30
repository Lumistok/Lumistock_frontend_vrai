// Export PDF de la liste des articles affichée (filtres et recherche compris),
// avec l'en-tête commun des rapports (logo, identité légale, coordonnées).
import { genererRapportPdf, nomFichier, ORANGE, ROUGE, VERT } from "../../../Modules/Reports/reportPdf";
import type { InvoiceMode } from "../livaision/livraisonfinal/deliveryInvoicePdf";
import { montantDevise } from "../../../devise";

export interface ArticlePdf {
  name: string;
  category?: string | null;
  remainingQuantity: number;
  price: number;
  /** Coût moyen (valeur du stock). */
  averageCost?: number;
  purchasePrice?: number;
  seuil_alerte?: number;
  suiviSerie?: boolean;
}

const argent = (n: number) => montantDevise(Number(n) || 0);
const cout = (a: ArticlePdf) => Number(a.averageCost ?? a.purchasePrice ?? 0) || 0;
const statut = (a: ArticlePdf) =>
  a.remainingQuantity <= 0 ? "Rupture" : a.seuil_alerte && a.remainingQuantity <= a.seuil_alerte ? "Stock bas" : "En stock";

export const exporterArticlesPdf = async (articles: ArticlePdf[], filtres?: string, mode: InvoiceMode = "download") => {
  const liste = [...articles].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const somme = (f: (a: ArticlePdf) => number) => liste.reduce((s, a) => s + f(a), 0);
  const quantite = somme((a) => Math.max(a.remainingQuantity, 0));
  const valeurCout = somme((a) => Math.max(a.remainingQuantity, 0) * cout(a));
  const valeurVente = somme((a) => Math.max(a.remainingQuantity, 0) * (Number(a.price) || 0));
  const ruptures = liste.filter((a) => a.remainingQuantity <= 0).length;

  return genererRapportPdf({
    fichier: `${nomFichier("Articles", new Date().toISOString().slice(0, 10))}.pdf`,
    kicker: "Articles",
    titre: "LISTE DES ARTICLES",
    pastille: new Date().toLocaleDateString("fr-FR"),
    chiffres: [
      ["Articles", String(liste.length)],
      ["Unités en stock", quantite.toLocaleString("fr-FR")],
      ["Valeur du stock (coût)", argent(valeurCout)],
      ["Valeur à la vente", argent(valeurVente)],
      ["En rupture", String(ruptures)],
    ],
    filtres,
    sections: [{
      titre: "Articles",
      note: `${liste.length} article(s)`,
      vide: "Aucun article ne correspond aux filtres.",
      colonnes: [
        { titre: "Article", largeur: 30, valeur: (a: ArticlePdf) => a.name, gras: true,
          sous: (a: ArticlePdf) => [a.category, a.suiviSerie ? "suivi par n° de série" : ""].filter(Boolean).join(" · ") },
        { titre: "Stock", largeur: 9, align: "right", valeur: (a: ArticlePdf) => a.remainingQuantity.toLocaleString("fr-FR"),
          couleur: (a: ArticlePdf) => (a.remainingQuantity <= 0 ? ROUGE : undefined) },
        { titre: "Prix de vente", largeur: 14, align: "right", valeur: (a: ArticlePdf) => argent(a.price) },
        { titre: "Coût moyen", largeur: 14, align: "right", valeur: (a: ArticlePdf) => argent(cout(a)) },
        { titre: "Valeur (coût)", largeur: 15, align: "right",
          valeur: (a: ArticlePdf) => argent(Math.max(a.remainingQuantity, 0) * cout(a)) },
        { titre: "État", largeur: 11, valeur: statut, gras: true,
          couleur: (a: ArticlePdf) => (statut(a) === "Rupture" ? ROUGE : statut(a) === "Stock bas" ? ORANGE : VERT) },
      ],
      lignes: liste,
      total: ["TOTAL", quantite.toLocaleString("fr-FR"), "", "", argent(valeurCout), ""],
    }],
    signatures: false,
  }, mode);
};
