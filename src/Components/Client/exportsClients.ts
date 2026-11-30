// Exports des clients, pour l'admin, le manager et le gérant (ses propres clients) :
// - Excel : fichiers .xlsx produits par le serveur, avec l'en-tête de l'entreprise ;
// - PDF : générateur commun des rapports (même en-tête que les factures : logo,
//   identité, coordonnées, RCCM / NIU), téléchargé ou imprimé.
import axios from "axios";
import { getUrlServer } from "../../configServer";
import { genererRapportPdf, nomFichier, ORANGE, ROUGE, VERT } from "../../Modules/Reports/reportPdf";
import type { InvoiceMode } from "../admin/livaision/livraisonfinal/deliveryInvoicePdf";
import { estGerantConnecte } from "../../espaceRole";
import { montantDevise } from "../../devise";

const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem("access_token") ?? ""}` });
const argent = (n: number | null | undefined) => montantDevise(Number(n) || 0);
const jour = () => new Date().toISOString().slice(0, 10);
const dateCourte = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "—");

/** Télécharge un fichier renvoyé par le serveur (nom donné par Content-Disposition). */
const telecharger = async (chemin: string, nomParDefaut: string) => {
  const r = await axios.get(`${getUrlServer()}${chemin}`, { headers: entetes(), responseType: "blob" });
  const nom = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(r.headers["content-disposition"] ?? "")?.[1];
  const url = URL.createObjectURL(r.data as Blob);
  const lien = document.createElement("a");
  lien.href = url;
  lien.download = nom ? decodeURIComponent(nom) : nomParDefaut;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** Boutique du gérant connecté (affichée sous le titre de ses documents). */
const boutiqueGerant = async (): Promise<string | null> => {
  if (!estGerantConnecte()) return null;
  try {
    const { data } = await axios.get(`${getUrlServer()}/users/me`, { headers: entetes() });
    const nom = `${data?.first_name ?? ""} ${data?.name ?? ""}`.trim();
    return data?.boutique?.nom || data?.nom_boutique || (nom ? `Boutique de ${nom}` : null);
  } catch {
    return null;
  }
};

/* ------------------------------------------------------------------ */
/* Liste des clients                                                    */
/* ------------------------------------------------------------------ */

export interface ClientExport {
  nom: string;
  telephone?: string | null;
  ville?: string | null;
  quartier?: string | null;
  nombre_livraisons?: number;
  montant_total?: number;
  dette?: number;
  dette_ouverture?: number;
  montant_en_caisse?: number;
  created_at?: string | null;
}

export const exporterClientsExcel = (dettesSeulement: boolean) =>
  telecharger(`/clients/export/excel${dettesSeulement ? "?dettes=1" : ""}`,
    `${dettesSeulement ? "Clients_endettes" : "Clients"}_${jour()}.xlsx`);

export const exporterClientsPdf = async (clients: ClientExport[], dettesSeulement: boolean, mode: InvoiceMode = "download") => {
  const liste = (dettesSeulement ? clients.filter((c) => (c.dette ?? 0) > 0.004) : [...clients])
    .sort((a, b) => (dettesSeulement ? (b.dette ?? 0) - (a.dette ?? 0) : a.nom.localeCompare(b.nom, "fr")));
  const somme = (f: (c: ClientExport) => number | undefined) => liste.reduce((s, c) => s + (Number(f(c)) || 0), 0);
  const boutique = await boutiqueGerant();
  const titre = dettesSeulement ? "CLIENTS QUI ONT DES DETTES" : "LISTE DES CLIENTS";
  return genererRapportPdf({
    fichier: `${nomFichier(dettesSeulement ? "Clients_endettes" : "Clients", jour())}.pdf`,
    kicker: boutique ? `Clients · ${boutique}` : "Clients",
    titre,
    pastille: new Date().toLocaleDateString("fr-FR"),
    chiffres: [
      ["Clients", String(liste.length)],
      ["Total dû", argent(somme((c) => c.dette))],
      ["Montant acheté", argent(somme((c) => c.montant_total))],
      ["Soldes des comptes", argent(somme((c) => c.montant_en_caisse))],
    ],
    sections: [{
      titre: dettesSeulement ? "Clients endettés (du plus endetté au moins endetté)" : "Clients",
      note: `${liste.length} client(s)`,
      vide: dettesSeulement ? "Aucun client ne doit d'argent." : "Aucun client.",
      colonnes: [
        { titre: "Client", largeur: 26, valeur: (c: ClientExport) => c.nom, sous: (c: ClientExport) => c.telephone || "", gras: true },
        { titre: "Ville / quartier", largeur: 18, valeur: (c: ClientExport) => sansNA(c.ville, c.quartier) || "—" },
        { titre: "Ventes", largeur: 8, align: "right", valeur: (c: ClientExport) => String(c.nombre_livraisons ?? 0) },
        { titre: "Acheté", largeur: 15, align: "right", valeur: (c: ClientExport) => argent(c.montant_total) },
        { titre: "Dette", largeur: 15, align: "right", valeur: (c: ClientExport) => argent(c.dette),
          couleur: (c: ClientExport) => ((c.dette ?? 0) > 0 ? ROUGE : undefined), gras: (c: ClientExport) => (c.dette ?? 0) > 0,
          sous: (c: ClientExport) => ((c.dette_ouverture ?? 0) > 0 ? `dont ${argent(c.dette_ouverture)} d'avant` : "") },
        { titre: "Solde compte", largeur: 14, align: "right", valeur: (c: ClientExport) => argent(c.montant_en_caisse),
          couleur: (c: ClientExport) => ((c.montant_en_caisse ?? 0) > 0 ? VERT : undefined) },
      ],
      lignes: liste,
      total: ["TOTAL", "", String(somme((c) => c.nombre_livraisons)), argent(somme((c) => c.montant_total)),
        argent(somme((c) => c.dette)), argent(somme((c) => c.montant_en_caisse))],
    }],
    signatures: true,
  }, mode);
};

