// Enveloppe de toute l'application (dans le routeur) : bannière de support,
// annonce, écran de maintenance, fin de session de support, message « lecture
// seule ». Sonde GET /platform/status au démarrage puis toutes les 2 minutes.
//
// L'application reste montée sous l'écran de maintenance (inert) : aucun
// utilisateur n'est déconnecté et aucun état n'est perdu. À la fin de la
// maintenance la page est rechargée pour repartir sur des données saines.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { App as AntdApp } from "antd";
import { Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import "./i18n";
import { lireStatutPlateforme } from "./api";
import BandeauAnnonceVue from "./BandeauAnnonceVue";
import BandeauSupport from "./BandeauSupport";
import EcranFinSupport from "./EcranFinSupport";
import EcranMaintenance from "./EcranMaintenance";
import { useEtatPlateforme } from "./etatPlateforme";
import { estImpersonation } from "./jetonSupport";
import { EVENEMENT_LECTURE_SEULE } from "./reponses";

const INTERVALLE_SONDAGE = 120_000;
const CLE_ANNONCE_FERMEE = "lumistok_annonce_fermee";
const ESPACE_MAGASIN = /^\/(admin\/dashboard|dashboard|caisse)(\/|$)/;

/** Identifiant de l'annonce courante : fermer une annonce ne cache pas la suivante. */
const signature = (niveau: string, texte: string) => `${niveau}|${texte}`;

const lireFermee = (): string | null => {
  try {
    return sessionStorage.getItem(CLE_ANNONCE_FERMEE);
  } catch {
    return null;
  }
};

/** Hauteur des bandeaux en tête de page, exposée en variables CSS (voir index.css). */
const useMesureBandeaux = (support: HTMLElement | null, autres: HTMLElement | null) => {
  useLayoutEffect(() => {
    const racine = document.documentElement;
    const mesurer = () => {
      const h1 = support?.offsetHeight ?? 0;
      const h2 = autres?.offsetHeight ?? 0;
      racine.style.setProperty("--hauteur-support", `${h1}px`);
      racine.style.setProperty("--hauteur-bandeaux", `${h1 + h2}px`);
      if (h1 + h2 > 0) racine.setAttribute("data-bandeaux", "");
      else racine.removeAttribute("data-bandeaux");
    };
    mesurer();
    const observateur = new ResizeObserver(mesurer);
    if (support) observateur.observe(support);
    if (autres) observateur.observe(autres);
    window.addEventListener("resize", mesurer);
    return () => {
      observateur.disconnect();
      window.removeEventListener("resize", mesurer);
      racine.style.removeProperty("--hauteur-support");
      racine.style.removeProperty("--hauteur-bandeaux");
      racine.removeAttribute("data-bandeaux");
    };
  }, [support, autres]);
};

export default function EnveloppePlateforme({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const { pathname } = useLocation();
  const { maintenance, annonce, supportTermine } = useEtatPlateforme();
  const [fermee, setFermee] = useState<string | null>(lireFermee);
  const [zoneSupport, setZoneSupport] = useState<HTMLDivElement | null>(null);
  const [zoneAutres, setZoneAutres] = useState<HTMLDivElement | null>(null);

  const role = localStorage.getItem("role");
  const connecte = Boolean(localStorage.getItem("access_token"));
  const support = connecte && estImpersonation();
  const staff = connecte && role === "staff" && !support;
  const espaceMagasin = ESPACE_MAGASIN.test(pathname);
  const espaceStaff = pathname.startsWith("/superadmin");

  // Sondage de l'état public : au démarrage, toutes les 2 minutes, au retour sur l'onglet.
  useEffect(() => {
    let actif = true;
    const verifier = () => {
      lireStatutPlateforme()
        .then((statut) => actif && useEtatPlateforme.getState().fixerStatut(statut))
        .catch(() => undefined);
    };
    verifier();
    const minuteur = setInterval(verifier, INTERVALLE_SONDAGE);
    const auRetour = () => document.visibilityState === "visible" && verifier();
    document.addEventListener("visibilitychange", auRetour);
    return () => {
      actif = false;
      clearInterval(minuteur);
      document.removeEventListener("visibilitychange", auRetour);
    };
  }, []);

  // Action refusée pendant un support : message clair (un seul à la fois).
  useEffect(() => {
    const avertir = () => message.warning({ key: "support-lecture-seule", content: t("plateforme.support.lectureSeule") });
    window.addEventListener(EVENEMENT_LECTURE_SEULE, avertir);
    return () => window.removeEventListener(EVENEMENT_LECTURE_SEULE, avertir);
  }, [message, t]);

  const maintenanceVisible = maintenance.actif && !staff && espaceMagasin;
  const finSupport = support && supportTermine;
  const annonceVisible =
    annonce.actif && !!annonce.texte.trim() && connecte && !staff && espaceMagasin && !maintenanceVisible &&
    fermee !== signature(annonce.niveau, annonce.texte);
  const avisConnexion = maintenance.actif && !connecte && !espaceMagasin && !espaceStaff;
  const avisStaff = maintenance.actif && staff && espaceStaff;

  // Fin de la maintenance pour un utilisateur qui l'avait devant les yeux : on recharge.
  const etaitVisible = useRef(false);
  useEffect(() => {
    if (etaitVisible.current && !maintenanceVisible) window.location.reload();
    etaitVisible.current = maintenanceVisible;
  }, [maintenanceVisible]);

  useMesureBandeaux(zoneSupport, zoneAutres);

  const fermer = () => {
    const valeur = signature(annonce.niveau, annonce.texte);
    try {
      sessionStorage.setItem(CLE_ANNONCE_FERMEE, valeur);
    } catch {
      /* fermée pour cette page seulement */
    }
    setFermee(valeur);
  };

  return (
    <>
      {support && <div ref={setZoneSupport} className="sticky top-0 z-40"><BandeauSupport /></div>}
      <div ref={setZoneAutres}>
        {annonceVisible && <BandeauAnnonceVue niveau={annonce.niveau} texte={annonce.texte} onFermer={fermer} />}
        {avisStaff && (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-300 bg-amber-100 px-3 py-2 text-sm text-amber-950 sm:px-4">
            <Wrench size={16} className="shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 basis-60">{t("plateforme.maintenance.bandeauStaff")}</span>
            <Link to="/superadmin/dashboard/plateforme" className="font-semibold underline">
              {t("plateforme.maintenance.lienReglages")}
            </Link>
          </div>
        )}
        {avisConnexion && (
          <div role="status" className="flex items-start gap-2 border-b border-amber-300 bg-amber-100 px-3 py-2 text-sm text-amber-950 sm:px-4">
            <Wrench size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 whitespace-pre-line break-words">
              {t("plateforme.maintenance.bandeauConnexion")}
              {maintenance.message ? `\n${maintenance.message}` : ""}
            </span>
          </div>
        )}
      </div>
      <div {...((maintenanceVisible || finSupport) ? { inert: true } : {})}>{children}</div>
      {finSupport ? <EcranFinSupport /> : maintenanceVisible ? <EcranMaintenance /> : null}
    </>
  );
}
