// Abonnements des magasins (tableau de bord du staff) : ce que rapporte Lumistok.
// Revenu mensuel récurrent, abonnés payants, essais, retards ; revenus d'abonnement
// sur 12 mois ; magasins par statut ; abonnés par forfait ; essais à relancer.
import React, { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AlarmClock, BadgeDollarSign, CheckCircle2, CircleAlert, CircleDashed, CircleOff, Hourglass, Layers, Repeat, UsersRound, XCircle,
} from "lucide-react";
import { fetchVueAbonnements, type StatutAbonnement, type VueAbonnements } from "./api";
import { Barre, Carte, Evolution, MessageVide, Squelette } from "../../dashboard/ui";
import { COULEURS, formatNombre, variation } from "../../dashboard/theme";
import Camembert from "../../dashboard/Camembert";
import { Bulle, Legende } from "../../admin/Dashboard/onglets/communs";
import useLargeur from "../../../hooks/useLargeur";

const MICROS = 1_000_000;
const nombreUsd = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** « 1 234,50 USD » (montants en micros de dollar). */
const usd = (micros: number) => `${nombreUsd.format(micros / MICROS)} USD`;
/** Axe : « 0 », « 250 », « 1,2 k ». */
const usdCompact = (micros: number) => {
  const v = micros / MICROS;
  return Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} k` : v.toLocaleString("fr-FR", { maximumFractionDigits: 0 });
};
const libelleMois = (cle: string, long = false) =>
  new Date(`${cle}-01T00:00:00`).toLocaleDateString("fr-FR", long ? { month: "long", year: "numeric" } : { month: "short" });

const TYPES = [
  { cle: "subscribe", libelle: "Nouveaux abonnements", couleur: COULEURS.serie1 },
  { cle: "renewal", libelle: "Renouvellements", couleur: COULEURS.serie3 },
  { cle: "upgrade", libelle: "Mises à niveau", couleur: COULEURS.serie2 },
] as const;

const STATUTS: Record<StatutAbonnement, { libelle: string; couleur: string; icone: React.ReactNode }> = {
  active: { libelle: "Abonnés payants", couleur: COULEURS.bon, icone: <CheckCircle2 size={15} /> },
  trial: { libelle: "En essai gratuit", couleur: COULEURS.serie4, icone: <CircleDashed size={15} /> },
  past_due: { libelle: "Paiement en retard", couleur: COULEURS.attention, icone: <CircleAlert size={15} /> },
  expired: { libelle: "Expirés", couleur: COULEURS.critique, icone: <XCircle size={15} /> },
  aucun: { libelle: "Sans abonnement", couleur: "#cbd5e1", icone: <CircleOff size={15} /> },
};

// ---------------------------------------------------------------- tuiles
const Tuile: React.FC<{ titre: string; valeur: string; detail?: React.ReactNode; icone: React.ReactNode; alerte?: boolean }> = ({
  titre, valeur, detail, icone, alerte,
}) => (
  <div className={`flex min-w-0 flex-col gap-2 rounded-2xl border p-4 shadow-sm ${alerte ? "border-amber-200 bg-amber-50/60" : "border-purple-100/70 bg-white"}`}>
    <div className="flex items-start justify-between gap-2">
      <p className="text-xs font-medium leading-snug text-slate-500 sm:text-sm">{titre}</p>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${alerte ? "bg-amber-100 text-amber-800" : "bg-purple-50 text-purple-950"}`}>{icone}</span>
    </div>
    <p className="break-words text-xl font-bold tabular-nums text-slate-900 sm:text-2xl">{valeur}</p>
    {detail && <div className="text-xs leading-snug text-slate-500">{detail}</div>}
  </div>
);

