// Règles qui dépendent du pays du magasin, en dehors de la monnaie (devise.ts) :
// identifiants légaux à afficher sur les documents (miroir de
// backend/services/profil_magasin_service.py:libelles_legaux).
import { paysMagasin } from "./devise";

/** Les 17 États membres de l'OHADA. */
export const PAYS_OHADA = new Set([
  "CM", "CF", "CG", "GA", "GQ", "TD", // CEMAC
  "BJ", "BF", "CI", "GW", "ML", "NE", "SN", "TG", // UEMOA
  "KM", "GN", "CD",
]);

export const estOhada = (code?: string | null) => PAYS_OHADA.has((code || "").toUpperCase());

export interface LibellesLegaux {
  /** Libellés courts (tickets, en-têtes de PDF) : « RCCM », « NIU ». */
  immatriculation: string;
  fiscal: string;
  /** Libellés complets (formulaires, fiche entreprise). */
  immatriculationLong: string;
  fiscalLong: string;
}

/** RCCM / NIU dans l'espace OHADA, SIREN / TVA intracommunautaire en France, générique ailleurs. */
export const libellesLegaux = (code: string | null | undefined = paysMagasin()): LibellesLegaux => {
  const c = (code || "").toUpperCase();
  if (!c || estOhada(c)) {
    return { immatriculation: "RCCM", fiscal: "NIU", immatriculationLong: "N° RCCM", fiscalLong: "N° contribuable (NIU)" };
  }
  if (c === "FR") {
    return {
      immatriculation: "SIREN / RCS", fiscal: "TVA intracom.",
      immatriculationLong: "N° SIREN / RCS", fiscalLong: "N° TVA intracommunautaire",
    };
  }
  return {
    immatriculation: "Immatriculation", fiscal: "N° fiscal",
    immatriculationLong: "N° d'immatriculation", fiscalLong: "N° d'identification fiscale",
  };
};
