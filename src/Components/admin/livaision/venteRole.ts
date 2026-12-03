// Écrans de vente partagés entre l'admin / le manager, le caissier et le gérant.
// Pour l'admin et le manager, les valeurs sont celles d'origine (rien ne change).
// Pour le caissier : mêmes écrans, mais ses propres routes serveur (/caisse/...),
// limitées à ses ventes, sans prix d'achat ni options réservées aux responsables.
// Pour le gérant : mêmes écrans, il vend depuis SON stock (sous-magasin) et ne
// voit que ses ventes et ses clients (routes /livraisons, /livreurs/...).
import { getUrlServer } from "../../../configServer";

export const estCaissier = () => localStorage.getItem("role") === "caissier";

/** Gérant d'un sous-magasin (« livreur » est l'ancien nom du rôle). */
export const estGerant = () => {
  const role = localStorage.getItem("role");
  return role === "gerant" || role === "livreur";
};

/** Pages du parcours de vente (liste → choix des produits → vente finale → modification). */
export const cheminsVente = () =>
  estCaissier()
    ? {
        liste: "/caisse/ventes",
        selection: "/caisse/ventes/nouvelle",
        finale: "/caisse/ventes/nouvelle/clientselection",
        modifier: (id: string) => `/caisse/ventes?vente=${id}`,
        libelleListe: "Mes ventes" as string | null,
        parametres: null as string | null,
      }
    : estGerant()
      ? {
          liste: "/dashboard/delivery",
          selection: "/dashboard/delivery/new-delivery",
          finale: "/dashboard/delivery/new-delivery/client-selection",
          modifier: (id: string) => `/dashboard/delivery/update/${id}`,
          libelleListe: "Mes ventes" as string | null,
          parametres: null as string | null,
        }
      : {
          liste: "/admin/dashboard/deliverys",
          selection: "/admin/dashboard/deliverys/develive",
          finale: "/admin/dashboard/deliverys/develive/clientselection",
          modifier: (id: string) => `/admin/dashboard/deliverys/update/${id}`,
          libelleListe: null as string | null,
          parametres: "/admin/dashboard/parameter" as string | null,
        };

/** Adresses du serveur utilisées par ces écrans. */
export const apiVente = () => {
  const base = getUrlServer();
  if (estCaissier())
    return {
      stock: `${base}/caisse/stock_par_categorie`,
      codeBarre: (code: string) => `${base}/caisse/code-barre/${code}`,
      creer: `${base}/caisse/ventes`,
      modifier: (id: string) => `${base}/caisse/ventes/${id}`,
      liste: `${base}/caisse/livraisons`,
      detail: (id: string) => `${base}/caisse/livraisons/${id}`,
      paiement: (id: string) => `${base}/caisse/livraisons/ajouter-paiement/${id}`,
      annuler: (id: string) => `${base}/caisse/livraisons/${id}`,
      corbeille: null as string | null,
    };
  if (estGerant())
    return {
      stock: `${base}/livreurs/stock_par_categorie`,
      codeBarre: (code: string) => `${base}/produits/code-barre/${code}`,
      creer: `${base}/livraisons`,
      modifier: (id: string) => `${base}/livraisons/${id}`,
      liste: `${base}/livraisons`,
      detail: (id: string) => `${base}/livraisons/${id}`,
      paiement: (id: string) => `${base}/livraisons/ajouter-paiement/${id}`,
      annuler: (id: string) => `${base}/livraisons/${id}`,
      corbeille: `${base}/livraisons/corbeille/livreur` as string | null,
    };
  return {
    stock: `${base}/managers/stock_par_categorie`,
    codeBarre: (code: string) => `${base}/produits/code-barre/${code}`,
    creer: `${base}/admin_or_manager/livraisons`,
    modifier: (id: string) => `${base}/admin_or_manager/livraisons/${id}`,
    liste: `${base}/managers/livraisons`,
    detail: (id: string) => `${base}/livraisons/${id}`,
    paiement: (id: string) => `${base}/livraisons/ajouter-paiement/${id}`,
    annuler: (id: string) => `${base}/livraisons/${id}`,
    corbeille: `${base}/livraisons/corbeille` as string | null,
  };
};

/** Stock vendable d'un article de la liste : celui du magasin, ou celui du gérant. */
export const stockVendable = (p: { quantite_magasin?: number; quantite_livreur?: number }) =>
  Number(estGerant() ? p.quantite_livreur ?? p.quantite_magasin : p.quantite_magasin ?? p.quantite_livreur) || 0;

/** Clé React Query du stock affiché à l'étape 1 de la vente (propre au compte : l'adresse
 * du stock diffère pour l'admin, le gérant et le caissier). À invalider après une vente,
 * une création d'article, un approvisionnement ou l'association d'un code-barre. */
export const CLE_STOCK_VENTE = "stock-vente";
