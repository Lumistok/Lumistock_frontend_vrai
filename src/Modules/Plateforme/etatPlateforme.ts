// État partagé de la plateforme côté application : maintenance, annonce, fin
// de la session de support. Alimenté par le sondage de /platform/status et par
// les réponses de l'API (503 maintenance). Fichier sans dépendance vers le reste.
import { create } from "zustand";

export type NiveauAnnonce = "info" | "warning";

export interface EtatMaintenance {
  actif: boolean;
  message: string;
}

export interface EtatAnnonce {
  actif: boolean;
  niveau: NiveauAnnonce;
  texte: string;
}

export interface StatutPublic {
  maintenance: EtatMaintenance;
  annonce: EtatAnnonce;
}

interface Etat {
  maintenance: EtatMaintenance;
  annonce: EtatAnnonce;
  /** Le premier état du serveur est arrivé. */
  statutConnu: boolean;
  /** La session de support est finie (token expiré ou refusé). */
  supportTermine: boolean;
  fixerStatut: (statut: StatutPublic) => void;
  signalerMaintenance: (message?: string) => void;
  signalerSupportTermine: () => void;
}

export const useEtatPlateforme = create<Etat>((set) => ({
  maintenance: { actif: false, message: "" },
  annonce: { actif: false, niveau: "info", texte: "" },
  statutConnu: false,
  supportTermine: false,
  fixerStatut: (statut) => set({ maintenance: statut.maintenance, annonce: statut.annonce, statutConnu: true }),
  signalerMaintenance: (message) =>
    set((etat) => ({ maintenance: { actif: true, message: message ?? etat.maintenance.message } })),
  signalerSupportTermine: () => set({ supportTermine: true }),
}));

/** Lit la réponse de GET /platform/status (ou le document de réglages) avec des valeurs sûres. */
export const normaliserStatut = (donnees: unknown): StatutPublic => {
  const brut = (donnees ?? {}) as Record<string, unknown>;
  const maintenanceBrute = brut.maintenance;
  const annonceBrute = (brut.annonce ?? null) as Record<string, unknown> | null;

  let maintenance: EtatMaintenance = { actif: false, message: "" };
  if (typeof maintenanceBrute === "boolean") {
    maintenance = { actif: maintenanceBrute, message: String(brut.maintenance_message ?? brut.message ?? "") };
  } else if (maintenanceBrute && typeof maintenanceBrute === "object") {
    const m = maintenanceBrute as Record<string, unknown>;
    maintenance = { actif: Boolean(m.active ?? m.actif), message: String(m.message ?? "") };
  }

  const niveau = annonceBrute?.niveau === "warning" ? "warning" : "info";
  const annonce: EtatAnnonce = {
    actif: Boolean(annonceBrute?.active ?? annonceBrute?.actif),
    niveau,
    texte: String(annonceBrute?.texte ?? ""),
  };
  return { maintenance, annonce };
};
