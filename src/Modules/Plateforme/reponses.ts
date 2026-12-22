// Ce que l'application retient des réponses de l'API, pour tous les appels
// (axios et fetch) : maintenance (503), session de support en lecture seule
// (403) ou terminée (401), et dans l'application de bureau les fonctions
// disponibles seulement en ligne (503 hors_ligne). Appelé depuis
// Authentification/services/session.ts.
import { message as messageAntd } from "antd";
import i18n from "../../i18n";
import { estImpersonation, estStaffConnecte } from "./jetonSupport";
import { useEtatPlateforme } from "./etatPlateforme";

/** Événement envoyé quand l'API refuse une action pendant une session de support. */
export const EVENEMENT_LECTURE_SEULE = "lumistok:support-lecture-seule";

// Appels qui ne disent rien de l'état de la plateforme ou de la session.
const IGNORES = ["/auth/login", "/auth/refresh", "/auth/logout", "/auth/impersonation/stop", "/platform/status"];

const code = (donnees: unknown): string | undefined =>
  donnees && typeof donnees === "object" ? ((donnees as { code?: unknown }).code as string | undefined) : undefined;

const erreur = (donnees: unknown): string | undefined =>
  donnees && typeof donnees === "object" ? ((donnees as { erreur?: unknown }).erreur as string | undefined) : undefined;

const message = (donnees: unknown): string | undefined =>
  donnees && typeof donnees === "object" ? ((donnees as { message?: unknown }).message as string | undefined) : undefined;

export const examinerReponse = (statut: number, donnees: unknown, url: string, methode = "get") => {
  if (statut !== 503 && statut !== 403 && statut !== 401) return;
  if (IGNORES.some((chemin) => url.includes(chemin))) return;

  // Une lecture en arrière-plan (compteurs, abonnement…) n'interrompt pas l'utilisateur.
  const horsLigne = statut === 503 && ["hors_ligne", "non_relie"].includes(erreur(donnees) ?? "");
  if (horsLigne && methode.toLowerCase() === "get") return;

  if (statut === 503 && erreur(donnees) === "hors_ligne") {
    // Application de bureau hors connexion : la passerelle locale refuse les
    // fonctions disponibles seulement en ligne. Un seul message à la fois (clé) ;
    // la requête est ensuite rejetée normalement pour l'écran qui l'a lancée.
    messageAntd.warning({
      key: "lumistok-hors-ligne",
      content: i18n.t("desktop.onlineOnly", { defaultValue: "Disponible seulement en ligne" }),
    });
  } else if (statut === 503 && erreur(donnees) === "non_relie") {
    // Ordinateur pas encore relié à un compte Lumistok en ligne.
    messageAntd.warning({ key: "lumistok-hors-ligne", content: i18n.t("desktop.linkNeeded") });
  } else if (statut === 503 && code(donnees) === "maintenance") {
    // Le staff n'est jamais bloqué par la maintenance.
    if (!estStaffConnecte()) useEtatPlateforme.getState().signalerMaintenance(message(donnees));
  } else if (statut === 403 && code(donnees) === "impersonation_read_only") {
    window.dispatchEvent(new CustomEvent(EVENEMENT_LECTURE_SEULE));
  } else if (statut === 401 && estImpersonation()) {
    // Pas de refresh token en support : un 401 veut dire token expiré ou révoqué.
    useEtatPlateforme.getState().signalerSupportTermine();
  }
};

/** Même chose pour une réponse fetch : le corps n'est lu que sur une copie. */
export const examinerReponseFetch = (reponse: Response, url: string, methode?: string) => {
  if (reponse.status !== 503 && reponse.status !== 403 && reponse.status !== 401) return;
  reponse
    .clone()
    .json()
    .then((donnees) => examinerReponse(reponse.status, donnees, url, methode))
    .catch(() => examinerReponse(reponse.status, null, url));
};
