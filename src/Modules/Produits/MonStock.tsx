// Articles du gérant : le stock de son sous-magasin, dans le même style que
// les pages de l'admin (chiffres en haut, recherche, tableau ou cartes). En
// lecture seule : les articles se créent et s'approvisionnent chez l'admin.
import React, { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import {
  App, Card, Col, ConfigProvider, Descriptions, Drawer, Grid, Input, Row, Segmented, Select, Spin, Table, Tag,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { AlertTriangle, Boxes, Layers, LayoutGrid, Package, Search, ShoppingCart, Table2, Wallet } from "lucide-react";
import PageTitle from "../../Components/PageTitle";
import ImageArticle from "../../Components/ImageArticle";
import Pagination from "../../Components/admin/livaision/livraisonfinal/Pagination";
import { decomposerStock, contenuConditionnement } from "../../Components/admin/approvisonnement/conditioning";
import { getUrlServer } from "../../configServer";
import { espace } from "../../espaceRole";
import images from "@/assets/no_data.png";
import { symboleDevise } from "../../devise";

const PURPLE_950 = "#3b0764";
const SEUIL_DEFAUT = 2; // sans seuil d'alerte sur la fiche : « stock bas » à 2 unités ou moins
const CLE_VUE = "stockGerant.vue";

interface Conditionnement {
  _id: string | { $oid: string };
  nom: string;
  facteur: number;
  prix_conditionnement?: number;
  contenu_nom?: string | null;
  contenu_nombre?: number | null;
}

interface ArticleBrut {
  _id: string;
  nom: string;
  description?: string;
  prix: number;
  unite?: string;
  image?: string | null;
  code_barre?: string | null;
  quantite_livreur?: number;
  seuil_alerte?: number | null;
  conditionnements?: Conditionnement[];
}

interface Article extends ArticleBrut {
  categorie: string;
  stock: number;
  statut: "rupture" | "bas" | "ok";
}

const nombre = (n: number) => Math.round(n || 0).toLocaleString("fr-FR");
const argent = (n: number) => `${nombre(n)} ${symboleDevise()}`;

const lireStock = async (): Promise<{ _id: string; nom: string; produits: ArticleBrut[] }[]> =>
  (await axios.get(`${getUrlServer()}/livreurs/stock_par_categorie`, {
    headers: { Authorization: `Bearer ${localStorage.getItem("access_token")}` },
  })).data;

const STATUTS = {
  rupture: { libelle: "Rupture", couleur: "red" },
  bas: { libelle: "Stock bas", couleur: "orange" },
  ok: { libelle: "En stock", couleur: "green" },
} as const;

const statutDe = (stock: number, seuil?: number | null): Article["statut"] =>
  stock <= 0 ? "rupture" : stock <= (seuil ?? SEUIL_DEFAUT) ? "bas" : "ok";

const imageUrl = (a: ArticleBrut) => (a.image && a.image.startsWith("http") ? a.image : null);

const MonStockInner: React.FC = () => {
  const ecrans = Grid.useBreakpoint();
  const [params, setParams] = useSearchParams();
  const [recherche, setRecherche] = useState("");
  const [categorie, setCategorie] = useState<string | undefined>();
  const [statut, setStatut] = useState<Article["statut"] | undefined>();
  const [page, setPage] = useState(1);
  const [parPage, setParPage] = useState(12);
  const [vueChoisie, setVueChoisie] = useState<"tableau" | "cartes" | null>(() => {
    try {
      const v = localStorage.getItem(CLE_VUE);
      return v === "tableau" || v === "cartes" ? v : null;
    } catch {
      return null;
    }
  });
  // Par défaut : cartes sur téléphone, tableau sur ordinateur.
  const vue = vueChoisie ?? (ecrans.md ? "tableau" : "cartes");

  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["stock-gerant"], queryFn: lireStock });

  const articles = useMemo<Article[]>(
    () =>
      (data ?? []).flatMap((c) =>
        c.produits.map((p) => {
          const stock = Number(p.quantite_livreur) || 0;
          return { ...p, categorie: c.nom, stock, statut: statutDe(stock, p.seuil_alerte) };
        }),
      ),
    [data],
  );

  const filtres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return articles
      .filter((a) => !q || a.nom.toLowerCase().includes(q) || (a.code_barre || "").includes(q))
      .filter((a) => !categorie || a.categorie === categorie)
      .filter((a) => !statut || a.statut === statut)
      .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || a.nom.localeCompare(b.nom, "fr", { numeric: true }));
  }, [articles, recherche, categorie, statut]);

  const chiffres = useMemo(
    () => ({
      references: articles.length,
      unites: articles.reduce((s, a) => s + Math.max(a.stock, 0), 0),
      valeur: articles.reduce((s, a) => s + Math.max(a.stock, 0) * (Number(a.prix) || 0), 0),
      alertes: articles.filter((a) => a.statut !== "ok").length,
      ruptures: articles.filter((a) => a.statut === "rupture").length,
    }),
    [articles],
  );

  const pageCourante = Math.min(page, Math.max(1, Math.ceil(filtres.length / parPage)));
  const visibles = filtres.slice((pageCourante - 1) * parPage, pageCourante * parPage);

  // Fiche d'un article : ouverte par l'adresse (?article=…), pour les liens du tableau de bord.
  const idOuvert = params.get("article");
  const ouvert = articles.find((a) => a._id === idOuvert) ?? null;
  const ouvrir = (id: string | null) => setParams(id ? { article: id } : {}, { replace: true });

  const colonnes: ColumnsType<Article> = [
    {
      title: "Article",
      key: "article",
      render: (_, a) => (
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-100 bg-slate-50">
            <ImageArticle src={imageUrl(a)} alt={a.nom} className="h-full w-full object-contain" tailleIcone={18} />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold text-slate-900">{a.nom}</span>
            {a.code_barre && <span className="block truncate text-[11px] text-slate-400">{a.code_barre}</span>}
          </span>
        </span>
      ),
    },
    { title: "Catégorie", dataIndex: "categorie", key: "categorie", width: 170, render: (c: string) => <Tag color="purple">{c}</Tag> },
    {
      title: "Stock",
      key: "stock",
      width: 200,
      sorter: (a, b) => a.stock - b.stock,
      render: (_, a) => {
        const detail = decomposerStock(a.stock, a.conditionnements ?? [], a.unite || "u");
        return (
          <span className="flex flex-col">
            <span className="font-bold tabular-nums text-slate-900">
              {nombre(a.stock)} <span className="text-xs font-medium text-slate-400">{a.unite}</span>
            </span>
            {detail && <span className="text-[11px] text-slate-500">{detail}</span>}
          </span>
        );
      },
    },
    {
      title: "Prix de vente",
      key: "prix",
      width: 140,
      align: "right",
      sorter: (a, b) => a.prix - b.prix,
      render: (_, a) => <span className="whitespace-nowrap font-semibold text-purple-950">{argent(a.prix)}</span>,
    },
    {
      title: "Valeur",
      key: "valeur",
      width: 140,
      align: "right",
      sorter: (a, b) => a.stock * a.prix - b.stock * b.prix,
      render: (_, a) => <span className="whitespace-nowrap text-slate-600">{argent(Math.max(a.stock, 0) * a.prix)}</span>,
    },
    {
      title: "Statut",
      key: "statut",
      width: 120,
      render: (_, a) => <Tag color={STATUTS[a.statut].couleur} className="font-semibold">{STATUTS[a.statut].libelle}</Tag>,
    },
  ];

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <>
      <PageTitle>Articles</PageTitle>
      <div className="min-h-screen w-full rounded-lg bg-white p-4 pb-10 sm:p-6">
        {/* En-tête */}
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold text-slate-900 sm:text-2xl">Mon stock</h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Les articles de votre sous-magasin. Ils vous sont remis par l'administrateur (approvisionnement).
            </p>
          </div>
          <Link
            to={espace().nouvelleVente}
            style={{ backgroundColor: PURPLE_950 }}
            className="flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold !text-white shadow-lg shadow-purple-950/20 transition hover:opacity-90"
          >
            <ShoppingCart size={17} /> Nouvelle vente
          </Link>
        </div>

        {isError && (
          <div className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
            Votre stock n'a pas pu être chargé.{" "}
            <button type="button" onClick={() => refetch()} className="font-semibold underline">Réessayer</button>
          </div>
        )}

        {/* Chiffres clés */}
        <Row gutter={[12, 12]} className="mb-5">
          {[
            { titre: "Articles", valeur: nombre(chiffres.references), icone: <Boxes />, aide: `${nombre(chiffres.unites)} unités en stock` },
            { titre: "Valeur du stock", valeur: nombre(chiffres.valeur), argent: true, icone: <Wallet />, aide: "Au prix de vente" },
            { titre: "À surveiller", valeur: nombre(chiffres.alertes), icone: <AlertTriangle />,
              aide: chiffres.ruptures ? `dont ${chiffres.ruptures} en rupture` : "Aucune rupture" },
          ].map((c) => (
            <Col xs={c.titre === "À surveiller" ? 24 : 12} md={8} key={c.titre}>
              <Card className="h-full border-slate-200 shadow-sm" styles={{ body: { padding: ecrans.sm ? "14px 16px" : "12px" } }}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-950 text-white shadow-md sm:h-12 sm:w-12 [&_svg]:h-5 [&_svg]:w-5 sm:[&_svg]:h-6 sm:[&_svg]:w-6">
                    {c.icone}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-500 sm:text-[13px]">{c.titre}</div>
                    <div className="flex flex-wrap items-baseline gap-x-1 text-[17px] font-extrabold leading-tight text-slate-900 sm:text-2xl">
                      <span className="tabular-nums">{c.valeur}</span>
                      {c.argent && <span className="text-[11px] font-bold text-purple-950 sm:text-sm">{symboleDevise()}</span>}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-slate-500 sm:text-xs">{c.aide}</div>
                  </div>
                </div>
              </Card>
            </Col>
          ))}
        </Row>

        {/* Recherche et filtres */}
        <div className="mb-3 grid grid-cols-1 gap-2 md:grid-cols-[1fr_auto_auto]">
          <Input
            size="large"
            allowClear
            placeholder="Rechercher un article ou un code-barre"
            prefix={<Search size={17} className="text-slate-400" />}
            value={recherche}
            onChange={(e) => { setRecherche(e.target.value); setPage(1); }}
            className="rounded-xl"
          />
          <Select
            size="large"
            allowClear
            placeholder="Toutes les catégories"
            value={categorie}
            onChange={(v) => { setCategorie(v); setPage(1); }}
            options={[...new Set(articles.map((a) => a.categorie))].map((c) => ({ value: c, label: c }))}
            className="md:w-56"
          />
          <Select
            size="large"
            allowClear
            placeholder="Tous les statuts"
            value={statut}
            onChange={(v) => { setStatut(v); setPage(1); }}
            options={(Object.keys(STATUTS) as Article["statut"][]).map((s) => ({ value: s, label: STATUTS[s].libelle }))}
            className="md:w-44"
          />
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-500">
            {filtres.length} article{filtres.length > 1 ? "s" : ""}
          </span>
          <Segmented
            value={vue}
            onChange={(v) => {
              setVueChoisie(v as "tableau" | "cartes");
              try { localStorage.setItem(CLE_VUE, String(v)); } catch { /* sans stockage : choix pour cette visite */ }
            }}
            options={[
              { value: "tableau", label: <span className="flex items-center gap-1.5"><Table2 size={15} />Tableau</span> },
              { value: "cartes", label: <span className="flex items-center gap-1.5"><LayoutGrid size={15} />Cartes</span> },
            ]}
          />
        </div>

        {filtres.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 py-16">
            <img src={images} alt="" className="mb-3 h-28 w-28 object-contain opacity-80" />
            <span className="text-sm font-semibold text-slate-500">
              {articles.length ? "Aucun article ne correspond à votre recherche." : "Votre stock est vide : demandez un approvisionnement à l'administrateur."}
            </span>
          </div>
        ) : vue === "tableau" ? (
          <Table<Article>
            rowKey="_id"
            columns={colonnes}
            dataSource={visibles}
            pagination={false}
            scroll={{ x: 860 }}
            onRow={(a) => ({ onClick: () => ouvrir(a._id), className: "cursor-pointer" })}
          />
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
            {visibles.map((a) => (
              <button
                type="button"
                key={a._id}
                onClick={() => ouvrir(a._id)}
                className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-start transition hover:-translate-y-0.5 hover:border-purple-300 hover:shadow-lg"
              >
                <span className="relative flex aspect-[4/3] w-full items-center justify-center bg-slate-50">
                  <ImageArticle src={imageUrl(a)} alt={a.nom} className="h-full w-full object-contain p-1.5" classeVide="h-full w-full" tailleIcone={26} />
                  <span className={`absolute bottom-1.5 start-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm ${
                    a.statut === "rupture" ? "bg-red-600 text-white" : a.statut === "bas" ? "bg-amber-400 text-amber-950" : "bg-white/95 text-emerald-700"
                  }`}>
                    {a.statut === "rupture" ? "Rupture" : `Stock ${nombre(a.stock)}`}
                  </span>
                </span>
                <span className="flex flex-1 flex-col gap-0.5 p-2">
                  <span className="truncate text-[9px] font-bold uppercase tracking-wide text-purple-900/60">{a.categorie}</span>
                  <span className="line-clamp-2 min-h-[2.4em] text-xs font-bold leading-tight text-slate-900">{a.nom}</span>
                  <span className="text-[13px] font-extrabold text-purple-950">{argent(a.prix)}</span>
                  {(a.conditionnements ?? []).length > 0 && (
                    <span className="mt-0.5 flex min-w-0 items-center gap-1 rounded bg-purple-50 px-1.5 py-0.5 text-[9px] font-bold text-purple-950">
                      <Layers size={10} className="shrink-0" />
                      <span className="truncate">{(a.conditionnements ?? []).map((c) => `${c.nom} ×${c.facteur}`).join(" · ")}</span>
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
        )}

        {filtres.length > 0 && (
          <Pagination
            totalItems={filtres.length}
            itemsPerPage={parPage}
            currentPage={pageCourante}
            onPageChange={setPage}
            pageSizeOptions={[12, 24, 48]}
            onItemsPerPageChange={(n) => { setParPage(n); setPage(1); }}
          />
        )}
      </div>

      {/* Fiche de l'article */}
      <Drawer
        open={!!ouvert}
        onClose={() => ouvrir(null)}
        width={ecrans.md ? 460 : "100%"}
        title={<span className="font-bold text-purple-950">{ouvert?.nom}</span>}
      >
        {ouvert && (
          <div className="flex flex-col gap-4">
            <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-2xl bg-slate-50">
              <ImageArticle src={imageUrl(ouvert)} alt={ouvert.nom} className="h-full w-full object-contain p-3" classeVide="h-full w-full" tailleIcone={48} />
            </div>
            <div className="flex items-center justify-between rounded-xl bg-purple-50 px-4 py-3">
              <span className="text-sm text-slate-600">En stock</span>
              <span className="text-xl font-extrabold text-purple-950">
                {nombre(ouvert.stock)} <span className="text-sm font-semibold">{ouvert.unite}</span>
              </span>
            </div>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="Catégorie">{ouvert.categorie}</Descriptions.Item>
              <Descriptions.Item label="Prix de vente">{argent(ouvert.prix)} / {ouvert.unite || "unité"}</Descriptions.Item>
              <Descriptions.Item label="Statut">
                <Tag color={STATUTS[ouvert.statut].couleur}>{STATUTS[ouvert.statut].libelle}</Tag>
              </Descriptions.Item>
              {decomposerStock(ouvert.stock, ouvert.conditionnements ?? [], ouvert.unite || "u") && (
                <Descriptions.Item label="Rangé en">{decomposerStock(ouvert.stock, ouvert.conditionnements ?? [], ouvert.unite || "u")}</Descriptions.Item>
              )}
              <Descriptions.Item label="Valeur">{argent(Math.max(ouvert.stock, 0) * ouvert.prix)}</Descriptions.Item>
              {ouvert.code_barre && <Descriptions.Item label="Code-barre">{ouvert.code_barre}</Descriptions.Item>}
              {ouvert.description && <Descriptions.Item label="Description">{ouvert.description}</Descriptions.Item>}
            </Descriptions>
            {(ouvert.conditionnements ?? []).length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Conditionnements</p>
                <div className="flex flex-col gap-1.5">
                  {(ouvert.conditionnements ?? []).map((c) => (
                    <div key={typeof c._id === "string" ? c._id : c._id.$oid} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm">
                      <span className="flex items-center gap-2">
                        <Package size={15} className="text-purple-950" />
                        <span className="font-semibold">{c.nom}</span>
                        <span className="text-xs text-slate-400">({contenuConditionnement(c)} {ouvert.unite || "u"})</span>
                      </span>
                      <span className="font-bold text-purple-950">{argent(Number(c.prix_conditionnement) || c.facteur * ouvert.prix)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <Link
              to={espace().nouvelleVente}
              style={{ backgroundColor: PURPLE_950 }}
              className="flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold !text-white hover:opacity-90"
            >
              <ShoppingCart size={16} /> Vendre cet article
            </Link>
          </div>
        )}
      </Drawer>
    </>
  );
};

const MonStock: React.FC = () => (
  <ConfigProvider theme={{ token: { colorPrimary: PURPLE_950, borderRadius: 10 } }}>
    <App>
      <MonStockInner />
    </App>
  </ConfigProvider>
);

export default MonStock;
