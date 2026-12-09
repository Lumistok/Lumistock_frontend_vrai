// Session de support (« Se connecter en tant que ») : ce qui doit rester lisible
// partout sans créer de dépendance circulaire avec session.ts. Ce fichier n'importe
// rien du reste de l'application (les écrans et les appels sont dans impersonation.ts).
//
// La session du staff est gardée à part pendant la connexion en tant qu'un
// utilisateur : en mémoire et dans sessionStorage (propre à l'onglet), sous une
// clé dédiée, jamais dans localStorage. Elle est effacée à la déconnexion.
import { jwtDecode } from "jwt-decode";
import { getUrlServer } from "../../configServer";

/** sessionStorage : session du staff (tokens et fiche) pendant le support. */
export const CLE_SESSION_STAFF = "lumistok_session_staff";
/** localStorage : informations d'affichage sans secret (nom, magasin) pour la bannière. */
export const CLE_INFO_SUPPORT = "lumistok_support_info";

export interface SessionStaff {
  /** Copie des clés de session de localStorage (tokens, e-mail, rôle...) au moment de l'entrée. */
  valeurs: Record<string, string>;
}

export interface InfoSupport {
  nom: string;
  magasin: string;
  role?: string;
}

let sessionEnMemoire: SessionStaff | null = null;

const lireStockage = (stockage: "session" | "local", cle: string): string | null => {
  try {
    return (stockage === "session" ? sessionStorage : localStorage).getItem(cle);
  } catch {
    return null;
  }
};

export const lireSessionStaff = (): SessionStaff | null => {
  if (sessionEnMemoire) return sessionEnMemoire;
  const brut = lireStockage("session", CLE_SESSION_STAFF);
  if (!brut) return null;
  try {
    const lue = JSON.parse(brut) as SessionStaff;
    if (lue && typeof lue.valeurs === "object" && lue.valeurs) {
      sessionEnMemoire = lue;
      return lue;
    }
  } catch {
    /* contenu illisible : ignoré */
  }
  return null;
};

export const garderSessionStaff = (session: SessionStaff) => {
  sessionEnMemoire = session;
  try {
    sessionStorage.setItem(CLE_SESSION_STAFF, JSON.stringify(session));
  } catch {
    /* sessionStorage indisponible : la copie en mémoire sert tant que la page n'est pas rechargée */
  }
};

export const lireInfoSupport = (): InfoSupport | null => {
  const brut = lireStockage("local", CLE_INFO_SUPPORT);
  if (!brut) return null;
  try {
    return JSON.parse(brut) as InfoSupport;
  } catch {
    return null;
  }
};

export const garderInfoSupport = (info: InfoSupport) => {
  try {
    localStorage.setItem(CLE_INFO_SUPPORT, JSON.stringify(info));
  } catch {
    /* affichage seulement : sans conséquence */
  }
};

/** Oublie la session du staff et les informations d'affichage (déconnexion, retour au staff). */
export const effacerSessionStaff = () => {
  sessionEnMemoire = null;
  try {
    sessionStorage.removeItem(CLE_SESSION_STAFF);
  } catch {
    /* rien à effacer */
  }
  try {
    localStorage.removeItem(CLE_INFO_SUPPORT);
  } catch {
    /* rien à effacer */
  }
};

interface ClaimsSupport {
  exp?: number;
  imp_by?: string;
}

const claimsDuJeton = (): ClaimsSupport | null => {
  const jeton = lireStockage("local", "access_token");
  if (!jeton) return null;
  try {
    return jwtDecode<ClaimsSupport>(jeton);
  } catch {
    return null;
  }
};

/**
 * Le token courant est-il celui d'une session de support ? Le claim `imp_by`
 * du token fait foi (il vaut aussi dans un autre onglet du même navigateur) ;
 * la session du staff gardée par cet onglet le confirme.
 */
export const estImpersonation = (): boolean => Boolean(claimsDuJeton()?.imp_by) || lireSessionStaff() !== null;

/** Secondes avant la fin de la session de support (négatif : terminée), null si ce n'en est pas une. */
export const secondesRestantesSupport = (): number | null => {
  if (!estImpersonation()) return null;
  const exp = claimsDuJeton()?.exp;
  if (typeof exp !== "number") return null;
  return exp - Math.floor(Date.now() / 1000);
};

/** Le compte connecté est-il un membre du staff (hors session de support) ? */
export const estStaffConnecte = (): boolean => lireStockage("local", "role") === "staff" && !estImpersonation();

const appelerSansIntercepteur = async (chemin: string, jeton: string, corps?: unknown) => {
  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), 6000);
  try {
    await fetch(`${getUrlServer()}${chemin}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
      body: JSON.stringify(corps ?? {}),
      signal: controle.signal,
    });
  } catch {
    /* hors ligne, token expiré : la fin est enregistrée au mieux, jamais bloquante */
  } finally {
    clearTimeout(minuteur);
  }
};

/** Prévient le serveur que la session de support se termine (POST /auth/impersonation/stop). */
export const signalerFinSupport = async () => {
  const jeton = lireStockage("local", "access_token");
  if (jeton) await appelerSansIntercepteur("/auth/impersonation/stop", jeton);
};

/**
 * Déconnexion pendant un support : la fin du support est enregistrée, et la
 * session du staff gardée à part est aussi fermée côté serveur (elle va être oubliée).
 */
export const terminerSupportAvantDeconnexion = async () => {
  if (!estImpersonation()) return;
  await signalerFinSupport();
  const staff = lireSessionStaff()?.valeurs;
  if (staff?.access_token) {
    await appelerSansIntercepteur("/auth/logout", staff.access_token, { refresh_token: staff.refresh_token });
  }
};
