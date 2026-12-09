// Facturation > Crédit : solde, recharge, suivi du paiement au retour de la page de
// paiement (?topup=<facture>) et historique des mouvements.
import React, { useState } from "react";
import { Button, Grid, Pagination, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { CreditCard, Plus } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import type { MouvementCredit } from "./api";
import { useCredit, useTauxChange, useVueAbonnement } from "./hooks";
import { messageApi } from "./erreurs";
import { DialogueRecharge } from "./DialogueRecharge";
import { SuiviRecharge } from "./SuiviRecharge";
import { useBt } from "./useBt";
import { useMontants } from "./useMontants";
import { Cadre, ChargementPage, ErreurChargement, PageFacturation, Valeur, Vide } from "./ui";

const PAR_PAGE = 10;
const TYPES = ["topup", "subscription", "upgrade", "refund", "adjustment"];
const COULEURS_TYPE: Record<string, string> = { topup: "green", subscription: "purple", upgrade: "blue", refund: "cyan", adjustment: "default" };

const Credit: React.FC = () => {
  const bt = useBt();
  const m = useMontants();
  const ecran = Grid.useBreakpoint();
  const mobile = !ecran.md;
  const [params, setParams] = useSearchParams();
  const facture = params.get("topup");
  const [page, setPage] = useState(1);
  const [recharge, setRecharge] = useState(false);
  const credit = useCredit(page, PAR_PAGE);
  const vue = useVueAbonnement();
  const taux = useTauxChange().data?.usd_to_xaf ?? vue.data?.fx?.usd_to_xaf ?? null;
  const solde = credit.data?.balance_micros ?? vue.data?.balance_micros ?? null;

  const libelleType = (t: string) => (TYPES.includes(t) ? bt(`billing.ledger.type_${t}`) : t);
  const montantSigne = (micros: number) => (micros > 0 ? `+${m.usd(micros)}` : m.usd(micros));
  const classeMontant = (micros: number) => (micros > 0 ? "font-semibold text-emerald-700" : micros < 0 ? "font-semibold text-slate-800" : "text-slate-600");

  const colonnes: ColumnsType<MouvementCredit> = [
    { title: bt("billing.ledger.date"), dataIndex: "created_at", key: "date", width: 170, render: (v: string | null) => m.dateHeure(v) },
    {
      title: bt("billing.ledger.type"),
      dataIndex: "type",
      key: "type",
      width: 150,
      render: (v: string) => <Tag color={COULEURS_TYPE[v] ?? "default"}>{libelleType(v)}</Tag>,
    },
    {
      title: bt("billing.ledger.description"),
      key: "description",
      render: (_: unknown, l) => (
        <div className="min-w-0">
          <div>{l.description || "-"}</div>
          {l.reference && <div className="break-all font-mono text-[11px] text-slate-400">{l.reference}</div>}
        </div>
      ),
    },
    {
      title: bt("billing.ledger.amount"),
      dataIndex: "montant_micros",
      key: "montant",
      align: "end",
      width: 150,
      render: (v: number) => <Valeur className={classeMontant(v)}>{montantSigne(v)}</Valeur>,
    },
    {
      title: bt("billing.ledger.balance_after"),
      dataIndex: "solde_apres_micros",
      key: "solde",
      align: "end",
      width: 150,
      render: (v: number) => <Valeur>{m.usd(v)}</Valeur>,
    },
  ];

  const lignes = credit.data?.items ?? [];

  return (
    <PageFacturation
      icone={<CreditCard size={22} />}
      titre={bt("billing.credit.page_title")}
      description={bt("billing.credit.page_desc")}
    >
      {facture && (
        <SuiviRecharge
          facture={facture}
          extra={
            <div className="mt-3">
              <Button
                size="small"
                onClick={() =>
                  setParams((p) => {
                    p.delete("topup");
                    return p;
                  }, { replace: true })
                }
              >
                {bt("billing.topup.dismiss")}
              </Button>
            </div>
          }
        />
      )}

      <Cadre>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="m-0 text-sm text-slate-500">{bt("billing.credit.balance")}</p>
            {solde === null ? (
              <p className="m-0 text-slate-400">{credit.isError ? "-" : bt("billing.common.loading")}</p>
            ) : (
              <>
                <p className="m-0 mt-0.5">
                  <Valeur className="text-3xl font-bold text-purple-950">{m.usd(solde)}</Valeur>
                </p>
                {m.environ(solde, taux) && <p className="m-0 text-xs text-slate-500">{m.environ(solde, taux)}</p>}
              </>
            )}
          </div>
          <Button type="primary" size="large" icon={<Plus size={16} />} onClick={() => setRecharge(true)} className="w-full sm:w-auto">
            {bt("billing.credit.top_up")}
          </Button>
        </div>
      </Cadre>

      <Cadre titre={bt("billing.ledger.title")}>
        {credit.isLoading ? (
          <ChargementPage />
        ) : credit.isError ? (
          <ErreurChargement message={messageApi(bt, credit.error)} onRetry={() => credit.refetch()} />
        ) : lignes.length === 0 ? (
          <Vide
            titre={bt("billing.ledger.empty_title")}
            texte={bt("billing.ledger.empty_text")}
            action={<Button type="primary" onClick={() => setRecharge(true)}>{bt("billing.credit.top_up")}</Button>}
          />
        ) : (
          <>
            {mobile ? (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {lignes.map((l) => (
                  <li key={l.id} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <Tag color={COULEURS_TYPE[l.type] ?? "default"} className="!m-0">{libelleType(l.type)}</Tag>
                      <Valeur className={classeMontant(l.montant_micros)}>{montantSigne(l.montant_micros)}</Valeur>
                    </div>
                    {l.description && <p className="m-0 mt-1.5 text-sm text-slate-700">{l.description}</p>}
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-500">
                      <span>{m.dateHeure(l.created_at)}</span>
                      <span>
                        {bt("billing.ledger.balance_after")} <Valeur>{m.usd(l.solde_apres_micros)}</Valeur>
                      </span>
                    </div>
                    {l.reference && <p className="m-0 mt-1 break-all font-mono text-[11px] text-slate-400">{l.reference}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <Table<MouvementCredit> rowKey="id" columns={colonnes} dataSource={lignes} pagination={false} size="middle" scroll={{ x: 720 }} loading={credit.isFetching && !credit.isLoading} />
            )}
            {(credit.data?.total ?? 0) > PAR_PAGE && (
              <div className="mt-4 flex justify-center sm:justify-end">
                <Pagination current={page} pageSize={PAR_PAGE} total={credit.data?.total} onChange={setPage} showSizeChanger={false} simple={mobile} />
              </div>
            )}
          </>
        )}
      </Cadre>

      {recharge && <DialogueRecharge onClose={() => setRecharge(false)} />}
    </PageFacturation>
  );
};

export default Credit;
