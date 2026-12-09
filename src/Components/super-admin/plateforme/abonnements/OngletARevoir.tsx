// Recharges de crédit en statut « review » : le montant payé ne correspond pas à
// la demande, rien n'a été crédité. Le staff vérifie, puis prépare un ajustement.
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { messageErreur } from "../../../../api/client";
import { lireRechargesARevoir } from "../../../../Modules/Plateforme/api";
import { formaterDateHeure, formaterNombre, formaterUsd } from "../../../../Modules/Plateforme/formats";
import type { RechargeARevoir } from "../../../../Modules/Plateforme/types";

export default function OngletARevoir({ onPreparer }: { onPreparer: (r: RechargeARevoir) => void }) {
  const { t, i18n } = useTranslation();
  const recharges = useQuery({ queryKey: ["plateforme", "recharges-revue"], queryFn: lireRechargesARevoir });

  const colonnes: ColumnsType<RechargeARevoir> = [
    { title: t("plateforme.revue.colDate"), dataIndex: "created_at", width: 170, render: (v: string | null) => <span className="whitespace-nowrap">{formaterDateHeure(v, i18n.language)}</span> },
    { title: t("plateforme.revue.colMagasin"), dataIndex: "magasin_nom", width: 200, ellipsis: true, render: (v: string, r) => <span className="font-semibold">{v || r.magasin_id}</span> },
    { title: t("plateforme.revue.colFacture"), dataIndex: "invoice_id", width: 220, render: (v: string) => <span className="text-xs" dir="ltr">{v}</span> },
    { title: t("plateforme.revue.colUsd"), dataIndex: "amount_usd", width: 120, render: (v: number | null) => <span className="tabular-nums">{formaterUsd(v, i18n.language)}</span> },
    { title: t("plateforme.revue.colXaf"), dataIndex: "amount_xaf", width: 130, render: (v: number | null) => <span className="whitespace-nowrap tabular-nums">{v === null ? "-" : `${formaterNombre(v, i18n.language)} FCFA`}</span> },
    { title: t("plateforme.revue.colNote"), dataIndex: "note", width: 220, render: (v: string) => v || "-" },
    { title: "", key: "action", width: 190, fixed: "right", render: (_, r) => <Button size="small" onClick={() => onPreparer(r)}>{t("plateforme.revue.preparer")}</Button> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-1 basis-80 text-sm text-slate-500">{t("plateforme.revue.aide")}</p>
        <Button icon={<RefreshCw size={15} />} loading={recharges.isFetching} onClick={() => recharges.refetch()}>{t("plateforme.commun.actualiser")}</Button>
      </div>
      {recharges.isError && <Alert type="error" showIcon message={messageErreur(recharges.error, t("plateforme.commun.erreurChargement"))} />}
      <div className="min-w-0 overflow-hidden rounded-xl border border-purple-100">
        <Table<RechargeARevoir>
          columns={colonnes}
          dataSource={recharges.data ?? []}
          rowKey={(r) => r.invoice_id}
          loading={recharges.isLoading}
          scroll={{ x: 1100 }}
          size="middle"
          className="staff-table"
          pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t("plateforme.revue.vide")} /> }}
        />
      </div>
    </div>
  );
}
