import React, { useEffect, useState } from "react";
import { App } from "antd";
import { Check, Layers, Minus, Plus, Package, Trash2 } from "lucide-react";
import ImageArticle from "../../ImageArticle";
import { decomposerStock, getConditioningId, type ConditioningId } from "./conditioning";
import { symboleDevise } from "../../../devise";

export interface ConditionnementAppro {
  _id: ConditioningId;
  nom: string;
  facteur: number;
  contenu_nom?: string | null;
  contenu_nombre?: number | null;
  code_barre?: string | null;
}

export interface ArticleAppro {
  id: string;
  name: string;
  size: string;
  price: number;
  /** Stock du magasin disponible pour cet approvisionnement. */
  disponible: number;
  image?: string | null;
  categorie?: string;
  code_barre?: string | null;
  conditionnements: ConditionnementAppro[];
}

export interface LigneConditionnement {
  conditioningId: string;
  conditionedQuantity: number;
}

export interface QuantiteAppro {
  quantity: number;
  conditionconfig: LigneConditionnement[];
}

export type QuantitesAppro = Record<string, QuantiteAppro>;

const VIDE: QuantiteAppro = { quantity: 0, conditionconfig: [] };
const MIN_TOTAL = "La quantité totale doit être d'au moins 1. Retirez l'article pour l'enlever de la sélection.";
const nombre = (n: number) => Math.round(n).toLocaleString("fr-FR");

const facteurDe = (p: ArticleAppro, conditioningId: string) =>
  p.conditionnements.find((c) => getConditioningId(c._id) === conditioningId)?.facteur || 1;

/** Unités au total : unités au détail + conditionnements × facteur. */
export const totalUnites = (p: ArticleAppro, q: QuantiteAppro = VIDE) =>
  q.quantity + q.conditionconfig.reduce((s, c) => s + c.conditionedQuantity * facteurDe(p, c.conditioningId), 0);

/** « 2 Pack + 3 bouteille » : ce qui a été choisi, conditionnement par conditionnement. */
export const detailQuantite = (p: ArticleAppro, q: QuantiteAppro = VIDE) => {
  const parties = q.conditionconfig
    .filter((c) => c.conditionedQuantity > 0)
    .map((c) => {
      const cond = p.conditionnements.find((x) => getConditioningId(x._id) === c.conditioningId);
      return `${c.conditionedQuantity} ${cond?.nom ?? "?"}`;
    });
  if (q.quantity > 0) parties.push(`${q.quantity} ${p.size || "unité"}`);
  return parties.join(" + ");
};

/** Petit compteur − n + ; le nombre se tape aussi au clavier (validé à Entrée ou en sortant du champ). */
const Compteur: React.FC<{
  valeur: number;
  onValider: (n: number) => void;
  moinsDesactive?: boolean;
  plusDesactive?: boolean;
  libelle: string;
}> = ({ valeur, onValider, moinsDesactive, plusDesactive, libelle }) => {
  const [brouillon, setBrouillon] = useState(String(valeur));
  useEffect(() => setBrouillon(String(valeur)), [valeur]);
  const valider = () => {
    const n = parseInt(brouillon, 10);
    if (Number.isNaN(n) || n === valeur) setBrouillon(String(valeur));
    else onValider(Math.max(0, n));
  };
  const bouton =
    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-purple-950 text-white transition hover:bg-purple-900 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400";
  return (
    <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label={`Retirer 1 ${libelle}`} disabled={moinsDesactive} onClick={() => onValider(valeur - 1)} className={bouton}>
        <Minus size={13} strokeWidth={3} />
      </button>
      <input
        inputMode="numeric"
        aria-label={`Quantité ${libelle}`}
        value={brouillon}
        onChange={(e) => /^\d*$/.test(e.target.value) && setBrouillon(e.target.value)}
        onBlur={valider}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        onFocus={(e) => e.currentTarget.select()}
        className="h-7 w-10 min-w-0 rounded-lg border border-slate-200 bg-white text-center text-xs font-bold text-slate-900 outline-none focus:border-purple-950"
      />
      <button type="button" aria-label={`Ajouter 1 ${libelle}`} disabled={plusDesactive} onClick={() => onValider(valeur + 1)} className={bouton}>
        <Plus size={13} strokeWidth={3} />
      </button>
    </span>
  );
};

interface CarteProps {
  p: ArticleAppro;
  q?: QuantiteAppro;
  choisi: boolean;
  onBasculer: () => void;
  onUnites: (n: number) => void;
  onConditionnement: (conditioningId: string, n: number) => void;
}

