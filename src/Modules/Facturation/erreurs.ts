// Message clair (dans la langue de l'interface) pour une erreur de l'API.
import { lireErreur } from "./api";
import type { Bt } from "./useBt";

export const messageApi = (bt: Bt, err: unknown): string => {
  const e = lireErreur(err);
  if (e.code === "insufficient_credit" || e.status === 402) return bt("billing.errors.insufficient_credit");
  if (e.code === "downgrade_not_allowed") return bt("billing.errors.downgrade_not_allowed");
  if (e.code === "impersonation_read_only") return bt("billing.errors.read_only");
  if (e.code === "payment_not_configured") return bt("billing.errors.payment_not_configured");
  if (e.status === 409) return bt("billing.errors.conflict");
  if (e.status === 403) return bt("billing.errors.forbidden");
  if (e.status === 429) return bt("billing.errors.too_many");
  if (e.status === 503) return bt("billing.errors.unavailable");
  if (e.status === 0) return bt("billing.errors.network");
  return bt("billing.errors.generic");
};
