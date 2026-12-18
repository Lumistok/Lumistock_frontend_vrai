// Types des écrans staff « Plateforme » (voir api.ts pour le contrat avec le serveur).
import type { EtatAnnonce, EtatMaintenance } from "./etatPlateforme";

export type { EtatAnnonce, EtatMaintenance, NiveauAnnonce, StatutPublic } from "./etatPlateforme";

export interface LicenceDefaut {
  max_managers: number;
  max_livreurs: number;
  max_caissiers: number;
}

/** Document de GET et PUT /staff/settings. */
export interface ReglagesPlateforme {
  maintenance: EtatMaintenance;
  licence_defaut: LicenceDefaut;
  annonce: EtatAnnonce;
  enforce_subscription: boolean;
}

export interface FiltresAudit {
  q?: string;
  action?: string;
  magasin_id?: string;
  acteur_id?: string;
  /** Jour de début inclus, AAAA-MM-JJ. */
  from?: string;
  /** Jour de fin inclus, AAAA-MM-JJ. */
  to?: string;
}

export interface LigneAudit {
  id: string;
  acteur_id: string | null;
  acteur_nom: string | null;
  acteur_role: string | null;
  action: string;
  cible_type: string | null;
  cible_id: string | null;
  magasin_id: string | null;
  magasin_nom: string | null;
  details: unknown;
  ip: string | null;
  created_at: string | null;
}

export interface PageAudit {
  items: LigneAudit[];
  total: number;
  page: number;
  parPage: number;
}

export interface Forfait {
  code: string;
  name: string;
  /** Prix mensuel en micros de dollar (1 USD = 1 000 000). */
  price_monthly_micros: number;
  /** Prix annuel en micros de dollar. */
  price_yearly_micros: number;
  max_caissiers: number;
  active: boolean;
}

export type ChampsForfait = Pick<Forfait, "name" | "price_monthly_micros" | "price_yearly_micros" | "max_caissiers" | "active">;

export type StatutAbonnement = "trial" | "active" | "past_due" | "expired";
export type PeriodeAbonnement = "monthly" | "yearly";

export interface AbonnementMagasin {
  magasin_id: string;
  magasin_nom: string;
  plan_code: string;
  period: PeriodeAbonnement | null;
  status: StatutAbonnement | string;
  auto_renew: boolean;
  cancel_at_period_end: boolean;
  current_period_end: string | null;
  balance_micros: number | null;
}

export interface RechargeARevoir {
  invoice_id: string;
  magasin_id: string;
  magasin_nom: string;
  amount_usd: number | null;
  amount_xaf: number | null;
  status: string;
  note: string;
  created_at: string | null;
}

export interface AjustementCredit {
  magasin_id: string;
  /** Montant en dollars, signé : positif ajoute du crédit, négatif en retire. */
  amount_usd: number;
  reason: string;
}

export interface ResultatAjustement {
  balance_micros: number | null;
}

export interface OptionMagasin {
  id: string;
  nom: string;
}

export interface OptionUtilisateur {
  id: string;
  nom: string;
  role: string;
}

/** Compte ouvert par POST /staff/impersonate/<user_id>. */
export interface SessionSupport {
  access_token: string;
  expires_in: number | null;
  id: string | null;
  email: string | null;
  role: string | null;
  nom: string | null;
  magasin_id: string | null;
  denomination_magasin: string | null;
  logo_magasin: string | null;
}
