import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { InputNumber, Select, Tooltip } from "antd";
import { Minus, Plus, Trash2, Pencil, Package, RotateCcw } from "lucide-react";
import { useProductStore, prixDuConditionnement, type Conditioning, type SelectedProduct } from "./api/useProductStore";
import { contenuConditionnement, decomposerStock, getConditioningId } from "../../../approvisonnement/conditioning";
import { estCaissier } from "../../venteRole";
import ChoixNumeros from "../../../../../Modules/NumerosSerie/ChoixNumeros";
import ImageArticle from "../../../../ImageArticle";
import { symboleDevise, montantDevise } from "../../../../../devise";

interface ProductItemProps {
  id: string;
  image: string | null;
  title: string;
  price: number;
  quantity: number;
  quantite_magasin_initiale: number;
  total: number;
  conditionnements?: Conditioning[];
  conditionconfig: {
    selectedConditioning: Conditioning;
    conditionedQuantity: number;
    quantity: number;
  }[];
  /** Article suivi par numéro de série : on choisit les unités vendues. */
  suiviSerie?: boolean;
  numerosSerie?: string[];
}

const formatCFA = (value: number) => montantDevise(value || 0);

/** Un conditionnement de la vente (ex. 2 Palette) : quantité et prix, modifiable
 * pour cette vente seulement (palette à 1 500 pour l'un, 1 700 pour l'autre).
 * Le serveur refuse un prix sous le prix d'achat des unités contenues. */
