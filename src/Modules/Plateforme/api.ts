// Tous les appels réseau des écrans staff « Plateforme » (et de la session de
// support) sont ici. Le contrat suit le document de conception partagé
// (lumistok-billing-spec.md) : si un champ ou une route diffère côté serveur,
// la correction se fait dans ce seul fichier (normaliseurs et CONTRAT ci-dessous).
//
// Hypothèses là où le document ne décrit pas la forme de la réponse :
//   GET  /staff/audit            -> { items|logs, total, page (à partir de 1), per_page|limit }
//   GET  /staff/audit/export     -> fichier CSV (mêmes filtres, sans page)
//   GET  /staff/settings         -> le document de réglages (ou { settings: ... })
//   PUT  /staff/settings         -> corps = document complet ; réponse = document enregistré
//   GET  /staff/billing/plans    -> { plans: [{ code, name, price_monthly_micros,
//                                   price_yearly_micros, max_caissiers, active }] }
//   PUT  /staff/billing/plans/<code> -> { name, price_monthly_micros, price_yearly_micros,
//                                   max_caissiers, active }
//   GET  /staff/billing/subscriptions?status= -> { items|subscriptions: [{ magasin_id,
//                                   magasin_nom, plan_code, period, status, auto_renew,
//                                   cancel_at_period_end, current_period_end }] }
//   POST /staff/billing/credit-adjustment -> { balance_micros? }
//   GET  /staff/billing/topups?status=review -> { items|topups: [{ invoice_id, magasin_id,
//                                   magasin_nom, amount_usd, amount_xaf, status, note, created_at }] }
//   POST /staff/impersonate/<user_id> -> { access_token, expires_in?, user? ou champs de connexion }
import { api } from "../../api/client";
import { getUrlServer } from "../../configServer";
import { normaliserStatut } from "./etatPlateforme";
import type {
  AbonnementMagasin,
  AjustementCredit,
  ChampsForfait,
  FiltresAudit,
  Forfait,
  LigneAudit,
  OptionMagasin,
  OptionUtilisateur,
  PageAudit,
  RechargeARevoir,
  ReglagesPlateforme,
  ResultatAjustement,
  SessionSupport,
  StatutPublic,
} from "./types";

/** Première page du journal d'audit : 1 (mettre 0 si le serveur compte à partir de 0). */
export const PREMIERE_PAGE_AUDIT = 1;
/** Taille de page demandée pour les listes staff qui sont ensuite filtrées ici. */
const PAR_PAGE_LISTES = 200;
const PAGES_MAX = 20;

// ---------------------------------------------------------------- lecture sûre

type Objet = Record<string, unknown>;
const objet = (v: unknown): Objet => (v && typeof v === "object" && !Array.isArray(v) ? (v as Objet) : {});
const texte = (v: unknown, defaut = ""): string => (v === null || v === undefined ? defaut : String(v));
const texteOuNull = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));
const nombre = (v: unknown, defaut = 0): number => {
  const n = typeof v === "string" ? Number(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : defaut;
};
const nombreOuNull = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/** Les dates du serveur sont des chaînes ISO ou { $date }. */
export const dateIso = (v: unknown): string | null => {
  if (!v) return null;
  if (typeof v === "object" && "$date" in (v as Objet)) return texteOuNull((v as Objet).$date);
  return texteOuNull(v);
};

const identifiant = (o: Objet): string => texte(o.id ?? o._id ?? o.$oid);

const liste = (donnees: unknown, ...cles: string[]): unknown[] => {
  if (Array.isArray(donnees)) return donnees;
  const o = objet(donnees);
  for (const cle of [...cles, "items", "data", "results"]) if (Array.isArray(o[cle])) return o[cle] as unknown[];
  return [];
};

const premier = (o: Objet, ...cles: string[]): unknown => cles.map((c) => o[c]).find((v) => v !== undefined && v !== null);

// -------------------------------------------------------------------- statut public

/** GET /platform/status : public, sans jeton (appelé au démarrage et toutes les 2 minutes). */
export const lireStatutPlateforme = async (): Promise<StatutPublic> => {
  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), 8000);
  try {
    const reponse = await fetch(`${getUrlServer()}/platform/status`, { cache: "no-store", signal: controle.signal });
    if (!reponse.ok) throw new Error(String(reponse.status));
    return normaliserStatut(await reponse.json());
  } finally {
    clearTimeout(minuteur);
  }
};

