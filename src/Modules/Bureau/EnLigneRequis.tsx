// Écrans qui ont besoin d'internet (assistant, messages, support, facturation,
// création de comptes) : dans l'application de bureau hors ligne ou pas encore
// reliée, une explication remplace l'écran vide ou en erreur.
import { Button, Result } from "antd";
import { Link2, WifiOff } from "lucide-react";
import { Outlet } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSynchro } from "./synchro";

const EnLigneRequis = () => {
  const { t } = useTranslation();
  const { sync, ouvrir } = useSynchro();
  if (sync?.state !== "offline" && sync?.state !== "local") return <Outlet />;
  const local = sync.state === "local";
  const Icone = local ? Link2 : WifiOff;
  return (
    <Result
      icon={<Icone size={44} className="mx-auto text-slate-400" aria-hidden="true" />}
      title={t(local ? "desktop.linkNeeded" : "desktop.internetNeeded")}
      subTitle={t(local ? "desktop.linkNeededText" : "desktop.internetNeededText")}
      extra={local && <Button type="primary" onClick={() => ouvrir(true)}>{t("desktop.linkButton")}</Button>}
    />
  );
};

export default EnLigneRequis;
