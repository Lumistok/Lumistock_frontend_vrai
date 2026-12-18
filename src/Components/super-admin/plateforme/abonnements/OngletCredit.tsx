// Ajustement manuel du crédit d'un magasin : montant signé en dollars, motif
// obligatoire, confirmation avant l'envoi (l'opération est inscrite au journal d'audit).
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Form, Input, InputNumber, Modal, Select, App as AntdApp } from "antd";
import { useTranslation } from "react-i18next";
import { messageErreur } from "../../../../api/client";
import { ajusterCredit, lireMagasinsStaff } from "../../../../Modules/Plateforme/api";
import { formaterUsd, microsVersUsd } from "../../../../Modules/Plateforme/formats";
import { boutonPrincipal } from "../commun";

export interface PreremplissageCredit {
  cle: number;
  magasin_id: string;
  montant: number | null;
  motif: string;
}

interface Valeurs {
  magasin_id: string;
  montant: number;
  motif: string;
}

const MONTANT_MAX = 50_000;

export default function OngletCredit({ preremplissage }: { preremplissage: PreremplissageCredit | null }) {
  const { t, i18n } = useTranslation();
  const { message } = AntdApp.useApp();
  const client = useQueryClient();
  const [form] = Form.useForm<Valeurs>();
  const [aConfirmer, setAConfirmer] = useState<Valeurs | null>(null);
  const [soldeApres, setSoldeApres] = useState<string | null>(null);
  const magasins = useQuery({ queryKey: ["plateforme", "magasins"], queryFn: lireMagasinsStaff, staleTime: 300_000 });

  useEffect(() => {
    if (preremplissage) {
      form.setFieldsValue({ magasin_id: preremplissage.magasin_id, montant: preremplissage.montant ?? undefined, motif: preremplissage.motif });
      setSoldeApres(null);
    }
  }, [preremplissage, form]);

  const ajuster = useMutation({
    mutationFn: (v: Valeurs) => ajusterCredit({ magasin_id: v.magasin_id, amount_usd: Math.round(v.montant * 1e6) / 1e6, reason: v.motif.trim() }),
    onSuccess: (resultat) => {
      message.success(t("plateforme.credit.enregistre"));
      setSoldeApres(resultat.balance_micros !== null ? formaterUsd(microsVersUsd(resultat.balance_micros), i18n.language) : null);
      setAConfirmer(null);
      form.resetFields();
      void client.invalidateQueries({ queryKey: ["plateforme", "abonnements"] });
      void client.invalidateQueries({ queryKey: ["plateforme", "audit"] });
    },
    onError: (e) => {
      setAConfirmer(null);
      message.error(messageErreur(e, t("plateforme.credit.echec")));
    },
  });

  const nomMagasin = (id: string) => magasins.data?.find((m) => m.id === id)?.nom || id;

  return (
    <div className="max-w-2xl">
      <p className="mb-4 text-sm text-slate-500">{t("plateforme.credit.aide")}</p>
      {soldeApres && <Alert className="!mb-4" type="success" showIcon closable onClose={() => setSoldeApres(null)} message={t("plateforme.credit.soldeApres", { solde: soldeApres })} />}
      <Form<Valeurs> form={form} layout="vertical" requiredMark={false} onFinish={setAConfirmer}>
        <Form.Item name="magasin_id" label={t("plateforme.credit.magasin")} rules={[{ required: true, message: t("plateforme.valid.requis") }]}>
          <Select showSearch optionFilterProp="label" loading={magasins.isLoading} placeholder={t("plateforme.credit.magasinPlaceholder")} options={(magasins.data ?? []).map((m) => ({ value: m.id, label: m.nom }))} />
        </Form.Item>
        <Form.Item
          name="montant"
          label={t("plateforme.credit.montant")}
          extra={t("plateforme.credit.montantAide")}
          rules={[
            { required: true, message: t("plateforme.valid.requis") },
            {
              validator: (_, v: number | null) => {
                if (v === null || v === undefined) return Promise.resolve();
                if (v === 0) return Promise.reject(new Error(t("plateforme.valid.montantNul")));
                if (Math.abs(v) > MONTANT_MAX) return Promise.reject(new Error(t("plateforme.valid.montantMax", { max: MONTANT_MAX })));
                return Promise.resolve();
              },
            },
          ]}
        >
          <InputNumber step={0.01} precision={2} prefix="$" className="!w-full" inputMode="decimal" />
        </Form.Item>
        <Form.Item
          name="motif"
          label={t("plateforme.credit.motif")}
          rules={[
            { required: true, whitespace: true, message: t("plateforme.valid.requis") },
            { min: 5, message: t("plateforme.valid.motifCourt", { min: 5 }) },
            { max: 500, message: t("plateforme.valid.tropLong", { max: 500 }) },
          ]}
        >
          <Input.TextArea rows={3} showCount maxLength={600} placeholder={t("plateforme.credit.motifPlaceholder")} />
        </Form.Item>
        <Button htmlType="submit" className={`${boutonPrincipal} max-sm:!w-full`}>{t("plateforme.credit.valider")}</Button>
      </Form>

      <Modal
        open={!!aConfirmer}
        centered
        title={t("plateforme.credit.confirmeTitre")}
        okText={t("plateforme.credit.confirmeOk")}
        cancelText={t("plateforme.commun.annuler")}
        okButtonProps={{ loading: ajuster.isPending, danger: (aConfirmer?.montant ?? 0) < 0 }}
        cancelButtonProps={{ disabled: ajuster.isPending }}
        onCancel={() => !ajuster.isPending && setAConfirmer(null)}
        onOk={() => aConfirmer && ajuster.mutate(aConfirmer)}
        maskClosable={false}
      >
        {aConfirmer && (
          <dl className="space-y-3 py-2 text-sm">
            <div><dt className="text-slate-500">{t("plateforme.credit.magasin")}</dt><dd className="font-semibold">{nomMagasin(aConfirmer.magasin_id)}</dd></div>
            <div>
              <dt className="text-slate-500">{aConfirmer.montant < 0 ? t("plateforme.credit.retrait") : t("plateforme.credit.ajout")}</dt>
              <dd className={`text-lg font-bold tabular-nums ${aConfirmer.montant < 0 ? "text-red-700" : "text-emerald-700"}`} dir="ltr">
                {aConfirmer.montant > 0 ? "+" : ""}{formaterUsd(aConfirmer.montant, i18n.language)}
              </dd>
            </div>
            <div><dt className="text-slate-500">{t("plateforme.credit.motif")}</dt><dd className="whitespace-pre-line break-words">{aConfirmer.motif}</dd></div>
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{t("plateforme.credit.confirmeAvertissement")}</p>
          </dl>
        )}
      </Modal>
    </div>
  );
}