const Tuiles: React.FC<{ d: VueAbonnements }> = ({ d }) => {
  const k = d.kpis;
  return (
    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
      <Tuile
        titre="Revenu mensuel récurrent"
        valeur={usd(k.mrr_micros)}
        icone={<BadgeDollarSign size={17} />}
        detail={<>soit {usd(k.arr_micros)} par an · abonnements annuels ramenés au mois</>}
      />
      <Tuile
        titre="Abonnés payants"
        valeur={formatNombre(k.abonnes_payants)}
        icone={<UsersRound size={17} />}
        detail={
          <>
            sur {formatNombre(k.magasins)} magasin(s)
            {k.resiliations_programmees > 0 && <> · <span className="font-medium text-amber-800">{formatNombre(k.resiliations_programmees)} ne renouvelleront pas</span></>}
          </>
        }
      />
      <Tuile
        titre="Essais gratuits en cours"
        valeur={formatNombre(k.essais)}
        icone={<Hourglass size={17} />}
        detail={k.essais_fin_proche > 0 ? <span className="font-medium text-purple-900">{formatNombre(k.essais_fin_proche)} se terminent dans 7 jours</span> : "aucun ne se termine dans 7 jours"}
      />
      <Tuile
        titre="Paiements en retard"
        valeur={formatNombre(k.en_retard)}
        icone={<AlarmClock size={17} />}
        alerte={k.en_retard > 0}
        detail={`${formatNombre(k.expires)} abonnement(s) expiré(s) · ${formatNombre(k.sans_abonnement)} magasin(s) sans abonnement`}
      />
    </div>
  );
};