// -------------------------------------------------------------------- réglages

const lireReglages = (donnees: unknown): ReglagesPlateforme => {
  const brut = objet(objet(donnees).settings ?? donnees);
  const statut = normaliserStatut(brut);
  const licence = objet(brut.licence_defaut);
  return {
    maintenance: statut.maintenance,
    annonce: statut.annonce,
    licence_defaut: {
      max_managers: nombre(licence.max_managers),
      max_livreurs: nombre(licence.max_livreurs),
      max_caissiers: nombre(licence.max_caissiers),
    },
    enforce_subscription: Boolean(brut.enforce_subscription),
  };
};

export const lireReglagesStaff = async (): Promise<ReglagesPlateforme> =>
  lireReglages((await api.get("/staff/settings")).data);

export const enregistrerReglagesStaff = async (reglages: ReglagesPlateforme): Promise<ReglagesPlateforme> => {
  const corps = {
    maintenance: { active: reglages.maintenance.actif, message: reglages.maintenance.message },
    licence_defaut: reglages.licence_defaut,
    annonce: { active: reglages.annonce.actif, niveau: reglages.annonce.niveau, texte: reglages.annonce.texte },
    enforce_subscription: reglages.enforce_subscription,
  };
  const { data } = await api.put("/staff/settings", corps);
  // Le serveur peut ne renvoyer qu'un message : on garde alors ce qui vient d'être envoyé.
  const rendu = objet(objet(data).settings ?? data);
  return rendu.maintenance === undefined ? reglages : lireReglages(rendu);
};

// -------------------------------------------------------------------- audit

const parametresAudit = (filtres: FiltresAudit): Record<string, string> => {
  const params: Record<string, string> = {};
  (Object.keys(filtres) as (keyof FiltresAudit)[]).forEach((cle) => {
    const valeur = filtres[cle];
    if (valeur) params[cle] = valeur;
  });
  return params;
};

const lireLigneAudit = (brut: unknown): LigneAudit => {
  const o = objet(brut);
  return {
    id: identifiant(o),
    acteur_id: texteOuNull(o.acteur_id),
    acteur_nom: texteOuNull(o.acteur_nom),
    acteur_role: texteOuNull(o.acteur_role),
    action: texte(o.action),
    cible_type: texteOuNull(o.cible_type),
    cible_id: texteOuNull(o.cible_id),
    magasin_id: texteOuNull(o.magasin_id),
    magasin_nom: texteOuNull(premier(o, "magasin_nom", "magasin_denomination")),
    details: o.details ?? null,
    ip: texteOuNull(o.ip),
    created_at: dateIso(o.created_at),
  };
};

export const lireJournalAudit = async (filtres: FiltresAudit, page: number): Promise<PageAudit> => {
  const { data } = await api.get("/staff/audit", { params: { ...parametresAudit(filtres), page } });
  const lignes = liste(data, "logs", "audit").map(lireLigneAudit);
  const o = objet(data);
  return {
    items: lignes,
    total: nombre(o.total ?? o.count, lignes.length),
    page: nombre(o.page, page),
    parPage: nombre(o.per_page ?? o.limit ?? o.page_size, lignes.length || 50),
  };
};

/** Résumé du journal pour le tableau de bord du staff (sécurité et activité). */
export interface ResumeAudit {
  heures: number;
  connexions: number;
  comptes_connectes: number;
  echecs: number;
  blocages: number;
  verrouillages: number;
  mots_de_passe: number;
  administration: number;
  adresses_suspectes: { ip: string; echecs: number; dernier: string | null }[];
  recents: LigneAudit[];
}

export const lireResumeAudit = async (heures = 24): Promise<ResumeAudit> => {
  const { data } = await api.get("/staff/audit/resume", { params: { heures } });
  const o = objet(data);
  return {
    heures: nombre(o.heures, heures),
    connexions: nombre(o.connexions, 0),
    comptes_connectes: nombre(o.comptes_connectes, 0),
    echecs: nombre(o.echecs, 0),
    blocages: nombre(o.blocages, 0),
    verrouillages: nombre(o.verrouillages, 0),
    mots_de_passe: nombre(o.mots_de_passe, 0),
    administration: nombre(o.administration, 0),
    adresses_suspectes: Array.isArray(o.adresses_suspectes) ? (o.adresses_suspectes as ResumeAudit["adresses_suspectes"]) : [],
    recents: liste(data, "recents").map(lireLigneAudit),
  };
};

