import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getUrlServer } from "../../../configServer";
import {
  Table,
  Tag,
  Button,
  Dropdown,
  Modal,
  message,
  Space,
  Typography,
  Drawer,
  Divider,
  Tooltip,
  Grid,
  Segmented,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useTranslation } from "react-i18next";
import images from "@/assets/no_data.png";
import AvatarWithPopover from "../../super-admin/users.tsx/components/AvatarWithPopover";
import { MoreVertical, Eye, Trash2, X, Edit, Download, UserCheck, Truck, Table2, LayoutGrid } from "lucide-react";
import Pagination from "../livaision/livraisonfinal/Pagination";
import { ConfigProvider } from "antd";
import {
  generateSupplyPdf,
  supplyReference,
  type SupplyPdfData,
  type SupplyPdfStore,
} from "./supplyPdf";
import { symboleDevise, montantDevise } from "../../../devise";

const APP_COLOR = "#3b1558";

const { Text, Title } = Typography;

/** Un approvisionnement tel qu'affiché dans la liste. */
export interface Supply {
  id: string;
  /** Référence lisible (APP-XXXXXXXX), la même que sur le bon PDF. */
  reference: string;
  deliverer: string;
  delivererEmail: string;
  delivererPhone: string;
  quantity: number;
  amount: string;
  amountValue: number;
  /** Valeur au coût d'achat. */
  coutAchat: number;
  date: string;
  /** Date ISO d'origine (tri, filtres, heure). */
  createdAt: string;
  /** Stock actuel du magasinier, tous articles confondus. */
  stockTotal: number;
  auteur: string;
  auteurRole: string;
  modifiePar: string;
  articles: { produit_id?: string; nom: string; quantite: number; unite: string }[];
}

// Tableau et cartes sur téléphone : 10 / 20 / 50 / 100 ; cartes sur ordinateur : multiples de 12.
const TAILLES_PAGE = [10, 20, 50, 100];
const TAILLES_CARTES = [12, 24, 48, 96];
const lireTaille = (cle: string, tailles: number[]) => {
  const n = Number(localStorage.getItem(cle));
  return tailles.includes(n) ? n : tailles[0];
};
type Tri = { cle: string; ordre: "ascend" | "descend" } | null;

const cfa = (n: number) => montantDevise(n);

interface SupplyTableProps {
  supplies: Supply[];
  /** Rechargement en cours : le tableau reste affiché, avec un indicateur. */
  loading?: boolean;
  onActionClick?: (action: string, itemId: string) => void;
  onSupplyDeleted?: (itemId: string) => void;
}

interface SupplyDetails extends SupplyPdfData {
  first_name: string;
  last_name: string;
  quantite_stock_total: number;
  produits: Array<{
    produit_id: string;
    quantite: number;
    nom: string;
    unite?: string;
    prix: number;
    prix_achat?: number;
    quantite_livreur: number;
  }>;
}

