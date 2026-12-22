import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { App, ConfigProvider, Input, Select, Spin } from "antd";
import { ArrowLeftOutlined, BarcodeOutlined } from "@ant-design/icons";
import { ShoppingCart, ArrowRight, Search, X, LayoutGrid, CheckCircle2 } from "lucide-react";

import ProductGrid, { type ArticleVente } from "../newdelivery/ProductGrid";
import CategoryCarousel from "../../approvisonnement/CategoryCarousel";
import Pagination from "../livraisonfinal/Pagination";
import ImageArticle from "../../../ImageArticle";
import { useProductSelection } from "../selectionproduct/Clients/api/useProductStore";
import PageTitle from "../../../PageTitle";
import images from "@/assets/no_data.png";
import { apiVente, cheminsVente, CLE_STOCK_VENTE, estCaissier, stockVendable } from "../venteRole";
import { useContexteCaisse } from "../../../../Modules/Caisse/hooks";
import OuvertureCaisse from "../../../../Modules/Caisse/pos/OuvertureCaisse";
import { useScanVente } from "../scanVente";
import IndicateurLecteur from "../../../../Modules/CodeBarre/IndicateurLecteur";
import AssocierCodeModal from "../../../../Modules/CodeBarre/AssocierCodeModal";
import { variantesSaisie } from "../../../../Modules/CodeBarre/detecteur";

const PURPLE_950 = "#3b0764";

export interface Conditioning {
  // Texte (API actuelle) ou { $oid } (ancienne API Mongo).
  _id: string | { $oid: string };
  nom: string;
  facteur: number;
  prix_conditionnement: number;
  prix_reference: number;
  economie: number;
  /** Palette faite de packs : nom et nombre du conditionnement contenu. */
  contenu_nom?: string | null;
  contenu_nombre?: number | null;
}

interface Product {
  _id: string;
  nom: string;
  prix: number;
  quantite_magasin: number;
  /** Stock du gérant (sous-magasin), à la place de celui du magasin. */
  quantite_livreur?: number;
  unite: string;
  image?: string;
  seuil_alerte?: number;
  conditionnements?: Conditioning[];
}

// 24 / 48 / 96 : rangées complètes de 8 cartes sur ordinateur (24 = 3 rangées, par défaut),
// de 6 sur tablette et de 3 ou 4 sur téléphone.
const TAILLES_PAGE = [24, 48, 96];
const CLE_TAILLE = "vente.articlesParPage";
type Tri = "stock" | "nom" | "prix_asc" | "prix_desc";

interface Category {
  _id: string;
  nom: string;
  produits: Product[];
}

const fetchCategories = async (
  sessionExpired: string,
  fetchError: string,
): Promise<Category[]> => {
  const token = localStorage.getItem("access_token");
  if (!token) throw new Error("No authentication token found");
  const response = await fetch(apiVente().stock, {
    cache: "no-store", // jamais une liste gardée par le navigateur
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });
  if (!response.ok)
    throw new Error(response.status === 401 ? sessionExpired : fetchError);
  return response.json();
};

