// Abonnements (staff) : forfaits, abonnements des magasins, ajustement de crédit,
// recharges à vérifier. L'onglet ouvert est dans l'adresse (?onglet=...).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge, Tabs } from "antd";
import { useTranslation } from "react-i18next";
import "../../../Modules/Plateforme/i18n";
import { lireRechargesARevoir } from "../../../Modules/Plateforme/api";
import type { RechargeARevoir } from "../../../Modules/Plateforme/types";
import useOngletUrl from "../../../hooks/useOngletUrl";
import { CadreStaff, EntetePage } from "./commun";
import OngletAbonnements from "./abonnements/OngletAbonnements";
import OngletARevoir from "./abonnements/OngletARevoir";
import OngletCredit, { type PreremplissageCredit } from "./abonnements/OngletCredit";
import OngletForfaits from "./abonnements/OngletForfaits";

const ONGLETS = ["forfaits", "abonnements", "credit", "verifier"] as const;

export default function PageAbonnements() {
  const { t } = useTranslation();
  const [onglet, changer] = useOngletUrl(ONGLETS, "forfaits");
  const [preremplissage, setPreremplissage] = useState<PreremplissageCredit | null>(null);
  // Même requête que l'onglet « À vérifier » : la pastille s'actualise avec lui.
  const revue = useQuery({ queryKey: ["plateforme", "recharges-revue"], queryFn: lireRechargesARevoir });

  const preparer = (r: RechargeARevoir) => {
    setPreremplissage({
      cle: Date.now(),
      magasin_id: r.magasin_id,
      montant: r.amount_usd,
      motif: t("plateforme.revue.motifPrerempli", { facture: r.invoice_id }),
    });
    changer("credit");
  };

  return (
    <CadreStaff>
      <EntetePage titre={t("plateforme.abonnements.titre")} description={t("plateforme.abonnements.description")} />
      <div className="min-w-0 rounded-2xl border border-purple-100/70 bg-white p-4 shadow-sm sm:p-6">
        <Tabs
          activeKey={onglet}
          onChange={changer}
          items={[
            { key: "forfaits", label: t("plateforme.onglets.forfaits"), children: <OngletForfaits /> },
            { key: "abonnements", label: t("plateforme.onglets.abonnements"), children: <OngletAbonnements /> },
            { key: "credit", label: t("plateforme.onglets.credit"), children: <OngletCredit preremplissage={preremplissage} /> },
            {
              key: "verifier",
              label: (
                <span className="inline-flex items-center gap-2">
                  {t("plateforme.onglets.verifier")}
                  {!!revue.data?.length && <Badge count={revue.data.length} color="#b45309" />}
                </span>
              ),
              children: <OngletARevoir onPreparer={preparer} />,
            },
          ]}
        />
      </div>
    </CadreStaff>
  );
}