const SupplyTable: React.FC<SupplyTableProps> = ({
  supplies,
  loading = false,
  onSupplyDeleted,
}) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [showDetailsDrawer, setShowDetailsDrawer] = useState(false);
  const [supplyDetails, setSupplyDetails] = useState<SupplyDetails | null>(
    null,
  );
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);
  const [isLoading] = useState<boolean>(false);

  // States for the new Delete Modal
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [idToDelete, setIdToDelete] = useState<string | null>(null);

  const handleDeleteSupply = async () => {
    if (!idToDelete) return;
    const itemId = idToDelete;

    setIsDeleting(itemId);
    setDeleteModalVisible(false);

    try {
      const token =
        localStorage.getItem("access_token") || localStorage.getItem("token");
      if (!token) throw new Error(t("admin.supplies.messages.not_auth"));

      const response = await fetch(
        `${getUrlServer()}/approvisionnements/${itemId}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.message || `${t("common.error")} HTTP: ${response.status}`,
        );
      }

      message.success(t("admin.supplies.messages.delete_success"));
      if (onSupplyDeleted) onSupplyDeleted(itemId);
    } catch (err) {
      message.error(
        err instanceof Error
          ? err.message
          : t("admin.supplies.messages.delete_error"),
      );
    } finally {
      setIsDeleting(null);
      setIdToDelete(null);
      // Removed setIsLoading(true) here as it was likely a bug
    }
  };

  const showDeleteConfirm = (id: string) => {
    setIdToDelete(id);
    setDeleteModalVisible(true);
  };

  const fetchSupplyDetails = async (itemId: string) => {
    setDetailsLoading(true);
    try {
      const token =
        localStorage.getItem("access_token") || localStorage.getItem("token");
      if (!token) throw new Error(t("admin.supplies.messages.not_auth"));

      const response = await fetch(
        `${getUrlServer()}/approvisionnements/${itemId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        },
      );

      if (!response.ok)
        throw new Error(`${t("common.error")} HTTP: ${response.status}`);

      const data = await response.json();
      const details = Array.isArray(data) ? data[0] : data;
      setSupplyDetails(details);
      setShowDetailsDrawer(true);
    } catch (err) {
      message.error(
        err instanceof Error
          ? err.message
          : t("admin.supplies.messages.load_error"),
      );
    } finally {
      setDetailsLoading(false);
    }
  };

  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);

  const handleDownloadInvoice = async () => {
    if (!supplyDetails) {
      message.warning(
        t("admin.supplies.messages.no_details", "Aucun détail disponible pour la facture"),
      );
      return;
    }

    setIsGeneratingPDF(true);
    const hideMessage = message.loading(
      t("admin.supplies.messages.generating_pdf", "Génération du bon en cours..."),
      0,
    );
    try {
      // Informations officielles de l'entreprise (nom, forme juridique,
      // immatriculation, téléphone, logo…) lues depuis le profil du magasin.
      const token = localStorage.getItem("access_token") || localStorage.getItem("token");
      const storeRes = await fetch(`${getUrlServer()}/magasin/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const storeData = storeRes.ok ? await storeRes.json() : null;
      const store: SupplyPdfStore = storeData?.magasin || {
        denomination: localStorage.getItem("denomination_magasin") || undefined,
      };
      const logoUrl = store.logo || localStorage.getItem("logo_magasin") || null;

      await generateSupplyPdf(supplyDetails, store, logoUrl);
      message.success(t("admin.supplies.messages.pdf_success", "Bon d'approvisionnement téléchargé"));
    } catch (error) {
      console.error("Erreur de génération du PDF :", error);
      message.error(t("admin.supplies.messages.pdf_error", "Erreur lors de la génération du document"));
    } finally {
      setIsGeneratingPDF(false);
      hideMessage();
    }
  };

  // Menu « ⋮ » d'un approvisionnement : le même dans le tableau et dans les cartes.
  const menuActions = (record: Supply) => {
    const items = [
      {
        key: "details",
        label: t("admin.supplies.table.actions.details"),
        icon: <Eye size={16} />,
        onClick: () => fetchSupplyDetails(record.id),
      },
      {
        key: "edit",
        label: t("admin.supplies.table.actions.edit", "Modifier"),
        icon: <Edit size={16} className="text-blue-500" />,
        onClick: () =>
          navigate(
            `/admin/dashboard/produits_approvisionnements/edit_approv/${record.id}`,
          ),
      },
      {
        key: "delete",
        label: t("admin.supplies.table.actions.delete"),
        icon: <Trash2 size={16} />,
        onClick: () => showDeleteConfirm(record.id),
        danger: true,
      },
    ];

    return (
      <Dropdown menu={{ items: items as any }} trigger={["click"]}>
        <Button
          type="text"
          aria-label={t("admin.supplies.table.columns.action")}
          icon={<MoreVertical size={20} className="text-gray-500" />}
          loading={isDeleting === record.id}
        />
      </Dropdown>
    );
  };

  // Tableau ou cartes (cartes par défaut sur téléphone) ; tri et pagination sur toute la liste.
  const ecrans = Grid.useBreakpoint();
  const [vueChoisie, setVueChoisie] = useState<"tableau" | "cartes" | null>(null);
  const vue = vueChoisie ?? (ecrans.md ? "tableau" : "cartes");
  const cartesOrdinateur = vue === "cartes" && !!ecrans.md;
  const [parPageListe, setParPageListe] = useState(() => lireTaille("approvisionnements.parPage", TAILLES_PAGE));
  const [parPageCartes, setParPageCartes] = useState(() => lireTaille("approvisionnements.parPageCartes", TAILLES_CARTES));
  const parPage = cartesOrdinateur ? parPageCartes : parPageListe;
  const [pageDemandee, setPage] = useState(1);
  const [tri, setTri] = useState<Tri>({ cle: "reference", ordre: "descend" });

  const columns: ColumnsType<Supply> = [
    {
      title: "Référence et date",
      dataIndex: "createdAt",
      key: "reference",
      width: 140,
      sorter: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      render: (_, record) => {
        const d = new Date(record.createdAt);
        const heure = isNaN(d.getTime())
          ? ""
          : d.toLocaleTimeString(i18n.language === "fr" ? "fr-FR" : "en-GB", { hour: "2-digit", minute: "2-digit" });
        return (
          <div>
            <span className="whitespace-nowrap rounded-md bg-purple-50 px-2 py-0.5 font-mono text-xs font-semibold text-purple-950">
              {record.reference}
            </span>
            <div className="mt-1 whitespace-nowrap text-xs text-slate-500">
              {record.date}
              {heure && ` · ${heure}`}
            </div>
          </div>
        );
      },
    },
    {
      title: t("admin.supplies.table.columns.deliverer"),
      dataIndex: "deliverer",
      key: "deliverer",
      width: 210,
      sorter: (a, b) => a.deliverer.localeCompare(b.deliverer),
      render: (_, record) => (
        <div className="flex items-center gap-3">
          {/* Mêmes initiales colorées que la liste des clients et des utilisateurs. */}
          <AvatarWithPopover name={record.deliverer} email={record.delivererEmail} size={36} />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-800">{record.deliverer}</div>
            <div className="truncate text-xs text-slate-500">
              {record.delivererPhone || `Stock actuel : ${record.stockTotal.toLocaleString("fr-FR")} unités`}
            </div>
          </div>
        </div>
      ),
    },
    {
      title: "Articles",
      key: "articles",
      width: 180,
      render: (_, record) => {
        const n = record.articles.length;
        const apercu = record.articles.slice(0, 2).map((a) => a.nom).join(", ");
        return (
          <Tooltip
            title={
              <ul className="m-0 list-none p-0 text-xs">
                {record.articles.map((a, i) => (
                  <li key={i}>
                    {a.quantite.toLocaleString("fr-FR")} {a.unite} · {a.nom}
                  </li>
                ))}
              </ul>
            }
          >
            <div className="min-w-0 cursor-default">
              <div className="text-sm font-semibold text-slate-800">
                {n} article{n > 1 ? "s" : ""}
              </div>
              <div className="max-w-[170px] truncate text-xs text-slate-500">
                {apercu}
                {n > 2 ? ` +${n - 2}` : ""}
              </div>
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: t("admin.supplies.table.columns.quantity"),
      dataIndex: "quantity",
      key: "quantity",
      width: 105,
      sorter: (a, b) => a.quantity - b.quantity,
      render: (q: number) => <span className="whitespace-nowrap font-semibold text-slate-800">{q.toLocaleString("fr-FR")} unités</span>,
    },
    {
      title: "Valeur",
      key: "valeur",
      width: 165,
      sorter: (a, b) => a.amountValue - b.amountValue,
      render: (_, record) => (
        <div>
          <div className="whitespace-nowrap text-sm font-bold text-purple-950">{cfa(record.amountValue)}</div>
          <div className="whitespace-nowrap text-xs text-slate-500">Coût : {cfa(record.coutAchat)}</div>
        </div>
      ),
    },
    {
      title: "Fait par",
      key: "auteur",
      width: 150,
      ellipsis: true,
      render: (_, record) => (
        <div className="min-w-0 max-w-[140px]">
          <div className="truncate text-sm text-slate-800">{record.auteur || "—"}</div>
          <div className="truncate text-xs text-slate-500">
            {record.modifiePar ? `Modifié par ${record.modifiePar}` : record.auteurRole}
          </div>
        </div>
      ),
    },
    {
      title: t("admin.supplies.table.columns.action"),
      key: "action",
      fixed: "right",
      width: 80,
      render: (_, record) => menuActions(record),
    },
  ];

  // Tri appliqué à toute la liste avant de la couper en pages (antd ne trierait que la page).
  const colonnesTriees = columns.map((c) => ({ ...c, sortOrder: tri && c.key === tri.cle ? tri.ordre : null }));
  const listeTriee = useMemo(() => {
    const col = columns.find((c) => c.key === tri?.cle);
    const comparer = col && typeof col.sorter === "function" ? (col.sorter as (a: Supply, b: Supply) => number) : null;
    if (!tri || !comparer) return supplies;
    return [...supplies].sort((a, b) => (tri.ordre === "ascend" ? comparer(a, b) : -comparer(a, b)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplies, tri]);
  const page = Math.min(pageDemandee, Math.max(1, Math.ceil(listeTriee.length / parPage)));
  const lignesPage = listeTriee.slice((page - 1) * parPage, page * parPage);

  const detailColumns: ColumnsType<any> = [
    {
      title: t("admin.supplies.details.columns.product"),
      dataIndex: "nom",
      key: "nom",
      render: (text) => (
        <Space>
          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: APP_COLOR }} />
          <Text strong>{text}</Text>
        </Space>
      ),
    },
    {
      title: t("admin.supplies.details.columns.qty_supply"),
      dataIndex: "quantite",
      key: "quantite",
      align: "center",
      render: (val) => (
        <Tag color="purple">
          {val.toLocaleString(i18n.language === "fr" ? "fr-FR" : "en-US")}
        </Tag>
      ),
    },
    {
      title: t("admin.supplies.details.columns.stock_deliverer"),
      dataIndex: "quantite_livreur",
      key: "quantite_livreur",
      align: "center",
      render: (val) => (
        <Tag>
          {(val ?? 0).toLocaleString(
            i18n.language === "fr" ? "fr-FR" : "en-US",
          )}
        </Tag>
      ),
    },
    {
      title: t("admin.supplies.details.columns.price_purchase"),
      dataIndex: "prix_achat",
      key: "prix_achat",
      align: "right",
      render: (val) => (
        <Text className="whitespace-nowrap">
          {(val ?? 0).toLocaleString(
            i18n.language === "fr" ? "fr-FR" : "en-US",
          )}{" "}
          {t("delivery.productSelection.currency")}
        </Text>
      ),
    },
    {
      title: t("admin.supplies.details.columns.price_sale"),
      dataIndex: "prix",
      key: "prix",
      align: "right",
      render: (val) => (
        <Text className="whitespace-nowrap">
          {(val ?? 0).toLocaleString(
            i18n.language === "fr" ? "fr-FR" : "en-US",
          )}{" "}
          {t("delivery.productSelection.currency")}
        </Text>
      ),
    },
    {
      title: t("admin.supplies.details.columns.total"),
      key: "total",
      align: "right",
      render: (_, record) => (
        <Text strong className="whitespace-nowrap">
          {(record.quantite * record.prix).toLocaleString(
            i18n.language === "fr" ? "fr-FR" : "en-US",
          )}{" "}
          {t("delivery.productSelection.currency")}
        </Text>
      ),
    },
  ];

  return (
    <div className="bg-white">
      {/* Couleur de l'application pour le panneau de détails et ses boutons */}
      <ConfigProvider
        theme={{
          token: { colorPrimary: APP_COLOR },
          components: { Button: { colorPrimary: APP_COLOR, colorPrimaryHover: "#5b2286" } },
        }}
      >
      {supplies.length > 0 && (
        <div className="mb-3 flex justify-end">
          <Segmented
            value={vue}
            onChange={(v) => { setVueChoisie(v as "tableau" | "cartes"); setPage(1); }}
            options={[
              { value: "tableau", label: <span className="flex items-center gap-1.5"><Table2 size={15} />{t("pagination.table")}</span> },
              { value: "cartes", label: <span className="flex items-center gap-1.5"><LayoutGrid size={15} />{t("pagination.cards")}</span> },
            ]}
          />
        </div>
      )}
      {vue === "cartes" && supplies.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {lignesPage.map((s) => {
            const d = new Date(s.createdAt);
            const heure = isNaN(d.getTime()) ? "" : d.toLocaleTimeString(i18n.language === "fr" ? "fr-FR" : "en-GB", { hour: "2-digit", minute: "2-digit" });
            const n = s.articles.length;
            return (
              <li key={s.id} className="list-none rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="whitespace-nowrap rounded-md bg-purple-50 px-2 py-0.5 font-mono text-xs font-semibold text-purple-950">{s.reference}</span>
                    <div className="mt-1 text-xs text-slate-500">{s.date}{heure && ` · ${heure}`}</div>
                  </div>
                  <div className="-me-2 -mt-1">{menuActions(s)}</div>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <AvatarWithPopover name={s.deliverer} email={s.delivererEmail} size={40} />
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-bold text-slate-900">{s.deliverer}</div>
                    <div className="truncate text-xs text-slate-500">{s.delivererPhone || `Stock actuel : ${s.stockTotal.toLocaleString("fr-FR")} unités`}</div>
                  </div>
                </div>
                <button type="button" onClick={() => fetchSupplyDetails(s.id)} className="mt-3 w-full rounded-xl bg-slate-50 px-3 py-2 text-start text-[13px] leading-snug">
                  <span className="font-semibold text-slate-500">{n} article{n > 1 ? "s" : ""} · </span>
                  <span className="font-semibold text-slate-900">{s.articles.slice(0, 3).map((a) => a.nom).join(", ")}</span>
                  {n > 3 && <span className="ms-1 font-semibold text-purple-950">+{n - 3}</span>}
                </button>
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-sm">
                  <div>
                    <div className="text-xs text-slate-500">{t("admin.supplies.table.columns.quantity")}</div>
                    <div className="font-bold text-slate-900">{s.quantity.toLocaleString("fr-FR")} unités</div>
                  </div>
                  <div className="text-end">
                    <div className="text-xs text-slate-500">Valeur</div>
                    <div className="font-bold text-purple-950">{cfa(s.amountValue)}</div>
                    <div className="text-[11px] text-slate-500">Coût : {cfa(s.coutAchat)}</div>
                  </div>
                </div>
                {(s.auteur || s.modifiePar) && (
                  <div className="mt-2 truncate text-xs text-slate-500">
                    Fait par <span className="font-semibold text-slate-700">{s.auteur || "—"}</span>
                    {s.modifiePar && ` · modifié par ${s.modifiePar}`}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
      <Table
        columns={colonnesTriees}
        dataSource={lignesPage}
        rowKey="id"
        scroll={{ x: "max-content" }}
        pagination={false}
        onChange={(_p, _f, sorter) => {
          const s = Array.isArray(sorter) ? sorter[0] : sorter;
          setTri(s?.order ? { cle: String(s.columnKey), ordre: s.order } : null);
          setPage(1);
        }}
        className="custom-antd-table border border-gray-100 rounded-lg overflow-hidden"
        loading={isLoading || loading}
        locale={{
          emptyText: (
            <div className="flex flex-col justify-center items-center py-16">
              <img
                src={images}
                alt="No Data"
                className="h-32 w-32 object-contain mb-3 opacity-80"
              />
              <span className="text-gray-400 text-sm">
                {t("admin.supplies.table.empty.title")}
              </span>
              <p className="text-sm text-gray-400 mt-1">
                {t("admin.supplies.table.empty.subtitle")}
              </p>
            </div>
          ),
        }}
      />
      )}
      {supplies.length > 0 && (
        <Pagination
          totalItems={supplies.length}
          itemsPerPage={parPage}
          currentPage={page}
          onPageChange={setPage}
          pageSizeOptions={cartesOrdinateur ? TAILLES_CARTES : TAILLES_PAGE}
          onItemsPerPageChange={(n) => {
            localStorage.setItem(cartesOrdinateur ? "approvisionnements.parPageCartes" : "approvisionnements.parPage", String(n));
            (cartesOrdinateur ? setParPageCartes : setParPageListe)(n);
            setPage(1);
          }}
        />
      )}

      <Drawer
        title={
          <div className="flex flex-col">
            <span className="text-white text-lg font-semibold">
              {t("admin.supplies.details.title")}
            </span>
            <span className="text-purple-100 text-xs font-normal">
              {t("admin.supplies.details.reference")}{" "}
              {supplyDetails ? supplyReference(supplyDetails.id) : ""}
            </span>
          </div>
        }
        placement="right"
        width={window.innerWidth > 900 ? 850 : "100%"}
        onClose={() => setShowDetailsDrawer(false)}
        open={showDetailsDrawer}
        loading={detailsLoading}
        styles={{
          header: {
            background: `linear-gradient(to right, ${APP_COLOR}, #5b2286)`,
            padding: "20px 24px",
            borderBottom: "none",
          },
          body: {
            padding: "0",
          },
          mask: {
            backdropFilter: "blur(4px)",
          },
        }}
        closeIcon={<X className="text-white hover:text-gray-200" size={20} />}
        footer={
          <div className="flex justify-end gap-3 p-4 bg-gray-50 border-t border-gray-200">
            <Button
              type="primary"
              icon={<Download size={18} />}
              onClick={handleDownloadInvoice}
              loading={isGeneratingPDF}
              size="large"
            >
              Télécharger le bon (PDF)
            </Button>
            <Button onClick={() => setShowDetailsDrawer(false)} size="large">
              {t("admin.products.delete_modal.close_btn")}
            </Button>
          </div>
        }
      >
        {supplyDetails && (
          <div className="p-6 space-y-8">
            {/* Les deux parties de l'approvisionnement */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { titre: "Approvisionné par", icone: <Truck size={18} />, personne: supplyDetails.approvisionne_par },
                {
                  titre: "Reçu par",
                  icone: <UserCheck size={18} />,
                  personne: supplyDetails.livreur || {
                    nom_complet: `${supplyDetails.first_name} ${supplyDetails.last_name}`.trim(),
                    role: "Gérant",
                  },
                },
              ].map(({ titre, icone, personne }) => (
                <div key={titre} className="flex gap-3 rounded-xl border border-purple-100 bg-purple-50/60 p-4">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: APP_COLOR }}>
                    {icone}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-widest text-purple-900/70">{titre}</div>
                    <div className="truncate font-semibold text-slate-800">{personne?.nom_complet || "Non renseigné"}</div>
                    <div className="truncate text-xs text-slate-500">
                      {[personne?.role, personne?.telephone, personne?.email].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {supplyDetails.modifie_par && supplyDetails.updated_at && (
              <div className="-mt-5 text-xs text-slate-500">
                Modifié par {supplyDetails.modifie_par.nom_complet} le{" "}
                {new Date(supplyDetails.updated_at).toLocaleString(i18n.language === "fr" ? "fr-FR" : "en-US")}
              </div>
            )}

            <div className="bg-purple-50/40 rounded-xl p-6 border border-purple-100 transition-all hover:shadow-md">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
                <div className="space-y-2">
                  <Text
                    type="secondary"
                    className="text-xs uppercase tracking-widest font-bold"
                  >
                    {t("admin.supplies.details.magasinier")}
                  </Text>
                  <div>
                    <Text strong className="text-base text-slate-800">
                      {supplyDetails.first_name} {supplyDetails.last_name}
                    </Text>
                  </div>
                </div>
                <div className="space-y-2">
                  <Text
                    type="secondary"
                    className="text-xs uppercase tracking-widest font-bold"
                  >
                    {t("admin.supplies.details.total_amount")}
                  </Text>
                  <div>
                    <Text className="text-2xl font-black" style={{ color: APP_COLOR }}>
                      {(supplyDetails.montant ?? 0).toLocaleString(
                        i18n.language === "fr" ? "fr-FR" : "en-US",
                      )}{" "}
                      {t("delivery.productSelection.currency")}
                    </Text>
                  </div>
                </div>
                <div className="space-y-2">
                  <Text
                    type="secondary"
                    className="text-xs uppercase tracking-widest font-bold"
                  >
                    {t("admin.supplies.details.qty_supplied")}
                  </Text>
                  <div>
                    <Text strong className="text-xl text-slate-700">
                      {supplyDetails.quantite}{" "}
                      <span className="text-sm font-normal text-slate-500">
                        {supplyDetails.quantite > 1
                          ? t("admin.supplies.details.items_plural")
                          : t("admin.supplies.details.items_singular")}
                      </span>
                    </Text>
                  </div>
                </div>
                <div className="space-y-2">
                  <Text
                    type="secondary"
                    className="text-xs uppercase tracking-widest font-bold"
                  >
                    {t("admin.supplies.details.stock_total_label")}
                  </Text>
                  <div>
                    <Text strong className="text-xl" style={{ color: APP_COLOR }}>
                      {(supplyDetails.quantite_stock_total ?? 0).toLocaleString(
                        i18n.language === "fr" ? "fr-FR" : "en-US",
                      )}{" "}
                      <span className="text-sm font-normal text-slate-500">
                        {t("admin.supplies.details.items_plural")}
                      </span>
                    </Text>
                  </div>
                </div>
              </div>

              <Divider className="my-6" />

              <div className="flex flex-col">
                <Text
                  type="secondary"
                  className="text-xs uppercase tracking-widest font-bold mb-2"
                >
                  {t("admin.supplies.details.date_label")}
                </Text>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full" style={{ backgroundColor: APP_COLOR }}></div>
                  <Text className="text-slate-700 font-medium">
                    {new Date(supplyDetails.created_at).toLocaleDateString(
                      i18n.language === "fr" ? "fr-FR" : "en-US",
                      {
                        day: "2-digit",
                        month: "long",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      },
                    )}
                  </Text>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Title level={4} className="!m-0 text-slate-800">
                  {t("admin.supplies.details.product_details_title", {
                    count: supplyDetails.produits.length,
                  })}
                </Title>
              </div>
              <Table
                columns={detailColumns}
                dataSource={supplyDetails.produits}
                pagination={false}
                size="middle"
                rowKey={(_, index) => index || ""}
                className="custom-details-table border border-gray-100 rounded-xl overflow-hidden shadow-sm"
              />
            </div>

            <div
              className="rounded-xl p-8 shadow-xl overflow-hidden relative"
              style={{ background: `linear-gradient(135deg, ${APP_COLOR}, #5b2286)` }}
            >
              <div className="absolute top-0 right-0 p-8 opacity-10">
                <Eye size={120} className="text-white" />
              </div>
              <div className="flex flex-col md:flex-row justify-between items-center gap-6 relative z-10">
                <div className="text-center md:text-left">
                  <Title level={4} className="!m-0 !text-white opacity-90">
                    {t("admin.supplies.details.summary")}
                  </Title>
                  <Text className="!text-white !font-medium !text-base">
                    {supplyDetails.produits.length}{" "}
                    {i18n.language === "fr" ? "article" : "product"}
                    {supplyDetails.produits.length > 1 ? "s" : ""} •{" "}
                    {supplyDetails.quantite.toLocaleString(
                      i18n.language === "fr" ? "fr-FR" : "en-US",
                    )}{" "}
                    {supplyDetails.quantite > 1
                      ? t("admin.supplies.details.items_plural")
                      : t("admin.supplies.details.items_singular")}
                  </Text>
                </div>
                <div className="text-center md:text-right">
                  <div className="text-sm text-purple-200 uppercase tracking-widest font-bold mb-1">
                    {t("admin.supplies.details.total_amount")}
                  </div>
                  <div className="text-3xl font-black text-white drop-shadow-sm">
                    {(supplyDetails.montant ?? 0).toLocaleString(
                      i18n.language === "fr" ? "fr-FR" : "en-US",
                    )}{" "}
                    <span className="text-xl">{symboleDevise()}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Drawer>
      </ConfigProvider>

      <Modal
        title={t("admin.supplies.confirm_delete.title")}
        open={deleteModalVisible}
        onOk={handleDeleteSupply}
        onCancel={() => setDeleteModalVisible(false)}
        okText={t("admin.supplies.table.actions.delete")}
        cancelText={t("delivery.deliveryConfig.formActionCancel")}
        okButtonProps={{ danger: true, loading: !!isDeleting }}
        centered
      >
        <p>{t("admin.supplies.confirm_delete.content")}</p>
      </Modal>
    </div>
  );
};

export default SupplyTable;
