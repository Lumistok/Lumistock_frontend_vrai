import React, { useState } from 'react';
import { Input, Button, Select, Form, App } from 'antd';
import axios from 'axios';
import { getUrlServer } from '../../../../../configServer';
import { isValidPhoneNumber } from 'react-phone-number-input';
import type { CountryCode } from 'libphonenumber-js';
import TelephoneInternational, { Drapeau, LISTE_PAYS, nomPays, numeroInternational, paysParDefaut } from '../../../livaision/livraisonfinal/TelephoneInternational';


interface InlineSupplierFormProps {
  onCancel: () => void;
  onSuccess: (newSupplierId: string) => void;
  appColor?: string;
  isModalStyle?: boolean;
}

const InlineSupplierForm: React.FC<InlineSupplierFormProps> = ({
  onCancel,
  onSuccess,
  appColor = "#3b1558",
  isModalStyle = false
}) => {
  const [form] = Form.useForm();
  const { message: msg } = App.useApp();
  const [loading, setLoading] = useState(false);
  const [tel, setTel] = useState<{ pays: CountryCode; chiffres: string }>(() => ({ pays: paysParDefaut(), chiffres: '' }));

  const handleFinish = async (values: any) => {
    // Validation du numéro de téléphone s'il est fourni
    if (values.telephone && !isValidPhoneNumber(values.telephone)) {
      msg.error("Le numéro de téléphone est invalide pour ce pays.");
      return;
    }

    setLoading(true);
    try {
      const token = localStorage.getItem("access_token");
      const res = await axios.post(
        `${getUrlServer()}/fournisseurs`,
        {
          nom: values.nom,
          pays: values.pays,
          ville: values.ville,
          telephone: values.telephone,
          email: values.email
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      
      const newId = res.data._id || res.data.id || res.data.fournisseur_id;
      msg.success("Fournisseur créé avec succès");
      form.resetFields();
      setTel({ pays: paysParDefaut(), chiffres: '' });
      onSuccess(newId);
    } catch (err: any) {
      msg.error(err.response?.data?.error || err.response?.data?.message || "Erreur lors de la création du fournisseur");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={isModalStyle ? "@container" : `@container p-4 mb-4 rounded-xl border border-purple-100 animate-in fade-in zoom-in-95 duration-200`}
      style={isModalStyle ? {} : { backgroundColor: `${appColor}08` }}
    >
      {!isModalStyle && (
        <p className="text-sm font-bold mb-3" style={{ color: appColor }}>
          Nouveau fournisseur
        </p>
      )}
      
      <Form
        form={form}
        layout="vertical"
        onFinish={handleFinish}
        requiredMark={false}
        initialValues={{ pays: nomPays(paysParDefaut()) }}
        component={false}
      >
        {/* Deux colonnes selon la largeur de la carte, pas de l'écran : elle s'ouvre souvent
            dans une demi-colonne, où le téléphone débordait. */}
        <div className="grid grid-cols-1 @min-[560px]:grid-cols-2 gap-x-4 gap-y-0">
          <Form.Item
            name="nom"
            label={<span className="font-semibold text-gray-700 text-xs">Nom du fournisseur <span className="text-red-500">*</span></span>}
            rules={[{ required: true, message: 'Requis' }]}
            className="!mb-3"
          >
            <Input placeholder="Nom de l'entreprise" size="middle" />
          </Form.Item>

          <Form.Item
            name="pays"
            label={<span className="font-semibold text-gray-700 text-xs">Pays <span className="text-red-500">*</span></span>}
            rules={[{ required: true, message: 'Requis' }]}
            className="!mb-3"
          >
            <Select
              showSearch
              placeholder="Sélectionner un pays"
              size="middle"
              options={LISTE_PAYS.map((p) => ({
                value: p.nom,
                label: (
                  <span className="flex min-w-0 items-center gap-2">
                    <Drapeau code={p.code} /> <span className="truncate">{p.nom}</span>
                  </span>
                ),
                code: p.code,
                recherche: `${p.nom} ${p.code}`.toLowerCase(),
              }))}
              filterOption={(saisie, option) => !!option?.recherche.includes(saisie.toLowerCase())}
              // Numéro encore vide : il suit le pays du fournisseur.
              onChange={(_: string, option) => {
                const code = (option as { code?: CountryCode } | undefined)?.code;
                if (code && !tel.chiffres) setTel({ pays: code, chiffres: '' });
              }}
            />
          </Form.Item>

          <Form.Item
            name="ville"
            label={<span className="font-semibold text-gray-700 text-xs">Ville <span className="text-gray-400 font-normal">(optionnel)</span></span>}
            className="!mb-3"
          >
            <Input placeholder="Ville du siège" size="middle" />
          </Form.Item>

          {/* Numéro international (+237…) tenu par TelephoneInternational. */}
          <Form.Item name="telephone" hidden><Input /></Form.Item>
          <Form.Item
            label={<span className="font-semibold text-gray-700 text-xs">Téléphone <span className="text-gray-400 font-normal">(optionnel)</span></span>}
            className="!mb-3"
          >
            <TelephoneInternational
              pays={tel.pays}
              chiffres={tel.chiffres}
              onChange={(pays, chiffres) => {
                setTel({ pays, chiffres });
                form.setFieldsValue({ telephone: chiffres ? numeroInternational(pays, chiffres) : undefined });
              }}
            />
          </Form.Item>

          <Form.Item
            name="email"
            label={<span className="font-semibold text-gray-700 text-xs">Adresse Email <span className="text-gray-400 font-normal">(optionnel)</span></span>}
            rules={[
              { type: 'email', message: 'Email invalide' }
            ]}
            className="!mb-3 @min-[560px]:col-span-2"
          >
            <Input placeholder="contact@entreprise.com" size="middle" />
          </Form.Item>
        </div>

        <div className="flex flex-wrap justify-end gap-2 mt-2">
          <Button
            size="middle"
            className="!bg-gray-200 !text-gray-600 !border-none font-semibold hover:!bg-gray-300"
            onClick={(e) => { e.preventDefault(); onCancel(); }}
          >
            Annuler
          </Button>
          <Button
            size="middle"
            type="primary"
            loading={loading}
            style={{ backgroundColor: appColor }}
            className="font-semibold"
            onClick={(e) => {
              e.preventDefault();
              form.submit();
            }}
          >
            Ajouter
          </Button>
        </div>
      </Form>
    </div>
  );
};

export default InlineSupplierForm;
