// Pastille d'état de la synchronisation, dans la barre du haut de
// l'application de bureau (VITE_DESKTOP). Ordinateur pas encore relié à un
// compte en ligne : elle ouvre la fenêtre « Compte de cet ordinateur ».
import { Badge, Tooltip } from "antd";
import type { BadgeProps } from "antd";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";
import { useSynchro, type EtatSync } from "./synchro";
import CompteOrdinateur from "./CompteOrdinateur";

const AFFICHAGE: Record<EtatSync, { statut: BadgeProps["status"]; cle: string }> = {
  online: { statut: "success", cle: "desktop.online" },
  offline: { statut: "default", cle: "desktop.offline" },
  syncing: { statut: "processing", cle: "desktop.syncing" },
  error: { statut: "error", cle: "desktop.error" },
  local: { statut: "warning", cle: "desktop.local" },
  session: { statut: "warning", cle: "desktop.session" },
};

const MOTIFS: Record<string, string> = {
  droits_insuffisants: "desktop.refusedRights",
  periode_cloturee: "desktop.refusedPeriod",
};

const CLASSE =
  "inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium whitespace-nowrap";

const EtatSynchro = () => {
  const { t } = useTranslation();
  const { sync, ouvrir } = useSynchro();
  if (!sync || !AFFICHAGE[sync.state]) return null;
  const refusees = sync.refused ?? 0;
  const affichage: (typeof AFFICHAGE)[EtatSync] =
    refusees > 0 && sync.state === "online" ? { statut: "warning", cle: "desktop.refused" } : AFFICHAGE[sync.state];

  const pastille = <Badge status={affichage.statut} text={t(affichage.cle)} />;
  if (sync.state === "local") {
    return (
      <>
        <button type="button" onClick={() => ouvrir(true)} className={`${CLASSE} hover:bg-slate-100`}>
          {pastille}
        </button>
        <CompteOrdinateur />
      </>
    );
  }

  const derniere =
    sync.last_sync && dayjs(sync.last_sync).isValid()
      ? t("desktop.lastSync", { date: dayjs(sync.last_sync).format("DD/MM/YYYY HH:mm") })
      : t("desktop.neverSynced");
  return (
    <Tooltip
      title={
        <div>
          <div>{derniere}</div>
          <div>{t("desktop.pending", { count: sync.pending ?? 0 })}</div>
          {sync.state === "session" && <div>{t("desktop.sessionText")}</div>}
          {refusees > 0 && (
            <div>
              {t("desktop.refusedText", { count: refusees })} {t(MOTIFS[sync.refused_reason ?? ""] ?? "desktop.refusedOther")}
            </div>
          )}
        </div>
      }
      placement="bottom"
    >
      <span className={CLASSE}>{pastille}</span>
    </Tooltip>
  );
};

export default EtatSynchro;
