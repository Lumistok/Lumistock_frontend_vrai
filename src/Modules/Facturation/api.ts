// Module unique des appels /billing/* (abonnement, crédit, factures) : types,
// appels et lecture tolérante des réponses du serveur. Toute correction du
// contrat de l'API se fait ici, dans ce seul fichier.
//
// Contrat : voir « API » dans lumistok-billing-spec.md (routes admin du magasin).
//  - montants en micros de dollar (1 USD = 1 000 000), entiers ;
//  - 402 { code: "insufficient_credit", missing_micros, balance_micros, required_micros } ;
//  - 409 { code: "downgrade_not_allowed" } ;
//  - 403 { code: "impersonation_read_only" } pour les écritures en « connexion en tant que ».
import axios from "axios";
import { api } from "../../api/client";

export const MICROS = 1_000_000;

/** Bornes d'une recharge, en dollars. */
export const RECHARGE_MIN_USD = 5;
export const RECHARGE_MAX_USD = 5000;

export type Periode = "monthly" | "yearly";
export type StatutAbonnement = "trial" | "active" | "past_due" | "expired";
export type CodePlan = string;

// --------------------------------------------------------------------------- types
export interface Plan {
  code: CodePlan;
  name: string;
  price_monthly_micros: number;
  price_yearly_micros: number;
  max_caissiers: number | null;
  priority_support: boolean;
  active: boolean;
}

export interface Abonnement {
  plan_code: CodePlan | null;
  period: Periode | null;
  status: StatutAbonnement | null;
  auto_renew: boolean;
  cancel_at_period_end: boolean;
  current_period_start: string | null;
  current_period_end: string | null;
  canceled_at: string | null;
  /** Fin du délai de grâce (statut past_due), si le serveur la donne. */
  grace_ends_at: string | null;
}

export interface TauxChange {
  usd_to_xaf: number | null;
  fetched_at: string | null;
}

export interface ProchainRenouvellement {
  date: string | null;
  amount_micros: number | null;
  enough_credit: boolean | null;
}

export interface ProfilFacturation {
  legal_name: string;
  address: string;
  city: string;
  country: string;
  tax_id: string;
  billing_email: string;
}

export interface VueAbonnement {
  subscription: Abonnement | null;
  plan: Plan | null;
  plans: Plan[];
  balance_micros: number;
  fx: TauxChange | null;
  next_renewal: ProchainRenouvellement | null;
  billing_profile: ProfilFacturation | null;
}

export interface DevisChangement {
  charge_micros: number;
  balance_micros: number | null;
  enough_credit: boolean | null;
}

export type TypeMouvement = "topup" | "subscription" | "upgrade" | "refund" | "adjustment";

export interface MouvementCredit {
  id: string;
  type: TypeMouvement | string;
  montant_micros: number;
  solde_apres_micros: number;
  reference: string | null;
  description: string | null;
  created_at: string | null;
}

export interface PageCredit {
  balance_micros: number;
  items: MouvementCredit[];
  page: number;
  limit: number;
  total: number;
}

export type EtatRecharge = "pending" | "success" | "failed" | "review";

export interface Recharge {
  invoice_id: string;
  pay_url: string | null;
  amount_usd: number | null;
  amount_xaf: number | null;
  rate: number | null;
  /** Statut brut du serveur (pending, completed, failed, review…). */
  status: string;
  etat: EtatRecharge;
}

export interface LigneFacture {
  description: string;
  amount_micros: number;
}

export interface Facture {
  id: string;
  number: string;
  issued_at: string | null;
  plan_code: string | null;
  plan_name: string | null;
  period: Periode | null;
  period_start: string | null;
  period_end: string | null;
  amount_micros: number;
  amount_xaf: number | null;
  rate: number | null;
  status: string;
  lines: LigneFacture[];
  billing_details: Partial<ProfilFacturation> | null;
}