// Étape 1 de la vente : choix des produits (les quantités se règlent à l'étape 2).
const ProductSelectionInner: React.FC = () => {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const navigate = useNavigate();

  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [itemsPerPage, setItemsPerPage] = useState(() => {
    const n = Number(localStorage.getItem(CLE_TAILLE));
    return TAILLES_PAGE.includes(n) ? n : 24;
  });
  // Tri (articles disponibles d'abord par défaut) et filtre « ma sélection ».
  const [tri, setTri] = useState<Tri>("stock");
  const [voirSelection, setVoirSelection] = useState(false);

  const {
    syncSelectedProductsWithIds,
    selectedProducts: panier,
    _hasHydrated,
  } = useProductSelection();
  // Caissier : on ne vend que caisse ouverte.
  const caissier = estCaissier();
  const chemins = cheminsVente();
  const { data: ctxCaisse, isLoading: chargementCaisse } =
    useContexteCaisse(caissier);
  // Sélection locale, initialisée avec le panier en cours (retour depuis l'étape 2).
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [initialise, setInitialise] = useState(false);
  useEffect(() => {
    if (_hasHydrated && !initialise) {
      setSelectedProducts(panier.map((p) => p.id));
      setInitialise(true);
    }
  }, [_hasHydrated, initialise, panier]);

  const sessionExpired = t("admin.deliveries.new.sessionExpired");
  const {
    data: categoriesData,
    isPending,
    error,
  } = useQuery<Category[], Error>({
    // Clé propre au compte (adresse du stock) et liste relue à chaque ouverture de la page :
    // un article créé ou approvisionné juste avant s'affiche sans actualiser.
    queryKey: [CLE_STOCK_VENTE, apiVente().stock],
    queryFn: () =>
      fetchCategories(
        sessionExpired,
        t("admin.deliveries.new.fetchingCategoriesError"),
      ),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (
      error?.message === "No authentication token found" ||
      error?.message === sessionExpired
    ) {
      localStorage.removeItem("access_token");
      navigate("/login");
    }
  }, [error, sessionExpired, navigate]);

  // Revenir en page 1 quand le filtre change (sinon page vide possible).
  useEffect(() => setCurrentPage(1), [selectedCategory, searchQuery, tri, voirSelection]);

  const categories = useMemo(
    () =>
      categoriesData
        ? [
            {
              id: "all",
              name: t("admin.deliveries.new.allProducts"),
              count: categoriesData.reduce((s, c) => s + c.produits.length, 0),
            },
            ...categoriesData.map((c) => ({
              id: c._id,
              name: c.nom,
              count: c.produits.length,
            })),
          ]
        : [],
    [categoriesData, t],
  );

  const filteredProducts = useMemo<ArticleVente[]>(() => {
    if (!categoriesData) return [];
    const source = selectedCategory
      ? categoriesData.filter((c) => c._id === selectedCategory)
      : categoriesData;
    const query = searchQuery.trim().toLowerCase();
    const liste = source
      .flatMap((cat) =>
        cat.produits.map((p) => ({
          id: p._id,
          name: p.nom,
          size: p.unite,
          price: p.prix,
          quantite_magasin: stockVendable(p),
          seuil_alerte: p.seuil_alerte,
          selected: selectedProducts.includes(p._id),
          image: p.image || null,
          categorie: cat.nom,
          conditionnements: p.conditionnements || [],
        })),
      )
      .filter((p) => !query || p.name.toLowerCase().includes(query))
      .filter((p) => !voirSelection || p.selected);
    const parNom = (a: ArticleVente, b: ArticleVente) => a.name.localeCompare(b.name, "fr", { numeric: true });
    return liste.sort((a, b) => {
      if (tri === "nom") return parNom(a, b);
      if (tri === "prix_asc") return a.price - b.price || parNom(a, b);
      if (tri === "prix_desc") return b.price - a.price || parNom(a, b);
      // Par défaut : articles disponibles d'abord, ruptures à la fin.
      return Number(b.quantite_magasin > 0) - Number(a.quantite_magasin > 0) || parNom(a, b);
    });
  }, [categoriesData, selectedCategory, searchQuery, selectedProducts, tri, voirSelection]);

  // Articles choisis (toutes catégories), pour la barre de sélection en bas.
  const articlesChoisis = useMemo(() => {
    const tous = new Map((categoriesData ?? []).flatMap((c) => c.produits).map((p) => [p._id, p]));
    return selectedProducts.map((id) => tous.get(id)).filter(Boolean) as Product[];
  }, [categoriesData, selectedProducts]);

  const page = Math.min(currentPage, Math.max(1, Math.ceil(filteredProducts.length / itemsPerPage)));
  const articlesPage = filteredProducts.slice((page - 1) * itemsPerPage, page * itemsPerPage);

  const toggleProductSelection = (productId: string) =>
    setSelectedProducts((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId],
    );

  const handleContinue = () => {
    if (selectedProducts.length === 0) {
      message.warning("Sélectionnez au moins un article.");
      return;
    }
    // Le panier suit exactement la sélection : les produits décochés en sortent.
    syncSelectedProductsWithIds(selectedProducts);
    navigate(chemins.finale);
  };

  // Lecteur de code-barres : l'article scanné entre dans la vente (étape 2) avec
  // la quantité 1, ou +1 s'il y est déjà ; on passe alors directement à l'étape 2.
  // Les produits cochés à la main avant le scan sont gardés.
  // Articles déjà ajoutés par scan : la synchronisation ne doit pas les retirer
  // si un deuxième scan arrive avant le changement de page.
  const ajoutesParScan = useRef(new Set<string>());
  const scan = useScanVente({
    avantAjout: () =>
      syncSelectedProductsWithIds([
        ...new Set([...selectedProducts, ...ajoutesParScan.current]),
      ]),
    apresAjout: (id) => {
      ajoutesParScan.current.add(id);
      navigate(chemins.finale);
    },
    actif: !caissier || !!ctxCaisse?.session,
  });

  const saisirCode = () => {
    const variantes = variantesSaisie(barcodeInput);
    setBarcodeInput("");
    if (variantes.length) scan.traiterScan({ code: variantes[0], variantes });
  };

  if (caissier && !chargementCaisse && ctxCaisse && !ctxCaisse.session) {
    return (
      <>
        <PageTitle>Nouvelle vente</PageTitle>
        <OuvertureCaisse nom={ctxCaisse.caissier.nom} />
      </>
    );
  }

  // isPending et non isLoading : hors ligne, la requête est en pause et isLoading est faux
  // alors que rien n'est chargé (la page annonçait « aucun article »).
  if (isPending || !_hasHydrated || (caissier && chargementCaisse)) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  if (
    error &&
    error.message !== "No authentication token found" &&
    error.message !== sessionExpired
  ) {
    return (
      <div className="py-8 text-center text-red-500">
        Erreur : {error.message}
      </div>
    );
  }

  const categorieActive = categories.find((c) => (selectedCategory ?? "all") === c.id);

  return (
    <>
      <PageTitle>Nouvelle vente</PageTitle>
      <div className="w-full min-h-screen rounded-lg bg-white pb-4">
        {/* Fil d'Ariane + étapes */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Link
              to={chemins.liste}
              // Couleur en style direct : le style global des liens écrase la classe bg-*.
              style={{ backgroundColor: PURPLE_950 }}
              className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold !text-white shadow-sm transition-opacity hover:opacity-90"
            >
              <ArrowLeftOutlined className="text-xs" />
              {chemins.libelleListe ?? t("sidebar.delivery")}
            </Link>
            <span className="font-bold text-gray-300">›</span>
            <span className="rounded-xl bg-gray-100 px-3 py-1.5 text-xs text-gray-500">Nouvelle vente</span>
          </div>
          {/* Étapes de la vente */}
          <ol className="hidden items-center gap-2 text-xs font-semibold sm:flex">
            <li className="flex items-center gap-1.5 text-purple-950">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-purple-950 text-[11px] text-white">1</span>
              Articles
            </li>
            <span className="h-px w-6 bg-slate-300" />
            <li className="flex items-center gap-1.5 text-slate-400">
              <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-slate-300 text-[11px]">2</span>
              Client et paiement
            </li>
          </ol>
        </div>

        <div className="px-4 pt-4 sm:px-6">
          <div className="text-[11px] font-bold uppercase tracking-wider text-purple-900/70 sm:hidden">Étape 1 sur 2</div>
          <h1 className="text-lg font-extrabold text-slate-900 sm:text-2xl">Choisissez les articles à vendre</h1>
          <p className="mt-0.5 hidden text-sm text-slate-500 sm:block">
            Touchez un article pour l'ajouter ; les quantités, le client et le paiement viennent à l'étape suivante.
          </p>

          {/* Recherche et lecteur de code-barres */}
          <div className="mt-4 grid grid-cols-[1fr_auto] gap-2 lg:grid-cols-[1fr_1fr_auto]">
            <Input
              size="large"
              allowClear
              placeholder="Rechercher un article par son nom"
              prefix={<Search size={17} className="text-slate-400" />}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="col-span-2 rounded-xl lg:col-span-1"
            />
            <div data-saisie-code-barre className="col-span-2 min-w-0 sm:col-span-1">
              <Input
                size="large"
                placeholder="Scanner ou taper un code-barre puis Entrée"
                prefix={<BarcodeOutlined className="text-purple-950" />}
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onPressEnter={(e) => {
                  e.preventDefault();
                  saisirCode();
                }}
                className="rounded-xl"
                allowClear
              />
            </div>
            {/* Lecteur USB : surtout sur ordinateur ; masqué sur téléphone pour laisser la place au champ. */}
            <div className="hidden sm:block">
              <IndicateurLecteur />
            </div>
          </div>

          {/* Catégories : bandeau qui défile, avec flèches quand elles ne tiennent pas toutes. */}
          <div className="mt-4">
            <CategoryCarousel
              categories={categories}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              grand
            />
          </div>

          <div>
            <section className="min-w-0 flex-1">
              {/* Titre de la liste, tri, filtre « ma sélection » */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-base font-bold text-slate-900">{categorieActive?.name ?? "Tous les articles"}</div>
                  <div className="text-xs text-slate-500">
                    {filteredProducts.length} article{filteredProducts.length > 1 ? "s" : ""}
                    {searchQuery.trim() && ` pour « ${searchQuery.trim()} »`}
                  </div>
                </div>
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setVoirSelection((v) => !v)}
                    disabled={!selectedProducts.length && !voirSelection}
                    className={`flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-sm font-semibold transition-colors disabled:opacity-40 ${
                      voirSelection ? "border-purple-950 bg-purple-950 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-purple-300"
                    }`}
                  >
                    {voirSelection ? <LayoutGrid size={15} /> : <CheckCircle2 size={15} />}
                    {voirSelection ? "Tout voir" : <>Ma sélection<span className="rounded-full bg-purple-100 px-1.5 text-xs text-purple-950">{selectedProducts.length}</span></>}
                  </button>
                  <Select<Tri>
                    value={tri}
                    onChange={setTri}
                    className="min-w-0 flex-1 sm:w-[200px] sm:flex-none"
                    popupMatchSelectWidth={false}
                    options={[
                      { value: "stock", label: "Disponibles d'abord" },
                      { value: "nom", label: "Nom (A → Z)" },
                      { value: "prix_asc", label: "Prix croissant" },
                      { value: "prix_desc", label: "Prix décroissant" },
                    ]}
                  />
                </div>
              </div>

              {filteredProducts.length > 0 ? (
                <>
                  <ProductGrid
                    products={articlesPage}
                    selectedProducts={selectedProducts}
                    toggleProductSelection={toggleProductSelection}
                  />
                  <Pagination
                    totalItems={filteredProducts.length}
                    itemsPerPage={itemsPerPage}
                    currentPage={page}
                    onPageChange={(n) => {
                      setCurrentPage(n);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    pageSizeOptions={TAILLES_PAGE}
                    onItemsPerPageChange={(n) => {
                      localStorage.setItem(CLE_TAILLE, String(n));
                      setItemsPerPage(n);
                      setCurrentPage(1);
                    }}
                  />
                </>
              ) : (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 py-16">
                  <img src={images} alt="" className="mb-3 h-28 w-28 object-contain opacity-80" />
                  <span className="text-sm font-semibold text-slate-500">Aucun article ne correspond à votre recherche.</span>
                  {(searchQuery || selectedCategory || voirSelection) && (
                    <button
                      type="button"
                      onClick={() => { setSearchQuery(""); setSelectedCategory(null); setVoirSelection(false); }}
                      className="mt-3 text-sm font-semibold text-purple-950 underline-offset-2 hover:underline"
                    >
                      Effacer la recherche et les filtres
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Barre de sélection, collée en bas de l'écran pendant le défilement */}
        <div className="pointer-events-none sticky bottom-3 z-30 mt-6 flex justify-center px-3">
          <div className="pointer-events-auto flex w-full max-w-3xl items-center gap-3 rounded-2xl border border-purple-100 bg-white/95 p-2.5 shadow-[0_10px_40px_rgba(59,7,100,0.25)] backdrop-blur">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-purple-950 text-white">
              <ShoppingCart size={20} />
              <span className="absolute -end-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-extrabold text-amber-950">
                {selectedProducts.length}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              {articlesChoisis.length ? (
                <div className="flex items-center gap-2">
                  <div className="hidden -space-x-2 sm:flex">
                    {articlesChoisis.slice(0, 5).map((a) => (
                      <span key={a._id} className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg border-2 border-white bg-slate-100 shadow-sm">
                        <ImageArticle
                          src={a.image && a.image.startsWith("http") ? a.image : null}
                          alt={a.nom}
                          className="h-full w-full object-cover"
                          tailleIcone={16}
                        />
                      </span>
                    ))}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900">
                      {articlesChoisis.length} article{articlesChoisis.length > 1 ? "s" : ""} choisi{articlesChoisis.length > 1 ? "s" : ""}
                    </div>
                    <div className="truncate text-xs text-slate-500">{articlesChoisis.map((a) => a.nom).join(", ")}</div>
                  </div>
                </div>
              ) : (
                <div className="text-sm text-slate-500">Aucun article choisi pour l'instant</div>
              )}
            </div>
            {selectedProducts.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedProducts([])}
                title="Vider la sélection"
                aria-label="Vider la sélection"
                className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 sm:flex"
              >
                <X size={18} />
              </button>
            )}
            <button
              type="button"
              onClick={handleContinue}
              disabled={selectedProducts.length === 0}
              className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-purple-950 px-4 text-sm font-bold text-white shadow-md shadow-purple-950/20 transition hover:bg-purple-900 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none sm:px-6"
            >
              Continuer <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>
      <AssocierCodeModal
        code={scan.codeInconnu}
        onFermer={scan.fermerCodeInconnu}
        onAssocie={scan.ajouterProduit}
      />
    </>
  );
};

const ProductSelection: React.FC = () => (
  <ConfigProvider
    theme={{ token: { colorPrimary: PURPLE_950, borderRadius: 10 } }}
  >
    <App>
      <ProductSelectionInner />
    </App>
  </ConfigProvider>
);

export default ProductSelection;
