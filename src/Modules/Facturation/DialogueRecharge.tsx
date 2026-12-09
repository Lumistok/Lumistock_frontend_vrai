// Fenêtre de recharge du crédit : montant (5 à 5 000 USD), estimation en FCFA,
// page de paiement CamerPay dans un nouvel onglet, puis suivi du paiement.
// Ouverte aussi quand une souscription répond « crédit insuffisant » : le
// montant manquant est alors proposé d'avance. Elle ne relance jamais le débit :
// après le paiement, l'utilisateur choisit de réessayer.
import React, { useMemo, useState } from "react";
import { Alert, Button, InputNumber, Modal } from "antd";
import { ExternalLink } from "lucide-react";
import { RECHARGE_MAX_USD, RECHARGE_MIN_USD, MICROS } from "./api";
import { useCreerRecharge, useTauxChange } from "./hooks";
import { messageApi } from "./erreurs";
import { rechargePourManque } from "./logique";
import { SuiviRecharge } from "./SuiviRecharge";
import { useBt } from "./useBt";
import { useMontants } from "./useMontants";

const MONTANTS_RAPIDES = [10, 25, 50, 100, 250];

export interface PropsRecharge {
  onClose: () => void;
  /** Montant manquant (micros) quand la fenêtre s'ouvre après un refus 402. */
  manqueMicros?: number;
  /** Nom du forfait que l'utilisateur voulait payer ; sans lui, le manque concerne le renouvellement. */
  pourPlan?: string;
  /** Après un paiement confirmé : proposer de revenir réessayer l'opération. */
  onReessayer?: () => void;
  libelleReessayer?: string;
}

export const DialogueRecharge: React.FC<PropsRecharge> = ({ onClose, manqueMicros, pourPlan, onReessayer, libelleReessayer }) => {
  const bt = useBt();
  const m = useMontants();
  const taux = useTauxChange();
  const creer = useCreerRecharge();
  const [montant, setMontant] = useState<number | null>(manqueMicros ? rechargePourManque(manqueMicros) : 25);
  const [facture, setFacture] = useState<{ id: string; payUrl: string | null; bloque: boolean } | null>(null);
  const [erreur, setErreur] = useState("");
  const [reussi, setReussi] = useState(false);

  const valide = montant !== null && montant >= RECHARGE_MIN_USD && montant <= RECHARGE_MAX_USD;
  const tauxUsd = taux.data?.usd_to_xaf ?? null;
  const estimation = useMemo(
    () => (valide && montant !== null ? m.environ(Math.round(montant * MICROS), tauxUsd) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [valide, montant, tauxUsd, m.fcfaDe],
  );
  const plusieurs = !!manqueMicros && montant !== null && montant * MICROS < manqueMicros;

  const payer = async () => {
    if (!valide || montant === null) return;
    setErreur("");
    // La fenêtre est ouverte tout de suite (clic de l'utilisateur) : après l'appel réseau,
    // les navigateurs bloquent souvent l'ouverture. Elle prend l'adresse de paiement ensuite.
    const fenetre = window.open("about:blank", "_blank");
    if (fenetre) fenetre.opener = null;
    try {
      const r = await creer.mutateAsync(montant);
      const url = r.pay_url && /^https:\/\//i.test(r.pay_url) ? r.pay_url : null;
      if (!url) {
        fenetre?.close();
        setErreur(bt("billing.topup.no_pay_url"));
        return;
      }
      if (fenetre) fenetre.location.href = url;
      setFacture({ id: r.invoice_id, payUrl: url, bloque: !fenetre });
    } catch (e) {
      fenetre?.close();
      setErreur(messageApi(bt, e));
    }
  };

  return (
    <Modal
      open
      onCancel={onClose}
      title={facture ? bt("billing.topup.title_follow") : bt("billing.topup.title")}
      footer={null}
      width={520}
      centered
      styles={{ body: { maxHeight: "calc(100dvh - 160px)", overflowY: "auto" } }}
    >
      {!facture ? (
        <div className="flex flex-col gap-4">
          {manqueMicros ? (
            <Alert
              type="warning"
              showIcon
              message={bt("billing.topup.short_title")}
              description={
                <>
                  {pourPlan
                    ? bt("billing.topup.short_text_plan", { missing: m.iso(m.usd(manqueMicros)), plan: pourPlan })
                    : bt("billing.topup.short_text_renew", { missing: m.iso(m.usd(manqueMicros)) })}
                  {plusieurs && <p className="m-0 mt-1">{bt("billing.topup.short_multiple", { max: m.nombre(RECHARGE_MAX_USD) })}</p>}
                </>
              }
            />
          ) : (
            <p className="m-0 text-sm text-slate-600">{bt("billing.topup.intro")}</p>
          )}

          <div>
            <label htmlFor="montant-recharge" className="mb-1 block text-sm font-medium text-slate-700">
              {bt("billing.topup.amount_label")}
            </label>
            <InputNumber
              id="montant-recharge"
              className="!w-full"
              size="large"
              inputMode="decimal"
              min={RECHARGE_MIN_USD}
              max={RECHARGE_MAX_USD}
              step={1}
              precision={2}
              value={montant}
              onChange={(v) => setMontant(typeof v === "number" ? v : null)}
              addonAfter="USD"
              status={montant !== null && !valide ? "error" : undefined}
              aria-describedby="aide-montant"
            />
            <p id="aide-montant" className={`m-0 mt-1 text-xs ${montant !== null && !valide ? "text-red-600" : "text-slate-500"}`}>
              {bt("billing.topup.range", { min: m.nombre(RECHARGE_MIN_USD), max: m.nombre(RECHARGE_MAX_USD) })}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {MONTANTS_RAPIDES.map((v) => (
                <Button key={v} size="small" type={montant === v ? "primary" : "default"} onClick={() => setMontant(v)}>
                  {m.nombre(v)} USD
                </Button>
              ))}
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            {estimation ? (
              <>
                <p className="m-0 font-semibold text-slate-800">{bt("billing.topup.you_pay", { amount: estimation })}</p>
                <p className="m-0 mt-0.5 text-xs text-slate-500">
                  {bt("billing.topup.rate_note", { rate: m.iso(m.nombre(tauxUsd ?? 0, { min: 0, max: 2 })) })}
                </p>
              </>
            ) : taux.isLoading ? (
              <p className="m-0 text-slate-500">{bt("billing.topup.rate_loading")}</p>
            ) : (
              <p className="m-0 text-slate-500">{bt("billing.topup.rate_unavailable")}</p>
            )}
          </div>

          <p className="m-0 text-xs text-slate-500">{bt("billing.topup.provider_note")}</p>
          {erreur && <Alert type="error" showIcon message={erreur} />}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button onClick={onClose}>{bt("billing.common.cancel")}</Button>
            <Button type="primary" size="large" disabled={!valide} loading={creer.isPending} onClick={payer} icon={<ExternalLink size={16} />}>
              {bt("billing.topup.pay")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <SuiviRecharge
            facture={facture.id}
            payUrl={facture.payUrl}
            bloque={facture.bloque}
            onReussi={() => setReussi(true)}
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button onClick={onClose}>{reussi ? bt("billing.common.close") : bt("billing.topup.close_wait")}</Button>
            {reussi && onReessayer && (
              <Button type="primary" onClick={onReessayer}>
                {libelleReessayer ?? bt("billing.topup.retry")}
              </Button>
            )}
          </div>
          {!reussi && (
            <p className="m-0 text-xs text-slate-500">
              {bt("billing.topup.close_note")}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
};
