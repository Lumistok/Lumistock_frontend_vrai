// Réglages de la plateforme (staff) : maintenance, limites de licence par
// défaut, annonce, blocage à l'expiration de l'abonnement.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Form, Input, InputNumber, Modal, Radio, Skeleton, Switch, App as AntdApp } from "antd";
import { Save, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import "../../../Modules/Plateforme/i18n";
import { messageErreur } from "../../../api/client";
import { enregistrerReglagesStaff, lireReglagesStaff } from "../../../Modules/Plateforme/api";
import BandeauAnnonceVue from "../../../Modules/Plateforme/BandeauAnnonceVue";
import { useEtatPlateforme } from "../../../Modules/Plateforme/etatPlateforme";
import type { ReglagesPlateforme } from "../../../Modules/Plateforme/types";
import { boutonPrincipal, CadreStaff, CarteSection, EntetePage } from "./commun";
import { useGardeModifications } from "./useGardeModifications";

const LONGUEUR_MESSAGE = 500;
const LONGUEUR_ANNONCE = 300;
const LIMITE_MAX = 1000;

const memes = (a: ReglagesPlateforme, b: ReglagesPlateforme) => JSON.stringify(a) === JSON.stringify(b);

export default function PagePlateforme() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const client = useQueryClient();
  const [form] = Form.useForm<ReglagesPlateforme>();
  const [enregistre, setEnregistre] = useState<ReglagesPlateforme | null>(null);
  const [courant, setCourant] = useState<ReglagesPlateforme | null>(null);
  const [aConfirmer, setAConfirmer] = useState<ReglagesPlateforme | null>(null);

  const reglages = useQuery({ queryKey: ["plateforme", "reglages"], queryFn: lireReglagesStaff });

  useEffect(() => {
    if (reglages.data) {
      setEnregistre(reglages.data);
      setCourant(reglages.data);
      form.setFieldsValue(reglages.data);
    }
  }, [reglages.data, form]);

  const modifie = useMemo(() => !!enregistre && !!courant && !memes(enregistre, courant), [enregistre, courant]);
  const dialogueGarde = useGardeModifications(modifie);

  const annonce = Form.useWatch("annonce", form);
  const maintenanceActive = Form.useWatch(["maintenance", "actif"], form);
  const enforce = Form.useWatch("enforce_subscription", form);

  const enregistrer = useMutation({
    mutationFn: enregistrerReglagesStaff,
    onSuccess: (rendu) => {
      setEnregistre(rendu);
      setCourant(rendu);
      form.setFieldsValue(rendu);
      client.setQueryData(["plateforme", "reglages"], rendu);
      useEtatPlateforme.getState().fixerStatut({ maintenance: rendu.maintenance, annonce: rendu.annonce });
      setAConfirmer(null);
      message.success(t("plateforme.reglages.enregistre"));
    },
    onError: (e) => {
      setAConfirmer(null);
      message.error(messageErreur(e, t("plateforme.reglages.echec")));
    },
  });

  const valeursDuFormulaire = (): ReglagesPlateforme => form.getFieldsValue(true) as ReglagesPlateforme;

  const soumettre = () => {
    const valeurs = valeursDuFormulaire();
    const active = (!enregistre?.maintenance.actif && valeurs.maintenance.actif) || (!enregistre?.enforce_subscription && valeurs.enforce_subscription);
    if (active) setAConfirmer(valeurs);
    else enregistrer.mutate(valeurs);
  };

  const rules = {
    message: [{ max: LONGUEUR_MESSAGE, message: t("plateforme.valid.tropLong", { max: LONGUEUR_MESSAGE }) }],
    annonceTexte: [
      {
        validator: (_: unknown, valeur: string) =>
          form.getFieldValue(["annonce", "actif"]) && !String(valeur || "").trim()
            ? Promise.reject(new Error(t("plateforme.valid.annonceVide")))
            : Promise.resolve(),
      },
      { max: LONGUEUR_ANNONCE, message: t("plateforme.valid.tropLong", { max: LONGUEUR_ANNONCE }) },
    ],
    limite: [
      { required: true, message: t("plateforme.valid.requis") },
      { type: "integer" as const, min: 0, max: LIMITE_MAX, message: t("plateforme.valid.entier", { max: LIMITE_MAX }) },
    ],
  };

  if (reglages.isLoading) {
    return (
      <CadreStaff>
        <Skeleton active paragraph={{ rows: 10 }} />
      </CadreStaff>
    );
  }
  if (reglages.isError || !enregistre) {
    return (
      <CadreStaff>
        <Alert
          type="error"
          showIcon
          message={messageErreur(reglages.error, t("plateforme.commun.erreurChargement"))}
          action={<Button size="small" onClick={() => reglages.refetch()}>{t("plateforme.commun.reessayer")}</Button>}
        />
      </CadreStaff>
    );
  }

  const activeMaintenance = !enregistre.maintenance.actif && aConfirmer?.maintenance.actif;
  const activeEnforce = !enregistre.enforce_subscription && aConfirmer?.enforce_subscription;

  return (
    <CadreStaff>
      <EntetePage titre={t("plateforme.reglages.titre")} description={t("plateforme.reglages.description")} />

      <Form<ReglagesPlateforme>
        form={form}
        layout="vertical"
        initialValues={enregistre}
        onValuesChange={() => setCourant(valeursDuFormulaire())}
        onFinish={soumettre}
        requiredMark={false}
        className="flex flex-col gap-4"
      >
        <CarteSection titre={t("plateforme.reglages.maintenanceTitre")} description={t("plateforme.reglages.maintenanceDescription")}>
          <Form.Item name={["maintenance", "actif"]} valuePropName="checked" className="!mb-3">
            <Switch checkedChildren={t("plateforme.commun.active")} unCheckedChildren={t("plateforme.commun.inactive")} aria-label={t("plateforme.reglages.maintenanceTitre")} />
          </Form.Item>
          {maintenanceActive && (
            <Alert className="!mb-4" type="warning" showIcon message={t("plateforme.reglages.maintenanceAlerte")} />
          )}
          <Form.Item name={["maintenance", "message"]} label={t("plateforme.reglages.maintenanceMessage")} rules={rules.message} extra={t("plateforme.reglages.maintenanceMessageAide")} className="!mb-0">
            <Input.TextArea rows={3} showCount maxLength={LONGUEUR_MESSAGE + 100} placeholder={t("plateforme.reglages.maintenanceMessagePlaceholder")} />
          </Form.Item>
        </CarteSection>

        <CarteSection titre={t("plateforme.reglages.licenceTitre")} description={t("plateforme.reglages.licenceDescription")}>
          <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
            <Form.Item name={["licence_defaut", "max_managers"]} label={t("plateforme.reglages.maxManagers")} rules={rules.limite} className="!mb-2 sm:!mb-0">
              <InputNumber min={0} max={LIMITE_MAX} precision={0} className="!w-full" inputMode="numeric" />
            </Form.Item>
            <Form.Item name={["licence_defaut", "max_livreurs"]} label={t("plateforme.reglages.maxLivreurs")} rules={rules.limite} className="!mb-2 sm:!mb-0">
              <InputNumber min={0} max={LIMITE_MAX} precision={0} className="!w-full" inputMode="numeric" />
            </Form.Item>
            <Form.Item name={["licence_defaut", "max_caissiers"]} label={t("plateforme.reglages.maxCaissiers")} rules={rules.limite} className="!mb-0">
              <InputNumber min={0} max={LIMITE_MAX} precision={0} className="!w-full" inputMode="numeric" />
            </Form.Item>
          </div>
        </CarteSection>

        <CarteSection titre={t("plateforme.reglages.annonceTitre")} description={t("plateforme.reglages.annonceDescription")}>
          <Form.Item name={["annonce", "actif"]} valuePropName="checked" className="!mb-3">
            <Switch checkedChildren={t("plateforme.commun.active")} unCheckedChildren={t("plateforme.commun.inactive")} aria-label={t("plateforme.reglages.annonceTitre")} />
          </Form.Item>
          <Form.Item name={["annonce", "niveau"]} label={t("plateforme.reglages.annonceNiveau")}>
            <Radio.Group
              optionType="button"
              buttonStyle="solid"
              options={[
                { value: "info", label: t("plateforme.reglages.niveauInfo") },
                { value: "warning", label: t("plateforme.reglages.niveauWarning") },
              ]}
            />
          </Form.Item>
          <Form.Item name={["annonce", "texte"]} label={t("plateforme.reglages.annonceTexte")} rules={rules.annonceTexte} dependencies={[["annonce", "actif"]]}>
            <Input.TextArea rows={3} showCount maxLength={LONGUEUR_ANNONCE + 100} placeholder={t("plateforme.reglages.annonceTextePlaceholder")} />
          </Form.Item>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("plateforme.reglages.apercu")}</p>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            {annonce?.texte?.trim() ? (
              <BandeauAnnonceVue niveau={annonce.niveau || "info"} texte={annonce.texte} onFermer={() => undefined} />
            ) : (
              <p className="px-4 py-3 text-sm text-slate-400">{t("plateforme.reglages.apercuVide")}</p>
            )}
          </div>
          {annonce && !annonce.actif && !!annonce.texte?.trim() && (
            <p className="mt-2 text-xs text-slate-500">{t("plateforme.reglages.apercuInactive")}</p>
          )}
        </CarteSection>

        <CarteSection titre={t("plateforme.reglages.abonnementTitre")} description={t("plateforme.reglages.abonnementDescription")}>
          <Form.Item name="enforce_subscription" valuePropName="checked" className="!mb-3">
            <Switch checkedChildren={t("plateforme.commun.active")} unCheckedChildren={t("plateforme.commun.inactive")} aria-label={t("plateforme.reglages.abonnementTitre")} />
          </Form.Item>
          <Alert type={enforce ? "warning" : "info"} showIcon message={t("plateforme.reglages.abonnementAlerte")} />
        </CarteSection>

        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-purple-100 bg-white/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
          <span className={`text-sm ${modifie ? "font-semibold text-amber-700" : "text-slate-500"}`} role="status">
            {modifie ? t("plateforme.reglages.nonEnregistre") : t("plateforme.reglages.aJour")}
          </span>
          <div className="flex gap-2 max-sm:w-full">
            <Button
              icon={<Undo2 size={15} />}
              disabled={!modifie || enregistrer.isPending}
              onClick={() => {
                form.setFieldsValue(enregistre);
                setCourant(enregistre);
              }}
              className="max-sm:flex-1"
            >
              {t("plateforme.commun.annulerModifs")}
            </Button>
            <Button
              htmlType="submit"
              icon={<Save size={15} />}
              loading={enregistrer.isPending && !aConfirmer}
              disabled={!modifie}
              className={`${boutonPrincipal} max-sm:flex-1`}
            >
              {t("plateforme.commun.enregistrer")}
            </Button>
          </div>
        </div>
      </Form>

      <Modal
        open={!!aConfirmer}
        centered
        title={t(activeMaintenance ? "plateforme.reglages.confirmeMaintenanceTitre" : "plateforme.reglages.confirmeAbonnementTitre")}
        okText={t(activeMaintenance ? "plateforme.reglages.confirmeMaintenanceOk" : "plateforme.reglages.confirmeAbonnementOk")}
        cancelText={t("plateforme.commun.annuler")}
        okButtonProps={{ danger: true, loading: enregistrer.isPending }}
        cancelButtonProps={{ disabled: enregistrer.isPending }}
        onCancel={() => !enregistrer.isPending && setAConfirmer(null)}
        onOk={() => aConfirmer && enregistrer.mutate(aConfirmer)}
        maskClosable={false}
      >
        <div className="space-y-3 py-2 text-sm text-slate-700">
          {activeMaintenance && <Alert type="error" showIcon message={t("plateforme.reglages.confirmeMaintenanceTexte")} />}
          {activeEnforce && <Alert type="warning" showIcon message={t("plateforme.reglages.confirmeAbonnementTexte")} />}
        </div>
      </Modal>
      {dialogueGarde}
    </CadreStaff>
  );
}
