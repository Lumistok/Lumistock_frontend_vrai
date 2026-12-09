// Page « Lumistok est en maintenance » : affichée par-dessus l'application (qui
// reste en place, sans déconnexion ni perte de données) aux utilisateurs non
// staff. Revérifie l'état toutes les 30 secondes ; « Réessayer » le fait tout de suite.
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import logoLumistock from "@/assets/logo-lumistock.png";
import { lireStatutPlateforme } from "./api";
import { useEtatPlateforme } from "./etatPlateforme";

const INTERVALLE = 30;

export default function EcranMaintenance() {
  const { t } = useTranslation();
  const message = useEtatPlateforme((e) => e.maintenance.message);
  const [reste, setReste] = useState(INTERVALLE);
  const [enCours, setEnCours] = useState(false);
  const [toujours, setToujours] = useState(false);
  const enCoursRef = useRef(false);

  const verifier = useCallback(async () => {
    if (enCoursRef.current) return;
    enCoursRef.current = true;
    setEnCours(true);
    try {
      const statut = await lireStatutPlateforme();
      useEtatPlateforme.getState().fixerStatut(statut);
      setToujours(statut.maintenance.actif);
    } catch {
      setToujours(true);
    } finally {
      enCoursRef.current = false;
      setEnCours(false);
      setReste(INTERVALLE);
    }
  }, []);

  useEffect(() => {
    const minuteur = setInterval(() => setReste((r) => r - 1), 1000);
    return () => clearInterval(minuteur);
  }, []);

  useEffect(() => {
    if (reste <= 0) void verifier();
  }, [reste, verifier]);

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-50 p-4 sm:items-center"
      style={{ top: "var(--hauteur-support, 0px)" }}
      role="alertdialog"
      aria-labelledby="maintenance-titre"
    >
      <main className="my-auto w-full max-w-lg rounded-2xl border border-purple-100 bg-white p-6 text-center shadow-sm sm:p-10">
        <img src={logoLumistock} alt="Lumistok" className="mx-auto h-9 w-auto object-contain" />
        <span className="mx-auto mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-purple-50 text-purple-900">
          <Wrench size={26} aria-hidden="true" />
        </span>
        <h1 id="maintenance-titre" className="mt-4 text-2xl font-bold text-purple-950">
          {t("plateforme.maintenance.titre")}
        </h1>
        <p className="mt-3 whitespace-pre-line break-words text-base text-slate-700">
          {message || t("plateforme.maintenance.messageDefaut")}
        </p>
        <p className="mt-3 text-sm text-slate-500">{t("plateforme.maintenance.donnees")}</p>

        <button
          type="button"
          onClick={() => void verifier()}
          disabled={enCours}
          className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-purple-950 px-5 text-sm font-semibold text-white transition-colors hover:bg-purple-900 disabled:opacity-70"
        >
          <RefreshCw size={16} className={enCours ? "animate-spin" : ""} aria-hidden="true" />
          {enCours ? t("plateforme.maintenance.verification") : t("plateforme.maintenance.reessayer")}
        </button>
        <p className="mt-3 text-xs text-slate-500" aria-live="polite">
          {toujours && !enCours ? `${t("plateforme.maintenance.toujours")} ` : ""}
          {!enCours && t("plateforme.maintenance.prochaine", { secondes: Math.max(reste, 0) })}
        </p>
      </main>
    </div>
  );
}