/* ------------------------------------------------------------------ */
/* Relevé des dettes d'un client                                        */
/* ------------------------------------------------------------------ */

interface ArticleDette { nom: string; quantite: number; conditionnement?: string | null; facteur?: number }

/** « 3 × Riz », ou « 1 Palette (84) de supermont 1.5L » pour un conditionnement. */
const libelleArticle = (a: ArticleDette) => {
  const facteur = Number(a.facteur) || 1;
  if (a.conditionnement && facteur > 1) {
    const cartons = a.quantite / facteur;
    return Number.isInteger(cartons)
      ? `${cartons.toLocaleString("fr-FR")} ${a.conditionnement} (${facteur}) de ${a.nom}`
      : `${a.quantite.toLocaleString("fr-FR")} × ${a.nom} (d'un ${a.conditionnement} entamé)`;
  }
  return `${a.quantite.toLocaleString("fr-FR")} × ${a.nom}`;
};
/** Ville, quartier… sans les valeurs vides ni « N/A » (client par défaut). */
const sansNA = (...v: (string | null | undefined)[]) =>
  v.filter((x) => x && !["N/A", "NA", "-"].includes(x.trim().toUpperCase())).join(", ");
interface VenteImpayee {
  facture: string; date: string | null; jours?: number | null; articles?: ArticleDette[]; vendeur?: string | null;
  montant_total: number; montant_paye: number; reste: number;
}
interface Situation {
  nom: string;
  dette_ouverture: { montant: number; montant_paye: number; reste: number; date_origine: string | null; note: string;
    created_at: string | null } | null;
  ventes_impayees: VenteImpayee[];
  total_ventes_impayees: number;
  total_du: number;
  avance: number;
}
interface LigneDette { date: string; reference: string; detail: string; vendeur: string; montant: number; paye: number; reste: number; jours: number | null }

