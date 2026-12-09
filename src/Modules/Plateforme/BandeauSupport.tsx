// Bandeau rouge permanent en haut de toute l'application pendant une session
// de support (« Se connecter en tant que »), avec le temps restant et « Quitter ».
import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formaterMinuteur } from "./formats";
import { useEtatPlateforme } from "./etatPlateforme";
import { lireInfoSupport, secondesRestantesSupport } from "./jetonSupport";
import { quitterSupport } from "./impersonation";

export default function BandeauSupport() {
  const { t } = useTranslation();
  const termine = useEtatPlateforme((e) => e.supportTermine);
  const [secondes, setSecondes] = useState<number | null>(() => secondesRestantesSupport());
  const [sortie, setSortie] = useState(false);
  const info = lireInfoSupport();
  const email = localStorage.getItem("email") || "";
  const nom = info?.nom || email;
  const magasin = info?.magasin || localStorage.getItem("denomination_magasin") || "";

  useEffect(() => {
    const maj = () => {
      const s = secondesRestantesSupport();
      setSecondes(s);
      if (s !== null && s <= 0) useEtatPlateforme.getState().signalerSupportTermine();
    };
    maj();
    const minuteur = setInterval(maj, 1000);
    return () => clearInterval(minuteur);
  }, []);

  const fini = termine || (secondes !== null && secondes <= 0);
  const quitter = async () => {
    setSortie(true);
    await quitterSupport(); // quitte la page ; en cas d'échec le bouton reste utilisable
    setSortie(false);
  };

  return (
    <div
      data-bandeau="support"
      role="region"
      aria-label={t("plateforme.support.region")}
      className="bg-red-700 text-white shadow-md"
    >
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 sm:px-4">
        <ShieldAlert size={20} className="shrink-0" aria-hidden="true" />
        <p className="min-w-0 flex-1 basis-56 break-words text-sm font-semibold leading-snug">
          {fini
            ? t("plateforme.support.termine")
            : magasin
              ? t("plateforme.support.bandeau", { nom, magasin })
              : t("plateforme.support.bandeauSansMagasin", { nom })}
        </p>
        {!fini && secondes !== null && (
          <span className="shrink-0 text-sm tabular-nums" dir="ltr" aria-live="off">
            {t("plateforme.support.reste", { temps: formaterMinuteur(secondes) })}
          </span>
        )}
        <button
          type="button"
          onClick={quitter}
          disabled={sortie}
          className="flex min-h-10 shrink-0 items-center justify-center rounded-lg bg-white px-4 text-sm font-bold text-red-800 transition-colors hover:bg-red-50 disabled:opacity-70 max-sm:w-full"
        >
          {sortie ? t("plateforme.support.quitterEnCours") : t("plateforme.support.quitter")}
        </button>
      </div>
    </div>
  );
}
