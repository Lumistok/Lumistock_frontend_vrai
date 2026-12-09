// Facturation > Paramètres de facturation : profil utilisé sur les factures et
// renouvellement automatique.
import React, { useEffect, useState } from "react";
import { App, Button, Form, Input } from "antd";
import { Settings2 } from "lucide-react";
import type { ProfilFacturation } from "./api";
import { useEnregistrerProfil, useProfilFacturation, useVueAbonnement } from "./hooks";
import { messageApi } from "./erreurs";
import { InterrupteurRenouvellement } from "./InterrupteurRenouvellement";
import { useBt } from "./useBt";
import { Cadre, ChargementPage, ErreurChargement, PageFacturation } from "./ui";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ParametresFacturation: React.FC = () => {
  const bt = useBt();
  const { message } = App.useApp();
  const [form] = Form.useForm<ProfilFacturation>();
  const profil = useProfilFacturation();
  const vue = useVueAbonnement();
  const enregistrer = useEnregistrerProfil();
  const [modifie, setModifie] = useState(false);

  useEffect(() => {
    if (profil.data) form.setFieldsValue(profil.data);
  }, [profil.data, form]);

  const requis = (cle: string) => ({ required: true, whitespace: true, message: bt(cle) });

  const envoyer = async (valeurs: ProfilFacturation) => {
    const propre: ProfilFacturation = {
      legal_name: valeurs.legal_name.trim(),
      address: valeurs.address.trim(),
      city: valeurs.city.trim(),
      country: valeurs.country.trim(),
      tax_id: (valeurs.tax_id ?? "").trim(),
      billing_email: valeurs.billing_email.trim(),
    };
    try {
      await enregistrer.mutateAsync(propre);
      setModifie(false);
      message.success(bt("billing.profile.saved"));
    } catch (e) {
      message.error(messageApi(bt, e));
    }
  };

  return (
    <PageFacturation
      icone={<Settings2 size={22} />}
      titre={bt("billing.profile.page_title")}
      description={bt("billing.profile.page_desc")}
    >
      <Cadre titre={bt("billing.profile.title")}>
        {profil.isLoading ? (
          <ChargementPage />
        ) : profil.isError ? (
          <ErreurChargement message={messageApi(bt, profil.error)} onRetry={() => profil.refetch()} />
        ) : (
          <Form<ProfilFacturation> form={form} layout="vertical" onFinish={envoyer} onValuesChange={() => setModifie(true)} requiredMark="optional" scrollToFirstError>
            <p className="m-0 mb-4 text-sm text-slate-600">{bt("billing.profile.help")}</p>
            <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2">
              <Form.Item name="legal_name" label={bt("billing.profile.legal_name")} rules={[requis("billing.profile.err_legal_name")]} className="md:col-span-2">
                <Input maxLength={160} autoComplete="organization" />
              </Form.Item>
              <Form.Item name="address" label={bt("billing.profile.address")} rules={[requis("billing.profile.err_address")]} className="md:col-span-2">
                <Input maxLength={240} autoComplete="street-address" />
              </Form.Item>
              <Form.Item name="city" label={bt("billing.profile.city")} rules={[requis("billing.profile.err_city")]}>
                <Input maxLength={100} autoComplete="address-level2" />
              </Form.Item>
              <Form.Item name="country" label={bt("billing.profile.country")} rules={[requis("billing.profile.err_country")]}>
                <Input maxLength={100} autoComplete="country-name" />
              </Form.Item>
              <Form.Item name="tax_id" label={bt("billing.profile.tax_id")} rules={[{ max: 60, message: bt("billing.profile.err_too_long") }]}>
                <Input maxLength={60} />
              </Form.Item>
              <Form.Item
                name="billing_email"
                label={bt("billing.profile.billing_email")}
                rules={[requis("billing.profile.err_email_required"), { pattern: EMAIL, message: bt("billing.profile.err_email") }]}
              >
                <Input type="email" inputMode="email" maxLength={160} autoComplete="email" />
              </Form.Item>
            </div>
            <Button type="primary" htmlType="submit" size="large" loading={enregistrer.isPending} disabled={!modifie} className="w-full sm:w-auto">
              {bt("billing.profile.save")}
            </Button>
          </Form>
        )}
      </Cadre>

      <Cadre titre={bt("billing.autorenew.title")}>
        {vue.isLoading ? (
          <ChargementPage />
        ) : vue.isError || !vue.data ? (
          <ErreurChargement message={messageApi(bt, vue.error)} onRetry={() => vue.refetch()} />
        ) : (
          <div className="flex flex-col gap-3">
            <InterrupteurRenouvellement abonnement={vue.data.subscription} />
            <p className="m-0 text-xs text-slate-500">{bt("billing.autorenew.explain")}</p>
          </div>
        )}
      </Cadre>
    </PageFacturation>
  );
};

export default ParametresFacturation;
