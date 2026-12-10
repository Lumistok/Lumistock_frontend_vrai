// Nom affiché d'un forfait, dans la langue de l'utilisateur.
// Les forfaits de départ portent un nom de marque fixe (« Lumistok Pro »…) et
// l'essai gratuit un nom traduit ; un nom choisi par le staff est affiché tel quel.
import type { Bt } from "./useBt";

/** Noms de marque des forfaits de départ : identiques dans toutes les langues. */
export const NOMS_FORFAITS: Record<string, string> = {
  starter: "Lumistok Starter",
  pro: "Lumistok Pro",
  gold: "Lumistok Gold",
};

/** Noms par défaut, anciens et actuels : ils sont remplacés par le nom traduit / de marque. */
const NOMS_PAR_DEFAUT = new Set([
  "essai gratuit", "free trial",
  "lumi starter", "lumi pro", "lumi gold",
  "lumistok starter", "lumistok pro", "lumistok gold",
]);

export const nomForfait = (code: string | null | undefined, nom: string | null | undefined, bt: Bt): string => {
  const parDefaut = !nom || NOMS_PAR_DEFAUT.has(nom.trim().toLowerCase());
  if (code === "trial" && parDefaut) return bt("billing.sub.trial_name");
  if (code && NOMS_FORFAITS[code] && parDefaut) return NOMS_FORFAITS[code];
  return nom || code || "";
};
