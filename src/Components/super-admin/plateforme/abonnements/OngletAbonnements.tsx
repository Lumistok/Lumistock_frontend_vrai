// Abonnements des magasins : liste filtrable (statut, magasin, forfait, fin de période, renouvellement auto).
import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Alert, Button, DatePicker, Empty, Input, Select, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { Dayjs } from "dayjs";
import { RotateCcw, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { messageErreur } from "../../../../api/client";
import { lireAbonnements, lireForfaits } from "../../../../Modules/Plateforme/api";
import { formaterDate } from "../../../../Modules/Plateforme/formats";
import type { AbonnementMagasin } from "../../../../Modules/Plateforme/types";

const STATUTS = ["trial", "active", "past_due", "expired"] as const;
const COULEURS: Record<string, string> = { trial: "purple", active: "success", past_due: "warning", expired: "error" };

export default function OngletAbonnements() {
  const { t, i18n } = useTranslation();
  const [statut, setStatut] = useState<string>();
  const [nom, setNom] = useState("");
  const [plan, setPlan] = useState<string>();
  const [auto, setAuto] = useState<"oui" | "non">();
  const [plage, setPlage] = useState<[Dayjs, Dayjs] | null>(null);

  const abonnements = useQuery({
    queryKey: ["plateforme", "abonnements", statut ?? ""],
    queryFn: () => lireAbonnements(statut),
    placeholderData: keepPreviousData,
  });
  const forfaits = useQuery({ queryKey: ["plateforme", "forfaits"], queryFn: lireForfaits, staleTime: 60_000 });

  const nomForfait = (code: string) => forfaits.data?.find((f) => f.code === code)?.name || code || "-";

  const lignes = useMemo(() => {
    const recherche = nom.trim().toLocaleLowerCase(i18n.language);
    return (abonnements.data ?? []).filter((a) => {
      if (recherche && !a.magasin_nom.toLocaleLowerCase(i18n.language).includes(recherche)) return false;
      if (plan && a.plan_code !== plan) return false;
      if (auto && a.auto_renew !== (auto === "oui")) return false;
      if (plage) {
        if (!a.current_period_end) return false;
        const fin = new Date(a.current_period_end).getTime();
        if (fin < plage[0].startOf("day").valueOf() || fin > plage[1].endOf("day").valueOf()) return false;
      }
      return true;
    });
  }, [abonnements.data, nom, plan, auto, plage, i18n.language]);

  const colonnes: ColumnsType<AbonnementMagasin> = [
    { title: t("plateforme.abonnements.colMagasin"), dataIndex: "magasin_nom", ellipsis: true, width: 220, render: (v: string, a) => <span className="font-semibold text-slate-800">{v || a.magasin_id}</span> },
    { title: t("plateforme.abonnements.colForfait"), dataIndex: "plan_code", width: 150, render: (v: string) => nomForfait(v) },
    { title: t("plateforme.abonnements.colPeriode"), dataIndex: "period", width: 110, render: (v: string | null) => (v ? t(`plateforme.abonnements.periode.${v}`) : "-") },
    {
      title: t("plateforme.abonnements.colStatut"),
      dataIndex: "status",
      width: 190,
      render: (v: string, a) => (
        <div className="flex flex-wrap gap-1">
          <Tag color={COULEURS[v] ?? "default"} className="!m-0 !rounded-full">{t(`plateforme.abonnements.statut.${v}`, { defaultValue: v })}</Tag>
          {a.cancel_at_period_end && <Tag className="!m-0 !rounded-full">{t("plateforme.abonnements.annulationPrevue")}</Tag>}
        </div>
      ),
    },
    { title: t("plateforme.abonnements.colAuto"), dataIndex: "auto_renew", width: 130, render: (v: boolean) => (v ? t("plateforme.commun.oui") : t("plateforme.commun.non")) },
    { title: t("plateforme.abonnements.colFin"), dataIndex: "current_period_end", width: 150, render: (v: string | null) => <span className="whitespace-nowrap">{formaterDate(v, i18n.language)}</span> },
  ];

  const filtresActifs = Boolean(statut || nom || plan || auto || plage);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Select allowClear value={statut} onChange={setStatut} placeholder={t("plateforme.abonnements.filtreStatut")} options={STATUTS.map((s) => ({ value: s, label: t(`plateforme.abonnements.statut.${s}`) }))} />
        <Input allowClear value={nom} onChange={(e) => setNom(e.target.value)} placeholder={t("plateforme.abonnements.filtreMagasin")} aria-label={t("plateforme.abonnements.filtreMagasin")} prefix={<Search size={15} className="text-purple-700" />} />
        <Select allowClear value={plan} onChange={setPlan} loading={forfaits.isLoading} placeholder={t("plateforme.abonnements.filtreForfait")} options={(forfaits.data ?? []).map((f) => ({ value: f.code, label: f.name }))} />
        <Select allowClear value={auto} onChange={setAuto} placeholder={t("plateforme.abonnements.filtreAuto")} options={[{ value: "oui", label: t("plateforme.abonnements.autoOui") }, { value: "non", label: t("plateforme.abonnements.autoNon") }]} />
        <DatePicker.RangePicker allowClear value={plage} onChange={(v) => setPlage(v && v[0] && v[1] ? [v[0], v[1]] : null)} placeholder={[t("plateforme.abonnements.finDu"), t("plateforme.abonnements.finAu")]} className="sm:col-span-2 lg:col-span-1" />
        <Button icon={<RotateCcw size={15} />} disabled={!filtresActifs} onClick={() => { setStatut(undefined); setNom(""); setPlan(undefined); setAuto(undefined); setPlage(null); }}>
          {t("plateforme.commun.reinitialiser")}
        </Button>
      </div>

      {abonnements.isError && (
        <Alert type="error" showIcon message={messageErreur(abonnements.error, t("plateforme.commun.erreurChargement"))} action={<Button size="small" onClick={() => abonnements.refetch()}>{t("plateforme.commun.reessayer")}</Button>} />
      )}

      <div className="min-w-0 overflow-hidden rounded-xl border border-purple-100">
        <Table<AbonnementMagasin>
          columns={colonnes}
          dataSource={lignes}
          rowKey={(a) => a.magasin_id || a.magasin_nom}
          loading={abonnements.isFetching}
          scroll={{ x: 900 }}
          size="middle"
          className="staff-table"
          pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true, showTotal: (total) => t("plateforme.abonnements.total", { nombre: total }) }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t("plateforme.abonnements.vide")} /> }}
        />
      </div>
    </div>
  );
}
