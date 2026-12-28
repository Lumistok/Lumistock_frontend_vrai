import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Alert, App, Card, Col, ConfigProvider, Input, Modal, Result, Row, Select, Spin, Statistic, Table, Tag, Typography } from "antd";
import { ArrowLeftOutlined, BarcodeOutlined, CheckCircleFilled } from "@ant-design/icons";
import { ArrowRight, CheckCircle2, LayoutGrid, Search, Store, Truck, X } from "lucide-react";

import CategoryCarousel from "./CategoryCarousel";
import GrilleApprovisionnement, {
  totalUnites,
  type ArticleAppro,
  type ConditionnementAppro,
  type QuantitesAppro,
} from "./GrilleApprovisionnement";
import { getConditioningId } from "./conditioning";
import Pagination from "../livaision/livraisonfinal/Pagination";
import ImageArticle from "../../ImageArticle";
import { AvatarInitiales } from "../../super-admin/users.tsx/components/AvatarWithPopover";
import { SaleCard } from "../livaision/index/ClientSelectionadmin";
import PageTitle from "../../PageTitle";
import images from "@/assets/no_data.png";
import { getUrlServer } from "../../../configServer";
import { memeCode, variantesSaisie } from "../../../Modules/CodeBarre/detecteur";
import { useScanCodeBarre } from "../../../Modules/CodeBarre/LecteurCodeBarre";
import { symboleDevise } from "../../../devise";

const PURPLE_950 = "#3b0764";
const LISTE = "/admin/dashboard/produits_approvisionnements";

// 12 / 24 / 48 : rangées complètes de 6 cartes sur ordinateur, de 4, 3 ou 2 ailleurs.
const TAILLES_PAGE = [12, 24, 48];
const CLE_TAILLE = "appro.articlesParPage";
type Tri = "stock" | "nom" | "prix_asc" | "prix_desc";

/** Sous-magasin : la boutique tenue par un gérant, approvisionnée depuis le stock du magasin. */
interface SousMagasin {
  id: string;
  name: string;
  first_name: string;
  is_active?: boolean;
  nom_boutique?: string | null;
  type_boutique?: string | null;
  ville_boutique?: string | null;
}

interface Categorie {
  id: string;
  name: string;
  products: ArticleAppro[];
}

type RawProduct = {
  _id: string;
  nom: string;
  quantite: number;
  prix: number;
  unite: string;
  image?: string;
  code_barre?: string | null;
  conditionnements?: ConditionnementAppro[];
};
type RawCategory = { _id: string; nom: string; produits: RawProduct[] };

const nombre = (n: number) => Math.round(n).toLocaleString("fr-FR");
const nomGerant = (s: SousMagasin) => `${s.first_name ?? ""} ${s.name ?? ""}`.trim();
const nomSousMagasin = (s: SousMagasin) => s.nom_boutique || `Boutique de ${nomGerant(s)}`;

/** Ligne d'un sous-magasin dans la liste (et dans le champ une fois choisi) :
 * initiales colorées du gérant, comme pour les clients d'une vente. */
const OptionSousMagasin: React.FC<{ s: SousMagasin }> = ({ s }) => (
  <span className="flex min-w-0 items-center gap-2.5">
    <AvatarInitiales name={nomGerant(s) || nomSousMagasin(s)} size={26} />
    <span className="truncate font-medium text-slate-800">{nomSousMagasin(s)}</span>
    <span className="hidden truncate text-xs text-slate-500 sm:inline">
      {nomGerant(s)}
      {s.ville_boutique ? ` · ${s.ville_boutique}` : ""}
    </span>
    {s.is_active === false && (
      <span className="ml-auto shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">Désactivé</span>
    )}
  </span>
);

interface ProductSelectProps {
  /** Si fourni, la page modifie cet approvisionnement au lieu d'en créer un. */
  approvisionnementId?: string;
}

