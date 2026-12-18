// Facturation > Factures : factures des abonnements (les recharges sont dans Crédit).
import React, { useState } from "react";
import { App, Button, Descriptions, Drawer, Grid, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Printer, ReceiptText } from "lucide-react";
import { Link } from "react-router-dom";
import type { Facture } from "./api";
import { useFacture, useFactures } from "./hooks";
import { messageApi } from "./erreurs";
import { ouvrirFacture } from "./imprimerFacture";
import { useBt } from "./useBt";
import { nomForfait } from "./nomForfait";
import { useMontants } from "./useMontants";
import { BASE_FACTURATION, Cadre, ChargementPage, ErreurChargement, PageFacturation, Valeur, Vide } from "./ui";

const STATUTS = ["paid", "pending", "void", "refunded"];
const COULEURS_STATUT: Record<string, string> = { paid: "green", pending: "orange", void: "default", refunded: "cyan" };

const Factures: React.FC = () => {
  const bt = useBt();
  const m = useMontants();
  const { message } = App.useApp();
  const ecran = Grid.useBreakpoint();
  const mobile = !ecran.md;
  const liste = useFactures();
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [impression, setImpression] = useState<string | null>(null);
  const detail = useFacture(ouverte);

  const imprimer = async (f: Facture) => {
    setImpression(f.id);
    try {
      const ouverteDansFenetre = await ouvrirFacture(f.id, f.number || "facture");
      if (!ouverteDansFenetre) message.info(bt("billing.invoices.popup_blocked"));
    } catch (e) {
      message.error(messageApi(bt, e));
    } finally {
      setImpression(null);
    }
  };

  const libellePeriode = (f: Facture) =>
    f.period_start || f.period_end ? `${m.dateCourte(f.period_start)} - ${m.dateCourte(f.period_end)}` : "-";
  const libellePlan = (f: Facture) =>
    `${nomForfait(f.plan_code, f.plan_name, bt) || "-"}${f.period ? ` (${bt(f.period === "yearly" ? "billing.period.yearly_lower" : "billing.period.monthly_lower")})` : ""}`;
  const statut = (s: string) => (
    <Tag color={COULEURS_STATUT[s] ?? "default"} className="!m-0">
      {STATUTS.includes(s) ? bt(`billing.invoices.status_${s}`) : s}
    </Tag>
  );
  const fcfa = (f: Facture) =>
    f.amount_xaf != null ? bt("billing.common.approx", { amount: m.iso(m.fcfa(f.amount_xaf)) }) : m.environ(f.amount_micros, f.rate);

  const colonnes: ColumnsType<Facture> = [
    { title: bt("billing.invoices.number"), dataIndex: "number", key: "number", render: (v: string) => <span className="font-mono text-[13px]">{v}</span> },
    { title: bt("billing.invoices.date"), dataIndex: "issued_at", key: "date", render: (v: string | null) => m.dateCourte(v) },
    { title: bt("billing.invoices.plan"), key: "plan", render: (_: unknown, f) => libellePlan(f) },
    { title: bt("billing.invoices.period"), key: "period", render: (_: unknown, f) => libellePeriode(f) },
    {
      title: bt("billing.invoices.amount"),
      key: "amount",
      align: "end",
      render: (_: unknown, f) => (
        <div>
          <Valeur className="font-semibold">{m.usd(f.amount_micros)}</Valeur>
          {fcfa(f) && <div className="text-xs text-slate-500">{fcfa(f)}</div>}
        </div>
      ),
    },
    { title: bt("billing.invoices.status"), dataIndex: "status", key: "status", render: (s: string) => statut(s) },
    {
      key: "actions",
      align: "end",
      render: (_: unknown, f) => (
        <div className="flex justify-end gap-2">
          <Button size="small" onClick={() => setOuverte(f.id)}>
            {bt("billing.invoices.details")}
          </Button>
          <Button size="small" icon={<Printer size={14} />} loading={impression === f.id} onClick={() => imprimer(f)} aria-label={bt("billing.invoices.print")} />
        </div>
      ),
    },
  ];

  const donnees = liste.data ?? [];
  const f = detail.data;

  return (
    <PageFacturation
      icone={<ReceiptText size={22} />}
      titre={bt("billing.invoices.page_title")}
      description={bt("billing.invoices.page_desc")}
    >
      <Cadre>
        {liste.isLoading ? (
          <ChargementPage />
        ) : liste.isError ? (
          <ErreurChargement message={messageApi(bt, liste.error)} onRetry={() => liste.refetch()} />
        ) : donnees.length === 0 ? (
          <Vide
            titre={bt("billing.invoices.empty_title")}
            texte={bt("billing.invoices.empty_text")}
            action={
              <Link to={`${BASE_FACTURATION}/abonnement`}>
                <Button type="primary">{bt("billing.invoices.see_plans")}</Button>
              </Link>
            }
          />
        ) : mobile ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {donnees.map((x) => (
              <li key={x.id} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-all font-mono text-[13px] font-semibold text-slate-800">{x.number}</span>
                  {statut(x.status)}
                </div>
                <p className="m-0 mt-1 text-sm text-slate-700">{libellePlan(x)}</p>
                <p className="m-0 text-xs text-slate-500">
                  {m.dateCourte(x.issued_at)} - {libellePeriode(x)}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Valeur className="font-semibold">{m.usd(x.amount_micros)}</Valeur>
                    {fcfa(x) && <div className="text-xs text-slate-500">{fcfa(x)}</div>}
                  </div>
                  <div className="flex gap-2">
                    <Button size="small" onClick={() => setOuverte(x.id)}>
                      {bt("billing.invoices.details")}
                    </Button>
                    <Button size="small" icon={<Printer size={14} />} loading={impression === x.id} onClick={() => imprimer(x)}>
                      {bt("billing.invoices.print_short")}
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Table<Facture> rowKey="id" columns={colonnes} dataSource={donnees} pagination={donnees.length > 10 ? { pageSize: 10, showSizeChanger: false } : false} scroll={{ x: 760 }} />
        )}
      </Cadre>

      <Drawer
        open={!!ouverte}
        onClose={() => setOuverte(null)}
        title={f?.number || bt("billing.invoices.detail_title")}
        width="min(560px, 100vw)"
        destroyOnHidden
        footer={
          f && (
            <Button type="primary" block size="large" icon={<Printer size={16} />} loading={impression === f.id} onClick={() => imprimer(f)}>
              {bt("billing.invoices.print")}
            </Button>
          )
        }
      >
        {detail.isLoading ? (
          <ChargementPage />
        ) : detail.isError || !f ? (
          <ErreurChargement message={messageApi(bt, detail.error)} onRetry={() => detail.refetch()} />
        ) : (
          <div className="flex flex-col gap-4">
            <Descriptions column={1} size="small" bordered labelStyle={{ width: "40%" }}>
              <Descriptions.Item label={bt("billing.invoices.number")}><span className="break-all font-mono">{f.number}</span></Descriptions.Item>
              <Descriptions.Item label={bt("billing.invoices.date")}>{m.dateLongue(f.issued_at)}</Descriptions.Item>
              <Descriptions.Item label={bt("billing.invoices.plan")}>{libellePlan(f)}</Descriptions.Item>
              <Descriptions.Item label={bt("billing.invoices.period")}>{libellePeriode(f)}</Descriptions.Item>
              <Descriptions.Item label={bt("billing.invoices.status")}>{statut(f.status)}</Descriptions.Item>
            </Descriptions>

            {f.lines.length > 0 && (
              <div>
                <h4 className="m-0 mb-2 text-sm font-semibold text-purple-950">{bt("billing.invoices.lines")}</h4>
                <ul className="m-0 list-none divide-y divide-slate-100 rounded-lg border border-slate-200 p-0 text-sm">
                  {f.lines.map((l, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 px-3 py-2">
                      <span className="min-w-0">{l.description}</span>
                      <Valeur>{m.usd(l.amount_micros)}</Valeur>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-lg bg-slate-50 p-3 text-end">
              <p className="m-0 text-sm text-slate-500">{bt("billing.invoices.total")}</p>
              <Valeur className="text-xl font-bold text-purple-950">{m.usd(f.amount_micros)}</Valeur>
              {fcfa(f) && <p className="m-0 text-xs text-slate-500">{fcfa(f)}</p>}
              {f.rate && <p className="m-0 text-xs text-slate-400">{bt("billing.invoices.rate_used", { rate: m.iso(m.nombre(f.rate, { min: 0, max: 2 })) })}</p>}
            </div>

            {f.billing_details && Object.values(f.billing_details).some(Boolean) && (
              <div>
                <h4 className="m-0 mb-2 text-sm font-semibold text-purple-950">{bt("billing.invoices.billed_to")}</h4>
                <p className="m-0 whitespace-pre-line text-sm text-slate-700">
                  {[f.billing_details.legal_name, f.billing_details.address, [f.billing_details.city, f.billing_details.country].filter(Boolean).join(", "), f.billing_details.tax_id && bt("billing.invoices.tax_line", { value: f.billing_details.tax_id }), f.billing_details.billing_email]
                    .filter(Boolean)
                    .join("\n")}
                </p>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </PageFacturation>
  );
};

export default Factures;
