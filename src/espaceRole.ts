// Pages de l'espace de travail selon le rôle connecté. Les écrans partagés
// (accueil, tableau de bord, ventes…) passent par ici au lieu d'écrire
// « /admin/dashboard/… » en dur : un gérant reste ainsi dans son espace
// (/dashboard/…) et ne voit pas de lien vers une page qui lui est fermée.

export const estGerantConnecte = () => {
  const role = localStorage.getItem("role");
  return role === "gerant" || role === "livreur";
};

export interface Espace {
  gerant: boolean;
  accueil: string;
  tableau: string;
  ventes: string;
  nouvelleVente: string;
  /** Détail d'une vente (page dédiée chez l'admin ; liste des ventes chez le gérant). */
  venteDetail: (id: string) => string;
  articles: string;
  articleDetail: (id: string) => string;
  /** Création d'article et approvisionnement : réservés à l'admin et au manager. */
  nouvelArticle: string | null;
  approvisionner: string | null;
  clients: string;
  nouveauClient: string;
  finance: string | null;
  equipe: string | null;
  messages: string | null;
  rapports: string;
  ia: string;
  parametres: string;
}

export const espace = (): Espace => {
  if (estGerantConnecte()) {
    const G = "/dashboard";
    return {
      gerant: true,
      accueil: `${G}/accueil`,
      tableau: `${G}/home`,
      ventes: `${G}/delivery`,
      nouvelleVente: `${G}/delivery/new-delivery`,
      venteDetail: () => `${G}/delivery`,
      articles: `${G}/products`,
      articleDetail: (id) => `${G}/products?article=${id}`,
      nouvelArticle: null,
      approvisionner: null,
      clients: `${G}/clients`,
      nouveauClient: `${G}/clients/add-clients`,
      finance: null,
      equipe: null,
      messages: null,
      rapports: `${G}/reports`,
      ia: `${G}/ia`,
      parametres: `${G}/settings`,
    };
  }
  const B = "/admin/dashboard";
  return {
    gerant: false,
    accueil: `${B}/accueil`,
    tableau: `${B}/home`,
    ventes: `${B}/deliverys`,
    nouvelleVente: `${B}/deliverys/develive`,
    venteDetail: (id) => `${B}/deliverys/detaillivrason/${id}`,
    articles: `${B}/produits_approvisionnements`,
    articleDetail: (id) => `${B}/produits_approvisionnements/add_product/productdetail/${id}`,
    nouvelArticle: `${B}/produits_approvisionnements/add_product`,
    approvisionner: `${B}/produits_approvisionnements/productselect`,
    clients: `${B}/customers`,
    nouveauClient: `${B}/customers/addusers`,
    finance: `${B}/finance`,
    equipe: `${B}/users`,
    messages: `${B}/messages`,
    rapports: `${B}/reports`,
    ia: `${B}/ia`,
    parametres: `${B}/parameter`,
  };
};