const ProductSelectInner: React.FC<ProductSelectProps> = ({ approvisionnementId }) => {
  const isEdit = Boolean(approvisionnementId);
  const { message } = App.useApp();
  const navigate = useNavigate();

  const [categories, setCategories] = useState<Categorie[]>([]);
  const [sousMagasins, setSousMagasins] = useState<SousMagasin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [destination, setDestination] = useState("");
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [productQuantities, setProductQuantities] = useState<QuantitesAppro>({});

  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [barcodeInput, setBarcodeInput] = useState("");
  const [tri, setTri] = useState<Tri>("stock");
  const [voirSelection, setVoirSelection] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(() => {
    try {
      const n = Number(localStorage.getItem(CLE_TAILLE));
      return TAILLES_PAGE.includes(n) ? n : 24;
    } catch {
      return 24;
    }
  });

  const [showModal, setShowModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => setCurrentPage(1), [selectedCategory, searchQuery, tri, voirSelection]);

  useEffect(() => {
    const charger = async () => {
      try {
        const token = localStorage.getItem("access_token");
        if (!token) {
          navigate("/login");
          return;
        }
        const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

        const resSousMagasins = await fetch(`${getUrlServer()}/users/livreurs`, { headers });
        if (!resSousMagasins.ok) throw new Error(`Impossible de charger les sous-magasins (HTTP ${resSousMagasins.status})`);
        const sm = await resSousMagasins.json();
        setSousMagasins(sm.livreurs || []);

        const resStock = await fetch(`${getUrlServer()}/managers/stock_par_categorie`, { headers });
        if (!resStock.ok) throw new Error(`Impossible de charger le stock (HTTP ${resStock.status})`);
        const stock: RawCategory[] = await resStock.json();

        // Modification : les quantités déjà remises au sous-magasin ont quitté le
        // stock du magasin ; elles restent disponibles pour cet approvisionnement.
        const dejaRemis: Record<string, number> = {};
        if (approvisionnementId) {
          const resAppro = await fetch(`${getUrlServer()}/approvisionnements/${approvisionnementId}`, { headers });
          if (!resAppro.ok) throw new Error(`Approvisionnement introuvable (HTTP ${resAppro.status})`);
          const appro = await resAppro.json();
          setDestination(appro.livreur_id || "");
          const quantites: QuantitesAppro = {};
          (appro.produits || []).forEach((p: { produit_id: string | { $oid: string }; quantite: number }) => {
            const pid = getConditioningId(p.produit_id);
            dejaRemis[pid] = (dejaRemis[pid] || 0) + p.quantite;
            quantites[pid] = { quantity: p.quantite, conditionconfig: [] };
          });
          setSelectedProducts(Object.keys(quantites));
          setProductQuantities(quantites);
        }

        setCategories(
          stock.map((cat) => ({
            id: cat._id,
            name: cat.nom,
            products: cat.produits.map((p) => ({
              id: p._id,
              name: p.nom,
              size: p.unite,
              price: p.prix,
              disponible: p.quantite + (dejaRemis[p._id] || 0),
              image: p.image || null,
              categorie: cat.nom,
              code_barre: p.code_barre ?? null,
              conditionnements: (p.conditionnements || []).filter((c) => Number(c.facteur) >= 2),
            })),
          })),
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erreur de chargement");
      } finally {
        setLoading(false);
      }
    };
    charger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approvisionnementId]);

  const tousArticles = useMemo(() => categories.flatMap((c) => c.products), [categories]);
  const parId = useMemo(() => new Map(tousArticles.map((p) => [p.id, p])), [tousArticles]);

  const carousel = useMemo(
    () => [
      { id: "all", name: "Tous les articles", count: tousArticles.length },
      ...categories.map((c) => ({ id: c.id, name: c.name, count: c.products.length })),
    ],
    [categories, tousArticles.length],
  );

  const filteredProducts = useMemo(() => {
    const source = selectedCategory ? categories.find((c) => c.id === selectedCategory)?.products ?? [] : tousArticles;
    const query = searchQuery.trim().toLowerCase();
    const parNom = (a: ArticleAppro, b: ArticleAppro) => a.name.localeCompare(b.name, "fr", { numeric: true });
    return source
      .filter((p) => !query || p.name.toLowerCase().includes(query))
      .filter((p) => !voirSelection || selectedProducts.includes(p.id))
      .sort((a, b) => {
        if (tri === "nom") return parNom(a, b);
        if (tri === "prix_asc") return a.price - b.price || parNom(a, b);
        if (tri === "prix_desc") return b.price - a.price || parNom(a, b);
        return Number(b.disponible > 0) - Number(a.disponible > 0) || parNom(a, b);
      });
  }, [categories, tousArticles, selectedCategory, searchQuery, voirSelection, selectedProducts, tri]);

  const page = Math.min(currentPage, Math.max(1, Math.ceil(filteredProducts.length / itemsPerPage)));
  const articlesPage = filteredProducts.slice((page - 1) * itemsPerPage, page * itemsPerPage);

  const resume = useMemo(
    () =>
      selectedProducts
        .map((id) => parId.get(id))
        .filter((p): p is ArticleAppro => Boolean(p))
        .map((p) => ({ p, q: productQuantities[p.id], total: totalUnites(p, productQuantities[p.id]) })),
    [selectedProducts, parId, productQuantities],
  );
  const totalArticles = resume.reduce((s, l) => s + l.total, 0);
  const valeurTotale = resume.reduce((s, l) => s + l.p.price * l.total, 0);
  const sousMagasin = sousMagasins.find((s) => s.id === destination);

  const toggleProductSelection = (id: string) => {
    const deja = selectedProducts.includes(id);
    setSelectedProducts((prev) => (deja ? prev.filter((x) => x !== id) : [...prev, id]));
    setProductQuantities((prev) => {
      const suite = { ...prev };
      if (deja) delete suite[id];
      else suite[id] = { quantity: 1, conditionconfig: [] };
      return suite;
    });
  };

  // Code-barre : l'article scanné est ajouté (1 unité), ou reçoit 1 unité de plus.
  // Le code d'un carton ajoute un carton.
  const ajouterParCode = (variantes: string[]) => {
    if (!variantes.length) return;
    const porte = (code?: string | null) => variantes.some((v) => memeCode(v, code));
    const article = tousArticles.find((p) => porte(p.code_barre) || p.conditionnements.some((c) => porte(c.code_barre)));
    if (!article) {
      message.warning(`Aucun article avec le code-barre « ${variantes[0]} ».`);
      return;
    }
    if (article.disponible <= 0) {
      message.warning(`« ${article.name} » est en rupture de stock.`);
      return;
    }
    const carton = porte(article.code_barre) ? undefined : article.conditionnements.find((c) => porte(c.code_barre));
    const dejaChoisi = selectedProducts.includes(article.id);
    if (carton) {
      const q = dejaChoisi ? productQuantities[article.id] : { quantity: 0, conditionconfig: [] };
      if (totalUnites(article, q) + carton.facteur > article.disponible) {
        message.warning(`Stock insuffisant pour un « ${carton.nom} » de plus de « ${article.name} ».`);
        return;
      }
      const conditioningId = getConditioningId(carton._id);
      const n = (q.conditionconfig.find((c) => c.conditioningId === conditioningId)?.conditionedQuantity ?? 0) + 1;
      const conditionconfig = [
        ...q.conditionconfig.filter((c) => c.conditioningId !== conditioningId),
        { conditioningId, conditionedQuantity: n },
      ];
      if (!dejaChoisi) setSelectedProducts((prev) => [...prev, article.id]);
      setProductQuantities((prev) => ({ ...prev, [article.id]: { ...q, conditionconfig } }));
      message.success(`« ${article.name} » : ${n} ${carton.nom}.`);
      return;
    }
    if (!dejaChoisi) {
      toggleProductSelection(article.id);
      message.success(`« ${article.name} » ajouté.`);
      return;
    }
    const q = productQuantities[article.id];
    if (totalUnites(article, q) >= article.disponible) {
      message.warning(`Stock disponible atteint pour « ${article.name} ».`);
      return;
    }
    setProductQuantities((prev) => ({ ...prev, [article.id]: { ...q, quantity: q.quantity + 1 } }));
    message.success(`« ${article.name} » : +1 ${article.size || "unité"}.`);
  };
  const saisirCode = () => {
    ajouterParCode(variantesSaisie(barcodeInput));
    setBarcodeInput("");
  };
  // Le lecteur marche où que soit le curseur ; en pause pendant la confirmation.
  useScanCodeBarre((scan) => ajouterParCode(scan.variantes), !loading && !showModal);

  const handleContinue = () => {
    if (!destination) {
      message.warning("Choisissez le sous-magasin à approvisionner.");
      return;
    }
    if (!resume.length) {
      message.warning("Sélectionnez au moins un article.");
      return;
    }
    const sansQuantite = resume.filter((l) => l.total < 1);
    if (sansQuantite.length) {
      message.warning(`Quantité à 0 pour : ${sansQuantite.map((l) => l.p.name).join(", ")}`);
      return;
    }
    setSubmitError(null);
    setShowModal(true);
  };

  const handleConfirm = async () => {
    try {
      setIsSubmitting(true);
      setSubmitError(null);
      const token = localStorage.getItem("access_token");
      if (!token || !sousMagasin) throw new Error("Session expirée ou sous-magasin introuvable.");
      // Le serveur reçoit des unités : les conditionnements sont convertis ici.
      const payload = {
        livreur_id: sousMagasin.id,
        produits: resume.map((l) => ({ produit_id: l.p.id, quantite: l.total })),
      };
      const res = await fetch(`${getUrlServer()}/approvisionnements${isEdit ? `/${approvisionnementId}` : ""}`, {
        method: isEdit ? "PUT" : "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        // Le serveur renvoie { error: "texte" } ou { error: { champ: [messages] } }.
        const detail = errData?.error ?? errData?.message;
        const texte = typeof detail === "string" ? detail : detail ? JSON.stringify(detail) : "";
        throw new Error(texte || `Erreur HTTP : ${res.status}`);
      }
      setSubmitSuccess(true);
      message.success(isEdit ? "Approvisionnement modifié." : "Sous-magasin approvisionné.");
      setTimeout(() => {
        setShowModal(false);
        navigate(LISTE);
      }, 1800);
    } catch (err) {
      const texte = err instanceof Error ? err.message : "L'approvisionnement a échoué.";
      setSubmitError(texte);
      message.error(texte);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }
  if (error) return <div className="py-8 text-center text-red-500">Erreur : {error}</div>;

  const titre = isEdit ? "Modifier l'approvisionnement" : "Approvisionner un sous-magasin";
  const categorieActive = carousel.find((c) => (selectedCategory ?? "all") === c.id);
  const pret = Boolean(destination) && resume.length > 0;

  return (
    <>
      <PageTitle>{titre}</PageTitle>
      <div className="min-h-screen w-full rounded-lg bg-white pb-4">
        {/* Fil d'Ariane + étapes */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Link
              to={LISTE}
              // Couleur en style direct : le style global des liens écrase la classe bg-*.
              style={{ backgroundColor: PURPLE_950 }}
              className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold !text-white shadow-sm transition-opacity hover:opacity-90"
            >
              <ArrowLeftOutlined className="text-xs" />
              Articles
            </Link>
            <span className="font-bold text-gray-300">›</span>
            <span className="rounded-xl bg-gray-100 px-3 py-1.5 text-xs text-gray-500">{titre}</span>
          </div>
          <ol className="hidden items-center gap-2 text-xs font-semibold sm:flex">
            <li className="flex items-center gap-1.5 text-purple-950">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-purple-950 text-[11px] text-white">
                {destination ? <CheckCircleFilled /> : 1}
              </span>
              Sous-magasin
            </li>
            <span className="h-px w-6 bg-slate-300" />
            <li className={`flex items-center gap-1.5 ${destination ? "text-purple-950" : "text-slate-400"}`}>
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] ${
                  destination ? "bg-purple-950 text-white" : "border-2 border-slate-300"
                }`}
              >
                2
              </span>
              Articles et quantités
            </li>
          </ol>
        </div>

        <div className="px-4 pt-4 sm:px-6">
          <h1 className="text-lg font-extrabold text-slate-900 sm:text-2xl">{titre}</h1>
          <p className="mt-0.5 hidden text-sm text-slate-500 sm:block">
            Choisissez le sous-magasin, puis les articles : à l'unité ou par conditionnement (pack, carton, palette…). Le
            stock part du magasin vers le sous-magasin.
          </p>

          {/* Sous-magasin à approvisionner : même présentation que le choix du client d'une vente */}
          <div className="mt-4">
            <SaleCard
              numero={1}
              icone={<Store size={18} />}
              titre="Sous-magasin à approvisionner *"
              sousTitre="Obligatoire : le stock part du magasin vers la boutique de ce gérant"
            >
              <Select
                showSearch
                allowClear
                value={destination || undefined}
                onChange={(v) => setDestination(v ?? "")}
                className="w-full md:!w-1/2"
                size="large"
                placeholder="Choisir un sous-magasin"
                optionFilterProp="recherche"
                notFoundContent="Aucun sous-magasin : créez d'abord un gérant dans Équipe."
                options={sousMagasins.map((s) => ({
                  value: s.id,
                  recherche: [nomSousMagasin(s), nomGerant(s), s.ville_boutique].filter(Boolean).join(" "),
                  disabled: s.is_active === false,
                  label: <OptionSousMagasin s={s} />,
                }))}
              />
              {sousMagasin ? (
                <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <Truck size={13} className="text-purple-950" />
                  Géré par <span className="font-semibold text-slate-700">{nomGerant(sousMagasin)}</span>
                  {[sousMagasin.type_boutique, sousMagasin.ville_boutique].filter(Boolean).length > 0 &&
                    ` · ${[sousMagasin.type_boutique, sousMagasin.ville_boutique].filter(Boolean).join(" · ")}`}
                </p>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  Choisissez la boutique à approvisionner pour pouvoir valider.
                </p>
              )}
            </SaleCard>
          </div>

          {/* Recherche et code-barre */}
          <div className="mt-4 grid grid-cols-1 gap-2 lg:grid-cols-2">
            <Input
              size="large"
              allowClear
              placeholder="Rechercher un article par son nom"
              prefix={<Search size={17} className="text-slate-400" />}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="rounded-xl"
            />
            <div className="min-w-0">
              <Input
                size="large"
                allowClear
                placeholder="Scanner ou taper un code-barre puis Entrée"
                prefix={<BarcodeOutlined className="text-purple-950" />}
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onPressEnter={(e) => {
                  e.preventDefault();
                  saisirCode();
                }}
                className="rounded-xl"
              />
            </div>
          </div>

          {/* Catégories */}
          <div className="mt-4">
            <CategoryCarousel categories={carousel} selectedCategory={selectedCategory} onSelectCategory={setSelectedCategory} grand />
          </div>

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
                {voirSelection ? (
                  "Tout voir"
                ) : (
                  <>
                    Ma sélection<span className="rounded-full bg-purple-100 px-1.5 text-xs text-purple-950">{selectedProducts.length}</span>
                  </>
                )}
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
              <GrilleApprovisionnement
                products={articlesPage}
                selectedProducts={selectedProducts}
                toggleProductSelection={toggleProductSelection}
                productQuantities={productQuantities}
                setProductQuantities={setProductQuantities}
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
                  try {
                    localStorage.setItem(CLE_TAILLE, String(n));
                  } catch {
                    /* stockage indisponible : la taille vaut pour cette visite */
                  }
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
                  onClick={() => {
                    setSearchQuery("");
                    setSelectedCategory(null);
                    setVoirSelection(false);
                  }}
                  className="mt-3 text-sm font-semibold text-purple-950 underline-offset-2 hover:underline"
                >
                  Effacer la recherche et les filtres
                </button>
              )}
            </div>
          )}
        </div>

        {/* Barre de l'approvisionnement, collée en bas de l'écran */}
        <div className="pointer-events-none sticky bottom-3 z-30 mt-6 flex justify-center px-3">
          <div className="pointer-events-auto flex w-full max-w-3xl items-center gap-3 rounded-2xl border border-purple-100 bg-white/95 p-2.5 shadow-[0_10px_40px_rgba(59,7,100,0.25)] backdrop-blur">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-purple-950 text-white">
              <Truck size={20} />
              <span className="absolute -end-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-extrabold text-amber-950">
                {selectedProducts.length}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-slate-900">
                {sousMagasin ? `Vers ${nomSousMagasin(sousMagasin)}` : "Aucun sous-magasin choisi"}
              </div>
              <div className="truncate text-xs text-slate-500">
                {resume.length
                  ? `${resume.length} article${resume.length > 1 ? "s" : ""} · ${nombre(totalArticles)} unité${totalArticles > 1 ? "s" : ""} · ${nombre(valeurTotale)} ${symboleDevise()}`
                  : "Aucun article choisi pour l'instant"}
              </div>
            </div>
            {selectedProducts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedProducts([]);
                  setProductQuantities({});
                }}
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
              disabled={!pret}
              className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-purple-950 px-4 text-sm font-bold text-white shadow-md shadow-purple-950/20 transition hover:bg-purple-900 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none sm:px-6"
            >
              {isEdit ? "Enregistrer" : "Valider"} <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation */}
      <Modal
        open={showModal}
        onCancel={() => !isSubmitting && !submitSuccess && setShowModal(false)}
        title={
          <span className="flex items-center gap-2 text-base font-bold text-purple-950">
            <Truck size={18} /> {isEdit ? "Confirmer la modification" : "Confirmer l'approvisionnement"}
          </span>
        }
        okText="Confirmer"
        cancelText="Annuler"
        onOk={handleConfirm}
        confirmLoading={isSubmitting}
        footer={submitSuccess ? null : undefined}
        cancelButtonProps={{ disabled: isSubmitting }}
        width={860}
        centered
        destroyOnHidden
      >
        {submitSuccess ? (
          <Result
            status="success"
            title={isEdit ? "Approvisionnement modifié" : "Sous-magasin approvisionné"}
            subTitle={sousMagasin ? `${nombre(totalArticles)} unités envoyées vers ${nomSousMagasin(sousMagasin)}. Redirection en cours…` : "Redirection en cours…"}
          />
        ) : (
          <div className="flex flex-col gap-4">
            {/* Destination */}
            {sousMagasin && (
              <div className="flex items-center gap-3 rounded-xl border border-purple-100 bg-purple-50/60 p-3">
                <AvatarInitiales name={nomGerant(sousMagasin) || nomSousMagasin(sousMagasin)} size={44} />
                <div className="min-w-0 flex-1">
                  <Typography.Text type="secondary" className="!text-xs">Sous-magasin approvisionné</Typography.Text>
                  <div className="truncate text-sm font-bold text-slate-900">{nomSousMagasin(sousMagasin)}</div>
                  <div className="truncate text-xs text-slate-500">
                    Géré par {nomGerant(sousMagasin)}
                    {sousMagasin.ville_boutique ? ` · ${sousMagasin.ville_boutique}` : ""}
                  </div>
                </div>
                {sousMagasin.type_boutique && <Tag color="purple" className="!me-0 shrink-0">{sousMagasin.type_boutique}</Tag>}
              </div>
            )}

            {/* Chiffres clés */}
            <Row gutter={[12, 12]}>
              <Col xs={8}>
                <Card size="small" className="!rounded-xl">
                  <Statistic title="Articles" value={resume.length} valueStyle={{ fontSize: 20, fontWeight: 700, color: PURPLE_950 }} />
                </Card>
              </Col>
              <Col xs={8}>
                <Card size="small" className="!rounded-xl">
                  <Statistic title="Unités" value={totalArticles} groupSeparator=" " valueStyle={{ fontSize: 20, fontWeight: 700, color: PURPLE_950 }} />
                </Card>
              </Col>
              <Col xs={8}>
                <Card size="small" className="!rounded-xl">
                  <Statistic title="Valeur" value={Math.round(valeurTotale)} groupSeparator=" " suffix={<span className="text-xs">{symboleDevise()}</span>} valueStyle={{ fontSize: 20, fontWeight: 700, color: PURPLE_950 }} />
                </Card>
              </Col>
            </Row>

            {/* Détail des articles */}
            <Table
              size="small"
              rowKey={(l) => l.p.id}
              dataSource={resume}
              pagination={false}
              scroll={{ x: 620, y: 300 }}
              columns={[
                {
                  title: "Article",
                  key: "article",
                  render: (_, { p }) => (
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-100 bg-slate-50">
                        <ImageArticle src={p.image && p.image.startsWith("http") ? p.image : null} alt={p.name} className="h-full w-full object-contain" tailleIcone={16} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-slate-900">{p.name}</span>
                        <span className="block truncate text-[11px] text-slate-400">
                          {p.categorie}
                          {p.code_barre ? ` · ${p.code_barre}` : ""}
                        </span>
                      </span>
                    </span>
                  ),
                },
                {
                  title: "Quantité",
                  key: "quantite",
                  width: 190,
                  render: (_, { p, q, total }) => (
                    <span className="flex flex-col gap-1">
                      <span className="font-bold text-slate-900">
                        {nombre(total)} {p.size}
                      </span>
                      {q && (q.conditionconfig.length > 0 || q.quantity > 0) && (
                        <span className="flex flex-wrap gap-1">
                          {q.conditionconfig.map((l) => {
                            const c = p.conditionnements.find((x) => getConditioningId(x._id) === l.conditioningId);
                            return (
                              <Tag key={l.conditioningId} color="purple" className="!me-0 !text-[11px]">
                                {l.conditionedQuantity} {c?.nom} ×{c?.facteur}
                              </Tag>
                            );
                          })}
                          {q.conditionconfig.length > 0 && q.quantity > 0 && (
                            <Tag className="!me-0 !text-[11px]">
                              {q.quantity} {p.size || "unité"}
                            </Tag>
                          )}
                        </span>
                      )}
                    </span>
                  ),
                },
                {
                  title: "Prix unitaire",
                  key: "prix",
                  align: "right",
                  width: 110,
                  render: (_, { p }) => <span className="whitespace-nowrap text-slate-600">{nombre(p.price)} {symboleDevise()}</span>,
                },
                {
                  title: "Sous-total",
                  key: "total",
                  align: "right",
                  width: 120,
                  render: (_, { p, total }) => (
                    <span className="whitespace-nowrap font-bold text-purple-950">{nombre(p.price * total)} {symboleDevise()}</span>
                  ),
                },
              ]}
              summary={() => (
                <Table.Summary fixed>
                  <Table.Summary.Row>
                    <Table.Summary.Cell index={0}>
                      <span className="font-bold text-slate-900">Total</span>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={1}>
                      <span className="font-bold text-slate-900">{nombre(totalArticles)} unités</span>
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={2} />
                    <Table.Summary.Cell index={3} align="right">
                      <span className="whitespace-nowrap text-base font-extrabold text-purple-950">{nombre(valeurTotale)} {symboleDevise()}</span>
                    </Table.Summary.Cell>
                  </Table.Summary.Row>
                </Table.Summary>
              )}
            />
            <Typography.Text type="secondary" className="!text-xs">
              Valeur calculée au prix de vente. Les quantités sortent du stock du magasin et entrent dans celui du sous-magasin.
            </Typography.Text>

            {submitError && <Alert type="error" showIcon message={submitError} />}
          </div>
        )}
      </Modal>
    </>
  );
};

const ProductSelect: React.FC<ProductSelectProps> = ({ approvisionnementId }) => (
  <ConfigProvider theme={{ token: { colorPrimary: PURPLE_950, borderRadius: 10 } }}>
    <App>
      <ProductSelectInner approvisionnementId={approvisionnementId} />
    </App>
  </ConfigProvider>
);

export default ProductSelect;
