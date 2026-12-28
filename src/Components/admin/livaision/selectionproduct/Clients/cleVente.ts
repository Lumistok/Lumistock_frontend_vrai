// Clé du panier en cours, envoyée avec la vente. Si la connexion se coupe après
// l'enregistrement, valider de nouveau renvoie la même vente au lieu d'en créer
// une seconde. Elle est gardée avec le panier (rechargement compris) et change
// dès que la vente aboutit ou que le panier est vidé.
import { AxiosError } from "axios";
import { useProductStore } from "./api/useProductStore";

const CLE = "cle_vente_en_cours";
let enMemoire: string | null = null;

const nouvelle = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (o) => o.toString(16).padStart(2, "0")).join("");

export const cleVente = (): string => {
  try {
    enMemoire = localStorage.getItem(CLE) || enMemoire || nouvelle();
    localStorage.setItem(CLE, enMemoire);
  } catch {
    enMemoire ??= nouvelle(); // stockage indisponible : valable jusqu'au rechargement
  }
  return enMemoire;
};

export const oublierCleVente = () => {
  enMemoire = null;
  try {
    localStorage.removeItem(CLE);
  } catch {
    /* stockage indisponible */
  }
};

// Panier vidé (vente enregistrée, abandonnée, changement de compte) : la clé part avec lui.
useProductStore.subscribe((etat, avant) => {
  if (avant.selectedProducts.length > 0 && etat.selectedProducts.length === 0) oublierCleVente();
});

/**
 * Envoie une nouvelle vente avec la clé du panier.
 * - Panier déjà enregistré avec un autre contenu : le serveur le signale ; la clé
 *   change, pour que le vendeur puisse valider après avoir vérifié.
 * - API plus ancienne, qui ne connaît pas la clé : la vente part sans elle.
 */
export const envoyerVente = async <T>(corps: object, poster: (corps: object) => Promise<T>): Promise<T> => {
  try {
    return await poster({ ...corps, cle_vente: cleVente() });
  } catch (erreur) {
    const reponse = (erreur as AxiosError<{ error?: unknown; deja_enregistree?: boolean }>).response;
    const refus = reponse?.data?.error;
    if (reponse?.status === 400 && refus && typeof refus === "object" && "cle_vente" in refus) return poster(corps);
    if (reponse?.status === 409 && reponse.data?.deja_enregistree) oublierCleVente();
    throw erreur;
  }
};
