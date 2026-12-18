// Pastille d'état de la synchronisation, dans la barre du haut de
// l'application de bureau (VITE_DESKTOP) : écoute l'événement Tauri
// « sync-status » envoyé par le moteur de synchronisation Rust.
import { useEffect, useState } from "react";
import { Badge, Tooltip } from "antd";
import type { BadgeProps } from "antd";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";

type Etat = "online" | "offline" | "syncing" | "error";

interface EtatSynchronisation {
  state: Etat;
  last_sync?: string | null;
  pending?: number;
}

const AFFICHAGE: Record<Etat, { statut: BadgeProps["status"]; cle: string; defaut: string }> = {
  online: { statut: "success", cle: "desktop.online", defaut: "En ligne" },
  offline: { statut: "default", cle: "desktop.offline", defaut: "Hors ligne" },
  syncing: { statut: "processing", cle: "desktop.syncing", defaut: "Synchronisation…" },
  error: { statut: "error", cle: "desktop.error", defaut: "Erreur de synchronisation" },
};

const EtatSynchro = () => {
  const { t } = useTranslation();
  const [etat, setEtat] = useState<EtatSynchronisation | null>(null);

  useEffect(() => {
    let arreter: (() => void) | undefined;
    let fini = false;
    // Import dynamique : le paquet Tauri n'est chargé que dans l'application de bureau.
    import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<EtatSynchronisation>("sync-status", (evenement) => {
          if (evenement.payload && AFFICHAGE[evenement.payload.state]) setEtat(evenement.payload);
        }),
      )
      .then((desabonner) => {
        if (fini) desabonner();
        else arreter = desabonner;
      })
      .catch(() => {
        // Hors de Tauri (aperçu dans un navigateur) : pas de pastille.
      });
    return () => {
      fini = true;
      arreter?.();
    };
  }, []);

  if (!etat) return null;
  const affichage = AFFICHAGE[etat.state];
  const derniere =
    etat.last_sync && dayjs(etat.last_sync).isValid()
      ? t("desktop.lastSync", {
          date: dayjs(etat.last_sync).format("DD/MM/YYYY HH:mm"),
          defaultValue: "Dernière synchronisation : {{date}}",
        })
      : t("desktop.neverSynced", { defaultValue: "Pas encore synchronisé" });

  return (
    <Tooltip
      title={
        <div>
          <div>{derniere}</div>
          <div>
            {t("desktop.pending", {
              count: etat.pending ?? 0,
              defaultValue: "Modifications en attente : {{count}}",
            })}
          </div>
        </div>
      }
      placement="bottom"
    >
      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium whitespace-nowrap">
        <Badge status={affichage.statut} text={t(affichage.cle, { defaultValue: affichage.defaut })} />
      </span>
    </Tooltip>
  );
};

export default EtatSynchro;
