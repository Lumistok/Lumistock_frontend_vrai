// Cartes des forfaits (Starter, Pro, Gold) avec choix mensuel / annuel.
// Boutons : Souscrire (aucun forfait payant), Passer à ce forfait (montée) ;
// jamais de bouton vers un forfait inférieur (rétrogradation interdite).
import React, { useState } from "react";
import { Button, Segmented, Tag } from "antd";
import { Check } from "lucide-react";
import type { Periode, Plan, VueAbonnement } from "./api";
import { actionCarte, prixPlan } from "./logique";
import { useBt } from "./useBt";
import { nomForfait } from "./nomForfait";
import { useMontants } from "./useMontants";
import { Valeur } from "./ui";

interface Props {
  plans: Plan[];
  vue: VueAbonnement;
  onChoisir: (plan: Plan, periode: Periode, mode: "subscribe" | "upgrade") => void;
}

export const CartesForfaits: React.FC<Props> = ({ plans, vue, onChoisir }) => {
  const bt = useBt();
  const m = useMontants();
  const sub = vue.subscription;
  const [periode, setPeriode] = useState<Periode>(sub?.period === "yearly" ? "yearly" : "monthly");
  const taux = vue.fx?.usd_to_xaf ?? null;
  const payants = plans.filter((p) => p.active && p.code !== "trial" && p.price_monthly_micros > 0);

  return (
    <section aria-labelledby="titre-forfaits">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 id="titre-forfaits" className="m-0 text-base font-semibold text-purple-950">
          {bt("billing.plans.title")}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<Periode>
            value={periode}
            onChange={setPeriode}
            options={[
              { value: "monthly", label: bt("billing.period.monthly") },
              { value: "yearly", label: bt("billing.period.yearly") },
            ]}
          />
          <Tag color="green" className="!m-0">
            {bt("billing.plans.discount")}
          </Tag>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {payants.map((plan) => {
          const action = actionCarte(sub, plan, periode);
          const prix = prixPlan(plan, periode);
          const courant = sub?.plan_code === plan.code && (sub.status === "active" || sub.status === "past_due");
          const approx = m.environ(prix, taux);
          const parMois = periode === "yearly" ? Math.round(plan.price_yearly_micros / 12) : null;
          return (
            <article
              key={plan.code}
              className={`flex flex-col rounded-xl border p-4 ${courant ? "border-purple-950 bg-purple-50/40 ring-1 ring-purple-950" : "border-slate-200 bg-white"}`}
              aria-label={nomForfait(plan.code, plan.name, bt)}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="m-0 text-lg font-bold text-purple-950">{nomForfait(plan.code, plan.name, bt)}</h4>
                {courant && <Tag color="purple" className="!m-0">{bt("billing.plans.current")}</Tag>}
              </div>
              <div className="mb-1">
                <Valeur className="text-2xl font-bold text-slate-900">{m.usd(prix)}</Valeur>
                <span className="ms-1 text-sm text-slate-500">{bt(periode === "yearly" ? "billing.plans.per_year" : "billing.plans.per_month")}</span>
              </div>
              <p className="m-0 min-h-[2.5rem] text-xs text-slate-500">
                {approx}
                {parMois !== null && (
                  <>
                    {approx ? <br /> : null}
                    {bt("billing.plans.monthly_equiv", { amount: m.iso(m.usd(parMois)) })}
                  </>
                )}
              </p>
              <ul className="my-3 flex flex-1 list-none flex-col gap-1.5 p-0 text-sm text-slate-700">
                {plan.max_caissiers !== null && (
                  <li className="flex items-start gap-2">
                    <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                    {bt("billing.plans.cashiers", { count: plan.max_caissiers })}
                  </li>
                )}
                <li className="flex items-start gap-2">
                  <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                  {bt("billing.plans.all_features")}
                </li>
                {plan.priority_support && (
                  <li className="flex items-start gap-2">
                    <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                    {bt("billing.plans.priority_support")}
                  </li>
                )}
              </ul>

              {action === "subscribe" && (
                <Button type="primary" size="large" block onClick={() => onChoisir(plan, periode, "subscribe")}>
                  {bt("billing.plans.subscribe")}
                </Button>
              )}
              {action === "upgrade" && (
                <Button type="primary" size="large" block onClick={() => onChoisir(plan, periode, "upgrade")}>
                  {courant ? bt("billing.plans.switch_yearly") : bt("billing.plans.upgrade")}
                </Button>
              )}
              {action === "current" && (
                <p className="m-0 rounded-lg bg-purple-100 px-3 py-2 text-center text-sm font-semibold text-purple-950">
                  {bt("billing.plans.current_period", { period: bt(sub?.period === "yearly" ? "billing.period.yearly_lower" : "billing.period.monthly_lower") })}
                </p>
              )}
              {action === "lower" && <p className="m-0 text-xs leading-relaxed text-slate-500">{bt("billing.plans.lower_note")}</p>}
            </article>
          );
        })}
      </div>
    </section>
  );
};
