// « Se connecter en tant que » : entrée et sortie d'une session de support.
//
// Entrer ouvre un AUTRE compte dans ce navigateur : les données du compte
// précédent (cache, panier, monnaie...) sont donc effacées par donneesCompte,
// comme à un changement de compte. La session du staff est gardée à part
// (jetonSupport.ts : mémoire + sessionStorage, jamais localStorage) pour que
// « Quitter » la restaure. Pendant le support il n'y a pas de refresh token
// (celui du staff est mis de côté) : sinon le premier renouvellement
// transformerait la session de support en session staff.
import { authManager } from "../Authentification/services/authService";
import { effacerDonneesCompte, ouvrirDonneesCompte } from "../Authentification/services/donneesCompte";
import { CLES_SESSION, deconnecter } from "../Authentification/services/session";
import { lireCompteAvecJeton, ouvrirSessionSupport } from "./api";
import {
  effacerSessionStaff,
  garderInfoSupport,
  garderSessionStaff,
  lireSessionStaff,
  signalerFinSupport,
} from "./jetonSupport";

export const ACCUEIL_STAFF = "/superadmin/dashboard/home";

/** Page d'accueil d'un rôle, comme à la connexion. */
export const accueilDuRole = (role: string): string => {
  switch (role) {
    case "admin":
    case "manager":
      return "/admin/dashboard";
    case "livreur":
    case "gerant":
      return "/dashboard";
    case "caissier":
      return "/caisse";
    default:
      return "/login";
  }
};

export interface CibleSupport {
  id: string;
  nom: string;
  magasin?: string;
}

const texteOuVide = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export const entrerEnSupport = async (cible: CibleSupport): Promise<void> => {
  const session = await ouvrirSessionSupport(cible.id);

  // Fiche du compte : la réponse la porte, sinon on la demande avec le nouveau jeton.
  const { denomination_magasin, logo_magasin } = session;
  let { id, email, role, nom, magasin_id } = session;
  if (!role || !email) {
    const fiche = await lireCompteAvecJeton(session.access_token);
    id = id ?? texteOuVide(fiche._id ?? fiche.id) ?? null;
    email = email ?? texteOuVide(fiche.email);
    role = role ?? texteOuVide(fiche.role);
    magasin_id = magasin_id ?? (texteOuVide(fiche.magasin_id) || null);
    nom = nom ?? (`${texteOuVide(fiche.first_name)} ${texteOuVide(fiche.name)}`.trim() || null);
  }
  if (!role || !email) throw new Error("impersonation_compte_incomplet");

  // 1. La session du staff est mise de côté, avant de toucher à quoi que ce soit.
  const valeurs: Record<string, string> = {};
  CLES_SESSION.forEach((cle) => {
    const valeur = localStorage.getItem(cle);
    if (valeur !== null) valeurs[cle] = valeur;
  });
  if (!valeurs.access_token) throw new Error("session_staff_absente");
  garderSessionStaff({ valeurs });

  // 2. Autre compte : plus rien du staff dans les clés de session ni dans les caches.
  CLES_SESSION.forEach((cle) => localStorage.removeItem(cle));
  effacerDonneesCompte();

  // 3. Session du compte ouvert : jeton de 30 minutes, sans refresh token.
  const magasin = denomination_magasin || cible.magasin || "";
  authManager.setCredentials({
    access_token: session.access_token,
    email,
    role,
    denomination_magasin: magasin || undefined,
    logo_magasin: logo_magasin ?? undefined,
    magasin_id: magasin_id ?? undefined,
    id: id ?? cible.id,
  });
  garderInfoSupport({ nom: nom || cible.nom, magasin, role });

  // Rechargement complet : l'application repart de zéro avec ce compte.
  window.location.assign(accueilDuRole(role));
};

/**
 * Quitte la session de support : le serveur en note la fin, puis la session du
 * staff est restaurée (retour au tableau de bord staff). Sans session du staff
 * (autre onglet, mémoire perdue) : déconnexion complète.
 */
export const quitterSupport = async (): Promise<void> => {
  const staff = lireSessionStaff();
  if (!staff) {
    await deconnecter("/login");
    return;
  }
  await signalerFinSupport();

  CLES_SESSION.forEach((cle) => localStorage.removeItem(cle));
  effacerDonneesCompte();
  Object.entries(staff.valeurs).forEach(([cle, valeur]) => localStorage.setItem(cle, valeur));
  effacerSessionStaff();
  ouvrirDonneesCompte({ id: staff.valeurs.user_id, magasin_id: staff.valeurs.magasin_id });
  window.location.assign(ACCUEIL_STAFF);
};
