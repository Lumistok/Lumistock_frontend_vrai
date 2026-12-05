import React from "react";
import { Check, Layers } from "lucide-react";
import type { Conditioning } from "../index/NewDeliveryadmin";
import ImageArticle from "../../../ImageArticle";
import { symboleDevise } from "../../../../devise";

export interface ArticleVente {
  id: string;
  name: string;
  size: string;
  price: number;
  quantite_magasin: number;
  seuil_alerte?: number;
  selected: boolean;
  image?: string | null;
  categorie?: string;
  conditionnements?: Conditioning[];
}

interface ProductGridProps {
  /** Articles de la page affichée (la pagination est faite par l'écran). */
  products: ArticleVente[];
  selectedProducts: string[];
  toggleProductSelection: (productId: string) => void;
}

const nombre = (n: number) => Math.round(n).toLocaleString("fr-FR");

/** Carte d'un article à vendre : grande image, nom lisible, prix, stock, conditionnements. */
const CarteArticle: React.FC<{ p: ArticleVente; choisi: boolean; onBasculer: () => void }> = ({ p, choisi, onBasculer }) => {
  const rupture = p.quantite_magasin <= 0;
  const faible = !rupture && p.quantite_magasin <= Math.max(p.seuil_alerte ?? 0, 5);
  const conds = p.conditionnements ?? [];

  return (
    <button
      type="button"
      onClick={() => !rupture && onBasculer()}
      disabled={rupture}
      aria-pressed={choisi}
      title={rupture ? "Rupture de stock" : p.name}
      className={`group relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-white text-start transition-all duration-200 ${
        rupture
          ? "cursor-not-allowed border border-slate-200 opacity-60"
          : choisi
            ? "border-2 border-purple-950 shadow-[0_6px_20px_rgba(59,7,100,0.18)]"
            : "border border-slate-200 hover:-translate-y-0.5 hover:border-purple-300 hover:shadow-lg"
      }`}
    >
      {/* Image : grand cadre carré, l'article entier visible. */}
      <span className={`relative flex aspect-square w-full items-center justify-center overflow-hidden ${choisi ? "bg-purple-50" : "bg-slate-50"}`}>
        <ImageArticle
          src={p.image && p.image.startsWith("http") ? p.image : null}
          alt={p.name}
          className="h-full w-full object-contain p-1.5 transition-transform duration-300 group-hover:scale-105"
          classeVide="h-full w-full"
          tailleIcone={24}
        />
        {/* Coche de sélection */}
        <span
          className={`absolute end-1 top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 transition-all ${
            choisi ? "scale-100 border-purple-950 bg-purple-950 text-white" : "border-slate-400 bg-white text-transparent shadow-md group-hover:border-purple-950 group-hover:text-purple-300"
          }`}
        >
          <Check size={12} strokeWidth={3.5} />
        </span>
        {/* Stock */}
        <span
          className={`absolute bottom-1 start-1 rounded-full px-1.5 py-px text-[9px] font-bold shadow-sm ${
            rupture ? "bg-red-600 text-white" : faible ? "bg-amber-400 text-amber-950" : "bg-white/95 text-emerald-700"
          }`}
        >
          {rupture ? "Rupture" : `Stock ${nombre(p.quantite_magasin)}`}
        </span>
      </span>

      <span className="flex flex-1 flex-col gap-0.5 p-1.5">
        {p.categorie && (
          <span className="truncate text-[8px] font-bold uppercase tracking-wide text-purple-900/60">{p.categorie}</span>
        )}
        <span className="line-clamp-2 min-h-[2.4em] text-[11px] font-bold leading-tight text-slate-900">{p.name}</span>
        <span className="flex items-end justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-[12px] font-extrabold leading-none text-purple-950">
              {nombre(p.price)} <span className="text-[8px] font-bold">{symboleDevise()}</span>
            </span>
            {p.size && <span className="mt-0.5 block truncate text-[9px] text-slate-400">/ {p.size}</span>}
          </span>
        </span>
        {/* Conditionnements sur une seule ligne : les cartes d'une rangée gardent la même hauteur. */}
        {conds.length > 0 && (
          <span className="flex min-w-0 items-center gap-0.5 rounded bg-purple-50 px-1 py-0.5 text-[8px] font-bold text-purple-950" title={conds.map((c) => `${c.nom} ×${c.facteur}`).join(" · ")}>
            <Layers size={9} className="shrink-0" />
            <span className="truncate">{conds.map((c) => `${c.nom} ×${c.facteur}`).join(" · ")}</span>
          </span>
        )}
      </span>
    </button>
  );
};

// Grille de sélection des articles d'une vente. Les quantités se règlent à l'étape suivante.
const ProductGrid: React.FC<ProductGridProps> = ({ products, selectedProducts, toggleProductSelection }) => (
  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
    {products.map((p) => (
      <CarteArticle
        key={p.id}
        p={p}
        choisi={selectedProducts.includes(p.id)}
        onBasculer={() => toggleProductSelection(p.id)}
      />
    ))}
  </div>
);

export default ProductGrid;
