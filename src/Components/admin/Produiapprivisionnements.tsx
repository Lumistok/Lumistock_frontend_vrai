import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Search,
  Filter,
  Plus,
  X,
  Package,
  Banknote,
  Trash2,
  FileSpreadsheet,
  FileDown,
  FileUp,
  ChevronRight,
  PackageX,
  ScanBarcode,
} from "lucide-react";
import { Spin, Popover, Tooltip, App } from "antd";
import { useTranslation } from "react-i18next";
import ProductTable, { type AvarieResume } from "./Produits/ProductTable";
import SupplyTable, { type Supply } from "./Produits/SupplyTable";
import DeleteModal from "./Produits/DeleteModal";
import ImportExcelAide from "./Produits/ImportExcelAide";
import { exporterArticlesPdf } from "./Produits/exportArticlesPdf";
import SupplyModal from "./Produits/SupplyModal";
import CorbeilleProductDrawer from "./Produits/CorbeilleProductDrawer";
import useCompteConnecte from "../../hooks/useCompteConnecte";
import CorbeilleSupplyDrawer from "./Produits/CorbeilleSupplyDrawer";
import { generateSuppliesReportPdf } from "./Produits/suppliesReportPdf";
import { supplyReference, type SupplyPdfData, type SupplyPdfStore } from "./Produits/supplyPdf";
import { Link } from "react-router-dom";
import { useOngletUrl } from "../../hooks/useOngletUrl";
import PageTitle from "../PageTitle";
import { getUrlServer } from "../../configServer";
import axios from "axios";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, messageErreur } from "../../api/client";
import { useFournisseurs } from "../../Modules/Referentiels/api";
import { symboleDevise } from "../../devise";

interface Product {
  id: string;
  image: string;
  name: string;
  description: string;
  category: string;
  quantity: number;
  remainingQuantity: number;
  price: number;
  purchasePrice: number;
  averageCost?: number;
  valuationMethod?: string;
  remainingLots?: number;
  /** Dernier prix payé au fournisseur (proposé au prochain approvisionnement). */
  lastPurchasePrice: number;
  /** Article suivi par numéro de série. */
  suiviSerie: boolean;
  status: "in_stock" | "out_of_stock";
  seuil_alerte: number;
  fournisseur_id?: string;
  avarie: AvarieResume | null;
  estSolde: boolean;
}


type Periode = "all" | "today" | "week" | "month" | "year";


/** Pastille d'un filtre actif, avec sa croix pour le retirer. */
const FiltreActif: React.FC<{ children: React.ReactNode; onRetirer: () => void }> = ({ children, onRetirer }) => (
  <span className="inline-flex items-center gap-1.5 rounded-full border border-purple-200 bg-purple-50 py-1 pe-1.5 ps-3 font-semibold text-[#3b1558]">
    {children}
    <button type="button" onClick={onRetirer} aria-label="Retirer ce filtre" className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-purple-200">
      <X className="h-3.5 w-3.5" />
    </button>
  </span>
);

/** Bloc chiffré : fond blanc, icône purple-950 ; icône au-dessus du chiffre sur téléphone. */
const BlocStat: React.FC<{ titre: string; valeur: number; unite: string; aide: string; icone: React.ReactNode; className?: string }> = ({
  titre, valeur, unite, aide, icone, className = "",
}) => (
  <div className={`rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:px-4 sm:py-3.5 ${className}`}>
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-950 text-white shadow-md sm:h-12 sm:w-12 [&_svg]:h-5 [&_svg]:w-5 sm:[&_svg]:h-6 sm:[&_svg]:w-6">
        {icone}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-slate-500 sm:text-[13px]">{titre}</div>
        <div className="flex flex-wrap items-baseline gap-x-1 text-[17px] font-extrabold leading-tight text-slate-900 sm:text-2xl">
          <span className="tabular-nums">{Math.round(Number(valeur) || 0).toLocaleString("fr-FR")}</span>
          <span className="text-[11px] font-bold text-purple-950 sm:text-sm">{unite}</span>
        </div>
        <div className="mt-0.5 text-[11px] leading-snug text-slate-500 sm:text-xs">{aide}</div>
      </div>
    </div>
  </div>
);

const PERIODES: { valeur: Periode; libelle: string }[] = [
  { valeur: "all", libelle: "Tout" },
  { valeur: "today", libelle: "Aujourd'hui" },
  { valeur: "week", libelle: "Cette semaine" },
  { valeur: "month", libelle: "Ce mois" },
  { valeur: "year", libelle: "Cette année" },
];

/** Début de la période (heure locale), ou null pour « Tout ». La semaine
 * commence le lundi, comme dans les rapports. */
const debutPeriode = (periode: string, maintenant: Date): Date | null => {
  const d = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate());
  if (periode === "today") return d;
  if (periode === "week") {
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }
  if (periode === "month") return new Date(maintenant.getFullYear(), maintenant.getMonth(), 1);
  if (periode === "year") return new Date(maintenant.getFullYear(), 0, 1);
  return null;
};

interface Fournisseur {
  _id: string;
  nom: string;
}

/** Clés React Query des listes de la page (à invalider après une modification). */
const CLE_PRODUITS_LISTE = ["produits", "liste"] as const;
const CLE_APPROVISIONNEMENTS_LISTE = ["approvisionnements", "liste"] as const;

interface ApiProduit {
  _id: string;
  nom: string;
  description: string;
  categorie_nom: string;
  quantite_initiale: number;
  quantite: number;
  prix: number;
  prix_achat?: number;
  dernier_prix_achat?: number;
  cout_achat_actuel?: number;
  methode_valorisation?: string;
  lots_restants?: number;
  suivi_serie?: boolean | number;
  etat: string;
  image?: string;
  seuil_alerte?: number;
  fournisseur_id?: string;
  avarie?: AvarieResume | null;
  est_solde?: boolean | number;
}

interface Personne { nom_complet?: string; role?: string; email?: string; telephone?: string }
interface ApiSupply {
  id: string;
  first_name?: string;
  last_name?: string;
  quantite: number;
  montant?: number;
  montant_achat?: number;
  created_at: string;
  quantite_stock_total: number;
  livreur?: Personne | null;
  approvisionne_par?: Personne | null;
  modifie_par?: Personne | null;
  produits?: { produit_id?: string; nom?: string; quantite?: number; unite?: string }[];
}