export const LigneConditionnement: React.FC<{
  config: SelectedProduct["conditionconfig"][number];
  bloque: boolean;
  plusDesactive: boolean;
  onMoins: () => void;
  onPlus: () => void;
  onRetirer: () => void;
  onPrix: (prix: number | null) => void;
}> = ({ config, bloque, plusDesactive, onMoins, onPlus, onRetirer, onPrix }) => {
  const cond = config.selectedConditioning;
  const prixFiche = Number(cond.prix_conditionnement) || 0;
  const prix = prixDuConditionnement(config);
  const negocie = config.prixConditionnement != null && config.prixConditionnement !== prixFiche;
  const [edition, setEdition] = useState(false);
  const [brouillon, setBrouillon] = useState<number | null>(prix);

  const valider = () => {
    setEdition(false);
    if (brouillon == null || brouillon <= 0 || brouillon === prix) return;
    onPrix(brouillon === prixFiche ? null : brouillon);
  };

  return (
    <div className="mb-2 rounded-lg bg-purple-50 px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-slate-700">
          <Package size={13} className="shrink-0 text-purple-950" />
          <span className="truncate font-semibold">{cond.nom}</span>
          <span className="text-slate-400">({contenuConditionnement(cond)} u)</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={onMoins} aria-label={`Retirer 1 ${cond.nom}`}
            className="flex h-11 min-w-[44px] shrink-0 items-center justify-center sm:h-auto sm:min-w-0 rounded bg-orange-500 px-1.5 text-white hover:bg-orange-600">−</button>
          <span className="w-6 text-center font-semibold">{config.conditionedQuantity}</span>
          <button type="button" onClick={onPlus} disabled={plusDesactive} aria-label={`Ajouter 1 ${cond.nom}`}
            className="flex h-11 min-w-[44px] shrink-0 items-center justify-center sm:h-auto sm:min-w-0 rounded bg-emerald-600 px-1.5 text-white hover:bg-emerald-700 disabled:opacity-40">+</button>
          <button type="button" onClick={onRetirer}
            className="flex h-11 min-w-[44px] shrink-0 items-center justify-center sm:h-auto sm:min-w-0 ml-1 rounded p-0.5 text-red-600 hover:bg-red-600 hover:text-white" aria-label="Retirer le conditionnement">
            <Trash2 size={13} />
          </button>
        </span>
      </div>

      {/* Prix du conditionnement pour cette vente */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-purple-100 pt-1.5">
        {bloque ? (
          <span className="font-medium text-purple-950">{formatCFA(prix)} / {cond.nom}</span>
        ) : edition ? (
          <span className="flex items-center gap-1.5">
            <InputNumber<number>
              size="small"
              autoFocus
              min={1}
              value={brouillon}
              onChange={(v) => setBrouillon(v)}
              onPressEnter={valider}
              onBlur={valider}
              onKeyDown={(e) => e.key === "Escape" && (setBrouillon(prix), setEdition(false))}
              formatter={(v) => `${v ?? ""}`.replace(/\B(?=(\d{3})+(?!\d))/g, " ")}
              parser={(v) => Number((v ?? "").replace(/\s/g, "")) as number}
              addonAfter={`${symboleDevise()} / ${cond.nom}`}
              className="w-44"
            />
          </span>
        ) : (
          <Tooltip title={`Changer le prix du ${cond.nom} pour cette vente (prix de la fiche : ${formatCFA(prixFiche)})`}>
            <button
              type="button"
              onClick={() => { setBrouillon(prix); setEdition(true); }}
              className="flex min-h-[44px] items-center gap-1 font-medium text-purple-950 hover:underline sm:min-h-0"
            >
              {formatCFA(prix)} / {cond.nom} <Pencil size={13} />
            </button>
          </Tooltip>
        )}
        <span className="flex items-center gap-2">
          {negocie && !edition && (
            <>
              <span className="text-slate-400 line-through">{formatCFA(prixFiche)}</span>
              {!bloque && (
                <Tooltip title="Revenir au prix de la fiche">
                  <button type="button" onClick={() => onPrix(null)} aria-label="Revenir au prix de la fiche"
                    className="flex h-11 min-w-[44px] shrink-0 items-center justify-center sm:h-auto sm:min-w-0 rounded p-0.5 text-slate-500 hover:bg-white hover:text-purple-950">
                    <RotateCcw size={12} />
                  </button>
                </Tooltip>
              )}
            </>
          )}
          <span className="font-bold text-purple-950">{formatCFA(prix * config.conditionedQuantity)}</span>
        </span>
      </div>
    </div>
  );
};

// Ligne d'article de la vente : prix modifiable, quantité, conditionnements.
export const ProductItem: React.FC<ProductItemProps> = ({
  id,
  image,
  title,
  price,
  quantity,
  quantite_magasin_initiale,
  total,
  conditionnements = [],
  conditionconfig,
  suiviSerie = false,
  numerosSerie = [],
}) => {
  const { t } = useTranslation();
  const { updateUnitQuantity, removeProduct, addConditioning, updateConditionedQuantity, removeConditioning, updatePrice,
    updateConditioningPrice, setNumerosSerie } = useProductStore();

  const [conditioningToAdd, setConditioningToAdd] = useState<string | null>(null);
  const [conditioningQty, setConditioningQty] = useState("1");
  const [qtyInput, setQtyInput] = useState(String(quantity ?? 0));
  const [editingPrice, setEditingPrice] = useState(false);
  const [priceInput, setPriceInput] = useState(String(price || 0));

  useEffect(() => setQtyInput(String(quantity ?? 0)), [quantity]);

  const stock = Number(quantite_magasin_initiale) || 0;
  const unitsInConditionings = (conditionconfig ?? []).reduce(
    (sum, c) => sum + (Number(c.conditionedQuantity) || 0) * (c.selectedConditioning?.facteur || 1),
    0,
  );
  const totalUnits = unitsInConditionings + (quantity || 0);
  const maxUnits = Math.max(stock - unitsInConditionings, 0);
  const stockLow = stock > 0 && stock - totalUnits <= Math.max(2, stock * 0.1);
  // Ex. : « 2 Palette + 3 Pack + 4 u » pour lire le stock comme on le range.
  const stockDetaille = suiviSerie ? "" : decomposerStock(stock, conditionnements, "u");

  const setUnits = (value: number) => {
    const safe = Math.max(0, Math.min(value, maxUnits));
    updateUnitQuantity(id, safe);
    setQtyInput(String(safe));
  };

  const commitPrice = () => {
    const value = parseFloat(priceInput);
    if (!isNaN(value) && value >= 0) updatePrice(id, value);
    else setPriceInput(String(price || 0));
    setEditingPrice(false);
  };

  const handleAddConditioning = () => {
    if (!conditioningToAdd) return;
    addConditioning(id, conditioningToAdd, parseInt(conditioningQty) || 1);
    setConditioningToAdd(null);
    setConditioningQty("1");
  };

  const changeConditioned = (condId: string, delta: number) => {
    const config = conditionconfig.find((c) => getConditioningId(c.selectedConditioning._id) === condId);
    if (!config) return;
    updateConditionedQuantity(id, condId, Math.max(0, config.conditionedQuantity + delta));
  };


  return (
    <div className="rounded-xl border border-slate-200 bg-white p-2.5 transition-shadow hover:shadow-sm sm:p-3">
      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
        {/* Produit (toute la largeur sur mobile ; quantité et total passent dessous) */}
        <div className="flex w-full min-w-0 items-center gap-2.5 sm:w-auto sm:flex-1 sm:gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-purple-50 sm:h-12 sm:w-12">
            <ImageArticle src={image?.startsWith("http") ? image : null} className="max-h-8 max-w-8 object-contain sm:max-h-10 sm:max-w-10" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-800" title={title}>
              {title || t("admin.deliveries.product.unknown")}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              {estCaissier() ? (
                // Caissier : le prix du catalogue s'applique toujours.
                <span className="font-medium text-purple-950">{formatCFA(price)} / unité</span>
              ) : editingPrice ? (
                <input
                  type="number"
                  min={0}
                  value={priceInput}
                  onChange={(e) => setPriceInput(e.target.value)}
                  onBlur={commitPrice}
                  onKeyDown={(e) => e.key === "Enter" && commitPrice()}
                  autoFocus
                  className="w-24 rounded border border-purple-300 px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-purple-950"
                />
              ) : (
                <Tooltip title="Modifier le prix de vente pour cette vente">
                  <button
                    type="button"
                    onClick={() => { setPriceInput(String(price || 0)); setEditingPrice(true); }}
                    className="flex min-h-[44px] items-center gap-1 font-medium text-purple-950 hover:underline sm:min-h-0"
                  >
                    {formatCFA(price)} / unité <Pencil size={13} />
                  </button>
                </Tooltip>
              )}
              <span className="text-slate-300">•</span>
              <span className={stockLow ? "font-semibold text-amber-600" : ""}>
                Stock : {stock}
                {stockDetaille && <span className="text-slate-400"> ({stockDetaille})</span>}
              </span>
            </div>
          </div>
        </div>

        {/* Quantité et total : une ligne commune sous le produit sur mobile */}
        <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 sm:w-auto sm:flex-nowrap sm:justify-end sm:gap-3">
        {suiviSerie ? (
          <div className="flex h-8 items-center rounded-lg border border-purple-200 bg-purple-50 px-3 text-sm font-semibold text-purple-950">
            {`× ${numerosSerie.length}`}
          </div>
        ) : (
        <div className="flex shrink-0 items-center overflow-hidden rounded-lg border border-slate-200">
          <button type="button" onClick={() => setUnits((quantity || 0) - 1)} disabled={(quantity || 0) <= 0}
            className="flex h-11 w-11 shrink-0 items-center justify-center sm:h-8 sm:w-8 bg-orange-500 text-white transition hover:bg-orange-600 disabled:opacity-40"
            aria-label="Diminuer">
            <Minus size={14} />
          </button>
          <input
            type="number"
            min={0}
            value={qtyInput}
            onChange={(e) => setQtyInput(e.target.value)}
            onBlur={() => { const v = parseInt(qtyInput); if (isNaN(v)) setQtyInput(String(quantity)); else setUnits(v); }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className="h-11 w-12 shrink-0 sm:h-8 bg-white text-center text-sm font-semibold text-slate-800 outline-none"
            aria-label="Quantité"
          />
          <button type="button" onClick={() => setUnits((quantity || 0) + 1)} disabled={totalUnits >= stock}
            className="flex h-11 w-11 shrink-0 items-center justify-center sm:h-8 sm:w-8 bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-40"
            aria-label="Augmenter">
            <Plus size={14} />
          </button>
        </div>
        )}

        {/* Total de la ligne */}
        <div className="ml-auto flex min-w-0 items-center gap-2">
          <div className="min-w-0 text-right text-sm font-bold text-purple-950 sm:min-w-[110px]">{formatCFA(total)}</div>
          <Tooltip title={t("admin.deliveries.product.remove")}>
            <button type="button" onClick={() => removeProduct(id)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 bg-red-50 text-red-600 transition hover:bg-red-600 hover:text-white" aria-label="Retirer">
              <Trash2 size={16} />
            </button>
          </Tooltip>
        </div>
        </div>
      </div>

      {/* Numéros de série des unités vendues */}
      {suiviSerie && (
        <div className="mt-3 border-t border-dashed border-slate-200 pt-3">
          <p className="mb-1 text-xs font-semibold text-slate-600">Numéros de série vendus</p>
          <ChoixNumeros articleId={id} value={numerosSerie} onChange={(liste) => setNumerosSerie(id, liste)} />
          {numerosSerie.length === 0 && (
            <p className="mt-1 text-xs text-amber-700">Choisissez ou scannez au moins une unité.</p>
          )}
        </div>
      )}

      {/* Conditionnements */}
      {!suiviSerie && (conditionnements.length > 0 || conditionconfig.length > 0) && (
        <div className="mt-3 border-t border-dashed border-slate-200 pt-3">
          {conditionconfig.map((config) => {
            const condId = getConditioningId(config.selectedConditioning._id);
            return (
              <LigneConditionnement
                key={condId}
                config={config}
                bloque={estCaissier()}
                plusDesactive={totalUnits + config.selectedConditioning.facteur > stock}
                onMoins={() => changeConditioned(condId, -1)}
                onPlus={() => changeConditioned(condId, 1)}
                onRetirer={() => removeConditioning(id, condId)}
                onPrix={(prix) => updateConditioningPrice(id, condId, prix)}
              />
            );
          })}
          {conditionnements.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={conditioningToAdd}
                onChange={(val) => { setConditioningToAdd(val); setConditioningQty("1"); }}
                placeholder={t("admin.deliveries.product.addConditioning")}
                className="flex-1"
                size="small"
                options={conditionnements.map((c) => ({
                  label: `${c.nom} (${contenuConditionnement(c)} u) — ${formatCFA(c.prix_conditionnement)}`,
                  value: getConditioningId(c._id),
                }))}
              />
              {conditioningToAdd && (
                <>
                  <input type="number" min={1} value={conditioningQty} onChange={(e) => setConditioningQty(e.target.value)}
                    className="h-11 w-14 rounded border border-slate-300 px-1 text-xs sm:h-6" />
                  <button type="button" onClick={handleAddConditioning}
                    className="flex h-11 shrink-0 items-center gap-1 rounded bg-purple-950 sm:h-6 px-2 text-xs font-semibold text-white hover:bg-purple-900">
                    <Plus size={12} /> {t("admin.deliveries.product.add")}
                  </button>
                </>
              )}
            </div>
          )}
          {totalUnits > stock && (
            <p className="mt-1 text-xs text-red-500">{t("admin.deliveries.product.insufficientStock")}</p>
          )}
        </div>
      )}
    </div>
  );
};
