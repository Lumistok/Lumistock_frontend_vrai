// Confirmation d'une souscription ou d'un changement de forfait : montant exact
// débité du crédit et solde obtenu. Un refus 402 ouvre la recharge (par le parent).
import React, { useState } from "react";
import { App, Alert, Button, Modal, Skeleton } from "antd";
import { creditInsuffisant, type ErreurApi, type Facture, type Periode, type Plan, type VueAbonnement } from "./api";
import { useDevisChangement, useSouscrire } from "./hooks";
import { messageApi } from "./erreurs";
import { prixPlan } from "./logique";
import { useBt } from "./useBt";
import { nomForfait } from "./nomForfait";
import { useMontants } from "./useMontants";
import { Valeur } from "./ui";

export interface PropsForfait {
  plan: Plan;
  periode: Periode;
  mode: "subscribe" | "upgrade";
  vue: VueAbonnement;
  onClose: () => void;
  /** Crédit insuffisant : le parent ferme cette fenêtre et ouvre la recharge. */
  onCreditInsuffisant: (e: ErreurApi) => void;
  onReussi: (facture: Facture | null) => void;
}

const Ligne: React.FC<{ libelle: string; children: React.ReactNode; fort?: boolean }> = ({ libelle, children, fort }) => (
  <div className={`flex items-start justify-between gap-3 py-2 ${fort ? "font-semibold text-slate-900" : "text-slate-600"}`}>
    <span className="min-w-0">{libelle}</span>
    <span className="shrink-0 text-end">{children}</span>
  </div>
);

export const DialogueForfait: React.FC<PropsForfait> = ({ plan, periode, mode, vue, onClose, onCreditInsuffisant, onReussi }) => {
  const bt = useBt();
  const m = useMontants();
  const { message } = App.useApp();
  const souscrire = useSouscrire();
  const [erreur, setErreur] = useState("");
  const devis = useDevisChangement(plan.code, periode, mode === "upgrade");
  const taux = vue.fx?.usd_to_xaf ?? null;

  const charge = mode === "upgrade" ? devis.data?.charge_micros ?? null : prixPlan(plan, periode);
  const solde = vue.balance_micros;
  const apres = charge === null ? null : solde - charge;
  const manque = charge !== null && apres !== null && apres < 0 ? -apres : 0;
  const periodeTexte = bt(periode === "yearly" ? "billing.period.yearly_lower" : "billing.period.monthly_lower");
  const sameplanAnnuel = mode === "upgrade" && vue.subscription?.plan_code === plan.code;

  const titre =
    mode === "subscribe"
      ? bt("billing.confirm.title_subscribe", { plan: nomForfait(plan.code, plan.name, bt) })
      : sameplanAnnuel
        ? bt("billing.confirm.title_yearly", { plan: nomForfait(plan.code, plan.name, bt) })
        : bt("billing.confirm.title_upgrade", { plan: nomForfait(plan.code, plan.name, bt) });

  const confirmer = async () => {
    setErreur("");
    try {
      const facture = await souscrire.mutateAsync({ plan: plan.code, periode, mode });
      message.success(bt(mode === "subscribe" ? "billing.confirm.done_subscribe" : "billing.confirm.done_upgrade", { plan: nomForfait(plan.code, plan.name, bt) }));
      onReussi(facture);
    } catch (e) {
      const c = creditInsuffisant(e);
      if (c) {
        onCreditInsuffisant(c);
        return;
      }
      setErreur(messageApi(bt, e));
    }
  };

  const attenteDevis = mode === "upgrade" && devis.isLoading;

  return (
    <Modal
      open
      onCancel={souscrire.isPending ? undefined : onClose}
      title={titre}
      footer={null}
      centered
      width={480}
      styles={{ body: { maxHeight: "calc(100dvh - 160px)", overflowY: "auto" } }}
    >
      <div className="flex flex-col gap-3">
        <p className="m-0 text-sm text-slate-600">
          {mode === "subscribe"
            ? bt("billing.confirm.text_subscribe", { plan: nomForfait(plan.code, plan.name, bt), period: periodeTexte })
            : sameplanAnnuel
              ? bt("billing.confirm.text_yearly", { plan: nomForfait(plan.code, plan.name, bt) })
              : bt("billing.confirm.text_upgrade", { plan: nomForfait(plan.code, plan.name, bt), period: periodeTexte })}
        </p>

        {attenteDevis ? (
          <Skeleton active paragraph={{ rows: 3 }} title={false} />
        ) : mode === "upgrade" && devis.isError ? (
          <Alert
            type="error"
            showIcon
            message={messageApi(bt, devis.error)}
            action={
              <Button size="small" onClick={() => devis.refetch()}>
                {bt("billing.common.retry")}
              </Button>
            }
          />
        ) : (
          charge !== null && (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 px-3 text-sm">
              <Ligne libelle={bt("billing.confirm.debit")} fort>
                <Valeur>{m.usd(charge)}</Valeur>
                {m.environ(charge, taux) && <div className="text-xs font-normal text-slate-500">{m.environ(charge, taux)}</div>}
              </Ligne>
              <Ligne libelle={bt("billing.confirm.balance_now")}>
                <Valeur>{m.usd(solde)}</Valeur>
              </Ligne>
              <Ligne libelle={bt("billing.confirm.balance_after")} fort>
                <Valeur className={apres !== null && apres < 0 ? "text-red-600" : ""}>{m.usd(apres ?? 0)}</Valeur>
              </Ligne>
            </div>
          )
        )}

        {mode === "upgrade" && !attenteDevis && !devis.isError && (
          <p className="m-0 text-xs text-slate-500">{bt("billing.confirm.upgrade_note")}</p>
        )}
        {manque > 0 && <Alert type="warning" showIcon message={bt("billing.confirm.short", { missing: m.iso(m.usd(manque)) })} />}
        {erreur && <Alert type="error" showIcon message={erreur} />}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button onClick={onClose} disabled={souscrire.isPending}>
            {bt("billing.common.cancel")}
          </Button>
          <Button type="primary" size="large" loading={souscrire.isPending} disabled={charge === null || attenteDevis} onClick={confirmer}>
            {charge !== null
              ? bt("billing.confirm.pay", { amount: m.iso(m.usd(charge)) })
              : bt("billing.common.confirm")}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