const formaterProduit = (produit: ApiProduit): Product => ({
  id: produit._id,
  name: produit.nom,
  description: produit.description,
  category: produit.categorie_nom,
  quantity: produit.quantite_initiale,
  remainingQuantity: produit.quantite,
  price: produit.prix,
  // Coût selon la méthode du magasin (FIFO : lot le plus ancien restant,
  // LIFO : le plus récent, CMUP : moyenne) ; la moyenne sert à la valeur du stock.
  purchasePrice: produit.cout_achat_actuel ?? produit.prix_achat ?? 0,
  averageCost: produit.prix_achat || 0,
  valuationMethod: produit.methode_valorisation,
  remainingLots: produit.lots_restants ?? 0,
  lastPurchasePrice: produit.dernier_prix_achat ?? produit.prix_achat ?? 0,
  suiviSerie: Boolean(produit.suivi_serie),
  status:
    produit.etat === "en stock" || produit.etat === "En stock"
      ? "in_stock"
      : "out_of_stock",
  image: produit.image
    ? `${getUrlServer()}/uploads/images/${produit.image}`
    : "/api/placeholder/50/50",
  seuil_alerte: produit.seuil_alerte || 0,
  fournisseur_id: produit.fournisseur_id,
  avarie: produit.avarie ?? null,
  estSolde: Boolean(produit.est_solde),
});

