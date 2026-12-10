// Camembert des tableaux de bord : une répartition lue d'un coup d'œil.
//
// Règles (lisibilité et daltonisme) :
//  - 6 parts au plus : l'appelant regroupe le reste dans « Autres » ;
//  - un liseré blanc de 2 px sépare les parts ;
//  - la légende donne toujours le libellé, le nombre et le pourcentage :
//    la couleur n'est jamais la seule information ;
//  - le pourcentage s'écrit dans la part quand elle est assez grande,
//    en blanc ou en encre foncée selon le fond (contraste suffisant).
import React, { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Sector, Tooltip } from "recharts";
import type { PieSectorDataItem } from "recharts/types/polar/Pie";
import { COULEURS } from "./theme";
import useLargeur from "../../hooks/useLargeur";

// En dessous de cette largeur (px), la légende passe sous le camembert.
const LARGEUR_COTE_A_COTE = 430;

export interface PartCamembert {
  cle: string;
  libelle: string;
  valeur: number;
  couleur: string;
  /** Texte de la valeur dans la légende et l'infobulle (ex. « 12 », « 45 000 FCFA »). */
  texte: string;
  /** Icône devant le libellé (statuts : icône + libellé, jamais la couleur seule). */
  icone?: React.ReactNode;
}

interface Props {
  parts: PartCamembert[];
  /** Détache la plus grande part (mise en avant). */
  eclate?: boolean;
  /** Écrit le pourcentage dans les parts assez grandes. */
  pourcentages?: boolean;
  /** Ligne sous le camembert (ex. « 24 clients »). */
  legendeSous?: string;
  /** Libellé accessible de l'ensemble. */
  titre: string;
}

const ENCRE = COULEURS.texte;
// Fonds clairs : le pourcentage s'écrit en encre foncée, sinon en blanc.
const FONDS_CLAIRS = new Set(["#eb6834", "#1baf7a", "#fab219", "#0ca30c", "#94a3b8", "#cbd5e1", "#d8b4fe", "#c4a5e8"]);
const couleurTexte = (fond: string) => (FONDS_CLAIRS.has(fond.toLowerCase()) ? ENCRE : "#ffffff");

const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

const Camembert: React.FC<Props> = ({ parts, eclate = false, pourcentages = false, legendeSous, titre }) => {
  const visibles = parts.filter((p) => p.valeur > 0);
  const total = visibles.reduce((s, p) => s + p.valeur, 0);
  const [survol, setSurvol] = useState<number | null>(null);
  const { ref, largeur } = useLargeur();
  const coteACote = largeur >= LARGEUR_COTE_A_COTE;
  const seule = visibles.length === 1;
  // La plus grande part est détachée ; sans éclatement, la part survolée ressort légèrement.
  const indexEclate = eclate && !seule ? visibles.reduce((im, p, i, t) => (p.valeur > t[im].valeur ? i : im), 0) : -1;

  const forme = (props: PieSectorDataItem) => {
    const { cx = 0, cy = 0, midAngle = 0, innerRadius, outerRadius = 0, startAngle, endAngle, fill } = props;
    // Recharts ne donne pas le rang de la part : on le retrouve par sa clé.
    const i = visibles.findIndex((v) => v.cle === (props.payload as PartCamembert | undefined)?.cle);
    const decalage = i === indexEclate ? 10 : i === survol && !seule ? 4 : 0;
    const rad = (-midAngle * Math.PI) / 180;
    return (
      <Sector cx={cx + decalage * Math.cos(rad)} cy={cy + decalage * Math.sin(rad)} innerRadius={innerRadius}
        outerRadius={outerRadius} startAngle={startAngle} endAngle={endAngle} fill={fill}
        stroke="#ffffff" strokeWidth={seule ? 0 : 2} />
    );
  };

  const etiquette = (props: { cx?: number; cy?: number; midAngle?: number; outerRadius?: number; percent?: number; index?: number }) => {
    const { cx = 0, cy = 0, midAngle = 0, outerRadius = 0, percent = 0, index = 0 } = props;
    if (!pourcentages || percent < 0.07) return null;
    const decalage = index === indexEclate ? 10 : 0;
    const r = seule ? 0 : outerRadius * 0.6 + decalage;
    const rad = (-midAngle * Math.PI) / 180;
    const p = visibles[index];
    return (
      <text x={cx + r * Math.cos(rad)} y={cy + r * Math.sin(rad)} textAnchor="middle" dominantBaseline="central"
        fill={couleurTexte(p.couleur)} fontSize={seule ? 18 : 13} fontWeight={700} style={{ pointerEvents: "none" }}>
        {Math.round(percent * 100)} %
      </text>
    );
  };

  return (
    <div ref={ref} className={`flex items-center ${coteACote ? "flex-row gap-6" : "flex-col gap-4"}`}>
      <figure className="m-0 flex shrink-0 flex-col items-center" role="img"
        aria-label={`${titre} : ${visibles.map((p) => `${p.libelle} ${pct(p.valeur, total)} %`).join(", ")}`}>
        <div className="h-[176px] w-[176px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={visibles} dataKey="valeur" nameKey="libelle" cx="50%" cy="50%" outerRadius={eclate ? 74 : 80}
                startAngle={90} endAngle={-270} isAnimationActive={false}
                // Toutes les parts passent par « forme » (liseré, éclatement, survol).
                activeIndex={visibles.map((_, i) => i)} activeShape={forme}
                label={etiquette} labelLine={false}
                onMouseEnter={(_, i) => setSurvol(i)} onMouseLeave={() => setSurvol(null)}>
                {visibles.map((p) => <Cell key={p.cle} fill={p.couleur} />)}
              </Pie>
              <Tooltip content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as PartCamembert;
                return (
                  <div className="rounded-xl border border-slate-100 bg-white px-3 py-2 text-sm shadow-lg">
                    <p className="mb-0.5 flex items-center gap-1.5 text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.couleur }} />{p.libelle}
                    </p>
                    <p className="m-0 font-semibold tabular-nums text-slate-900">
                      {p.texte} <span className="font-normal text-slate-500">· {pct(p.valeur, total)} %</span>
                    </p>
                  </div>
                );
              }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
        {legendeSous && <figcaption className="mt-1 text-sm font-semibold text-slate-700">{legendeSous}</figcaption>}
      </figure>

      <ul className={`m-0 w-full min-w-0 flex-1 list-none space-y-2 p-0 ${coteACote ? "max-w-sm" : ""}`}>
        {visibles.map((p, i) => (
          <li key={p.cle} onMouseEnter={() => setSurvol(i)} onMouseLeave={() => setSurvol(null)}
            className={`flex items-center justify-between gap-3 rounded-lg px-2 py-1 text-sm transition-colors ${survol === i ? "bg-purple-50/70" : ""}`}>
            <span className="flex min-w-0 items-center gap-2 text-slate-700">
              {p.icone
                ? <span className="flex shrink-0" style={{ color: p.couleur }}>{p.icone}</span>
                : <span className="h-3 w-3 shrink-0 rounded-[3px]" style={{ background: p.couleur }} />}
              <span className="truncate">{p.libelle}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              <span className="font-semibold text-slate-900">{p.texte}</span>
              <span className="ml-1.5 inline-block w-10 text-right text-xs text-slate-400">{pct(p.valeur, total)} %</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default Camembert;