// --------------------------------------------------------------------------- lecture tolérante
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const texte = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const nombre = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const premier = <T>(...valeurs: (T | null | undefined)[]): T | null => valeurs.find((v) => v !== null && v !== undefined) ?? null;
const date = (v: unknown): string | null => {
  if (typeof v === "string" && v) return v;
  const d = obj(v).$date;
  return typeof d === "string" ? d : null;
};

const lirePlan = (brut: unknown): Plan => {
  const p = obj(brut);
  const prix = obj(p.prices ?? p.prix);
  const mensuel = premier(nombre(p.price_monthly_micros), nombre(p.monthly_micros), nombre(prix.monthly_micros), nombre(prix.monthly)) ?? 0;
  const annuel =
    premier(nombre(p.price_yearly_micros), nombre(p.yearly_micros), nombre(prix.yearly_micros), nombre(prix.yearly)) ??
    // Annuel = 12 mois avec 10 % de réduction (règle du serveur).
    Math.round(mensuel * 12 * 0.9);
  const limites = obj(p.limits ?? p.limites);
  const code = texte(p.code) ?? "";
  return {
    code,
    name: texte(p.name) ?? texte(p.nom) ?? code,
    price_monthly_micros: mensuel,
    price_yearly_micros: annuel,
    max_caissiers: premier(nombre(p.max_caissiers), nombre(limites.max_caissiers)),
    priority_support: p.priority_support === true || obj(p.features).priority_support === true || code === "gold",
    active: p.active !== false,
  };
};

const lirePeriode = (v: unknown): Periode | null => (v === "monthly" || v === "yearly" ? v : null);
const lireStatut = (v: unknown): StatutAbonnement | null =>
  v === "trial" || v === "active" || v === "past_due" || v === "expired" ? v : null;

const lireAbonnement = (brut: unknown): Abonnement | null => {
  if (!brut || typeof brut !== "object") return null;
  const s = obj(brut);
  return {
    plan_code: texte(s.plan_code),
    period: lirePeriode(s.period),
    status: lireStatut(s.status),
    auto_renew: s.auto_renew === true,
    cancel_at_period_end: s.cancel_at_period_end === true,
    current_period_start: date(s.current_period_start),
    current_period_end: date(s.current_period_end),
    canceled_at: date(s.canceled_at),
    grace_ends_at: premier(date(s.grace_ends_at), date(s.grace_until), date(s.grace_deadline)),
  };
};

const lireTaux = (brut: unknown): TauxChange | null => {
  if (!brut || typeof brut !== "object") return null;
  const f = obj(brut);
  return { usd_to_xaf: nombre(f.usd_to_xaf), fetched_at: date(f.fetched_at) };
};

const lireProfil = (brut: unknown): ProfilFacturation => {
  const p = obj(brut);
  const t = (cle: string) => texte(p[cle]) ?? "";
  return {
    legal_name: t("legal_name"),
    address: t("address"),
    city: t("city"),
    country: t("country"),
    tax_id: t("tax_id"),
    billing_email: t("billing_email"),
  };
};

const lireTableau = (brut: unknown, ...cles: string[]): unknown[] => {
  if (Array.isArray(brut)) return brut;
  const o = obj(brut);
  for (const cle of cles) if (Array.isArray(o[cle])) return o[cle] as unknown[];
  return [];
};

const lireEtatRecharge = (statut: string): EtatRecharge => {
  const s = statut.toLowerCase();
  if (s === "completed" || s === "success" || s === "paid") return "success";
  if (s === "review") return "review";
  if (s === "failed" || s === "cancelled" || s === "canceled" || s === "refunded" || s === "expired") return "failed";
  return "pending";
};

const lireRecharge = (brut: unknown): Recharge => {
  const r = obj(brut);
  const statut = texte(r.status) ?? "pending";
  return {
    invoice_id: texte(r.invoice_id) ?? "",
    pay_url: texte(r.pay_url),
    amount_usd: nombre(r.amount_usd),
    amount_xaf: nombre(r.amount_xaf),
    rate: nombre(r.rate),
    status: statut,
    etat: lireEtatRecharge(statut),
  };
};