/** Carte d'un article : même aspect que la vente, avec les quantités à envoyer quand il est choisi. */
const CarteAppro: React.FC<CarteProps> = ({ p, q = VIDE, choisi, onBasculer, onUnites, onConditionnement }) => {
  const rupture = p.disponible <= 0;
  const faible = !rupture && p.disponible <= 5;
  const total = totalUnites(p, q);
  const plein = total >= p.disponible;
  // L'unité mise d'office au clic disparaît au premier conditionnement ajouté.
  const uniteOffice = q.conditionconfig.length === 0 && q.quantity === 1 ? 1 : 0;
  const conds = p.conditionnements;
  const stockDetaille = decomposerStock(p.disponible, conds, p.size || "unité");

  return (
    <div
      role="button"
      tabIndex={rupture ? -1 : 0}
      aria-pressed={choisi}
      aria-disabled={rupture}
      onClick={() => !rupture && !choisi && onBasculer()}
      onKeyDown={(e) => {
        if (!rupture && !choisi && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onBasculer();
        }
      }}
      title={rupture ? "Rupture de stock" : p.name}
      className={`group relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-white text-start transition-all duration-200 ${
        rupture
          ? "cursor-not-allowed border border-slate-200 opacity-60"
          : choisi
            ? "border-2 border-purple-950 shadow-[0_6px_20px_rgba(59,7,100,0.18)]"
            : "cursor-pointer border border-slate-200 hover:-translate-y-0.5 hover:border-purple-300 hover:shadow-lg"
      }`}
    >
      {/* Image */}
      <span className={`relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden ${choisi ? "bg-purple-50" : "bg-slate-50"}`}>
        <ImageArticle
          src={p.image && p.image.startsWith("http") ? p.image : null}
          alt={p.name}
          className="h-full w-full object-contain p-1.5 transition-transform duration-300 group-hover:scale-105"
          classeVide="h-full w-full"
          tailleIcone={26}
        />
        {/* Coche : retire l'article quand il est choisi */}
        <button
          type="button"
          tabIndex={-1}
          aria-label={choisi ? `Retirer ${p.name}` : `Choisir ${p.name}`}
          onClick={(e) => {
            e.stopPropagation();
            if (!rupture) onBasculer();
          }}
          className={`absolute end-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 transition-all ${
            choisi ? "border-purple-950 bg-purple-950 text-white" : "border-slate-400 bg-white text-transparent shadow-md group-hover:border-purple-950 group-hover:text-purple-300"
          }`}
        >
          <Check size={13} strokeWidth={3.5} />
        </button>
        {/* Stock du magasin */}
        <span
          className={`absolute bottom-1.5 start-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm ${
            rupture ? "bg-red-600 text-white" : faible ? "bg-amber-400 text-amber-950" : "bg-white/95 text-emerald-700"
          }`}
          title={stockDetaille || undefined}
        >
          {rupture ? "Rupture" : `Stock ${nombre(p.disponible)}`}
        </span>
      </span>

      <span className="flex flex-1 flex-col gap-1 p-2">
        {p.categorie && <span className="truncate text-[9px] font-bold uppercase tracking-wide text-purple-900/60">{p.categorie}</span>}
        <span className="line-clamp-2 min-h-[2.4em] text-xs font-bold leading-tight text-slate-900">{p.name}</span>
        <span className="flex items-end justify-between gap-2">
          <span className="text-[13px] font-extrabold leading-none text-purple-950">
            {nombre(p.price)} <span className="text-[9px] font-bold">{symboleDevise()}</span>
          </span>
          {p.size && <span className="truncate text-[10px] text-slate-400">/ {p.size}</span>}
        </span>

        {!choisi && conds.length > 0 && (
          <span
            className="flex min-w-0 items-center gap-1 rounded bg-purple-50 px-1.5 py-0.5 text-[9px] font-bold text-purple-950"
            title={conds.map((c) => `${c.nom} ×${c.facteur}`).join(" · ")}
          >
            <Layers size={10} className="shrink-0" />
            <span className="truncate">{conds.map((c) => `${c.nom} ×${c.facteur}`).join(" · ")}</span>
          </span>
        )}

        {/* Quantités à envoyer */}
        {choisi && (
          <span className="mt-1 flex flex-col gap-1.5 border-t border-purple-100 pt-2" onClick={(e) => e.stopPropagation()}>
            <span className="flex items-center justify-between gap-1">
              <span className="min-w-0 truncate text-[11px] font-semibold text-slate-600">{p.size || "Unités"}</span>
              <Compteur
                libelle={p.size || "unité"}
                valeur={q.quantity}
                onValider={onUnites}
                moinsDesactive={q.quantity <= 0 || total <= 1}
                plusDesactive={plein}
              />
            </span>
            {conds.map((c) => {
              const id = getConditioningId(c._id);
              const n = q.conditionconfig.find((l) => l.conditioningId === id)?.conditionedQuantity ?? 0;
              return (
                <span key={id} className="flex items-center justify-between gap-1">
                  <span className="min-w-0 truncate text-[11px] font-semibold text-slate-600" title={`${c.nom} = ${c.facteur} ${p.size || "unités"}`}>
                    {c.nom} <span className="font-normal text-slate-400">×{c.facteur}</span>
                  </span>
                  <Compteur
                    libelle={c.nom}
                    valeur={n}
                    onValider={(v) => onConditionnement(id, v)}
                    moinsDesactive={n <= 0}
                    plusDesactive={total - uniteOffice + c.facteur > p.disponible}
                  />
                </span>
              );
            })}
            <span className="flex items-center justify-between gap-1 rounded-lg bg-purple-50 px-2 py-1 text-[11px] font-bold text-purple-950">
              <span className="flex items-center gap-1">
                <Package size={11} /> Total
              </span>
              <span>
                {nombre(total)} {p.size}
              </span>
            </span>
            {conds.length > 0 && q.conditionconfig.length > 0 && (
              <span className="truncate text-[10px] text-slate-400" title={detailQuantite(p, q)}>
                {detailQuantite(p, q)}
              </span>
            )}
            <button
              type="button"
              onClick={onBasculer}
              className="flex items-center justify-center gap-1 self-end rounded px-1.5 py-0.5 text-[11px] font-medium text-red-500 hover:bg-red-50"
            >
              <Trash2 size={11} /> Retirer
            </button>
          </span>
        )}
      </span>
    </div>
  );
};

