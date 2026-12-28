// Application de bureau : état de la synchronisation et compte local, partagés
// par la pastille, la page de connexion et les écrans qui demandent internet.
import { create } from "zustand";
import axios from "axios";
import { getUrlServer } from "../../configServer";

export const BUREAU = Boolean(import.meta.env.VITE_DESKTOP);

/**
 * « local » : l'ordinateur n'est pas encore relié à un compte en ligne.
 * « session » : la connexion en ligne a expiré, rien ne part avant qu'un responsable se reconnecte.
 */
export type EtatSync = "online" | "offline" | "syncing" | "error" | "local" | "session";

interface Synchronisation {
  state: EtatSync;
  last_sync?: string | null;
  pending?: number;
  /** Opérations que le serveur refuse, gardées sur l'ordinateur, et le motif de la dernière. */
  refused?: number;
  refused_reason?: string | null;
}

export interface CompteLocal {
  non_relie: boolean;
  email?: string;
  /** Mot de passe de départ, tant qu'il n'a pas été changé. */
  mot_de_passe?: string;
  donnees?: Record<"produits" | "livraisons" | "clients" | "charges", number>;
  /** Rien n'a encore été saisi sur cet ordinateur. */
  vide?: boolean;
}

export const useSynchro = create<{ sync: Synchronisation | null; fenetre: boolean; ouvrir: (o: boolean) => void }>((set) => ({
  sync: null,
  fenetre: false,
  ouvrir: (fenetre) => set({ fenetre }),
}));

export const lireCompteLocal = async (): Promise<CompteLocal> =>
  (await axios.get<CompteLocal>(`${getUrlServer()}/local/compte`)).data;

/** À appeler une fois au démarrage : écoute l'événement « sync-status » du moteur Rust. */
export const demarrerBureau = () => {
  if (!BUREAU) return;
  // Import dynamique : le paquet Tauri n'est chargé que dans l'application de bureau.
  import("@tauri-apps/api/event")
    .then(({ listen }) => listen<Synchronisation>("sync-status", ({ payload }) => payload && useSynchro.setState({ sync: payload })))
    .catch(() => {
      // Hors de Tauri (aperçu dans un navigateur) : pas de pastille.
    });
  // Le premier événement peut partir avant l'écoute.
  lireCompteLocal()
    .then((c) => {
      if (c.non_relie && !useSynchro.getState().sync) useSynchro.setState({ sync: { state: "local" } });
    })
    .catch(() => undefined);
  // Un lien externe s'ouvre dans le navigateur : la passerelle Rust intercepte
  // la navigation, mais pas l'ouverture d'un nouvel onglet.
  document.addEventListener("click", (e) => {
    const lien = (e.target as Element | null)?.closest?.("a[target='_blank']") as HTMLAnchorElement | null;
    if (!lien || !/^https?:$/.test(lien.protocol) || lien.host === window.location.host || lien.hostname === "127.0.0.1") return;
    e.preventDefault();
    window.location.href = lien.href;
  });
};
