// Session de support terminée (30 minutes écoulées ou token refusé) : à la
// place d'une page cassée, une seule sortie, le retour au tableau de bord staff.
import { useState } from "react";
import { Hourglass } from "lucide-react";
import { useTranslation } from "react-i18next";
import { quitterSupport } from "./impersonation";
import { lireSessionStaff } from "./jetonSupport";

export default function EcranFinSupport() {
  const { t } = useTranslation();
  const [sortie, setSortie] = useState(false);
  const retourPossible = lireSessionStaff() !== null;
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-50 p-4"
      style={{ top: "var(--hauteur-support, 0px)" }}
      role="alertdialog"
      aria-labelledby="fin-support-titre"
    >
      <div className="w-full max-w-md rounded-2xl border border-red-100 bg-white p-6 text-center shadow-sm sm:p-8">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-700">
          <Hourglass size={26} aria-hidden="true" />
        </span>
        <h2 id="fin-support-titre" className="mt-4 text-xl font-bold text-slate-900">
          {t("plateforme.support.termineTitre")}
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          {retourPossible ? t("plateforme.support.termineTexte") : t("plateforme.support.termineSansStaff")}
        </p>
        <button
          type="button"
          disabled={sortie}
          onClick={async () => {
            setSortie(true);
            await quitterSupport();
            setSortie(false);
          }}
          className="mt-6 flex min-h-11 w-full items-center justify-center rounded-xl bg-purple-950 px-5 text-sm font-semibold text-white transition-colors hover:bg-purple-900 disabled:opacity-70"
        >
          {retourPossible ? t("plateforme.support.retourStaff") : t("plateforme.support.versConnexion")}
        </button>
      </div>
    </div>
  );
}
