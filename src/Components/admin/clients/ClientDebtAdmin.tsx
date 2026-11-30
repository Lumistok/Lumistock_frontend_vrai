// Onglet « Dettes » des clients (admin, manager, gérant) : cartes de synthèse
// comme la liste des ventes, recherche + bouton Filtres (ville, vendeur,
// période), pagination identique aux autres onglets de la page Clients.
import { useState, useEffect, useMemo } from "react";
import axios from "axios";
import { App, Breadcrumb, Card, Col, DatePicker, Row, Select, Spin, Typography } from "antd";
import type { Dayjs } from "dayjs";
import dayjs from "dayjs";
import { Banknote, CalendarClock, Filter, Receipt, Search, Users, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import MenuExportClients from "../../Client/MenuExportClients";
import { espace } from "../../../espaceRole";
import { getUrlServer } from "../../../configServer";
import PageTitle from "../../PageTitle";
import DebtTable from "./DebtTable";
import Pagination from "../livaision/livraisonfinal/Pagination";
import { symboleDevise } from "../../../devise";

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

/** Vente (ou dette d'ouverture) non soldée d'un client. */
interface Impaye {
  date: string | null;
  reste: number;
  ouverture?: boolean;
}

interface ClientDebtData {
  client_id: string;
  nom: string;
  telephone: string;
  email?: string;
  ville: string;
  quartier: string;
  nombre_livraisons: number;
  montant_total: number;
  montant_paye: number;
  dette: number;
  livreur_id: string;
  livreur_nom: string;
  livreur_prenom: string;
  impayes?: Impaye[];
}

interface ClientDebtAdminProps {
  isTabMode?: boolean;
}

// Mêmes tailles et même mémorisation que les autres onglets de la page Clients.
const TAILLES = [10, 20, 50, 100];
const CLE_TAILLE = "clients.parPage";
const lireTaille = () => {
  try {
    const n = Number(localStorage.getItem(CLE_TAILLE));
    return TAILLES.includes(n) ? n : 10;
  } catch {
    return 10;
  }
};

type Periode = [Dayjs | null, Dayjs | null] | null;

const PRESETS: { label: string; value: [Dayjs, Dayjs] }[] = [
  { label: "Aujourd'hui", value: [dayjs().startOf("day"), dayjs().endOf("day")] },
  { label: "Cette semaine", value: [dayjs().startOf("week"), dayjs().endOf("day")] },
  { label: "Ce mois", value: [dayjs().startOf("month"), dayjs().endOf("day")] },
  { label: "3 derniers mois", value: [dayjs().subtract(3, "month").startOf("day"), dayjs().endOf("day")] },
  { label: "Cette année", value: [dayjs().startOf("year"), dayjs().endOf("day")] },
  { label: "Plus de 30 jours", value: [dayjs("2000-01-01"), dayjs().subtract(30, "day").endOf("day")] },
  { label: "Plus de 90 jours", value: [dayjs("2000-01-01"), dayjs().subtract(90, "day").endOf("day")] },
];

const ClientDebtAdmin: React.FC<ClientDebtAdminProps> = ({ isTabMode = false }) => {
  const { notification } = App.useApp();
  const { t } = useTranslation();
  const [data, setData] = useState<ClientDebtData[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [ville, setVille] = useState<string | undefined>();
  const [vendeur, setVendeur] = useState<string | undefined>();
  const [periode, setPeriode] = useState<Periode>(null);
  const [panneauFiltres, setPanneauFiltres] = useState(false);
  const [page, setPage] = useState(1);
  const [parPage, setParPage] = useState(lireTaille);

  const fetchClientDebts = async () => {
    setLoading(true);
    try {
      const accessToken = localStorage.getItem("access_token");
      if (!accessToken) throw new Error("Token non trouvé");
      const response = await axios.get(
        `${getUrlServer()}/clients/debt/${espace().gerant ? "livreur" : "manager"}/`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setData(response.data);
    } catch (error) {
      console.error("Erreur lors du chargement des dettes clients:", error);
      notification.error({
        message: t("admin.customers.debt.messages.loadErrorTitle"),
        description: t("admin.customers.debt.messages.loadErrorDesc"),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClientDebts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [debut, fin] = periode ?? [null, null];

  // Filtres. Avec une période, la dette d'un client = ses ventes impayées
  // datées dans cette période (dette d'ouverture comprise, à sa date d'origine).
  const filteredData = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return data
      .filter((c) =>
        (!q || [c.nom, c.telephone, c.ville, c.quartier].some((v) => (v || "").toLowerCase().includes(q))) &&
        (!ville || c.ville === ville) &&
        (!vendeur || c.livreur_id === vendeur))
      .map((c) => {
        if (!debut && !fin) return c;
        const dansPeriode = (c.impayes || []).filter((i) => {
          const d = i.date ? dayjs(i.date) : null;
          if (!d) return false;
          return (!debut || !d.isBefore(debut.startOf("day"))) && (!fin || !d.isAfter(fin.endOf("day")));
        });
        const dette = Math.round(dansPeriode.reduce((s, i) => s + i.reste, 0) * 100) / 100;
        return { ...c, dette, impayes: dansPeriode };
      })
      .filter((c) => c.dette > 0)
      .sort((a, b) => b.dette - a.dette);
  }, [data, searchText, ville, vendeur, debut, fin]);

  useEffect(() => setPage(1), [searchText, ville, vendeur, debut, fin]);

  const villes = useMemo(() => Array.from(new Set(data.map((c) => c.ville))).filter(Boolean).sort(), [data]);
  const vendeurs = useMemo(() => {
    const m = new Map<string, string>();
    data.forEach((c) => {
      if (c.livreur_id && !m.has(c.livreur_id)) m.set(c.livreur_id, `${c.livreur_prenom || ""} ${c.livreur_nom || ""}`.trim());
    });
    return Array.from(m, ([id, nom]) => ({ id, nom: nom || "Vendeur" }));
  }, [data]);

  const totalDette = filteredData.reduce((s, c) => s + c.dette, 0);
  const nbClients = filteredData.length;
  const nbImpayes = filteredData.reduce((s, c) => s + (c.impayes?.length || 0), 0);
  const plusAncienne = filteredData
    .flatMap((c) => c.impayes || [])
    .map((i) => (i.date ? dayjs(i.date) : null))
    .filter((d): d is Dayjs => !!d && d.isValid())
    .reduce<Dayjs | null>((min, d) => (!min || d.isBefore(min) ? d : min), null);
  const nbFiltres = [ville, vendeur, debut || fin ? "p" : undefined].filter(Boolean).length;
  const devise = symboleDevise();

  const effacerFiltres = () => {
    setVille(undefined);
    setVendeur(undefined);
    setPeriode(null);
  };

  if (loading && data.length === 0) {
    return (
      <div className="flex h-64 w-full items-center justify-center bg-white">
        <Spin size="large" />
      </div>
    );
  }

  const cartes = [
    { titre: "Total dû", valeur: totalDette, argent: true, icone: <Banknote className="h-6 w-6" />,
      aide: debut || fin ? "Sur les ventes de la période" : "Reste à recouvrer, dettes d'avant comprises" },
    { titre: "Clients débiteurs", valeur: nbClients, argent: false, icone: <Users className="h-6 w-6" />,
      aide: "Clients qui doivent de l'argent" },
    { titre: "Dette moyenne", valeur: nbClients ? totalDette / nbClients : 0, argent: true,
      icone: <Receipt className="h-6 w-6" />, aide: `${nbImpayes.toLocaleString("fr-FR")} vente(s) non soldée(s)` },
    { titre: "Plus ancienne dette", valeur: plusAncienne ? dayjs().diff(plusAncienne, "day") : 0, argent: false,
      unite: "jour(s)", icone: <CalendarClock className="h-6 w-6" />,
      aide: plusAncienne ? `Depuis le ${plusAncienne.format("DD/MM/YYYY")}` : "Aucune dette datée" },
  ];

  return (
    <>
      {!isTabMode && <PageTitle>{t("admin.customers.debt.pageTitle")}</PageTitle>}

      <div className={`${isTabMode ? "p-0 pt-2" : "p-4 sm:p-6"} bg-white`}>
        {!isTabMode && (
          <>
            <div className="mb-6">
              <Breadcrumb
                items={[
                  { title: <Link to={espace().accueil}>{t("admin.customers.debt.breadcrumb.0")}</Link> },
                  { title: t("admin.customers.debt.breadcrumb.1") },
                ]}
              />
            </div>
            <div className="mb-8">
              <Title level={2} className="!mb-1">{t("admin.customers.debt.header.title")}</Title>
              <Text type="secondary">{t("admin.customers.debt.header.subtitle")}</Text>
            </div>
          </>
        )}

        {/* Cartes de synthèse : même présentation que la liste des ventes. */}
        <Row gutter={[16, 16]} className="mb-6">
          {cartes.map((c) => (
            <Col xs={12} xl={6} key={c.titre}>
              <Card className="h-full border-slate-200 shadow-sm" styles={{ body: { padding: "14px 16px" } }}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-950 text-white shadow-md sm:h-12 sm:w-12 [&_svg]:h-5 [&_svg]:w-5 sm:[&_svg]:h-6 sm:[&_svg]:w-6">
                    {c.icone}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-500 sm:text-[13px]">{c.titre}</div>
                    <div className="flex flex-wrap items-baseline gap-x-1 text-[17px] font-extrabold leading-tight text-slate-900 sm:text-2xl">
                      <span className="tabular-nums">{Math.round(Number(c.valeur) || 0).toLocaleString("fr-FR")}</span>
                      {c.argent && <span className="text-[11px] font-bold text-purple-950 sm:text-sm">{devise}</span>}
                      {c.unite && <span className="text-[11px] font-bold text-purple-950 sm:text-sm">{c.unite}</span>}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-slate-500 sm:text-xs">{c.aide}</div>
                  </div>
                </div>
              </Card>
            </Col>
          ))}
        </Row>

        {/* Recherche, filtres, export : même barre que l'onglet « Tous les clients ». */}
        <div className="mb-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 [&_button]:whitespace-nowrap">
            <div className="group relative w-full sm:min-w-[240px] sm:max-w-md sm:flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 group-focus-within:text-purple-950" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Nom, téléphone, ville ou quartier…"
                className="w-full rounded-xl border border-purple-200 bg-white py-2.5 pl-11 pr-4 text-sm transition-all focus:border-purple-950 focus:outline-none focus:ring-2 focus:ring-purple-950/20"
              />
            </div>
            <button
              type="button"
              onClick={() => setPanneauFiltres((v) => !v)}
              className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-sm transition-all ${
                panneauFiltres || nbFiltres
                  ? "border-purple-950 bg-purple-950 text-white"
                  : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50"
              }`}
            >
              <Filter className={`h-4 w-4 ${panneauFiltres || nbFiltres ? "text-white" : "text-gray-500"}`} />
              Filtres
              {nbFiltres > 0 && (
                <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-purple-950">{nbFiltres}</span>
              )}
            </button>
            <div className="ml-auto">
              <MenuExportClients
                dettesSeulement
                clients={filteredData.map((c) => ({
                  nom: c.nom, telephone: c.telephone, ville: c.ville, quartier: c.quartier,
                  nombre_livraisons: c.nombre_livraisons, montant_total: c.montant_total, dette: c.dette,
                }))}
              />
            </div>
          </div>

          {panneauFiltres && (
            <div className="rounded-2xl border border-purple-100 bg-purple-50/60 p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-purple-950">Période des ventes impayées</span>
                  <RangePicker
                    className="w-full"
                    value={periode}
                    onChange={(v) => setPeriode(v as Periode)}
                    format="DD/MM/YYYY"
                    presets={PRESETS}
                    allowEmpty={[true, true]}
                    placeholder={["Du", "Au"]}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-purple-950">Ville</span>
                  <Select className="w-full" allowClear showSearch placeholder={t("admin.customers.debt.filters.allCities")}
                    value={ville} onChange={setVille} options={villes.map((v) => ({ value: v, label: v }))} />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-purple-950">Vendeur</span>
                  <Select className="w-full" allowClear showSearch optionFilterProp="label" placeholder="Tous les vendeurs"
                    value={vendeur} onChange={setVendeur} options={vendeurs.map((v) => ({ value: v.id, label: v.nom }))} />
                </label>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>La période garde les clients ayant une vente impayée à ces dates ; le montant dû est celui de ces ventes.</span>
                {nbFiltres > 0 && (
                  <button type="button" onClick={effacerFiltres}
                    className="flex shrink-0 items-center gap-1 font-semibold text-purple-950 hover:underline">
                    <X size={13} /> Effacer les filtres
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="relative">
          {loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-white/50 backdrop-blur-sm">
              <Spin size="large" />
            </div>
          )}
          <DebtTable data={filteredData.slice((page - 1) * parPage, page * parPage)} refreshData={fetchClientDebts} />
          <Pagination
            totalItems={filteredData.length}
            itemsPerPage={parPage}
            currentPage={page}
            onPageChange={setPage}
            pageSizeOptions={TAILLES}
            onItemsPerPageChange={(n) => {
              try { localStorage.setItem(CLE_TAILLE, String(n)); } catch { /* stockage indisponible */ }
              setParPage(n);
              setPage(1);
            }}
          />
        </div>
      </div>
    </>
  );
};

export default ClientDebtAdmin;