const lireFacture = (brut: unknown): Facture => {
  const f = obj(brut);
  const plan = obj(f.plan);
  return {
    id: String(f.id ?? f._id ?? f.number ?? ""),
    number: texte(f.number) ?? "",
    issued_at: premier(date(f.issued_at), date(f.issue_date), date(f.created_at)),
    plan_code: premier(texte(f.plan_code), texte(plan.code)),
    plan_name: premier(texte(f.plan_name), texte(plan.name)),
    period: lirePeriode(f.period),
    period_start: premier(date(f.period_start), date(f.current_period_start)),
    period_end: premier(date(f.period_end), date(f.current_period_end)),
    amount_micros: nombre(f.amount_micros) ?? 0,
    amount_xaf: nombre(f.amount_xaf),
    rate: premier(nombre(f.rate), nombre(f.usd_to_xaf)),
    status: texte(f.status) ?? "paid",
    lines: lireTableau(f.lines).map((l) => ({
      description: texte(obj(l).description) ?? "",
      amount_micros: nombre(obj(l).amount_micros) ?? 0,
    })),
    billing_details: f.billing_details && typeof f.billing_details === "object" ? lireProfil(f.billing_details) : null,
  };
};

// --------------------------------------------------------------------------- erreurs
export interface ErreurApi {
  status: number;
  code: string | null;
  missing_micros: number | null;
  balance_micros: number | null;
  required_micros: number | null;
}

/** Statut HTTP, code d'erreur et détails d'une erreur de l'API (402, 409, 403, 503…). */
export const lireErreur = (err: unknown): ErreurApi => {
  const reponse = axios.isAxiosError(err) ? err.response : undefined;
  const corps = obj(reponse?.data);
  return {
    status: reponse?.status ?? 0,
    code: texte(corps.code),
    missing_micros: nombre(corps.missing_micros),
    balance_micros: nombre(corps.balance_micros),
    required_micros: nombre(corps.required_micros),
  };
};

/** Détails d'un refus 402 « crédit insuffisant », sinon null. */
export const creditInsuffisant = (err: unknown): ErreurApi | null => {
  const e = lireErreur(err);
  return e.status === 402 && (e.code === "insufficient_credit" || e.code === null) ? e : null;
};

// --------------------------------------------------------------------------- appels
export const getVueAbonnement = async (): Promise<VueAbonnement> => {
  const d = obj((await api.get("/billing/overview")).data);
  const credit = obj(d.credit);
  const renouv = d.next_renewal && typeof d.next_renewal === "object" ? obj(d.next_renewal) : null;
  return {
    subscription: lireAbonnement(d.subscription),
    plan: d.plan && typeof d.plan === "object" ? lirePlan(d.plan) : null,
    plans: lireTableau(d.plans, "plans").map(lirePlan),
    balance_micros: premier(nombre(credit.balance_micros), nombre(d.balance_micros)) ?? 0,
    fx: lireTaux(d.fx),
    next_renewal: renouv && {
      date: date(renouv.date),
      amount_micros: nombre(renouv.amount_micros),
      enough_credit: typeof renouv.enough_credit === "boolean" ? renouv.enough_credit : null,
    },
    billing_profile: d.billing_profile && typeof d.billing_profile === "object" ? lireProfil(d.billing_profile) : null,
  };
};

export const getForfaits = async (): Promise<Plan[]> =>
  lireTableau((await api.get("/billing/plans")).data, "plans").map(lirePlan);

export const getTauxChange = async (): Promise<TauxChange> => lireTaux((await api.get("/billing/fx-rate")).data) ?? { usd_to_xaf: null, fetched_at: null };