interface GrilleProps {
  /** Articles de la page affichée (la pagination est faite par l'écran). */
  products: ArticleAppro[];
  selectedProducts: string[];
  toggleProductSelection: (productId: string) => void;
  productQuantities: QuantitesAppro;
  setProductQuantities: React.Dispatch<React.SetStateAction<QuantitesAppro>>;
}

/** Grille de l'approvisionnement : choix des articles et des quantités (unités et conditionnements). */
const GrilleApprovisionnement: React.FC<GrilleProps> = ({
  products,
  selectedProducts,
  toggleProductSelection,
  productQuantities,
  setProductQuantities,
}) => {
  const { message } = App.useApp();

  const changerUnites = (p: ArticleAppro, n: number) => {
    const q = productQuantities[p.id] ?? VIDE;
    const autres = totalUnites(p, q) - q.quantity;
    let unites = n;
    if (autres + unites > p.disponible) {
      unites = Math.max(0, p.disponible - autres);
      message.warning(`Stock disponible : ${nombre(p.disponible)} ${p.size || "unités"}.`);
    }
    if (autres + unites < 1) {
      message.warning(MIN_TOTAL);
      return;
    }
    setProductQuantities((prev) => ({ ...prev, [p.id]: { ...q, quantity: unites } }));
  };

  const changerConditionnement = (p: ArticleAppro, conditioningId: string, n: number) => {
    const q = productQuantities[p.id] ?? VIDE;
    const facteur = facteurDe(p, conditioningId);
    const actuel = q.conditionconfig.find((c) => c.conditioningId === conditioningId)?.conditionedQuantity ?? 0;
    // Au clic sur l'article, 1 unité est mise d'office : au premier
    // conditionnement elle disparaît (1 carton de 12 = 12 unités, pas 13).
    const unites = n > actuel && q.conditionconfig.length === 0 && q.quantity === 1 ? 0 : q.quantity;
    const autres = totalUnites(p, q) - q.quantity - actuel * facteur;
    let voulu = n;
    if (autres + unites + voulu * facteur > p.disponible) {
      voulu = Math.max(0, Math.floor((p.disponible - autres - unites) / facteur));
      const nom = p.conditionnements.find((c) => getConditioningId(c._id) === conditioningId)?.nom ?? "conditionnement";
      message.warning(`Stock insuffisant : ${nombre(p.disponible)} ${p.size || "unités"} disponibles (1 ${nom} = ${facteur}).`);
      if (voulu === actuel) return;
    }
    if (autres + unites + voulu * facteur < 1) {
      message.warning(MIN_TOTAL);
      return;
    }
    const lignes = q.conditionconfig.some((c) => c.conditioningId === conditioningId)
      ? q.conditionconfig.map((c) => (c.conditioningId === conditioningId ? { ...c, conditionedQuantity: voulu } : c))
      : [...q.conditionconfig, { conditioningId, conditionedQuantity: voulu }];
    setProductQuantities((prev) => ({
      ...prev,
      [p.id]: { quantity: unites, conditionconfig: lignes.filter((c) => c.conditionedQuantity > 0) },
    }));
  };

  return (
    <div className="grid grid-cols-2 items-start gap-2.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
      {products.map((p) => (
        <CarteAppro
          key={p.id}
          p={p}
          q={productQuantities[p.id]}
          choisi={selectedProducts.includes(p.id)}
          onBasculer={() => toggleProductSelection(p.id)}
          onUnites={(n) => changerUnites(p, n)}
          onConditionnement={(id, n) => changerConditionnement(p, id, n)}
        />
      ))}
    </div>
  );
};

export default GrilleApprovisionnement;
