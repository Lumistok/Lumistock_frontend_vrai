// Suivi d'une recharge après le paiement : en attente, reçue, échouée ou en vérification.
// Relit le statut toutes les 4 s tant qu'elle est en attente (GET /billing/topups/<facture>).
import React, { useEffect, useRef } from "react";
import { Alert, Button, Spin } from "antd";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useActualiserFacturation, useRecharge } from "./hooks";
import { lireErreur } from "./api";
import { useBt } from "./useBt";
import { useMontants } from "./useMontants";
import { Valeur } from "./ui";

interface Props {
  facture: string;
  /** Page de paiement, pour la rouvrir tant que ce n'est pas payé. */
  payUrl?: string | null;
  /** Le navigateur a bloqué l'ouverture de la page de paiement. */
  bloque?: boolean;
  /** Appelé une seule fois quand le paiement est confirmé. */
  onReussi?: () => void;
  extra?: React.ReactNode;
}

export const SuiviRecharge: React.FC<Props> = ({ facture, payUrl, bloque, onReussi, extra }) => {
  const bt = useBt();
  const m = useMontants();
  const requete = useRecharge(facture);
  const actualiser = useActualiserFacturation();
  const r = requete.data;
  const etat = r?.etat;
  const deja = useRef(false);

  // Dès que le paiement est confirmé, le solde et l'historique sont relus.
  useEffect(() => {
    if (etat === "success" && !deja.current) {
      deja.current = true;
      actualiser();
      onReussi?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etat]);

  const bouton = payUrl && etat !== "success" && etat !== "failed" && (
    <Button href={payUrl} target="_blank" rel="noopener noreferrer" icon={<ExternalLink size={15} />} type={bloque ? "primary" : "default"}>
      {bt("billing.topup.open_payment")}
    </Button>
  );
  const reference = (
    <p className="m-0 mt-1 break-all text-xs text-slate-500">
      {bt("billing.topup.reference")} <Valeur className="font-mono">{facture}</Valeur>
    </p>
  );
  const montant = r?.amount_usd != null ? m.iso(m.usd(Math.round(r.amount_usd * 1_000_000))) : null;

  if (requete.isLoading) {
    return (
      <Alert
        type="info"
        showIcon={false}
        message={
          <span className="flex items-center gap-2">
            <Spin size="small" /> {bt("billing.topup.loading")}
          </span>
        }
      />
    );
  }
  if (requete.isError || !r) {
    const e = requete.error ? lireErreur(requete.error) : null;
    return (
      <Alert
        type="error"
        showIcon
        message={e?.status === 404 ? bt("billing.topup.not_found") : bt("billing.topup.check_error")}
        description={reference}
        action={
          <Button size="small" onClick={() => requete.refetch()}>
            {bt("billing.common.retry")}
          </Button>
        }
      />
    );
  }

  if (etat === "success") {
    return (
      <Alert
        type="success"
        showIcon
        message={bt("billing.topup.success_title")}
        description={
          <div>
            <p className="m-0">{montant ? bt("billing.topup.success_text", { amount: montant }) : bt("billing.topup.success_text_plain")}</p>
            {reference}
            {extra}
          </div>
        }
      />
    );
  }
  if (etat === "failed") {
    return (
      <Alert
        type="error"
        showIcon
        message={bt("billing.topup.failed_title")}
        description={
          <div>
            <p className="m-0">{bt("billing.topup.failed_text")}</p>
            {reference}
            {extra}
          </div>
        }
      />
    );
  }
  if (etat === "review") {
    return (
      <Alert
        type="warning"
        showIcon
        message={bt("billing.topup.review_title")}
        description={
          <div>
            <p className="m-0">{bt("billing.topup.review_text")}</p>
            {reference}
            {extra}
          </div>
        }
      />
    );
  }
  return (
    <Alert
      type="info"
      showIcon={false}
      message={
        <span className="flex items-center gap-2 font-semibold">
          <Spin size="small" /> {bt("billing.topup.pending_title")}
        </span>
      }
      description={
        <div>
          <p className="m-0">{bloque ? bt("billing.topup.blocked") : bt("billing.topup.pending_text")}</p>
          {montant && (
            <p className="m-0 mt-1">
              {bt("billing.topup.amount_asked")} <Valeur className="font-semibold">{montant}</Valeur>
            </p>
          )}
          {reference}
          <div className="mt-3 flex flex-wrap gap-2">
            {bouton}
            <Button icon={<RefreshCw size={15} />} loading={requete.isFetching} onClick={() => requete.refetch()}>
              {bt("billing.topup.check_now")}
            </Button>
          </div>
          {extra}
        </div>
      }
    />
  );
};