// ---------------------------------------------------------------- revenus par mois
const Revenus: React.FC<{ d: VueAbonnements }> = ({ d }) => {
  const { ref, largeur } = useLargeur();
  const points = useMemo(
    () => d.revenus.map((r) => ({ ...r, total: r.subscribe + r.renewal + r.upgrade, axe: libelleMois(r.mois), titre: libelleMois(r.mois, true) })),
    [d],
  );
  const total12 = points.reduce((s, p) => s + p.total, 0);
  const k = d.kpis;
  const evolution = variation(k.revenu_mois_micros, k.revenu_mois_prec_micros);
  const etroit = largeur > 0 && largeur < 520;

  return (
    <Carte
      titre="Revenus d'abonnement"
      sousTitre={`12 derniers mois · factures payées · ${usd(total12)} au total`}
      icone={<Repeat size={18} />}
    >
      <div ref={ref} className="flex h-full flex-col">
        <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-2">
          <div>
            <p className="text-xs text-slate-500">Ce mois-ci</p>
            <p className="flex items-center gap-2 text-lg font-bold tabular-nums text-slate-900">
              {usd(k.revenu_mois_micros)} <Evolution valeur={evolution} />
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Recharges de crédit encaissées (30 j)</p>
            <p className="flex items-center gap-2 text-lg font-bold tabular-nums text-slate-900">
              {usd(k.recharges_30j_micros)} <Evolution valeur={variation(k.recharges_30j_micros, k.recharges_30j_prec_micros)} />
            </p>
          </div>
        </div>
        {total12 === 0 ? (
          <MessageVide texte="Aucune facture d'abonnement payée sur les 12 derniers mois : le graphique se remplira avec les premiers abonnements." />
        ) : (
          <>
            <Legende items={TYPES.map((t) => ({ couleur: t.couleur, libelle: t.libelle }))} />
            <div className="min-h-[260px] w-full flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={points} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap={etroit ? "18%" : "28%"}>
                  <CartesianGrid vertical={false} stroke={COULEURS.grille} />
                  <XAxis dataKey="axe" tickLine={false} axisLine={false} tick={{ fill: COULEURS.axe, fontSize: 11 }} interval={etroit ? 1 : 0} />
                  <YAxis tickLine={false} axisLine={false} width={44} tick={{ fill: COULEURS.axe, fontSize: 11 }} tickFormatter={usdCompact} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: "rgba(126,34,206,0.06)" }}
                    content={({ active, payload }) => {
                      const p = active && payload?.[0]?.payload;
                      if (!p) return null;
                      return (
                        <Bulle
                          titre={p.titre}
                          lignes={[
                            ...TYPES.map((t) => ({ couleur: t.couleur, libelle: t.libelle, valeur: usd(p[t.cle]) })),
                            { libelle: "Total", valeur: usd(p.total) },
                          ]}
                          note={p.nouveaux ? `${p.nouveaux} nouvel(s) abonné(s) payant(s)` : undefined}
                        />
                      );
                    }}
                  />
                  {TYPES.map((t, i) => (
                    <Bar key={t.cle} dataKey={t.cle} stackId="revenus" fill={t.couleur} stroke="#fff" strokeWidth={1}
                      radius={i === TYPES.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} maxBarSize={40} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>
    </Carte>
  );
};

// ---------------------------------------------------------------- statuts
const Statuts: React.FC<{ d: VueAbonnements }> = ({ d }) => {
  const total = d.statuts.reduce((s, x) => s + x.nombre, 0);
  // Payants = actifs ; les retards ont leur propre part.
  const ordre: StatutAbonnement[] = ["active", "trial", "past_due", "expired", "aucun"];
  const parts = ordre
    .map((s) => ({ s, n: d.statuts.find((x) => x.statut === s)?.nombre ?? 0 }))
    .map(({ s, n }) => ({ cle: s, libelle: STATUTS[s].libelle, valeur: n, couleur: STATUTS[s].couleur, texte: formatNombre(n), icone: STATUTS[s].icone }));
  return (
    <Carte titre="Magasins par abonnement" sousTitre="Situation actuelle de chaque magasin" icone={<Layers size={18} />}>
      {total === 0 ? <MessageVide texte="Aucun magasin." /> : <Camembert titre="Magasins par abonnement" pourcentages parts={parts} legendeSous={`${formatNombre(total)} magasin(s)`} />}
    </Carte>
  );
};

// ---------------------------------------------------------------- forfaits
const Forfaits: React.FC<{ d: VueAbonnements }> = ({ d }) => {
  const max = Math.max(0, ...d.forfaits.map((f) => f.abonnes));
  return (
    <Carte titre="Abonnés par forfait" sousTitre="Abonnés payants, mensuels et annuels, et revenu mensuel de chaque forfait" icone={<BadgeDollarSign size={18} />}>
      {d.forfaits.length === 0 ? (
        <MessageVide texte="Aucun abonné payant pour l'instant." />
      ) : (
        <div className="space-y-4">
          {d.forfaits.map((f) => (
            <Barre
              key={f.code}
              libelle={f.nom}
              valeur={f.abonnes}
              max={max}
              texteValeur={`${formatNombre(f.abonnes)} abonné(s)`}
              detail={`${formatNombre(f.mensuels)} mensuel(s) · ${formatNombre(f.annuels)} annuel(s) · ${usd(f.mrr_micros)} / mois`}
            />
          ))}
        </div>
      )}
    </Carte>
  );
};

// ---------------------------------------------------------------- essais à relancer
const EssaisARelancer: React.FC<{ d: VueAbonnements }> = ({ d }) => (
  <Carte titre="Essais à relancer" sousTitre="Essais gratuits qui se terminent dans les 7 jours" icone={<Hourglass size={18} />}>
    {d.essais_a_relancer.length === 0 ? (
      <MessageVide texte="Aucun essai ne se termine dans les 7 prochains jours." />
    ) : (
      <ul className="divide-y divide-slate-100">
        {d.essais_a_relancer.map((e) => (
          <li key={e.magasin_id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <Link to={`/superadmin/dashboard/magasin/view/${e.magasin_id}`} className="block truncate text-sm font-medium !text-slate-800 hover:underline">
                {e.nom || "Magasin sans nom"}
              </Link>
              {e.email && (
                <a href={`mailto:${e.email}`} className="block truncate text-xs !text-purple-900 hover:underline">{e.email}</a>
              )}
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${e.jours_restants <= 2 ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
              {e.jours_restants === 0 ? "aujourd'hui" : `${e.jours_restants} j`}
            </span>
          </li>
        ))}
      </ul>
    )}
  </Carte>
);

// ---------------------------------------------------------------- section
const AbonnementsCards: React.FC = () => {
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["staff-abonnements-vue"], queryFn: fetchVueAbonnements });
  return (
    <section aria-labelledby="titre-abonnements" className="flex flex-col gap-4 sm:gap-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="titre-abonnements" className="text-lg font-bold text-purple-950">Abonnements des magasins</h2>
          <p className="text-sm text-slate-500">Ce que rapporte Lumistok : forfaits, essais, retards et revenus</p>
        </div>
        <Link to="/superadmin/dashboard/abonnements" className="text-sm font-semibold !text-purple-900 hover:underline">Gérer les abonnements →</Link>
      </div>
      {isError && !data ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">
          Impossible de charger les abonnements.{" "}
          <button type="button" onClick={() => refetch()} className="font-semibold underline">Réessayer</button>
        </div>
      ) : isLoading || !data ? (
        <Squelette hauteur={320} />
      ) : (
        <>
          <Tuiles d={data} />
          <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-3">
            <div className="min-w-0 xl:col-span-2"><Revenus d={data} /></div>
            <Statuts d={data} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
            <Forfaits d={data} />
            <EssaisARelancer d={data} />
          </div>
        </>
      )}
    </section>
  );
};

export default AbonnementsCards;