/** Export CSV : le jeton part dans l'en-tête, le fichier est reçu en blob puis téléchargé. */
export const telechargerAuditCsv = async (filtres: FiltresAudit): Promise<void> => {
  const reponse = await api.get("/staff/audit/export", { params: parametresAudit(filtres), responseType: "blob" });
  const entete = String(reponse.headers["content-disposition"] ?? "");
  const nom = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(entete)?.[1];
  const jour = new Date().toISOString().slice(0, 10);
  const blob = reponse.data instanceof Blob ? reponse.data : new Blob([reponse.data], { type: "text/csv" });
  const adresse = URL.createObjectURL(blob);
  const lien = document.createElement("a");
  lien.href = adresse;
  lien.download = nom ? decodeURIComponent(nom) : `journal-audit-${jour}.csv`;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 1000);
};

// -------------------------------------------------------------------- listes pour les sélecteurs

export const lireMagasinsStaff = async (): Promise<OptionMagasin[]> => {
  const { data } = await api.get("/magasin/all", { params: { include_archived: true } });
  return liste(data, "magasins")
    .map((m) => objet(m))
    .map((m) => ({ id: identifiant(m), nom: texte(premier(m, "denomination", "nom")) }))
    .filter((m) => m.id)
    .sort((a, b) => a.nom.localeCompare(b.nom));
};

export const lireUtilisateursStaff = async (): Promise<OptionUtilisateur[]> => {
  const { data } = await api.get("/users/");
  return liste(data, "users")
    .map((u) => objet(u))
    .map((u) => ({
      id: identifiant(u),
      nom: `${texte(u.first_name)} ${texte(u.name)}`.trim() || texte(u.email),
      role: texte(u.role),
    }))
    .filter((u) => u.id);
};

// -------------------------------------------------------------------- forfaits et abonnements

/** Cherche un prix dans les champs à plat ou dans un objet imbriqué (prices: { monthly... }). */
const lirePrix = (o: Objet, periode: "monthly" | "yearly"): number => {
  const plat = premier(
    o,
    `price_${periode}_micros`,
    `${periode}_micros`,
    `price_usd_${periode}_micros`,
    periode === "monthly" ? "prix_mensuel_micros" : "prix_annuel_micros",
  );
  if (plat !== undefined) return nombre(plat);
  const imbrique = objet(premier(o, "prices", "price", "prix", "price_usd_micros"));
  return nombre(premier(imbrique, periode, `${periode}_micros`, periode === "monthly" ? "mensuel" : "annuel"));
};

const lireForfait = (brut: unknown): Forfait => {
  const o = objet(brut);
  const limites = objet(o.limits ?? o.limites ?? o.licence);
  return {
    code: texte(o.code),
    name: texte(premier(o, "name", "nom", "label"), texte(o.code)),
    price_monthly_micros: lirePrix(o, "monthly"),
    price_yearly_micros: lirePrix(o, "yearly"),
    max_caissiers: nombre(premier(o, "max_caissiers") ?? limites.max_caissiers),
    active: o.active === undefined && o.actif === undefined ? true : Boolean(o.active ?? o.actif),
  };
};

export const lireForfaits = async (): Promise<Forfait[]> =>
  liste((await api.get("/staff/billing/plans")).data, "plans").map(lireForfait);

export const enregistrerForfait = async (code: string, champs: ChampsForfait): Promise<void> => {
  await api.put(`/staff/billing/plans/${encodeURIComponent(code)}`, champs);
};

const lireAbonnement = (brut: unknown): AbonnementMagasin => {
  const o = objet(brut);
  const periode = texte(premier(o, "period", "periode"));
  return {
    magasin_id: texte(premier(o, "magasin_id", "store_id")),
    magasin_nom: texte(premier(o, "magasin_nom", "magasin_denomination", "denomination", "store_name")),
    plan_code: texte(premier(o, "plan_code", "plan")),
    period: periode === "monthly" || periode === "yearly" ? periode : null,
    status: texte(o.status ?? o.statut),
    auto_renew: Boolean(o.auto_renew),
    cancel_at_period_end: Boolean(o.cancel_at_period_end),
    current_period_end: dateIso(o.current_period_end),
    balance_micros: nombreOuNull(premier(o, "balance_micros", "credit_balance_micros")),
  };
};

