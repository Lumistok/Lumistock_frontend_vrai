// Journal d'audit de la plateforme (staff) : qui a fait quoi, sur quoi, quand.
// Filtres, pagination, détail JSON dans un tiroir, export CSV.
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Alert, AutoComplete, Button, DatePicker, Descriptions, Drawer, Empty, Input, Pagination, Select, Table, Tag, App as AntdApp } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { Dayjs } from "dayjs";
import { Copy, Download, Eye, RotateCcw, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import "../../../Modules/Plateforme/i18n";
import { messageErreur } from "../../../api/client";
import {
  lireJournalAudit,
  lireMagasinsStaff,
  lireUtilisateursStaff,
  PREMIERE_PAGE_AUDIT,
  telechargerAuditCsv,
} from "../../../Modules/Plateforme/api";
import { formaterDateHeure } from "../../../Modules/Plateforme/formats";
import type { FiltresAudit, LigneAudit } from "../../../Modules/Plateforme/types";
import { boutonPrincipal, CadreStaff, EntetePage } from "./commun";

const { RangePicker } = DatePicker;

/** Codes d'action proposés dans le filtre (le champ accepte aussi un code saisi). */
const ACTIONS_CONNUES = [
  "store.create", "store.update", "store.licence", "store.activate", "store.deactivate", "store.archive", "store.delete",
  "user.create", "user.activate", "user.deactivate", "user.delete", "user.2fa_reset",
  "staff.create", "settings.update", "impersonation.start", "impersonation.end",
  "credit.adjustment", "plan.update",
  "subscription.subscribe", "subscription.upgrade", "subscription.cancel", "subscription.resume",
  "subscription.auto_renew", "subscription.renewal_failed", "subscription.expired",
  "topup.completed", "topup.review",
  "auth.login", "auth.login_failed", "auth.login_blocked", "auth.login_refused", "auth.locked",
  "auth.logout", "auth.logout_all", "auth.2fa_failed", "auth.2fa_enabled", "auth.2fa_disabled",
  "auth.2fa_codes_regenerated", "auth.password_reset_request", "auth.password_reset", "auth.password_change",
];

interface FormFiltres {
  q: string;
  action?: string;
  magasin_id?: string;
  acteur_id?: string;
  plage: [Dayjs, Dayjs] | null;
}

const FILTRES_VIDES: FormFiltres = { q: "", plage: null };

export default function JournalAudit() {
  const { t, i18n } = useTranslation();
  const { message } = AntdApp.useApp();
  // ?q=… et ?action=… pré-remplissent les filtres (liens du tableau de bord).
  const [params] = useSearchParams();
  const [form, setForm] = useState<FormFiltres>(() => ({
    ...FILTRES_VIDES, q: params.get("q") ?? "", action: params.get("action") ?? undefined,
  }));
  const [qDiffere, setQDiffere] = useState(() => (params.get("q") ?? "").trim());
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<LigneAudit | null>(null);

  useEffect(() => {
    const minuteur = setTimeout(() => setQDiffere(form.q.trim()), 400);
    return () => clearTimeout(minuteur);
  }, [form.q]);

  const modifier = (patch: Partial<FormFiltres>) => {
    setForm((f) => ({ ...f, ...patch }));
    setPage(1);
  };

  const filtres: FiltresAudit = useMemo(
    () => ({
      q: qDiffere || undefined,
      action: form.action?.trim() || undefined,
      magasin_id: form.magasin_id,
      acteur_id: form.acteur_id,
      from: form.plage?.[0]?.format("YYYY-MM-DD"),
      to: form.plage?.[1]?.format("YYYY-MM-DD"),
    }),
    [qDiffere, form.action, form.magasin_id, form.acteur_id, form.plage],
  );

  const audit = useQuery({
    queryKey: ["plateforme", "audit", filtres, page],
    queryFn: () => lireJournalAudit(filtres, page - 1 + PREMIERE_PAGE_AUDIT),
    placeholderData: keepPreviousData,
  });
  const magasins = useQuery({ queryKey: ["plateforme", "magasins"], queryFn: lireMagasinsStaff, staleTime: 300_000 });
  const utilisateurs = useQuery({ queryKey: ["plateforme", "utilisateurs"], queryFn: lireUtilisateursStaff, staleTime: 300_000 });

  const exporter = useMutation({
    mutationFn: () => telechargerAuditCsv(filtres),
    onError: (e) => message.error(messageErreur(e, t("plateforme.audit.exportEchec"))),
  });

  const libelleAction = (code: string) => t(`plateforme.audit.actions.${code}`, { defaultValue: code });
  const nomRole = (role: string | null) =>
    role ? t(`plateforme.roles.${role}`, { defaultValue: role }) : "";
  const nomMagasin = (l: LigneAudit) =>
    l.magasin_nom || magasins.data?.find((m) => m.id === l.magasin_id)?.nom || l.magasin_id || "-";

  const colonnes: ColumnsType<LigneAudit> = [
    {
      title: t("plateforme.audit.colDate"),
      dataIndex: "created_at",
      width: 170,
      render: (v: string | null) => <span className="whitespace-nowrap text-sm">{formaterDateHeure(v, i18n.language)}</span>,
    },
    {
      title: t("plateforme.audit.colActeur"),
      key: "acteur",
      width: 200,
      render: (_, l) => (
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-800">{l.acteur_nom || t("plateforme.audit.systeme")}</p>
          {l.acteur_role && <p className="truncate text-xs text-slate-500">{nomRole(l.acteur_role)}</p>}
        </div>
      ),
    },
    {
      title: t("plateforme.audit.colAction"),
      key: "action",
      width: 240,
      render: (_, l) => (
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-800">{libelleAction(l.action)}</p>
          <p className="text-xs text-slate-500" dir="ltr">{l.action}</p>
        </div>
      ),
    },
    {
      title: t("plateforme.audit.colCible"),
      key: "cible",
      width: 200,
      render: (_, l) =>
        l.cible_type || l.cible_id ? (
          <div className="min-w-0">
            <p className="text-sm text-slate-700">{l.cible_type || "-"}</p>
            <p className="truncate text-xs text-slate-500" dir="ltr" title={l.cible_id || ""}>{l.cible_id || ""}</p>
          </div>
        ) : (
          "-"
        ),
    },
    { title: t("plateforme.audit.colMagasin"), key: "magasin", width: 180, ellipsis: true, render: (_, l) => (l.magasin_id || l.magasin_nom ? nomMagasin(l) : "-") },
    { title: t("plateforme.audit.colIp"), dataIndex: "ip", width: 130, render: (v: string | null) => <span dir="ltr" className="text-xs text-slate-600">{v || "-"}</span> },
    {
      title: "",
      key: "voir",
      width: 56,
      fixed: "right",
      render: (_, l) => (
        <Button
          type="text"
          aria-label={t("plateforme.audit.voir")}
          title={t("plateforme.audit.voir")}
          icon={<Eye size={17} className="text-purple-800" />}
          onClick={() => setDetail(l)}
        />
      ),
    },
  ];

  const filtresActifs = Boolean(form.q || form.action || form.magasin_id || form.acteur_id || form.plage);
  const detailsJson = detail?.details != null ? JSON.stringify(detail.details, null, 2) : "";

  return (
    <CadreStaff>
      <EntetePage
        titre={t("plateforme.audit.titre")}
        description={t("plateforme.audit.description")}
        actions={
          <Button
            className={boutonPrincipal}
            icon={<Download size={16} />}
            loading={exporter.isPending}
            onClick={() => exporter.mutate()}
          >
            {t("plateforme.audit.exporter")}
          </Button>
        }
      />

      <div className="min-w-0 rounded-2xl border border-purple-100/70 bg-white shadow-sm">
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 md:p-5">
          <Input
            allowClear
            value={form.q}
            onChange={(e) => modifier({ q: e.target.value })}
            placeholder={t("plateforme.audit.recherche")}
            aria-label={t("plateforme.audit.recherche")}
            prefix={<Search size={15} className="text-purple-700" />}
            className="sm:col-span-2 lg:col-span-1"
          />
          <AutoComplete
            allowClear
            value={form.action}
            onChange={(v) => modifier({ action: v || undefined })}
            options={ACTIONS_CONNUES.map((code) => ({ value: code, label: `${libelleAction(code)} (${code})` }))}
            filterOption={(saisie, option) =>
              `${option?.value} ${option?.label}`.toLowerCase().includes(saisie.toLowerCase())
            }
            placeholder={t("plateforme.audit.filtreAction")}
            popupMatchSelectWidth={false}
            className="min-w-0"
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            loading={magasins.isLoading}
            value={form.magasin_id}
            onChange={(v) => modifier({ magasin_id: v })}
            options={(magasins.data ?? []).map((m) => ({ value: m.id, label: m.nom }))}
            placeholder={t("plateforme.audit.filtreMagasin")}
            className="min-w-0"
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            loading={utilisateurs.isLoading}
            value={form.acteur_id}
            onChange={(v) => modifier({ acteur_id: v })}
            options={(utilisateurs.data ?? []).map((u) => ({ value: u.id, label: `${u.nom} (${nomRole(u.role)})` }))}
            placeholder={t("plateforme.audit.filtreActeur")}
            className="min-w-0"
          />
          <RangePicker
            allowClear
            value={form.plage}
            onChange={(v) => modifier({ plage: v && v[0] && v[1] ? [v[0], v[1]] : null })}
            className="min-w-0 sm:col-span-2 lg:col-span-1"
            placeholder={[t("plateforme.audit.du"), t("plateforme.audit.au")]}
          />
          <Button
            icon={<RotateCcw size={15} />}
            disabled={!filtresActifs}
            onClick={() => {
              setForm(FILTRES_VIDES);
              setPage(1);
            }}
          >
            {t("plateforme.commun.reinitialiser")}
          </Button>
        </div>

        {audit.isError && (
          <div className="px-4 pb-4 md:px-5">
            <Alert
              type="error"
              showIcon
              message={messageErreur(audit.error, t("plateforme.commun.erreurChargement"))}
              action={<Button size="small" onClick={() => audit.refetch()}>{t("plateforme.commun.reessayer")}</Button>}
            />
          </div>
        )}

        <div className="min-w-0 border-t border-purple-100">
          <Table<LigneAudit>
            columns={colonnes}
            dataSource={audit.data?.items ?? []}
            rowKey={(l) => l.id || `${l.created_at}-${l.action}-${l.cible_id}`}
            loading={audit.isFetching}
            pagination={false}
            scroll={{ x: 1100 }}
            size="middle"
            className="staff-table"
            onRow={(l) => ({ onClick: () => setDetail(l), className: "cursor-pointer" })}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t("plateforme.audit.vide")} /> }}
          />
          <div className="flex flex-col items-center justify-between gap-2 px-4 py-3 sm:flex-row">
            <span className="text-sm text-slate-500">
              {t("plateforme.audit.total", { nombre: audit.data?.total ?? 0 })}
            </span>
            <Pagination
              current={page}
              pageSize={audit.data?.parPage || 50}
              total={audit.data?.total ?? 0}
              showSizeChanger={false}
              showLessItems
              onChange={setPage}
              hideOnSinglePage
            />
          </div>
        </div>
      </div>

      <Drawer
        open={!!detail}
        onClose={() => setDetail(null)}
        width="min(560px, 100vw)"
        title={detail ? libelleAction(detail.action) : ""}
        destroyOnHidden
      >
        {detail && (
          <div className="flex flex-col gap-5">
            <Descriptions column={1} size="small" bordered styles={{ label: { width: 130, fontWeight: 600 } }}>
              <Descriptions.Item label={t("plateforme.audit.colDate")}>{formaterDateHeure(detail.created_at, i18n.language)}</Descriptions.Item>
              <Descriptions.Item label={t("plateforme.audit.colActeur")}>
                {detail.acteur_nom || t("plateforme.audit.systeme")}
                {detail.acteur_role && <Tag className="!ms-2">{nomRole(detail.acteur_role)}</Tag>}
              </Descriptions.Item>
              <Descriptions.Item label={t("plateforme.audit.colAction")}><span dir="ltr">{detail.action}</span></Descriptions.Item>
              <Descriptions.Item label={t("plateforme.audit.colCible")}>
                <span className="break-all" dir="ltr">{[detail.cible_type, detail.cible_id].filter(Boolean).join(" / ") || "-"}</span>
              </Descriptions.Item>
              <Descriptions.Item label={t("plateforme.audit.colMagasin")}>{detail.magasin_id || detail.magasin_nom ? nomMagasin(detail) : "-"}</Descriptions.Item>
              <Descriptions.Item label={t("plateforme.audit.colIp")}><span dir="ltr">{detail.ip || "-"}</span></Descriptions.Item>
              {detail.id && <Descriptions.Item label={t("plateforme.audit.identifiant")}><span className="break-all text-xs" dir="ltr">{detail.id}</span></Descriptions.Item>}
            </Descriptions>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">{t("plateforme.audit.details")}</h3>
                {detailsJson && (
                  <Button
                    size="small"
                    icon={<Copy size={14} />}
                    onClick={() => {
                      void navigator.clipboard?.writeText(detailsJson);
                      message.success(t("plateforme.commun.copie"));
                    }}
                  >
                    {t("plateforme.commun.copier")}
                  </Button>
                )}
              </div>
              {detailsJson ? (
                <pre
                  dir="ltr"
                  className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-900 p-4 text-xs leading-relaxed text-slate-100"
                >
                  {detailsJson}
                </pre>
              ) : (
                <p className="text-sm text-slate-500">{t("plateforme.audit.aucunDetail")}</p>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </CadreStaff>
  );
}