const Produiapprivisionnements: React.FC = () => {
  const { t, i18n } = useTranslation();
  // Onglet relié à l'adresse (?onglet=approvisionnements) : le menu latéral ouvre l'onglet voulu.
  const [ongletUrl, changerOngletUrl] = useOngletUrl(["produits", "approvisionnements"], "produits");
  const activeTab: "products" | "supply" = ongletUrl === "approvisionnements" ? "supply" : "products";
  const setActiveTab = useCallback(
    (tab: "products" | "supply") => changerOngletUrl(tab === "supply" ? "approvisionnements" : "produits"),
    [changerOngletUrl],
  );
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showSupplyModal, setShowSupplyModal] = useState(false);
  const [showCorbeilleDrawer, setShowCorbeilleDrawer] = useState(false);
  const [showSupplyCorbeilleDrawer, setShowSupplyCorbeilleDrawer] =
    useState(false);
  const [selectedItem, setSelectedItem] = useState<string>("");
  const [selectedItemName, setSelectedItemName] = useState<string>("");
  const [supplyName, setSupplyName] = useState("");
  const [isExportingSuppliesPdf, setIsExportingSuppliesPdf] = useState(false);
  const userRole = localStorage.getItem("role");
  const isAdmin = userRole === "admin";
  const { peut } = useCompteConnecte();

  const [searchTerm, setSearchTerm] = useState("");
  // const [currentPage, setCurrentPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  // Vue « Avaries » : n'affiche que les produits ayant au moins une avarie déclarée.
  const [showAvaries, setShowAvaries] = useState(false);

  const [productStatusFilter, setProductStatusFilter] = useState<string>("all");
  const [productCategoryFilter, setProductCategoryFilter] =
    useState<string>("all");

  const [supplyDateFilter, setSupplyDateFilter] = useState<string>("all");
  const [supplyAmountFilter, setSupplyAmountFilter] = useState<string>("all");
  const [minAmount, setMinAmount] = useState<string>("");
  const [maxAmount, setMaxAmount] = useState<string>("");

  const [productAlertFilter, setProductAlertFilter] = useState<string>("all");
  const [productSupplierFilter, setProductSupplierFilter] = useState<string>("all");
  const [supplySupplierFilter, setSupplySupplierFilter] = useState<string>("all");

  const fileImportInputRef = useRef<HTMLInputElement>(null);

  const { message: msg, modal } = App.useApp();
  const [exportPdfArticles, setExportPdfArticles] = useState(false);
  
  const showSuccessMessage = (messageText: string, isImportExport = false) => {
    msg.success({
      content: messageText,
      duration: isImportExport ? 5 : 3,
    });
  };

  const showErrorMessage = (messageText: string) => {
    msg.error(messageText);
  };

  // Données lues avec React Query : gardées en cache entre deux visites, la page
  // s'affiche aussitôt avec la dernière liste connue puis se met à jour en fond
  // (au lieu de tout recharger, rond plein écran compris, à chaque arrivée).
  const queryClient = useQueryClient();

  const produitsQuery = useQuery({
    queryKey: CLE_PRODUITS_LISTE,
    queryFn: async () => (await api.get<ApiProduit[]>("/produits")).data,
  });

  const approvisionnementsQuery = useQuery({
    queryKey: CLE_APPROVISIONNEMENTS_LISTE,
    queryFn: async () => (await api.get<ApiSupply[]>("/approvisionnements")).data,
    // Lus seulement quand l'onglet Approvisionnements est ouvert (une fois en
    // cache, ils restent disponibles en revenant sur l'onglet).
    enabled: activeTab === "supply",
  });

  // Fournisseurs partagés avec l'écran Fournisseurs (même cache).
  const { data: fournisseursData } = useFournisseurs();
  const fournisseurs: Fournisseur[] = React.useMemo(() => fournisseursData ?? [], [fournisseursData]);

  const products: Product[] = React.useMemo(
    () => (produitsQuery.data ?? []).map(formaterProduit),
    [produitsQuery.data],
  );

  const supplies: Supply[] = React.useMemo(() => {
    const locale = i18n.language === "fr" ? "fr-FR" : "en-US";
    return (approvisionnementsQuery.data ?? []).map((item) => ({
      id: item.id,
      deliverer:
        `${item.first_name ?? ""} ${item.last_name ?? ""}`.trim() ||
        t("admin.dashboard.no_data"),
      quantity: item.quantite,
      amountValue: item.montant || 0,
      amount: `${(item.montant ?? 0).toLocaleString(locale)} ${t("delivery.productSelection.currency")}`,
      date: new Date(item.created_at).toLocaleDateString(locale),
      createdAt: item.created_at,
      stockTotal: item.quantite_stock_total || 0,
      reference: supplyReference(item.id),
      delivererEmail: item.livreur?.email || "",
      delivererPhone: item.livreur?.telephone || "",
      auteur: item.approvisionne_par?.nom_complet || "",
      auteurRole: item.approvisionne_par?.role || "",
      modifiePar: item.modifie_par?.nom_complet || "",
      coutAchat: item.montant_achat || 0,
      articles: (item.produits || []).map((p) => ({
        produit_id: p.produit_id ? String(p.produit_id) : undefined,
        nom: p.nom || "—",
        quantite: Number(p.quantite) || 0,
        unite: p.unite || "",
      })),
    }));
  }, [approvisionnementsQuery.data, i18n.language, t]);

  // Données complètes renvoyées par l'API (produits, gérant, auteur…), pour l'export PDF.
  const supplyDetailsById: Record<string, SupplyPdfData> = React.useMemo(
    () =>
      Object.fromEntries(
        ((approvisionnementsQuery.data ?? []) as unknown as SupplyPdfData[]).map((item) => [item.id, item]),
      ),
    [approvisionnementsQuery.data],
  );

  const rafraichirProduits = useCallback(
    () => queryClient.invalidateQueries({ queryKey: CLE_PRODUITS_LISTE }),
    [queryClient],
  );
  const rafraichirApprovisionnements = useCallback(
    () => queryClient.invalidateQueries({ queryKey: CLE_APPROVISIONNEMENTS_LISTE }),
    [queryClient],
  );

  // Erreur de chargement des articles : signalée une fois par échec.
  useEffect(() => {
    if (produitsQuery.isError) {
      showErrorMessage(messageErreur(produitsQuery.error, "Erreur lors du chargement des articles"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produitsQuery.isError, produitsQuery.errorUpdatedAt]);

  const filteredProducts = React.useMemo(() => {
    return products.filter((product) => {
      const matchesSearch =
        product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        product.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
        product.description.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesStatus =
        productStatusFilter === "all" ||
        (productStatusFilter === "stock" && product.status === "in_stock") ||
        (productStatusFilter === "rupture" &&
          product.status === "out_of_stock");

      const matchesCategory =
        productCategoryFilter === "all" ||
        product.category === productCategoryFilter;

      const matchesAlert = 
        productAlertFilter === "all" ||
        (productAlertFilter === "critical" && product.remainingQuantity <= product.seuil_alerte) ||
        (productAlertFilter === "normal" && product.remainingQuantity > product.seuil_alerte);

      const matchesSupplier = 
        productSupplierFilter === "all" || 
        product.fournisseur_id === productSupplierFilter;

      const matchesAvarie = !showAvaries || Boolean(product.avarie);

      return matchesSearch && matchesStatus && matchesCategory && matchesAlert && matchesSupplier && matchesAvarie;
    });
  }, [products, searchTerm, productStatusFilter, productCategoryFilter, productAlertFilter, productSupplierFilter, showAvaries]);

  const nombreProduitsAvaries = React.useMemo(
    () => products.filter((product) => product.avarie).length,
    [products],
  );


  const fournisseurParArticle = React.useMemo(
    () => new Map(products.map((p) => [p.id, p.fournisseur_id ? String(p.fournisseur_id) : ""])),
    [products],
  );

  // Filtres actifs du panneau (la période a ses propres boutons au-dessus de la liste).
  const nbFiltresApprov =
    (supplyAmountFilter !== "all" ? 1 : 0) + (supplySupplierFilter !== "all" ? 1 : 0) +
    (minAmount !== "" ? 1 : 0) + (maxAmount !== "" ? 1 : 0);

  const filteredSupplies = React.useMemo(() => {
    return supplies.filter((supply) => {
      const matchesSearch =
        supply.deliverer.toLowerCase().includes(searchTerm.toLowerCase()) ||
        supply.reference.toLowerCase().includes(searchTerm.toLowerCase()) ||
        supply.articles.some((a) => a.nom.toLowerCase().includes(searchTerm.toLowerCase())) ||
        supply.amount.toLowerCase().includes(searchTerm.toLowerCase()) ||
        supply.date.toLowerCase().includes(searchTerm.toLowerCase());

      const now = new Date();
      // Date ISO d'origine : « 14/10/2026 » (date affichée) n'est pas lisible par Date.
      const supplyDate = new Date(supply.createdAt);

      const debut = debutPeriode(supplyDateFilter, now);
      const matchesDate = !debut || supplyDate >= debut;

      // Valeur numérique (le texte affiché « 12 500,5 CFA » se lisait mal).
      const amountValue = supply.amountValue || 0;
      let matchesAmount = true;

      if (supplyAmountFilter === "low") {
        matchesAmount = amountValue < 100000;
      } else if (supplyAmountFilter === "medium") {
        matchesAmount = amountValue >= 100000 && amountValue <= 500000;
      } else if (supplyAmountFilter === "high") {
        matchesAmount = amountValue > 500000;
      }

      // Minimum et maximum s'appliquent chacun seul (avant : seulement les deux ensemble).
      const min = parseFloat(minAmount);
      const max = parseFloat(maxAmount);
      if (minAmount !== "" && !isNaN(min) && amountValue < min) matchesAmount = false;
      if (maxAmount !== "" && !isNaN(max) && amountValue > max) matchesAmount = false;

      // Un approvisionnement n'a pas de fournisseur propre : il correspond au
      // fournisseur choisi s'il contient au moins un de ses articles.
      const matchesSupplier =
        supplySupplierFilter === "all" ||
        supply.articles.some((a) => !!a.produit_id && fournisseurParArticle.get(a.produit_id) === supplySupplierFilter);

      return matchesSearch && matchesDate && matchesAmount && matchesSupplier;
    });
  }, [
    supplies,
    searchTerm,
    supplyDateFilter,
    supplyAmountFilter,
    minAmount,
    maxAmount,
    supplySupplierFilter,
    fournisseurParArticle,
  ]);

  const productCategories = React.useMemo(
    () => [...new Set(products.map((p) => p.category))],
    [products],
  );

  const totalPurchaseValue = React.useMemo(() => {
    return products.reduce((acc, product) => {
      return acc + (product.purchasePrice || 0) * product.remainingQuantity;
    }, 0);
  }, [products]);

  const totalSaleValue = React.useMemo(() => {
    return products.reduce((acc, product) => {
      const price = product.price || 0;
      return acc + price * product.remainingQuantity;
    }, 0);
  }, [products]);

  const totalProductsCount = React.useMemo(() => {
    return products.reduce(
      (acc, product) => acc + product.remainingQuantity,
      0,
    );
  }, [products]);

  // Les cartes du haut suivent la période et les filtres choisis.
  const totalSuppliedQuantity = React.useMemo(() => {
    return filteredSupplies.reduce((acc, supply) => acc + supply.quantity, 0);
  }, [filteredSupplies]);

  const totalSuppliedAmount = React.useMemo(() => {
    return filteredSupplies.reduce((acc, supply) => acc + (supply.amountValue || 0), 0);
  }, [filteredSupplies]);

  const handleSearch = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchTerm(e.target.value);
    // setCurrentPage(1);
  }, []);

  const resetFilters = useCallback(() => {
    if (activeTab === "products") {
      setProductStatusFilter("all");
      setProductCategoryFilter("all");
      setProductAlertFilter("all");
      setProductSupplierFilter("all");
    } else {
      setSupplyDateFilter("all");
      setSupplyAmountFilter("all");
      setSupplySupplierFilter("all");
      setMinAmount("");
      setMaxAmount("");
    }
    // setCurrentPage(1);
  }, [activeTab]);

  // Export PDF des produits approvisionnés : exporte exactement les
  // approvisionnements affichés (recherche et filtres compris).
  const handleExportSuppliesPdf = useCallback(async () => {
    const selection = filteredSupplies
      .map((supply) => supplyDetailsById[supply.id])
      .filter(Boolean);
    if (selection.length === 0) {
      msg.warning("Aucun approvisionnement à exporter avec les filtres actuels.");
      return;
    }

    const filtres = [
      searchTerm ? `recherche « ${searchTerm} »` : "",
      { today: "aujourd'hui", week: "cette semaine", month: "ce mois-ci", year: "cette année" }[supplyDateFilter] ?? "",
      { low: "montant < 100 000", medium: "montant entre 100 000 et 500 000", high: "montant > 500 000" }[supplyAmountFilter] ?? "",
      minAmount !== "" && maxAmount !== "" ? `montant de ${minAmount} à ${maxAmount}` : "",
      supplySupplierFilter !== "all"
        ? `fournisseur ${fournisseurs.find((f) => f._id === supplySupplierFilter)?.nom ?? ""}`.trim()
        : "",
    ].filter(Boolean).join(", ");

    setIsExportingSuppliesPdf(true);
    try {
      const token = localStorage.getItem("access_token");
      const storeRes = await fetch(`${getUrlServer()}/magasin/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const storeData = storeRes.ok ? await storeRes.json() : null;
      const store: SupplyPdfStore = storeData?.magasin || {
        denomination: localStorage.getItem("denomination_magasin") || undefined,
      };
      await generateSuppliesReportPdf(
        selection,
        store,
        store.logo || localStorage.getItem("logo_magasin"),
        { filtres: filtres || undefined },
      );
      msg.success(`PDF généré : ${selection.length} approvisionnement${selection.length > 1 ? "s" : ""}.`);
    } catch (error) {
      console.error("Erreur d'export PDF des approvisionnements :", error);
      msg.error("Impossible de générer le PDF des approvisionnements.");
    } finally {
      setIsExportingSuppliesPdf(false);
    }
  }, [
    filteredSupplies, supplyDetailsById, searchTerm, supplyDateFilter, supplyAmountFilter,
    minAmount, maxAmount, supplySupplierFilter, fournisseurs, msg,
  ]);

  const handleExport = useCallback(async () => {
    try {
      const token = localStorage.getItem("access_token");
      if (!token) {
        throw new Error("Non authentifié");
      }

      const response = await fetch(`${getUrlServer()}/produits/export`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Erreur HTTP: ${response.status}`);
      }

      const contentDisposition = response.headers.get("content-disposition");
      let filename = "produits_export.xlsx";

      if (contentDisposition) {
        const matches = contentDisposition.match(/filename="?(.+)"?/);
        if (matches && matches[1]) {
          filename = matches[1];
        }
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();

      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      showSuccessMessage(t("admin.dashboard.success"), true);
    } catch (err) {
      console.error("Erreur lors de l'export:", err);
      showErrorMessage(
        err instanceof Error ? err.message : "Erreur lors de l'export",
      );
    }
  }, []);

  const handleImportClick = () => {
    fileImportInputRef.current?.click();
  };

  // Écran tactile : pas de survol, l'aide de l'import s'ouvre au toucher du bouton
  // et le fichier se choisit depuis l'aide.
  const ecranTactile = typeof window !== "undefined" && window.matchMedia?.("(hover: none)").matches;
  const [aideImportOuverte, setAideImportOuverte] = useState(false);

  // Bilan de l'import : articles créés, ignorés (déjà présents) et lignes en erreur.
  const afficherResultatImport = (d: any, echec = false) => {
    const crees: string[] = d?.produits_crees || [];
    const ignores: string[] = d?.produits_ignores || [];
    const erreurs: string[] = d?.erreurs || [];
    const colonnesIgnorees: string[] = d?.colonnes_ignorees || [];
    if (!echec && !ignores.length && !erreurs.length && !colonnesIgnorees.length) {
      showSuccessMessage(d?.message || `${crees.length} article(s) importé(s).`, true);
      return;
    }
    (crees.length ? modal.info : modal.error)({
      title: crees.length ? "Importation terminée" : "Importation impossible",
      width: 640,
      okText: "Fermer",
      content: (
        <div className="max-h-[60vh] space-y-3 overflow-y-auto text-sm">
          <p className="m-0 font-semibold">{d?.error || d?.message}</p>
          {crees.length > 0 && <p className="m-0 text-emerald-700">{crees.length} article(s) créé(s).</p>}
          {ignores.length > 0 && (
            <p className="m-0 text-slate-600">
              Déjà présents dans le magasin, ignorés : {ignores.slice(0, 20).join(", ")}{ignores.length > 20 ? "…" : ""}
            </p>
          )}
          {colonnesIgnorees.length > 0 && (
            <p className="m-0 text-amber-700">Colonnes non reconnues, ignorées : {colonnesIgnorees.join(", ")}</p>
          )}
          {erreurs.length > 0 && (
            <ul className="m-0 list-disc space-y-1 pl-5 text-red-700">
              {erreurs.slice(0, 50).map((e) => <li key={e}>{e}</li>)}
              {erreurs.length > 50 && <li>… et {erreurs.length - 50} autre(s) ligne(s).</li>}
            </ul>
          )}
        </div>
      ),
    });
  };

  const handleExportArticlesPdf = async () => {
    setExportPdfArticles(true);
    try {
      await exporterArticlesPdf(filteredProducts, searchTerm ? `Recherche : « ${searchTerm} »` : undefined);
      msg.success(`PDF généré : ${filteredProducts.length} article(s).`);
    } catch (e) {
      console.error("Export PDF des articles :", e);
      msg.error("Impossible de générer le PDF des articles.");
    } finally {
      setExportPdfArticles(false);
    }
  };

  const handleFileImport = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];

    if (!file) {
      showErrorMessage("Aucun fichier sélectionné pour l'importation.");
      return;
    }

    const formData = new FormData();
    formData.append("fichier", file);

    const token = localStorage.getItem("access_token");
    if (!token) {
      showErrorMessage("Non authentifié. Veuillez vous reconnecter.");
      return;
    }

    try {
      showSuccessMessage("Importation en cours...", true);

      const response = await axios.post(
        `${getUrlServer()}/produits/import`,
        formData,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      afficherResultatImport(response.data);
      await rafraichirProduits();
    } catch (err: any) {
      console.error("Erreur lors de l'importation:", err);
      if (err.response?.data) {
        // Le serveur explique ce qui ne va pas (colonne absente, lignes en erreur…).
        afficherResultatImport(err.response.data, true);
      } else if (err.request) {
        showErrorMessage(
          "Erreur réseau: Pas de réponse du serveur. Vérifiez votre connexion ou l'URL du serveur.",
        );
      } else {
        showErrorMessage(`Erreur: ${err.message}`);
      }
    }
    if (event.target) {
      event.target.value = "";
    }
  };

  // Modification : la page d'édition a son propre lien dans le tableau ;
  // ici on recharge seulement la liste.
  const handleEditClick = useCallback(() => {
    rafraichirProduits();
  }, [rafraichirProduits]);

  const handleDeleteProduct = useCallback(async () => {
    try {
      const token = localStorage.getItem("access_token");
      if (!token || !selectedItem) {
        throw new Error("Non authentifié ou article non sélectionné");
      }

      const response = await fetch(
        `${getUrlServer()}/produits/${selectedItem}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || data.error || `Erreur HTTP: ${response.status}`);
      }

      queryClient.setQueryData<ApiProduit[]>(CLE_PRODUITS_LISTE, (prec) =>
        prec?.filter((p) => String(p._id) !== selectedItem),
      );
      rafraichirProduits();
      setShowDeleteModal(false);
      setSelectedItem("");
      showSuccessMessage(data.message || t("admin.dashboard.success"));
    } catch (err: any) {
      console.error("Erreur lors de la suppression de l'article:", err);
      showErrorMessage(
        err.response?.data?.message || err.message || "Erreur lors de la suppression de l'article"
      );
    }
  }, [selectedItem, queryClient, rafraichirProduits]);

  const handleSupplyDeleted = useCallback((deletedSupplyId: string) => {
    queryClient.setQueryData<ApiSupply[]>(CLE_APPROVISIONNEMENTS_LISTE, (prec) =>
      prec?.filter((s) => s.id !== deletedSupplyId),
    );
    // Le stock des articles a changé aussi.
    rafraichirApprovisionnements();
    rafraichirProduits();
    showSuccessMessage(t("admin.dashboard.success"));
  }, [queryClient, rafraichirApprovisionnements, rafraichirProduits]);

  const handleActionClick = useCallback(
    (action: string, itemId: string) => {
      setSelectedItem(itemId);
      const prod = products.find((p) => p.id === itemId);
      if (prod) setSelectedItemName(prod.name);

      if (action === "delete") {
        setShowDeleteModal(true);
      } else if (action === "supply") {
        setShowSupplyModal(true);
      } else if (action === "edit") {
        handleEditClick();
      } else if (action === "details") {
        console.log("Afficher détails pour:", itemId);
      }
    },
    [handleEditClick, products],
  );

  const handleSupplyConfirm = useCallback(
    async (quantity: number, amount: number, fournisseurId?: string) => {
      try {
        const token = localStorage.getItem("access_token");
        if (!token || !selectedItem) {
          throw new Error("Non authentifié ou article non sélectionné");
        }

        const body: Record<string, any> = {
          produit_id: selectedItem,
          quantite: quantity,
          montant: amount,
          first_name: supplyName,
        };
        if (fournisseurId) body.fournisseur_id = fournisseurId;

        const response = await fetch(`${getUrlServer()}/approvisionnements`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });

        if (!response.ok) {
          throw new Error(`Erreur HTTP: ${response.status}`);
        }

        await Promise.all([rafraichirApprovisionnements(), rafraichirProduits()]);

        setShowSupplyModal(false);
        setSelectedItem("");
        setSelectedItemName("");
        setSupplyName("");
        showSuccessMessage(t("admin.dashboard.success"));
      } catch (err) {
        console.error("Erreur lors de l'approvisionnement:", err);
        showErrorMessage(
          err instanceof Error
            ? err.message
            : "Erreur lors de l'approvisionnement",
        );
      }
    },
    [selectedItem, supplyName, rafraichirApprovisionnements, rafraichirProduits],
  );

  const handleTabChange = useCallback(
    (tab: "products" | "supply") => {
      setActiveTab(tab);
      // setCurrentPage(1);
      resetFilters();
      setShowFilters(false);
    },
    [resetFilters, setActiveTab],
  );

  // Rond de chargement plein écran au premier chargement seulement : ensuite,
  // les données restent affichées pendant qu'elles se rechargent.
  if (activeTab === "products" && produitsQuery.isPending) {
    return (
      <div className="flex justify-center items-center ">
        <Spin />
      </div>
    );
  }

  if (activeTab === "supply" && approvisionnementsQuery.isPending) {
    return (
      <div className="flex justify-center items-center ">
        <Spin />
      </div>
    );
  }

  return (
    <>
      <PageTitle>{t("admin.products.title")}</PageTitle>

      <div className="w-full p-3 sm:p-6 bg-white rounded-lg">
        {/* Blocs en fond blanc, icône à la couleur de l'application (comme l'écran des ventes).
            Téléphone : 2 blocs par ligne. */}
        {activeTab === "products" ? (
          <div className={`mb-6 grid grid-cols-2 gap-2.5 sm:gap-4 ${isAdmin ? "xl:grid-cols-3" : "md:grid-cols-2"}`}>
            <BlocStat
              titre={`${t("admin.products.total_products")} (Stock)`}
              valeur={totalProductsCount}
              unite={`${t("delivery.detailsModal.printUnit")}s`}
              aide={`${products.length} ${t("admin.products.different_references")}`}
              icone={<Package />}
            />
            {isAdmin && (
              <BlocStat
                titre={t("admin.products.purchase_value")}
                valeur={totalPurchaseValue}
                unite={t("delivery.productSelection.currency")}
                aide={t("admin.products.purchase_price")}
                icone={<Banknote />}
              />
            )}
            <BlocStat
              titre={t("admin.products.sale_value")}
              valeur={totalSaleValue}
              unite={t("delivery.productSelection.currency")}
              aide={t("admin.products.unit_price")}
              icone={<Banknote />}
              className={isAdmin ? "col-span-2 xl:col-span-1" : ""}
            />
          </div>
        ) : (
          <div className="mb-6 grid grid-cols-2 gap-2.5 sm:gap-4">
            <BlocStat
              titre={t("admin.supplies.total_quantity")}
              valeur={totalSuppliedQuantity}
              unite={`${t("delivery.detailsModal.printUnit")}s`}
              aide={t("admin.supplies.items_entered")}
              icone={<Package />}
            />
            <BlocStat
              titre={t("admin.supplies.total_amount")}
              valeur={totalSuppliedAmount}
              unite={t("delivery.productSelection.currency")}
              aide={t("admin.supplies.budget_invested")}
              icone={<Banknote />}
            />
          </div>
        )}

        <div className="mb-6">
          <div className="flex gap-2">
            <button
              onClick={() => handleTabChange("products")}
              className={`px-6 py-2.5 font-semibold text-sm rounded-lg transition-all duration-200 ${
                activeTab === "products"
                  ? "bg-purple-950 text-white shadow-md shadow-purple-950/30"
                  : "bg-white text-gray-500 border border-gray-200 hover:text-purple-950 hover:border-purple-200"
              }`}
            >
              {t("admin.products.title")}
            </button>
            <button
              onClick={() => handleTabChange("supply")}
              className={`px-6 py-2.5 font-semibold text-sm rounded-lg transition-all duration-200 ${
                activeTab === "supply"
                  ? "bg-purple-950 text-white shadow-md shadow-purple-950/30"
                  : "bg-white text-gray-500 border border-gray-200 hover:text-purple-950 hover:border-purple-200"
              }`}
            >
              {t("admin.supplies.title")}
            </button>
          </div>
        </div>

        {/* Barre d'outils en deux lignes : « trouver » (recherche, filtres) puis
            « agir » (import / export, actions). Les libellés ne se coupent jamais. */}
        <div className="mb-6 space-y-3 [&_a]:whitespace-nowrap [&_button]:whitespace-nowrap">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:min-w-[240px] sm:max-w-md sm:flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <input
                type="text"
                placeholder={activeTab === "supply" ? "Référence, magasinier ou article…" : t("admin.products.search_placeholder")}
                value={searchTerm}
                onChange={handleSearch}
                className="w-full pl-10 pr-4 py-2.5 border border-purple-100 bg-purple-50/50 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#3b1558]/30 focus:border-[#3b1558] transition-all"
              />
            </div>
            <button
              onClick={() => setShowFilters(!showFilters)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl transition-all duration-300 font-medium text-sm shadow-sm border ${
                showFilters
                  ? "bg-[#3b1558] text-white border-[#3b1558] shadow-md shadow-[#3b1558]/20"
                  : "bg-white text-gray-700 border-gray-200 hover:border-purple-300 hover:bg-purple-50"
              }`}
            >
              <Filter
                className={`w-4 h-4 ${showFilters ? "text-white" : "text-gray-500"}`}
              />
              <span className="hidden sm:inline">
                {t("admin.products.filters")}
              </span>
              {activeTab === "supply" && nbFiltresApprov > 0 && (
                <span className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold ${showFilters ? "bg-white text-[#3b1558]" : "bg-[#3b1558] text-white"}`}>
                  {nbFiltresApprov}
                </span>
              )}
            </button>
            {activeTab === "products" && (
              <Tooltip
                title={
                  showAvaries
                    ? "Afficher tous les articles"
                    : "Afficher uniquement les articles signalés en avarie"
                }
              >
                <button
                  onClick={() => setShowAvaries((current) => !current)}
                  aria-pressed={showAvaries}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl transition-all duration-300 font-medium text-sm shadow-sm border ${
                    showAvaries
                      ? "bg-purple-950 text-white border-purple-950 shadow-md shadow-purple-950/20"
                      : "bg-white text-gray-700 border-gray-200 hover:border-purple-300 hover:bg-purple-50"
                  }`}
                >
                  <PackageX
                    className={`w-4 h-4 ${showAvaries ? "text-white" : "text-purple-950"}`}
                  />
                  <span className="hidden sm:inline">Avaries</span>
                  {nombreProduitsAvaries > 0 && (
                    <span
                      className={`min-w-5 rounded-full px-1.5 text-center text-xs font-bold ${
                        showAvaries ? "bg-white text-purple-950" : "bg-purple-950 text-white"
                      }`}
                    >
                      {nombreProduitsAvaries}
                    </span>
                  )}
                </button>
              </Tooltip>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {activeTab === "supply" && (
                <Tooltip title="Télécharger en PDF les articles des approvisionnements affichés (filtres compris)">
                    <button
                      onClick={handleExportSuppliesPdf}
                      disabled={isExportingSuppliesPdf}
                      className="group flex items-center gap-2 px-4 py-2.5 text-[#3b1558] bg-white hover:bg-purple-50 rounded-xl transition-all duration-200 shadow-sm border border-purple-200 font-semibold text-sm disabled:opacity-60 disabled:cursor-wait"
                    >
                      {isExportingSuppliesPdf ? (
                        <Spin size="small" />
                      ) : (
                        <FileDown className="w-4 h-4" />
                      )}
                      <span className="hidden sm:inline">Exporter PDF</span>
                    </button>
                  </Tooltip>
              )}
            <input
              type="file"
              ref={fileImportInputRef}
              onChange={handleFileImport}
              accept=".xlsx, .xls"
              className="hidden"
            />
            {activeTab === "products" && (
              <div className="flex items-center bg-gray-100 p-1 rounded-xl border border-gray-200">
                {peut("produits.importer") && (
                <Popover
                  title={
                    <span className="font-bold text-gray-800 flex items-center gap-2">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />{" "}
                      Colonnes du fichier Excel à importer
                    </span>
                  }
                  content={
                    <ImportExcelAide
                      onChoisirFichier={
                        ecranTactile
                          ? () => {
                              setAideImportOuverte(false);
                              handleImportClick();
                            }
                          : undefined
                      }
                    />
                  }
                  mouseLeaveDelay={0.3}
                  placement={ecranTactile ? "bottomLeft" : "bottomRight"}
                  trigger={ecranTactile ? "click" : "hover"}
                  {...(ecranTactile ? { open: aideImportOuverte, onOpenChange: setAideImportOuverte } : {})}
                >
                  <button
                    onClick={ecranTactile ? undefined : handleImportClick}
                    className="group flex items-center gap-1.5 px-2.5 sm:gap-2 sm:px-4 py-2 text-emerald-700 bg-white hover:bg-emerald-50 rounded-lg transition-all duration-200 shadow-sm border border-emerald-200 font-semibold text-sm"
                  >
                    <div className="p-1 rounded bg-emerald-100/70 group-hover:bg-emerald-100 transition-colors">
                      <FileUp className="w-4 h-4" />
                    </div>
                    <span className="hidden sm:inline">Importer Excel</span>
                    <span className="sm:hidden">Importer</span>
                  </button>
                </Popover>
                )}

                <div className="w-px h-6 bg-gray-200 mx-1"></div>

                <Tooltip title="Télécharger la liste actuelle en format Excel">
                  <button
                    onClick={handleExport}
                    className="group flex items-center gap-1.5 px-2.5 sm:gap-2 sm:px-4 py-2 text-[#3b1558] bg-white hover:bg-purple-50 rounded-lg transition-all duration-200 shadow-sm border border-purple-200 font-semibold text-sm"
                  >
                    <div className="p-1 rounded bg-purple-100/50 group-hover:bg-purple-100 transition-colors">
                      <FileDown className="w-4 h-4" />
                    </div>
                    <span className="hidden sm:inline">Exporter Excel</span>
                    <span className="sm:hidden">Excel</span>
                  </button>
                </Tooltip>

                <div className="w-px h-6 bg-gray-200 mx-1"></div>

                <Tooltip title="Télécharger en PDF les articles affichés (filtres et recherche compris)">
                  <button
                    onClick={handleExportArticlesPdf}
                    disabled={exportPdfArticles}
                    className="group flex items-center gap-1.5 px-2.5 sm:gap-2 sm:px-4 py-2 text-[#3b1558] bg-white hover:bg-purple-50 rounded-lg transition-all duration-200 shadow-sm border border-purple-200 font-semibold text-sm disabled:opacity-60 disabled:cursor-wait"
                  >
                    <div className="p-1 rounded bg-purple-100/50 group-hover:bg-purple-100 transition-colors">
                      {exportPdfArticles ? <Spin size="small" /> : <FileDown className="w-4 h-4" />}
                    </div>
                    <span className="hidden sm:inline">Exporter PDF</span>
                    <span className="sm:hidden">PDF</span>
                  </button>
                </Tooltip>
              </div>
            )}
            </div>
            {activeTab === "products" ? (
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                <Tooltip title="Voir les articles supprimés">
                  <button
                    onClick={() => setShowCorbeilleDrawer(true)}
                    aria-label="Articles supprimés"
                    className="flex items-center justify-center gap-2 px-3 py-2.5 bg-slate-50 text-slate-600 rounded-xl hover:bg-slate-100 hover:text-slate-800 transition-all duration-200 border border-slate-200 group font-medium text-sm"
                  >
                    <Trash2 className="h-5 w-5 group-hover:scale-110 transition-transform" />
                  </button>
                </Tooltip>

                {peut("produits.modifier") && (
                  <Tooltip title="Associer les codes-barres des emballages et imprimer les étiquettes">
                    <Link
                      to="codes-barres"
                      className="flex items-center justify-center gap-2 px-3 py-2.5 bg-white !text-[#3b1558] rounded-xl hover:bg-purple-50 transition-all duration-200 border border-purple-200 font-semibold text-sm"
                    >
                      <ScanBarcode className="h-5 w-5" />
                      <span className="hidden sm:inline">Codes-barres</span>
                    </Link>
                  </Tooltip>
                )}

                {peut("produits.creer") && (
                  <Link
                    to="add_product"
                    className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-[#3b1558] to-[#5b2286] !text-white rounded-xl font-bold text-sm shadow-lg shadow-[#3b1558]/20 hover:shadow-xl hover:shadow-[#3b1558]/30 hover:-translate-y-0.5 transition-all duration-300 active:scale-95"
                  >
                    <Plus className="h-5 w-5" />
                    <span className="!text-white">
                      {t("admin.products.create_btn")}
                    </span>
                  </Link>
                )}
              </div>
            ) : (
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                <Tooltip title="Voir les approvisionnements supprimés">
                  <button
                    onClick={() => setShowSupplyCorbeilleDrawer(true)}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 bg-slate-50 text-slate-600 rounded-xl hover:bg-slate-100 hover:text-slate-800 transition-all duration-200 border border-slate-200 group font-medium text-sm"
                  >
                    <span className="hidden 2xl:inline">Approvisionnements supprimés</span>
                    <Trash2 className="h-5 w-5 group-hover:scale-110 transition-transform" />
                  </button>
                </Tooltip>

                {peut("stock.approvisionner") && (
                <Link
                  to="/admin/dashboard/produits_approvisionnements/productselect"
                  className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-[#3b1558] to-[#5b2286] !text-white rounded-xl font-bold text-sm shadow-lg shadow-[#3b1558]/20 hover:shadow-xl hover:shadow-[#3b1558]/30 hover:-translate-y-0.5 transition-all duration-300 active:scale-95"
                >
                  <Plus className="h-5 w-5" />
                  <span className="!text-white">
                    {t("admin.supplies.new_supply")}
                  </span>
                  <ChevronRight className="w-4 h-4 opacity-50 hidden sm:block" />
                </Link>
                )}
              </div>
            )}
          </div>
        </div>

        {showFilters && (
          <div className="bg-purple-50 p-5 rounded-2xl mb-6 border border-purple-100 shadow-inner animate-in slide-in-from-top-4 fade-in duration-200">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-semibold text-[#3b1558] flex items-center gap-2">
                <Filter className="w-4 h-4" />
                {t("admin.products.filters")}
              </h3>
              <button
                onClick={() => setShowFilters(false)}
                className="text-gray-400 hover:text-rose-500 bg-white p-1 rounded-full border border-gray-200 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeTab === "products" ? (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#3b1558] mb-1.5 uppercase tracking-wider">
                    {t("admin.products.status.all")}
                  </label>
                  <select
                    value={productStatusFilter}
                    onChange={(e) => setProductStatusFilter(e.target.value)}
                    className="w-full p-2 border border-purple-200 bg-white rounded-lg focus:ring-2 focus:ring-[#3b1558]/20 outline-none text-sm font-medium text-gray-700"
                  >
                    <option value="all">
                      {t("admin.products.status.all")}
                    </option>
                    <option value="stock">
                      {t("admin.products.status.in_stock")}
                    </option>
                    <option value="rupture">
                      {t("admin.products.status.out_of_stock")}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3b1558] mb-1.5 uppercase tracking-wider">
                    {t("admin.products.category")}
                  </label>
                  <select
                    value={productCategoryFilter}
                    onChange={(e) => setProductCategoryFilter(e.target.value)}
                    className="w-full p-2 border border-purple-200 bg-white rounded-lg focus:ring-2 focus:ring-[#3b1558]/20 outline-none text-sm font-medium text-gray-700"
                  >
                    <option value="all">
                      {t("admin.products.categories.all")}
                    </option>
                    {productCategories.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3b1558] mb-1.5 uppercase tracking-wider">
                    Niveau de stock
                  </label>
                  <select
                    value={productAlertFilter}
                    onChange={(e) => setProductAlertFilter(e.target.value)}
                    className="w-full p-2 border border-purple-200 bg-white rounded-lg focus:ring-2 focus:ring-[#3b1558]/20 outline-none text-sm font-medium text-gray-700"
                  >
                    <option value="all">Tous les niveaux</option>
                    <option value="critical">Stock Critique (≤ seuil)</option>
                    <option value="normal">Stock Normal</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3b1558] mb-1.5 uppercase tracking-wider">
                    Fournisseur
                  </label>
                  <select
                    value={productSupplierFilter}
                    onChange={(e) => setProductSupplierFilter(e.target.value)}
                    className="w-full p-2 border border-purple-200 bg-white rounded-lg focus:ring-2 focus:ring-[#3b1558]/20 outline-none text-sm font-medium text-gray-700"
                  >
                    <option value="all">Tous les fournisseurs</option>
                    {fournisseurs.map((fournisseur) => (
                      <option key={fournisseur._id} value={fournisseur._id}>
                        {fournisseur.nom}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {/* La période se choisit avec les boutons au-dessus de la liste. */}
                <div>
                  <label className="block text-xs font-semibold text-[#3b1558] mb-1.5 uppercase tracking-wider">
                    {t("delivery.ordersTable.amount")}
                  </label>
                  <select
                    value={supplyAmountFilter}
                    onChange={(e) => setSupplyAmountFilter(e.target.value)}
                    className="w-full p-2 border border-purple-200 bg-white rounded-lg focus:ring-2 focus:ring-[#3b1558]/20 outline-none text-sm font-medium text-gray-700"
                  >
                    <option value="all">Tous les montants</option>
                    <option value="low">
                      {t("admin.supplies.filters.less_than_100k")}{" "}
                      {t("delivery.productSelection.currency")}
                    </option>
                    <option value="medium">
                      {t("admin.supplies.filters.between_100k_500k")}{" "}
                      {t("delivery.productSelection.currency")}
                    </option>
                    <option value="high">
                      {t("admin.supplies.filters.more_than_500k")}{" "}
                      {t("delivery.productSelection.currency")}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3b1558] mb-1.5 uppercase tracking-wider">
                    Fournisseur
                  </label>
                  <select
                    value={supplySupplierFilter}
                    onChange={(e) => setSupplySupplierFilter(e.target.value)}
                    className="w-full p-2 border border-purple-200 bg-white rounded-lg focus:ring-2 focus:ring-[#3b1558]/20 outline-none text-sm font-medium text-gray-700"
                  >
                    <option value="all">Tous les fournisseurs</option>
                    {fournisseurs.map((fournisseur) => (
                      <option key={fournisseur._id} value={fournisseur._id}>
                        {fournisseur.nom}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#3b1558] mb-1.5 uppercase tracking-wider">
                      Montant min
                    </label>
                    <input
                      type="number"
                      placeholder="Min"
                      value={minAmount}
                      onChange={(e) => setMinAmount(e.target.value)}
                      className="w-full p-2 border border-purple-200 bg-white rounded-lg focus:ring-2 focus:ring-[#3b1558]/20 outline-none text-sm font-medium text-gray-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#3b1558] mb-1.5 uppercase tracking-wider">
                      Montant max
                    </label>
                    <input
                      type="number"
                      placeholder="Max"
                      value={maxAmount}
                      onChange={(e) => setMaxAmount(e.target.value)}
                      className="w-full p-2 border border-purple-200 bg-white rounded-lg focus:ring-2 focus:ring-[#3b1558]/20 outline-none text-sm font-medium text-gray-700"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-3">
              <button
                onClick={resetFilters}
                className="px-5 py-2.5 bg-white text-gray-700 font-semibold rounded-xl text-sm hover:bg-gray-50 border border-gray-200 transition-colors shadow-sm"
              >
                Réinitialiser
              </button>
              <button
                onClick={() => setShowFilters(false)}
                className="px-5 py-2.5 bg-[#3b1558] text-white font-semibold rounded-xl text-sm hover:bg-[#5b2286] transition-colors shadow-md shadow-[#3b1558]/20"
              >
                Appliquer les filtres
              </button>
            </div>
          </div>
        )}

        <div className="w-full">
          {activeTab === "products" ? (
            <ProductTable
              products={filteredProducts}
              onActionClick={handleActionClick}
              isAdmin={isAdmin}
              showAvaries={showAvaries}
              onProvisionSuccess={() => {
                rafraichirProduits();
                rafraichirApprovisionnements();
              }}
            />
          ) : (
            <>
            {/* Téléphone : titre et nombre sur une ligne, périodes sur une ligne qui défile. */}
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="flex items-center justify-between sm:contents">
                <span className="mr-1 text-xs font-bold uppercase tracking-wider text-slate-500">Période</span>
                <span className="text-sm font-semibold text-slate-600 sm:order-last sm:ml-auto">
                  {filteredSupplies.length} approvisionnement{filteredSupplies.length > 1 ? "s" : ""}
                </span>
              </div>
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
              {PERIODES.map((p) => (
                <button
                  key={p.valeur}
                  type="button"
                  aria-pressed={supplyDateFilter === p.valeur}
                  onClick={() => setSupplyDateFilter(p.valeur)}
                  className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                    supplyDateFilter === p.valeur
                      ? "border-[#3b1558] bg-[#3b1558] text-white"
                      : "border-purple-200 bg-white text-[#3b1558] hover:bg-purple-50"
                  }`}
                >
                  {p.libelle}
                </button>
              ))}
              </div>
            </div>
            {/* Filtres du panneau en cours, retirables un par un. */}
            {nbFiltresApprov > 0 && (
              <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
                {supplyAmountFilter !== "all" && (
                  <FiltreActif onRetirer={() => setSupplyAmountFilter("all")}>
                    {{ low: "Moins de 100 000", medium: "100 000 à 500 000", high: "Plus de 500 000" }[supplyAmountFilter]} {symboleDevise()}
                  </FiltreActif>
                )}
                {supplySupplierFilter !== "all" && (
                  <FiltreActif onRetirer={() => setSupplySupplierFilter("all")}>
                    {fournisseurs.find((f) => f._id === supplySupplierFilter)?.nom ?? "Fournisseur"}
                  </FiltreActif>
                )}
                {minAmount !== "" && (
                  <FiltreActif onRetirer={() => setMinAmount("")}>Min {Number(minAmount).toLocaleString("fr-FR")} {symboleDevise()}</FiltreActif>
                )}
                {maxAmount !== "" && (
                  <FiltreActif onRetirer={() => setMaxAmount("")}>Max {Number(maxAmount).toLocaleString("fr-FR")} {symboleDevise()}</FiltreActif>
                )}
                <button type="button" onClick={resetFilters} className="font-semibold text-[#3b1558] underline-offset-2 hover:underline">
                  Tout effacer
                </button>
              </div>
            )}
            <SupplyTable
              supplies={filteredSupplies}
              loading={approvisionnementsQuery.isFetching && supplies.length === 0}
              onActionClick={handleActionClick}
              onSupplyDeleted={handleSupplyDeleted}
            />
            </>
          )}
        </div>
        <DeleteModal
          isOpen={showDeleteModal}
          onClose={() => setShowDeleteModal(false)}
          onConfirm={handleDeleteProduct}
        />

        <SupplyModal
          isOpen={showSupplyModal}
          onClose={() => setShowSupplyModal(false)}
          onConfirm={handleSupplyConfirm}
          productId={selectedItem}
          productName={selectedItemName}
          supplyName={supplyName}
          setSupplyName={setSupplyName}
        />

        {showCorbeilleDrawer && (
          <CorbeilleProductDrawer
            onClose={() => setShowCorbeilleDrawer(false)}
            onRestoreSuccess={() => {
              rafraichirProduits();
            }}
          />
        )}

        <style>{`
          /* Premium Tabs Styling */
          .custom-tabs .ant-tabs-nav::before {
            border-bottom: 2px solid #e2e8f0 !important;
          }
          .custom-tabs .ant-tabs-tab {
            background-color: #f8fafc !important;
            border: 1px solid #e2e8f0 !important;
            border-bottom: none !important;
            border-radius: 10px 10px 0 0 !important;
            transition: all 0.3s ease;
            padding: 12px 28px !important;
            margin-right: 6px !important;
          }
          .custom-tabs .ant-tabs-tab-btn {
            font-weight: 600 !important;
            font-size: 15px !important;
            color: #64748b !important;
          }
          .custom-tabs .ant-tabs-tab:hover {
            background-color: #f1f5f9 !important;
          }
          .custom-tabs .ant-tabs-tab:hover .ant-tabs-tab-btn {
            color: #060c15ff !important;
          }
          .custom-tabs .ant-tabs-tab-active {
            background-color: #060c15ff !important;
            border-color: #060c15ff !important;
            box-shadow: 0 -4px 6px -1px rgba(6, 12, 21, 0.2);
          }
          .custom-tabs .ant-tabs-tab-active .ant-tabs-tab-btn {
            color: white !important;
            text-shadow: 0 1px 2px rgba(0,0,0,0.1);
          }
        `}</style>
      </div>

      {showSupplyCorbeilleDrawer && (
        <CorbeilleSupplyDrawer
          onClose={() => setShowSupplyCorbeilleDrawer(false)}
          onRestoreSuccess={() => {
            rafraichirApprovisionnements();
            rafraichirProduits();
          }}
        />
      )}
    </>
  );
};

export default Produiapprivisionnements;
