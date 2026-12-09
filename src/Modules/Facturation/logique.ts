// Règles de l'abonnement côté écran (sans appel réseau) : ordre des forfaits,
// action proposée sur chaque carte, jours restants, montant de recharge.
import {
  MICROS,
  RECHARGE_MAX_USD,
  RECHARGE_MIN_USD,
  type Abonnement,
  type Periode,
  type Plan,
} from "./api";

/** Forfaits payants du plus petit au plus grand ; « jamais vers le bas ». */
export const ORDRE_FORFAITS = ["starter", "pro", "gold"];
const rang = (code: string | null | undefined) => ORDRE_FORFAITS.indexOf(code ?? "");

/** Délai de grâce après un renouvellement impayé (jours), comme le serveur. */
export const JOURS_DE_GRACE = 3;
/** Le bandeau d'essai apparaît quand il reste ce nombre de jours ou moins. */
export const JOURS_AVANT_BANDEAU = 5;

export type ActionCarte = "subscribe" | "upgrade" | "current" | "lower";

/** Abonnement payant en cours (forfait payant, essai ou expiration exclus). */
export const aForfaitPayant = (s: Abonnement | null | undefined): boolean =>
  !!s && (s.status === "active" || s.status === "past_due") && rang(s.plan_code) >= 0;

/** Action proposée sur la carte d'un forfait pour la période affichée. */
export const actionCarte = (s: Abonnement | null | undefined, plan: Plan, periode: Periode): ActionCarte => {
  if (!aForfaitPayant(s) || !s) return "subscribe";
  const actuel = rang(s.plan_code);
  const choisi = rang(plan.code);
  if (choisi > actuel) return "upgrade";
  if (choisi < actuel) return "lower";
  // Même forfait : mensuel vers annuel est une montée, annuel vers mensuel est refusé.
  if (s.period === periode) return "current";
  return s.period === "monthly" && periode === "yearly" ? "upgrade" : "lower";
};

export const prixPlan = (plan: Plan, periode: Periode): number =>
  periode === "yearly" ? plan.price_yearly_micros : plan.price_monthly_micros;

/** Jours entiers restants (arrondis au-dessus) ; 0 si la date est passée ou inconnue. */
export const joursRestants = (fin: string | null | undefined, maintenant = Date.now()): number => {
  if (!fin) return 0;
  const t = Date.parse(fin);
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.ceil((t - maintenant) / 86_400_000));
};

/** Fin du délai de grâce : date du serveur, sinon fin de période plus 3 jours. */
export const finDeGrace = (s: Abonnement): string | null => {
  if (s.grace_ends_at) return s.grace_ends_at;
  if (!s.current_period_end) return null;
  const t = Date.parse(s.current_period_end);
  return Number.isNaN(t) ? null : new Date(t + JOURS_DE_GRACE * 86_400_000).toISOString();
};

/** Montant de recharge proposé pour couvrir un manque : dollar entier au-dessus, au moins 5, au plus 5 000. */
export const rechargePourManque = (manqueMicros: number): number =>
  Math.min(RECHARGE_MAX_USD, Math.max(RECHARGE_MIN_USD, Math.ceil(manqueMicros / MICROS - 1e-9)));

/** Bandeau d'abonnement : essai presque fini, paiement en retard ou abonnement expiré. */
export const sujetBandeau = (s: Abonnement | null | undefined): "trial" | "past_due" | "expired" | null => {
  if (!s) return null;
  if (s.status === "past_due") return "past_due";
  if (s.status === "expired") return "expired";
  if (s.status === "trial" && joursRestants(s.current_period_end) <= JOURS_AVANT_BANDEAU) return "trial";
  return null;
};
