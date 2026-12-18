// Apparence de l'annonce de la plateforme (bandeau info / avertissement).
// Utilisé par le bandeau de l'application et par l'aperçu de la page Plateforme.
import { Info, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { NiveauAnnonce } from "./etatPlateforme";

const STYLES: Record<NiveauAnnonce, string> = {
  info: "border-purple-200 bg-purple-50 text-purple-950",
  warning: "border-amber-300 bg-amber-50 text-amber-950",
};

interface Props {
  niveau: NiveauAnnonce;
  texte: string;
  onFermer?: () => void;
}

export default function BandeauAnnonceVue({ niveau, texte, onFermer }: Props) {
  const { t } = useTranslation();
  const Icone = niveau === "warning" ? TriangleAlert : Info;
  return (
    <div
      role={niveau === "warning" ? "alert" : "status"}
      className={`flex items-start gap-3 border-b px-3 py-2.5 text-sm sm:px-4 ${STYLES[niveau]}`}
    >
      <Icone size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 whitespace-pre-line break-words leading-snug">{texte}</p>
      {onFermer && (
        <button
          type="button"
          onClick={onFermer}
          aria-label={t("plateforme.annonce.fermer")}
          className="-m-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-black/5"
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
