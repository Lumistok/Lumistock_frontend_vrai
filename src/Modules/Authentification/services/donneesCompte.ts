// Données du magasin gardées par le navigateur (panier de vente, cache des
// requêtes, monnaie, TVA, fiche du compte...). Elles appartiennent au compte
// connecté : à la déconnexion, ou quand un autre compte se connecte sur ce
// navigateur, rien du magasin précédent ne doit rester (listes de catégories,
// de fournisseurs, de produits, panier...). Toute la logique est ici ; elle
// est appelée par effacerSession() et à l'ouverture d'une session.
import type { QueryClient } from "@tanstack/react-query";
import { oublierDeviseMagasin } from "../../../devise";
import { oublierTvaMagasin } from "../../../Components/admin/livaision/selectionproduct/Clients/tva";

// Clé commune aux deux stores zustand du panier de vente (useProductStore).
const CLE_PANIER = "product-store";
// Compte (utilisateur et magasin) à qui appartiennent les données gardées.
const CLE_PROPRIETAIRE = "donnees_compte";

const nettoyages = new Set<() => void>();
let clientRequetes: QueryClient | null = null;

/**
 * Un module qui garde des données du magasin en mémoire (store zustand, cache
 * de module) y inscrit sa remise à zéro. Elle doit ne rien changer (et donc ne
 * prévenir aucun composant) quand il n'y a rien à vider.
 */
export const enregistrerNettoyageCompte = (nettoyer: () => void) => {
  nettoyages.add(nettoyer);
};

/** Le cache React Query créé au démarrage (main.tsx), vidé avec le reste. */
export const declarerClientRequetes = (client: QueryClient) => {
  clientRequetes = client;
};

/** Oublie tout ce qui vient du magasin précédent, en mémoire et dans le navigateur. */
export const effacerDonneesCompte = () => {
  nettoyages.forEach((nettoyer) => {
    try {
      nettoyer();
    } catch {
      /* un cache en échec ne doit pas bloquer les autres */
    }
  });
  clientRequetes?.clear();
  oublierDeviseMagasin();
  oublierTvaMagasin();
  try {
    // Après la remise à zéro des stores, qui réécrivent leur état vide ici.
    localStorage.removeItem(CLE_PANIER);
    localStorage.removeItem(CLE_PROPRIETAIRE);
  } catch {
    /* stockage indisponible */
  }
};

/**
 * À l'ouverture d'une session : si ce n'est pas le compte (utilisateur et
 * magasin) dont les données sont gardées, elles sont effacées. Le même compte
 * garde son panier au rechargement de la page.
 */
export const ouvrirDonneesCompte = (compte: { id?: string; magasin_id?: string }) => {
  const proprietaire = `${compte.id || ""}|${compte.magasin_id || ""}`;
  try {
    if (localStorage.getItem(CLE_PROPRIETAIRE) !== proprietaire) effacerDonneesCompte();
    localStorage.setItem(CLE_PROPRIETAIRE, proprietaire);
  } catch {
    effacerDonneesCompte();
  }
};
