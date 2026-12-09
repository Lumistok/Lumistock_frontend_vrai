// Confirmation de « Se connecter en tant que » (tableau des utilisateurs, fiche
// magasin) : explique les limites de la session de support, puis l'ouvre.
import { useState, type ReactNode } from "react";
import { Alert, ConfigProvider, Modal } from "antd";
import { UserRoundCog } from "lucide-react";
import { useTranslation } from "react-i18next";
import "./i18n";
import { messageErreur } from "../../api/client";
import { entrerEnSupport, type CibleSupport } from "./impersonation";

export interface CibleDialogue extends CibleSupport {
  role?: string;
}

interface Props {
  cible: CibleDialogue | null;
  onFermer: () => void;
}

export function DialogueConnexionEnTantQue({ cible, onFermer }: Props) {
  const { t } = useTranslation();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const confirmer = async () => {
    if (!cible) return;
    setEnCours(true);
    setErreur(null);
    try {
      await entrerEnSupport(cible);
      // La page se recharge sur l'espace du compte : rien d'autre à faire.
    } catch (e) {
      setErreur(messageErreur(e, t("plateforme.support.erreur")));
      setEnCours(false);
    }
  };

  const role = cible?.role ? t(`plateforme.roles.${cible.role}`, { defaultValue: cible.role }) : "";
  const points = ["point1", "point2", "point3", "point4"] as const;

  return (
    <ConfigProvider theme={{ token: { colorPrimary: "#3b0764", borderRadius: 10 } }}>
      <Modal
        open={!!cible}
        onCancel={() => !enCours && onFermer()}
        onOk={confirmer}
        okText={t("plateforme.support.confirmer")}
        cancelText={t("plateforme.commun.annuler")}
        okButtonProps={{ loading: enCours, className: "!bg-purple-950 hover:!bg-purple-900" }}
        cancelButtonProps={{ disabled: enCours }}
        closable={!enCours}
        maskClosable={false}
        centered
        width={520}
        afterClose={() => setErreur(null)}
        title={
          <span className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-purple-50 text-purple-900">
              <UserRoundCog size={18} aria-hidden="true" />
            </span>
            {t("plateforme.support.confirmTitre")}
          </span>
        }
      >
        {cible && (
          <div className="space-y-3 text-sm text-slate-700">
            <div className="rounded-xl bg-purple-50 px-4 py-3">
              <p className="break-words font-semibold text-purple-950">{cible.nom}</p>
              <p className="break-words text-xs text-slate-600">
                {[role, cible.magasin].filter(Boolean).join(" - ")}
              </p>
            </div>
            <p>{t("plateforme.support.confirmIntro")}</p>
            <ul className="list-disc space-y-1.5 ps-5">
              {points.map((p) => (
                <li key={p}>{t(`plateforme.support.${p}`)}</li>
              ))}
            </ul>
            {erreur && <Alert type="error" showIcon message={erreur} />}
          </div>
        )}
      </Modal>
    </ConfigProvider>
  );
}

/** Hook : `demander(cible)` ouvre la confirmation ; `dialogue` est à placer dans la page. */
export function useConnexionEnTantQue(): { demander: (cible: CibleDialogue) => void; dialogue: ReactNode } {
  const [cible, setCible] = useState<CibleDialogue | null>(null);
  return {
    demander: setCible,
    dialogue: <DialogueConnexionEnTantQue cible={cible} onFermer={() => setCible(null)} />,
  };
}
