// Forfaits : nom, prix (USD), limite de caissiers et disponibilité de chaque plan.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Form, Input, InputNumber, Modal, Skeleton, Switch, Tag, App as AntdApp } from "antd";
import { Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import { messageErreur } from "../../../../api/client";
import { enregistrerForfait, lireForfaits } from "../../../../Modules/Plateforme/api";
import { formaterNombre, formaterUsd, microsVersUsd, usdVersMicros } from "../../../../Modules/Plateforme/formats";
import type { Forfait } from "../../../../Modules/Plateforme/types";

interface ValeursForfait {
  name: string;
  prix_mensuel: number;
  prix_annuel: number;
  max_caissiers: number;
  active: boolean;
}

const PRIX_MAX = 100_000;

export default function OngletForfaits() {
  const { t, i18n } = useTranslation();
  const { message } = AntdApp.useApp();
  const client = useQueryClient();
  const [form] = Form.useForm<ValeursForfait>();
  const [edite, setEdite] = useState<Forfait | null>(null);
  const forfaits = useQuery({ queryKey: ["plateforme", "forfaits"], queryFn: lireForfaits });

  const enregistrer = useMutation({
    mutationFn: (v: ValeursForfait) =>
      enregistrerForfait(edite!.code, {
        name: v.name.trim(),
        price_monthly_micros: usdVersMicros(v.prix_mensuel),
        price_yearly_micros: usdVersMicros(v.prix_annuel),
        max_caissiers: v.max_caissiers,
        active: v.active,
      }),
    onSuccess: () => {
      message.success(t("plateforme.forfaits.enregistre"));
      setEdite(null);
      void client.invalidateQueries({ queryKey: ["plateforme", "forfaits"] });
    },
    onError: (e) => message.error(messageErreur(e, t("plateforme.forfaits.echec"))),
  });

  const ouvrir = (f: Forfait) => {
    setEdite(f);
    form.setFieldsValue({
      name: f.name,
      prix_mensuel: microsVersUsd(f.price_monthly_micros),
      prix_annuel: microsVersUsd(f.price_yearly_micros),
      max_caissiers: f.max_caissiers,
      active: f.active,
    });
  };

  if (forfaits.isLoading) return <Skeleton active paragraph={{ rows: 6 }} />;
  if (forfaits.isError) {
    return (
      <Alert
        type="error"
        showIcon
        message={messageErreur(forfaits.error, t("plateforme.commun.erreurChargement"))}
        action={<Button size="small" onClick={() => forfaits.refetch()}>{t("plateforme.commun.reessayer")}</Button>}
      />
    );
  }

  return (
    <>
      <p className="mb-4 text-sm text-slate-500">{t("plateforme.forfaits.aide")}</p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {(forfaits.data ?? []).map((f) => (
          <article key={f.code} className="flex min-w-0 flex-col rounded-2xl border border-purple-100/70 bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words text-base font-bold text-purple-950">{f.name}</h3>
                <p className="text-xs text-slate-500" dir="ltr">{f.code}</p>
              </div>
              <Tag color={f.active ? "success" : "default"} className="!m-0 !rounded-full">
                {f.active ? t("plateforme.forfaits.actif") : t("plateforme.forfaits.inactif")}
              </Tag>
            </div>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("plateforme.forfaits.prixMensuel")}</dt><dd className="font-semibold tabular-nums">{formaterUsd(microsVersUsd(f.price_monthly_micros), i18n.language)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("plateforme.forfaits.prixAnnuel")}</dt><dd className="font-semibold tabular-nums">{formaterUsd(microsVersUsd(f.price_yearly_micros), i18n.language)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("plateforme.forfaits.caissiers")}</dt><dd className="font-semibold tabular-nums">{formaterNombre(f.max_caissiers, i18n.language)}</dd></div>
            </dl>
            <Button className="!mt-4 !h-10 !rounded-xl" icon={<Pencil size={15} />} onClick={() => ouvrir(f)}>
              {t("plateforme.commun.modifier")}
            </Button>
          </article>
        ))}
      </div>

      <Modal
        open={!!edite}
        centered
        title={edite ? t("plateforme.forfaits.modifierTitre", { nom: edite.name }) : ""}
        okText={t("plateforme.commun.enregistrer")}
        cancelText={t("plateforme.commun.annuler")}
        okButtonProps={{ loading: enregistrer.isPending, className: "!bg-purple-950 hover:!bg-purple-900" }}
        onCancel={() => !enregistrer.isPending && setEdite(null)}
        onOk={() => form.submit()}
        maskClosable={false}
        destroyOnHidden
        forceRender
      >
        <Form<ValeursForfait> form={form} layout="vertical" requiredMark={false} onFinish={(v) => enregistrer.mutate(v)} className="pt-2">
          <Form.Item
            name="name"
            label={t("plateforme.forfaits.nom")}
            rules={[{ required: true, whitespace: true, message: t("plateforme.valid.requis") }, { max: 60, message: t("plateforme.valid.tropLong", { max: 60 }) }]}
          >
            <Input />
          </Form.Item>
          <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
            <Form.Item
              name="prix_mensuel"
              label={t("plateforme.forfaits.prixMensuel")}
              rules={[{ required: true, message: t("plateforme.valid.requis") }, { type: "number", min: 0, max: PRIX_MAX, message: t("plateforme.valid.prix", { max: PRIX_MAX }) }]}
            >
              <InputNumber min={0} max={PRIX_MAX} step={0.01} precision={2} prefix="$" className="!w-full" inputMode="decimal" />
            </Form.Item>
            <Form.Item
              name="prix_annuel"
              label={t("plateforme.forfaits.prixAnnuel")}
              dependencies={["prix_mensuel"]}
              rules={[
                { required: true, message: t("plateforme.valid.requis") },
                { type: "number", min: 0, max: PRIX_MAX, message: t("plateforme.valid.prix", { max: PRIX_MAX }) },
                ({ getFieldValue }) => ({
                  validator: (_, v: number) =>
                    v < Number(getFieldValue("prix_mensuel") || 0)
                      ? Promise.reject(new Error(t("plateforme.valid.annuelInferieur")))
                      : Promise.resolve(),
                }),
              ]}
            >
              <InputNumber min={0} max={PRIX_MAX} step={0.01} precision={2} prefix="$" className="!w-full" inputMode="decimal" />
            </Form.Item>
          </div>
          <Button
            type="link"
            size="small"
            className="!-mt-2 !mb-3 !h-auto !p-0"
            onClick={() => {
              const m = Number(form.getFieldValue("prix_mensuel") || 0);
              form.setFieldValue("prix_annuel", Math.round(m * 12 * 0.9 * 100) / 100);
              void form.validateFields(["prix_annuel"]);
            }}
          >
            {t("plateforme.forfaits.appliquerAnnuel")}
          </Button>
          <Form.Item
            name="max_caissiers"
            label={t("plateforme.forfaits.caissiers")}
            extra={t("plateforme.forfaits.caissiersAide")}
            rules={[{ required: true, message: t("plateforme.valid.requis") }, { type: "integer", min: 0, max: 1000, message: t("plateforme.valid.entier", { max: 1000 }) }]}
          >
            <InputNumber min={0} max={1000} precision={0} className="!w-full" inputMode="numeric" />
          </Form.Item>
          <Form.Item name="active" label={t("plateforme.forfaits.disponible")} valuePropName="checked" extra={t("plateforme.forfaits.disponibleAide")} className="!mb-0">
            <Switch checkedChildren={t("plateforme.forfaits.actif")} unCheckedChildren={t("plateforme.forfaits.inactif")} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
