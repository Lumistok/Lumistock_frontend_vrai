// Page de connexion d'un ordinateur pas encore relié : le compte local est
// prêt, son mot de passe de départ est affiché tant qu'il n'a pas été changé.
import { Button, Typography } from "antd";
import { Laptop } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CompteLocal } from "./synchro";

interface Props {
  compte: CompteLocal;
  chargement: boolean;
  connecter: (values: { email: string; password: string }) => void;
}

const ConnexionLocale = ({ compte, chargement, connecter }: Props) => {
  const { t } = useTranslation();
  const { email = "", mot_de_passe: motDePasse } = compte;
  const ligne = (libelle: string, valeur: string) => (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <dt className="text-attenue">{libelle}</dt>
      <dd className="font-medium text-encre">
        <Typography.Text copyable translate="no">{valeur}</Typography.Text>
      </dd>
    </div>
  );
  return (
    <section className="mt-6 rounded-xl border border-trait bg-fond p-4">
      <h2 className="flex items-center gap-2 text-base font-semibold text-encre">
        <Laptop size={18} className="text-marque" aria-hidden="true" /> {t("desktop.accountTitle")}
      </h2>
      <p className="mt-1 text-sm text-texte">{t(motDePasse ? "desktop.accountReady" : "desktop.accountOwn")}</p>
      <dl className="mt-3">
        {ligne(t("desktop.email"), email)}
        {motDePasse && ligne(t("desktop.password"), motDePasse)}
      </dl>
      {motDePasse && (
        <Button type="primary" block className="!mt-3" loading={chargement} onClick={() => connecter({ email, password: motDePasse })}>
          {t("desktop.useAccount")}
        </Button>
      )}
    </section>
  );
};

export default ConnexionLocale;