export const getDevisChangement = async (plan_code: CodePlan, period: Periode): Promise<DevisChangement> => {
  const d = obj((await api.get("/billing/upgrade-quote", { params: { plan_code, period } })).data);
  return {
    charge_micros: nombre(d.charge_micros) ?? 0,
    balance_micros: nombre(d.balance_micros),
    enough_credit: typeof d.enough_credit === "boolean" ? d.enough_credit : null,
  };
};

export const souscrire = async (plan_code: CodePlan, period: Periode): Promise<Facture | null> => {
  const d = obj((await api.post("/billing/subscribe", { plan_code, period })).data);
  return d.invoice ? lireFacture(d.invoice) : null;
};

export const changerDeForfait = async (plan_code: CodePlan, period: Periode): Promise<Facture | null> => {
  const d = obj((await api.post("/billing/upgrade", { plan_code, period })).data);
  return d.invoice ? lireFacture(d.invoice) : null;
};

export const annulerAbonnement = async (): Promise<void> => {
  await api.post("/billing/cancel");
};

export const reprendreAbonnement = async (): Promise<void> => {
  await api.post("/billing/resume");
};

export const definirRenouvellementAuto = async (enabled: boolean): Promise<void> => {
  await api.put("/billing/auto-renew", { enabled });
};

export const getCredit = async (page: number, limit: number): Promise<PageCredit> => {
  const d = obj((await api.get("/billing/credit", { params: { page, limit } })).data);
  const lignes = lireTableau(d.ledger ?? d.items, "ledger", "items", "entries", "history");
  const items = lignes.map((brut, i): MouvementCredit => {
    const l = obj(brut);
    return {
      id: String(l.id ?? l._id ?? `${page}-${i}`),
      type: texte(l.type) ?? "adjustment",
      montant_micros: nombre(l.montant_micros) ?? nombre(l.amount_micros) ?? 0,
      solde_apres_micros: nombre(l.solde_apres_micros) ?? nombre(l.balance_after_micros) ?? 0,
      reference: texte(l.reference),
      description: texte(l.description),
      created_at: date(l.created_at),
    };
  });
  const meta = obj(d.pagination);
  return {
    balance_micros: premier(nombre(d.balance_micros), nombre(obj(d.credit).balance_micros)) ?? 0,
    items,
    page: premier(nombre(d.page), nombre(meta.page)) ?? page,
    limit: premier(nombre(d.limit), nombre(meta.limit)) ?? limit,
    total: premier(nombre(d.total), nombre(d.count), nombre(meta.total)) ?? items.length,
  };
};

export const creerRecharge = async (amount_usd: number): Promise<Recharge> =>
  lireRecharge((await api.post("/billing/topups", { amount_usd })).data);

export const getRecharge = async (invoice_id: string): Promise<Recharge> => {
  const r = lireRecharge((await api.get(`/billing/topups/${encodeURIComponent(invoice_id)}`)).data);
  return { ...r, invoice_id: r.invoice_id || invoice_id };
};

export const getFactures = async (): Promise<Facture[]> =>
  lireTableau((await api.get("/billing/invoices")).data, "invoices", "items").map(lireFacture);

export const getFacture = async (id: string): Promise<Facture> => {
  const d = obj((await api.get(`/billing/invoices/${encodeURIComponent(id)}`)).data);
  return lireFacture(d.invoice ?? d);
};

/** Page HTML imprimable de la facture (la route exige l'en-tête d'authentification). */
export const getFacturePageImprimable = async (id: string): Promise<string> => {
  const r = await api.get(`/billing/invoices/${encodeURIComponent(id)}/print`, {
    responseType: "text",
    transformResponse: (v) => v,
    headers: { Accept: "text/html" },
  });
  return String(r.data);
};

export const getProfilFacturation = async (): Promise<ProfilFacturation> =>
  lireProfil((await api.get("/billing/profile")).data);

export const enregistrerProfilFacturation = async (profil: ProfilFacturation): Promise<ProfilFacturation> => {
  const d = (await api.put("/billing/profile", profil)).data;
  return d && typeof d === "object" ? lireProfil(d) : profil;
};