export const exporterDettesClientExcel = (clientId: string, nom: string) =>
  telecharger(`/clients/${clientId}/dettes/export/excel`, `${nomFichier("Dettes", nom, jour())}.xlsx`);

export const exporterDettesClientPdf = async (clientId: string, mode: InvoiceMode = "download") => {
  const [{ data: s }, { data: fiche }, boutique] = await Promise.all([
    axios.get<Situation>(`${getUrlServer()}/clients/${clientId}/compte`, { headers: entetes() }),
    axios.get(`${getUrlServer()}/clients/${clientId}`, { headers: entetes() }),
    boutiqueGerant(),
  ]);
  const lignes: LigneDette[] = [];
  const d = s.dette_ouverture;
  if (d && d.reste > 0.004) {
    const origine = d.date_origine || d.created_at;
    lignes.push({
      date: dateCourte(origine), reference: "Dette d'ouverture", detail: d.note || "Dette d'avant Lumistock (cahier de crédit)",
      vendeur: "", montant: d.montant, paye: d.montant_paye, reste: d.reste,
      jours: origine ? Math.floor((Date.now() - new Date(origine).getTime()) / 86_400_000) : null,
    });
  }
  for (const v of s.ventes_impayees) {
    lignes.push({
      date: dateCourte(v.date), reference: v.facture,
      detail: (v.articles ?? []).map(libelleArticle).join(", ") || "Vente",
      vendeur: v.vendeur || "", montant: v.montant_total, paye: v.montant_paye, reste: v.reste, jours: v.jours ?? null,
    });
  }
  const plusAncienne = Math.max(0, ...lignes.map((l) => l.jours ?? 0));
  const coordonnees = [fiche?.telephone, sansNA(fiche?.ville, fiche?.quartier)].filter(Boolean).join(" · ");
  return genererRapportPdf({
    fichier: `${nomFichier("Releve_dettes", s.nom || "client", jour())}.pdf`,
    kicker: boutique ? `Relevé de compte client · ${boutique}` : "Relevé de compte client",
    titre: "RELEVÉ DES DETTES",
    pastille: new Date().toLocaleDateString("fr-FR"),
    chiffres: [
      ["Client", s.nom || "—"],
      ["Total dû", argent(s.total_du)],
      ["Dettes", String(lignes.length)],
      ["Plus ancienne", lignes.length ? `${plusAncienne} jour(s)` : "—"],
      ...(s.avance > 0.004 ? [["Avance sur son compte", argent(s.avance)] as [string, string]] : []),
    ],
    filtres: coordonnees ? `Client : ${s.nom} — ${coordonnees}` : undefined,
    sections: [{
      titre: "Détail de ce que le client doit",
      note: "Des plus anciennes aux plus récentes",
      vide: "Ce client ne doit rien.",
      colonnes: [
        { titre: "Date", largeur: 11, valeur: (l: LigneDette) => l.date, sous: (l: LigneDette) => (l.jours !== null ? `il y a ${l.jours} j` : "") },
        { titre: "Référence", largeur: 14, valeur: (l: LigneDette) => l.reference, gras: true, sous: (l: LigneDette) => l.vendeur },
        { titre: "Détail", largeur: 33, valeur: (l: LigneDette) => l.detail },
        { titre: "Montant", largeur: 14, align: "right", valeur: (l: LigneDette) => argent(l.montant) },
        { titre: "Payé", largeur: 13, align: "right", valeur: (l: LigneDette) => argent(l.paye), couleur: () => VERT },
        { titre: "Reste dû", largeur: 14, align: "right", valeur: (l: LigneDette) => argent(l.reste), gras: true,
          couleur: (l: LigneDette) => ((l.jours ?? 0) > 30 ? ROUGE : ORANGE) },
      ],
      lignes,
      total: ["TOTAL DÛ", "", `${lignes.length} dette(s)`, argent(lignes.reduce((t, l) => t + l.montant, 0)),
        argent(lignes.reduce((t, l) => t + l.paye, 0)), argent(s.total_du)],
    }],
    signatures: true,
  }, mode);
};
