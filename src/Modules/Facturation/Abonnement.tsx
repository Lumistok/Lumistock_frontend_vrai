// Facturation > Abonnement : forfait actuel, statut, renouvellement, cartes des forfaits.
import React, { useState } from "react";
import { App, Button } from "antd";
import { Wallet } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { ErreurApi, Facture, Periode, Plan } from "./api";
import { useForfaits, useVueAbonnement } from "./hooks";
import { CartesForfaits } from "./CartesForfaits";
import { CarteAbonnement } from "./CarteAbonnement";
import { DialogueForfait } from "./DialogueForfait";
import { DialogueRecharge } from "./DialogueRecharge";
import { messageApi } from "./erreurs";
import { useBt } from "./useBt";
import { nomForfait } from "./nomForfait";
import { BASE_FACTURATION, ChargementPage, ErreurChargement, PageFacturation } from "./ui";

interface Choix {
  plan: Plan;
  periode: Periode;
  mode: "subscribe" | "upgrade";
}

const Abonnement: React.FC = () => {
  const bt = useBt();
  const navigate = useNavigate();
  const { notification } = App.useApp();
  const vue = useVueAbonnement();
  const forfaits = useForfaits();
  const [choix, setChoix] = useState<Choix | null>(null);
  const [recharge, setRecharge] = useState<{ manque?: number; apres?: Choix } | null>(null);

  const plans = forfaits.data?.length ? forfaits.data : vue.data?.plans ?? [];

  const creditInsuffisant = (e: ErreurApi) => {
    const apres = choix;
    setChoix(null);
    // Manque annoncé par le serveur ; à défaut, la différence connue ici.
    const manque =
      e.missing_micros ?? (e.required_micros !== null && e.balance_micros !== null ? Math.max(0, e.required_micros - e.balance_micros) : undefined);
    setRecharge({ manque, apres: apres ?? undefined });
  };

  const reussi = (facture: Facture | null) => {
    setChoix(null);
    notification.success({
      message: bt("billing.confirm.notif_title"),
      description: facture?.number ? bt("billing.confirm.notif_invoice", { number: facture.number }) : undefined,
      btn: (
        <Button size="small" onClick={() => navigate(`${BASE_FACTURATION}/factures`)}>
          {bt("billing.confirm.see_invoices")}
        </Button>
      ),
    });
  };

  return (
    <PageFacturation
      icone={<Wallet size={22} />}
      titre={bt("billing.sub.page_title")}
      description={bt("billing.sub.page_desc")}
    >
      {vue.isLoading ? (
        <ChargementPage />
      ) : vue.isError || !vue.data ? (
        <ErreurChargement message={messageApi(bt, vue.error)} onRetry={() => vue.refetch()} />
      ) : (
        <>
          <CarteAbonnement vue={vue.data} onRecharger={(manque) => setRecharge({ manque })} />
          {forfaits.isError && !plans.length ? (
            <ErreurChargement message={messageApi(bt, forfaits.error)} onRetry={() => forfaits.refetch()} />
          ) : forfaits.isLoading && !plans.length ? (
            <ChargementPage />
          ) : (
            <CartesForfaits plans={plans} vue={vue.data} onChoisir={(plan, periode, mode) => setChoix({ plan, periode, mode })} />
          )}
        </>
      )}

      {choix && vue.data && (
        <DialogueForfait
          key={`${choix.plan.code}-${choix.periode}-${choix.mode}`}
          {...choix}
          vue={vue.data}
          onClose={() => setChoix(null)}
          onCreditInsuffisant={creditInsuffisant}
          onReussi={reussi}
        />
      )}
      {recharge && (
        <DialogueRecharge
          manqueMicros={recharge.manque}
          pourPlan={recharge.apres ? nomForfait(recharge.apres.plan.code, recharge.apres.plan.name, bt) : undefined}
          onClose={() => setRecharge(null)}
          onReessayer={
            recharge.apres
              ? () => {
                  const c = recharge.apres as Choix;
                  setRecharge(null);
                  setChoix(c);
                }
              : undefined
          }
          libelleReessayer={recharge.apres ? bt("billing.topup.retry_plan", { plan: nomForfait(recharge.apres.plan.code, recharge.apres.plan.name, bt) }) : undefined}
        />
      )}
    </PageFacturation>
  );
};

export default Abonnement;
