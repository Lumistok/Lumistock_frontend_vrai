// Fenêtre « Compte de cet ordinateur » : changer l'email et le mot de passe du
// compte local sans internet, puis relier l'ordinateur à un compte en ligne.
import { useState } from "react";
import { Button, Form, Input, Modal, message } from "antd";
import { ExternalLink, Link2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import axios from "axios";
import { getUrlServer, versSite } from "../../configServer";
import { demanderDeconnexion } from "../Authentification/ConfirmationDeconnexion";
import { enregistrerTokens } from "../Authentification/services/session";
import { useSynchro } from "./synchro";

const entetes = () => ({
  Authorization: `Bearer ${localStorage.getItem("access_token")}`,
  "Accept-Language": localStorage.getItem("app_language") || "fr",
});

const CompteOrdinateur = () => {
  const { t } = useTranslation();
  const { fenetre, ouvrir } = useSynchro();
  const [envoi, setEnvoi] = useState<"email" | "passe" | null>(null);
  const [passe] = Form.useForm();
  const admin = localStorage.getItem("role") === "admin";

  const echec = (e: unknown) => {
    const d = axios.isAxiosError(e) ? e.response?.data : null;
    message.error(d?.error || d?.message || d?.msg || t("desktop.failed"));
  };

  const changerEmail = async ({ email }: { email: string }) => {
    setEnvoi("email");
    try {
      const { data } = await axios.put(`${getUrlServer()}/local/email`, { email }, { headers: entetes() });
      localStorage.setItem("email", data.email);
      message.success(t("desktop.emailChanged"));
    } catch (e) {
      echec(e);
    } finally {
      setEnvoi(null);
    }
  };

  const changerPasse = async (valeurs: Record<string, string>) => {
    setEnvoi("passe");
    try {
      const { data } = await axios.post(`${getUrlServer()}/auth/change_password`, valeurs, { headers: entetes() });
      enregistrerTokens(data);
      passe.resetFields();
      message.success(t("desktop.passwordChanged"));
    } catch (e) {
      echec(e);
    } finally {
      setEnvoi(null);
    }
  };

  const requis = [{ required: true, message: t("desktop.required") }];
  return (
    <Modal open={fenetre} onCancel={() => ouvrir(false)} footer={null} title={t("desktop.accountTitle")} width={520} destroyOnHidden>
      <section className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className="text-sm text-slate-600">{t("desktop.linkText")}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            type="primary"
            icon={<Link2 size={16} />}
            onClick={() => {
              ouvrir(false);
              demanderDeconnexion("/login");
            }}
          >
            {t("desktop.linkButton")}
          </Button>
          <Button icon={<ExternalLink size={16} />} href={versSite("/register-store")}>
            {t("desktop.createStore")}
          </Button>
        </div>
      </section>

      {admin && (
        <>
          <Form layout="vertical" requiredMark={false} onFinish={changerEmail} initialValues={{ email: localStorage.getItem("email") }} className="!mt-6">
            <Form.Item name="email" label={t("desktop.email")} rules={[...requis, { type: "email", message: t("login.emailInvalid") }]}>
              <Input autoComplete="username" />
            </Form.Item>
            <Button htmlType="submit" loading={envoi === "email"}>{t("desktop.changeEmail")}</Button>
          </Form>

          <Form form={passe} layout="vertical" requiredMark={false} onFinish={changerPasse} className="!mt-6 border-t border-slate-200 !pt-6">
            <Form.Item name="old_password" label={t("desktop.oldPassword")} rules={requis}>
              <Input.Password autoComplete="current-password" />
            </Form.Item>
            <Form.Item name="new_password" label={t("desktop.newPassword")} rules={requis} extra={t("desktop.passwordNote")}>
              <Input.Password autoComplete="new-password" />
            </Form.Item>
            <Form.Item
              name="confirm_password"
              label={t("desktop.confirmPassword")}
              dependencies={["new_password"]}
              rules={[
                ...requis,
                ({ getFieldValue }) => ({
                  validator: (_, v) =>
                    !v || v === getFieldValue("new_password") ? Promise.resolve() : Promise.reject(new Error(t("desktop.passwordMismatch"))),
                }),
              ]}
            >
              <Input.Password autoComplete="new-password" />
            </Form.Item>
            <Button htmlType="submit" loading={envoi === "passe"}>{t("desktop.changePassword")}</Button>
          </Form>
        </>
      )}
    </Modal>
  );
};

export default CompteOrdinateur;
