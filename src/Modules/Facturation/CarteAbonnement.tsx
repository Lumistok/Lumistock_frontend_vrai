// Carte « Votre abonnement » : forfait, statut, renouvellement, crédit, résiliation.
import React, { useState } from "react";
import { Alert, App, Button, Modal, Tag } from "antd";
import { CreditCard } from "lucide-react";
import type { VueAbonnement } from "./api";
import { useAnnuler, useReprendre } from "./hooks";
import { messageApi } from "./erreurs";
import { aForfaitPayant, finDeGrace, joursRestants } from "./logique";
import { InterrupteurRenouvellement } from "./InterrupteurRenouvellement";
import { useBt } from "./useBt";
import { nomForfait } from "./nomForfait";
import { useMontants } from "./useMontants";
import { Cadre, Valeur } from "./ui";

interface Props {
  vue: VueAbonnement;
  onRecharger: (manqueMicros?: number) => void;
}

const COULEURS = { trial: "blue", active: "green", past_due: "orange", expired: "red" } as const;

export const CarteAbonnement: React.FC<Props> = ({ vue, onRecharger }) => {
  const bt = useBt();
  const m = useMontants();
  const { message } = App.useApp();
  const annuler = useAnnuler();
  const reprendre = useReprendre();
  const [confirmation, setConfirmation] = useState(false);
  const sub = vue.subscription;
  const statut = sub?.status ?? null;
  const taux = vue.fx?.usd_to_xaf ?? null;
  const codeForfait = vue.plan?.code ?? sub?.plan_code ?? (statut === "trial" ? "trial" : null);
  const nomAffiche = codeForfait || vue.plan?.name ? nomForfait(codeForfait, vue.plan?.name, bt) : bt("billing.sub.no_plan");
  const fin = sub?.current_period_end ?? null;
  const renouv = vue.next_renewal;
  const paye = aForfaitPayant(sub);
  const annule = !!sub?.cancel_at_period_end;
  const jours = joursRestants(fin);
  const manque = renouv && renouv.enough_credit === false && renouv.amount_micros ? Math.max(0, renouv.amount_micros - vue.balance_micros) : 0;

  const lancerAnnulation = async () => {
    try {
      await annuler.mutateAsync();
      setConfirmation(false);
      message.success(bt("billing.sub.cancel_done"));
    } catch (e) {
      message.error(messageApi(bt, e));
    }
  };
  const reprendreAbo = async () => {
    try {
      await reprendre.mutateAsync();
      message.success(bt("billing.sub.resume_done"));
    } catch (e) {
      message.error(messageApi(bt, e));
    }
  };

  return (
    <Cadre
      titre={bt("billing.sub.title")}
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          {statut && <Tag color={COULEURS[statut]} className="!m-0">{bt(`billing.status.${statut}`)}</Tag>}
          {paye && annule && <Tag color="gold" className="!m-0">{bt("billing.status.canceling")}</Tag>}
        </div>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-3">
          <div>
            <p className="m-0 text-xl font-bold text-purple-950">{nomAffiche}</p>
            {paye && sub?.period && <p className="m-0 text-sm text-slate-500">{bt(sub.period === "yearly" ? "billing.sub.billed_yearly" : "billing.sub.billed_monthly")}</p>}
          </div>

          {statut === "trial" && (
            <Alert
              type={jours <= 5 ? "warning" : "info"}
              showIcon
              message={jours === 0 ? bt("billing.sub.trial_last") : bt("billing.sub.trial_left", { count: jours })}
              description={bt("billing.sub.trial_end", { date: m.dateLongue(fin) })}
            />
          )}
          {statut === "past_due" && sub && (
            <Alert
              type="error"
              showIcon
              message={bt("billing.sub.past_due_title")}
              description={bt("billing.sub.past_due_text", { deadline: m.dateLongue(finDeGrace(sub)) })}
              action={
                <Button size="small" type="primary" onClick={() => onRecharger(manque || undefined)}>
                  {bt("billing.credit.top_up")}
                </Button>
              }
            />
          )}
          {statut === "expired" && (
            <Alert type="error" showIcon message={bt("billing.sub.expired_title")} description={bt("billing.sub.expired_text", { date: m.dateLongue(fin) })} />
          )}
          {statut === "active" && (
            <div className="text-sm text-slate-700">
              {annule ? (
                <p className="m-0">{bt("billing.sub.cancel_pending", { date: m.dateLongue(fin) })}</p>
              ) : sub?.auto_renew ? (
                <p className="m-0">
                  {renouv?.amount_micros != null
                    ? bt("billing.sub.renews_on", {
                        date: m.dateLongue(renouv.date ?? fin),
                        amount: m.iso([m.usd(renouv.amount_micros), m.environ(renouv.amount_micros, taux)].filter(Boolean).join(" - ")),
                      })
                    : bt("billing.sub.renews_on_plain", { date: m.dateLongue(renouv?.date ?? fin) })}
                </p>
              ) : (
                <p className="m-0">{bt("billing.sub.ends_on", { date: m.dateLongue(fin) })}</p>
              )}
            </div>
          )}
          {paye && manque > 0 && !annule && sub?.auto_renew && statut === "active" && (
            <Alert
              type="warning"
              showIcon
              message={bt("billing.sub.renew_short", { missing: m.iso(m.usd(manque)) })}
              action={
                <Button size="small" onClick={() => onRecharger(manque)}>
                  {bt("billing.credit.top_up")}
                </Button>
              }
            />
          )}

          {paye && (
            <div className="flex flex-wrap gap-2 pt-1">
              {annule ? (
                <Button onClick={reprendreAbo} loading={reprendre.isPending}>
                  {bt("billing.sub.resume")}
                </Button>
              ) : (
                <Button danger onClick={() => setConfirmation(true)}>
                  {bt("billing.sub.cancel")}
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4 rounded-lg bg-slate-50 p-4">
          <div>
            <p className="m-0 flex items-center gap-1.5 text-sm text-slate-500">
              <CreditCard size={15} /> {bt("billing.credit.available")}
            </p>
            <p className="m-0 mt-1">
              <Valeur className="text-xl font-bold text-purple-950">{m.usd(vue.balance_micros)}</Valeur>
            </p>
            {m.environ(vue.balance_micros, taux) && <p className="m-0 text-xs text-slate-500">{m.environ(vue.balance_micros, taux)}</p>}
            <Button className="mt-2" onClick={() => onRecharger()}>
              {bt("billing.credit.top_up")}
            </Button>
          </div>
          <InterrupteurRenouvellement abonnement={sub} />
        </div>
      </div>

      <Modal
        open={confirmation}
        onCancel={() => setConfirmation(false)}
        title={bt("billing.sub.cancel_title")}
        centered
        footer={null}
        width={480}
      >
        <div className="flex flex-col gap-3">
          <p className="m-0 text-sm text-slate-700">{bt("billing.sub.cancel_text", { plan: nomAffiche, date: m.dateLongue(fin) })}</p>
          <ul className="m-0 list-disc ps-5 text-sm text-slate-600">
            <li>{bt("billing.sub.cancel_point_active", { date: m.dateLongue(fin) })}</li>
            <li>{bt("billing.sub.cancel_point_no_refund")}</li>
            <li>{bt("billing.sub.cancel_point_resume")}</li>
          </ul>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button onClick={() => setConfirmation(false)} disabled={annuler.isPending}>
              {bt("billing.sub.keep")}
            </Button>
            <Button danger type="primary" loading={annuler.isPending} onClick={lancerAnnulation}>
              {bt("billing.sub.cancel_confirm")}
            </Button>
          </div>
        </div>
      </Modal>
    </Cadre>
  );
};
