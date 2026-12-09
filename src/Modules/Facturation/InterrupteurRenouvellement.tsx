// Interrupteur « renouvellement automatique » : change tout de suite à l'écran,
// revient en arrière avec un message si le serveur refuse.
import React from "react";
import { App, Switch } from "antd";
import type { Abonnement } from "./api";
import { useRenouvellementAuto } from "./hooks";
import { messageApi } from "./erreurs";
import { aForfaitPayant } from "./logique";
import { useBt } from "./useBt";

export const InterrupteurRenouvellement: React.FC<{ abonnement: Abonnement | null }> = ({ abonnement }) => {
  const bt = useBt();
  const { message } = App.useApp();
  const mutation = useRenouvellementAuto((e) => message.error(messageApi(bt, e)));
  const paye = aForfaitPayant(abonnement);
  const annule = !!abonnement?.cancel_at_period_end;
  const actif = paye && !annule && !!abonnement?.auto_renew;

  return (
    <div className="flex items-start gap-3">
      <Switch
        checked={actif}
        disabled={!paye || annule}
        loading={mutation.isPending}
        onChange={(v) => mutation.mutate(v)}
        aria-labelledby="etiquette-renouvellement"
        className="mt-0.5 shrink-0"
      />
      <div className="min-w-0">
        <p id="etiquette-renouvellement" className="m-0 font-semibold text-slate-800">
          {bt("billing.autorenew.title")}
        </p>
        <p className="m-0 mt-0.5 text-sm text-slate-600">
          {!paye
            ? bt("billing.autorenew.not_available")
            : annule
              ? bt("billing.autorenew.canceled")
              : actif
                ? bt("billing.autorenew.on")
                : bt("billing.autorenew.off")}
        </p>
      </div>
    </div>
  );
};