/** Lit toutes les pages (le tri et les filtres de la liste se font ensuite ici). */
const lireToutesPages = async (chemin: string, params: Record<string, string>, ...cles: string[]) => {
  const tout: unknown[] = [];
  for (let page = 1; page <= PAGES_MAX; page++) {
    const { data } = await api.get(chemin, { params: { ...params, page, limit: PAR_PAGE_LISTES } });
    const lot = liste(data, ...cles);
    tout.push(...lot);
    const o = objet(data);
    const total = nombre(o.total ?? o.count, 0);
    const pages = nombre(o.pages ?? o.total_pages, 0);
    if (!lot.length || (pages ? page >= pages : !total || tout.length >= total)) break;
  }
  return tout;
};

export const lireAbonnements = async (statut?: string): Promise<AbonnementMagasin[]> =>
  (await lireToutesPages("/staff/billing/subscriptions", statut ? { status: statut } : {}, "subscriptions", "abonnements")).map(
    lireAbonnement,
  );

export const ajusterCredit = async (ajustement: AjustementCredit): Promise<ResultatAjustement> => {
  const { data } = await api.post("/staff/billing/credit-adjustment", ajustement);
  const o = objet(data);
  return { balance_micros: nombreOuNull(premier(o, "balance_micros", "solde_apres_micros") ?? objet(o.credit).balance_micros) };
};

const lireRecharge = (brut: unknown): RechargeARevoir => {
  const o = objet(brut);
  return {
    invoice_id: texte(premier(o, "invoice_id", "id", "_id")),
    magasin_id: texte(o.magasin_id),
    magasin_nom: texte(premier(o, "magasin_nom", "magasin_denomination", "denomination")),
    amount_usd: nombreOuNull(o.amount_usd),
    amount_xaf: nombreOuNull(o.amount_xaf),
    status: texte(o.status, "review"),
    note: texte(premier(o, "note", "reason", "failure_reason", "motif")),
    created_at: dateIso(o.created_at),
  };
};

export const lireRechargesARevoir = async (): Promise<RechargeARevoir[]> =>
  (await lireToutesPages("/staff/billing/topups", { status: "review" }, "topups", "recharges")).map(lireRecharge);

// -------------------------------------------------------------------- session de support

/** POST /staff/impersonate/<user_id> avec le jeton du staff ; la réponse porte le jeton de 30 minutes. */
export const ouvrirSessionSupport = async (idUtilisateur: string): Promise<SessionSupport> => {
  const { data } = await api.post(`/staff/impersonate/${encodeURIComponent(idUtilisateur)}`, {});
  const racine = objet(data);
  const compte = objet(racine.user ?? racine.utilisateur ?? racine);
  const jeton = texteOuNull(premier(racine, "access_token", "token"));
  if (!jeton) throw new Error("impersonation_sans_jeton");
  return {
    access_token: jeton,
    expires_in: nombreOuNull(racine.expires_in),
    id: texteOuNull(premier(compte, "id", "_id")),
    email: texteOuNull(compte.email),
    role: texteOuNull(compte.role),
    nom: texteOuNull(premier(compte, "nom_complet", "full_name")) ??
      (`${texte(compte.first_name)} ${texte(compte.name)}`.trim() || null),
    magasin_id: texteOuNull(compte.magasin_id),
    denomination_magasin: texteOuNull(premier(compte, "denomination_magasin", "magasin_nom")),
    logo_magasin: texteOuNull(compte.logo_magasin),
  };
};

/** Fiche du compte ouvert (quand la réponse d'impersonation ne la contient pas). */
export const lireCompteAvecJeton = async (jeton: string): Promise<Objet> => {
  const reponse = await fetch(`${getUrlServer()}/users/me`, { headers: { Authorization: `Bearer ${jeton}` } });
  if (!reponse.ok) throw new Error(String(reponse.status));
  return objet(await reponse.json());
};
