import React, { useState } from 'react';
import BoutonsReleveDettes from "../../Client/BoutonsReleveDettes";
import { Table, Tag, Button, Drawer, Divider, InputNumber, Form, Select, Spin, App } from "antd";
import { EyeOutlined, WalletOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { getUrlServer } from '../../../configServer';
import type { ColumnsType } from 'antd/es/table';
import logo1 from '@/assets/no_data.png';
import { symboleDevise } from "../../../devise";
import { MODES_REGLEMENT } from "../../../services/ventes";
import AvatarWithPopover from "../../super-admin/users.tsx/components/AvatarWithPopover";
import { NumeroAvecDrapeau } from "../livaision/livraisonfinal/TelephoneInternational";


interface ClientDebt {
  client_id: string;
  nom: string;
  telephone: string;
  email?: string;
  ville: string;
  quartier: string;
  nombre_livraisons: number;
  montant_total: number;
  montant_paye: number;
  dette: number;
  livreur_id: string;
  livreur_nom: string;
  livreur_prenom: string;
}

interface DebtHistory {
  livraison_id: string;
  date_livraison: string;
  produits: {
    produit_id: string;
    quantite: number;
    prix: number;
    nom: string;
  }[];
  methode_paiement: string;
  montant_produits: number;
  dette_ancienne_incluse: number;
  montant_total: number;
  montant_paye: number;
  relicat_dette: number;
}

interface DebtDetails {
  client_id: string;
  client_nom: string;
  total_dette: number;
  historique: DebtHistory[];
}

interface DebtTableProps {
  data: ClientDebt[];
  refreshData?: () => void;
}

const DebtTable: React.FC<DebtTableProps> = ({ data, refreshData }) => {
  const [isModalVisible, setIsModalVisible] = useState(false);
  const { t } = useTranslation();
  // Messages via le contexte <App> (les fonctions statiques d'antd ne s'affichent pas sous React 19).
  const { message } = App.useApp();
  const [debtDetails, setDebtDetails] = useState<DebtDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [partialPayments, setPartialPayments] = useState<Record<string, number>>({});
  // Moyen par lequel l'argent est reçu, par vente (espèces par défaut).
  const [methodes, setMethodes] = useState<Record<string, string>>({});

  const fetchDebtDetails = async (client_id: string) => {
    setLoadingDetails(true);
    setIsModalVisible(true);
    try {
      const token = localStorage.getItem('access_token');
      const response = await axios.get(`${getUrlServer()}/clients/${client_id}/debt/details`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setDebtDetails(response.data);
    } catch (error) {
      console.error(error);
      message.error(t('admin.customers.debt.messages.errorDebtDetails'));
      setIsModalVisible(false);
    } finally {
      setLoadingDetails(false);
    }
  };

  const handlePartialPayment = async (livraison_id: string) => {
    const montant = partialPayments[livraison_id];
    if (!montant || montant <= 0) {
      message.warning(t('admin.customers.debt.messages.validAmountWarning'));
      return;
    }
    try {
      const token = localStorage.getItem('access_token');
      await axios.post(`${getUrlServer()}/livraisons/ajouter-paiement/${livraison_id}`,
        { montant, methode: methodes[livraison_id] || 'cash' },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      message.success(t('admin.customers.debt.messages.paymentSuccess'));
      if (debtDetails) {
        fetchDebtDetails(debtDetails.client_id);
      }
      if (refreshData) refreshData();
    } catch (error) {
      console.error(error);
      message.error(t('admin.customers.debt.messages.paymentError'));
    }
  };

  const getDebtColor = (dette: number) => {
    if (dette > 50000) return { bg: '#fef2f2', text: '#b91c1c', border: '#fecaca' }; // red
    if (dette > 20000) return { bg: '#fffbeb', text: '#b45309', border: '#fde68a' }; // yellow
    return { bg: '#f0fdf4', text: '#15803d', border: '#bbf7d0' }; // green
  };

  const columns: ColumnsType<ClientDebt> = [
    {
      title: t('admin.customers.debt.table.columns.client'),
      key: 'client',
      fixed: 'left',
      render: (_, record) => (
        // Même avatar à initiales que les autres onglets de la page Clients.
        <div className="flex items-center gap-3">
          <AvatarWithPopover name={record.nom} email={record.email} size={36} />
          <span className="text-sm font-semibold text-slate-800">{record.nom}</span>
        </div>
      ),
    },
    {
      title: t('admin.customers.debt.table.columns.phone'),
      dataIndex: 'telephone',
      key: 'telephone',
      render: (telephone: string) => <NumeroAvecDrapeau numero={telephone} className="text-sm" />,
    },
    {
      title: t('admin.customers.debt.table.columns.location'),
      key: 'location',
      render: (_, record) => (
        <div>
          <div className="text-sm font-medium">{record.quartier}</div>
          <div className="text-xs text-gray-400">{record.ville}</div>
        </div>
      ),
    },
    {
      title: t('admin.customers.debt.table.columns.deliveryPerson'),
      key: 'livreur',
      render: (_, record) => (
        <span className="text-sm text-gray-600">
          {record.livreur_nom} {record.livreur_prenom}
        </span>
      ),
    },
    {
      title: t('admin.customers.debt.table.columns.nbDeliveries'),
      dataIndex: 'nombre_livraisons',
      key: 'nombre_livraisons',
      align: 'center',
      render: (val) => (
        <Tag color="blue" className="rounded-full">
          {val}
        </Tag>
      ),
    },
    {
      title: t('admin.customers.debt.table.columns.totalAmount'),
      dataIndex: 'montant_total',
      key: 'montant_total',
      align: 'right',
      render: (val) => (
        <span className="font-semibold text-sm">
          {val.toLocaleString()} {symboleDevise()}
        </span>
      ),
    },
    {
      title: t('admin.customers.debt.table.columns.paidAmount'),
      dataIndex: 'montant_paye',
      key: 'montant_paye',
      align: 'right',
      render: (val) => (
        <span className="text-sm text-green-600 font-medium">
          {val.toLocaleString()} {symboleDevise()}
        </span>
      ),
    },
    {
      title: t('admin.customers.debt.table.columns.debt'),
      dataIndex: 'dette',
      key: 'dette',
      align: 'right',
      fixed: 'right',
      render: (val) => {
        const colors = getDebtColor(val);
        return (
          <span
            style={{
              backgroundColor: colors.bg,
              color: colors.text,
              borderColor: colors.border,
              borderWidth: '1px',
              borderStyle: 'solid'
            }}
            className="px-2 py-1 rounded-md text-xs font-semibold whitespace-nowrap"
          >
            {val.toLocaleString()} {symboleDevise()}
          </span>
        );
      },
    },
    {
      title: t('admin.customers.debt.table.columns.action'),
      key: 'action',
      fixed: 'right',
      align: 'center',
      render: (_, record) => (
        <Button
          type="primary"
          icon={<EyeOutlined />}
          size="small"
          onClick={() => fetchDebtDetails(record.client_id)}
          className="bg-[#3b0764] hover:bg-[#581c87]"
        >{t('admin.customers.debt.table.columns.details')}</Button>
      ),
    }
  ];

  return (

    <div className="w-full h-full overflow-hidden border border-gray-100 rounded-[10px] flex flex-col bg-white">
      <Table
        columns={columns}
        dataSource={data}
        rowKey="client_id"
        pagination={false}
        scroll={{ x: 'max-content' }}
        className="custom-antd-table"
        size="small"
      />


      <Drawer
        title={`${t('admin.customers.debt.modal.title')} ${debtDetails?.client_nom || ''}`}
        placement="right"
        open={isModalVisible}
        onClose={() => {
          setIsModalVisible(false);
          setDebtDetails(null);
          setPartialPayments({});
          setMethodes({});
        }}
        width={700}
      >
        {loadingDetails ? (
          <div className="flex justify-center p-8">
            <Spin />
          </div>
        ) : debtDetails?.historique && debtDetails.historique.length > 0 ? (
          <div className="flex flex-col gap-6 max-h-[100%] overflow-y-auto pr-2 pb-4">
            {/* Dettes cumulées sur plusieurs ventes : total calculé, puis relevé à imprimer. */}
            {(() => {
              const h = debtDetails.historique;
              const somme = (f: (l: DebtHistory) => number) => h.reduce((t, l) => t + (Number(f(l)) || 0), 0);
              const plusAncienne = h.reduce((min, l) => (l.date_livraison && l.date_livraison < min ? l.date_livraison : min), h[0]?.date_livraison || "");
              return (
                <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4">
                  <p className="text-sm font-bold text-orange-900">
                    {h.length} vente{h.length > 1 ? "s" : ""} non soldée{h.length > 1 ? "s" : ""}
                    {plusAncienne && <span className="font-normal text-orange-800"> · la plus ancienne le {new Date(plusAncienne).toLocaleDateString("fr-FR")}</span>}
                  </p>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white p-2"><p className="text-[11px] text-slate-500">Montant des ventes</p><p className="font-bold text-slate-900">{somme((l) => l.montant_total).toLocaleString("fr-FR")} {symboleDevise()}</p></div>
                    <div className="rounded-xl bg-white p-2"><p className="text-[11px] text-slate-500">Déjà payé</p><p className="font-bold text-emerald-700">{somme((l) => l.montant_paye).toLocaleString("fr-FR")} {symboleDevise()}</p></div>
                    <div className="rounded-xl bg-white p-2"><p className="text-[11px] text-slate-500">Total dû</p><p className="font-extrabold text-orange-700">{(Number(debtDetails.total_dette) || somme((l) => l.relicat_dette)).toLocaleString("fr-FR")} {symboleDevise()}</p></div>
                  </div>
                  {(Number(debtDetails.total_dette) || 0) > somme((l) => l.relicat_dette) + 0.5 && (
                    <p className="mt-2 text-xs text-orange-800">
                      dont {(Number(debtDetails.total_dette) - somme((l) => l.relicat_dette)).toLocaleString("fr-FR")} {symboleDevise()} de dette d'avant Lumistok
                    </p>
                  )}
                </div>
              );
            })()}
            <BoutonsReleveDettes clientId={debtDetails.client_id} nom={debtDetails.client_nom} />
            {debtDetails.historique.map((liv) => (
              <div key={liv.livraison_id} className="border border-gray-200 rounded-lg p-4 bg-gray-50 shadow-sm">
                <div className="flex justify-between items-center mb-2">
                  <span className="font-semibold text-gray-700 text-sm">{t('admin.customers.debt.modal.date')} {new Date(liv.date_livraison).toLocaleString('fr-FR')}</span>
                  <Tag color="orange" className="font-bold border-orange-200 text-orange-700 m-0">
                    {t('admin.customers.debt.modal.remainder')} {liv.relicat_dette.toLocaleString()} {symboleDevise()}
                  </Tag>
                </div>

                <div className="font-mono text-sm bg-white p-3 rounded border border-gray-200 shadow-inner">
                  <div className="flex justify-between">
                    <span>{t('admin.customers.debt.modal.productsDelivered')}</span>
                    <span>{liv.montant_produits.toLocaleString()} {symboleDevise()}</span>
                  </div>
                  {liv.dette_ancienne_incluse > 0 && (
                    <div className="flex justify-between text-red-500">
                      <span>+ {t('admin.customers.debt.modal.oldDebtIncluded')}</span>
                      <span>{liv.dette_ancienne_incluse.toLocaleString()} {symboleDevise()}</span>
                    </div>
                  )}
                  <Divider className="my-2" style={{ borderBlockStartColor: '#d1d5db' }} />
                  <div className="flex justify-between font-bold">
                    <span>{t('admin.customers.debt.modal.totalDue')}</span>
                    <span>{liv.montant_total.toLocaleString()} {symboleDevise()}</span>
                  </div>
                  <div className="flex justify-between text-green-600">
                    <span>{t('admin.customers.debt.modal.paid')}</span>
                    <span>{liv.montant_paye.toLocaleString()} {symboleDevise()}</span>
                  </div>
                  <div className="flex justify-between text-orange-600 font-bold mt-1">
                    <span>{t('admin.customers.debt.modal.remainingToPay')}</span>
                    <span>{liv.relicat_dette.toLocaleString()} {symboleDevise()}</span>
                  </div>
                </div>

                {/* Historique des produits de la livraison */}
                <div className="mt-3 text-sm">
                  <h4 className="font-semibold text-gray-700 mb-2 border-b border-gray-200 pb-1">{t('admin.customers.debt.modal.productDetails')}</h4>
                  <ul className="space-y-2">
                    {liv.produits && liv.produits.length > 0 ? (
                      liv.produits.map((prod, index) => (
                        <li key={index} className="flex justify-between items-center bg-white p-2 border border-gray-100 rounded shadow-sm">
                          <div className="flex flex-col">
                            <span className="font-medium text-[#3b0764]">{prod.nom}</span>
                            <span className="text-xs text-gray-500">{t('admin.customers.debt.modal.qty')} {prod.quantite}</span>
                          </div>
                          <span className="font-medium text-gray-700">{(prod.prix).toLocaleString()} {symboleDevise()}</span>
                        </li>
                      ))
                    ) : (
                      <img src={logo1} alt="No Data" className="h-32 w-32 object-contain" />
                    )}
                  </ul>
                </div>

                <div className="mt-4">
                  <Form
                    layout="inline"
                    onFinish={() => handlePartialPayment(liv.livraison_id)}
                    className="flex flex-col sm:flex-row gap-2"
                  >
                    <Form.Item
                      name={`payment_${liv.livraison_id}`}
                      rules={[
                        { required: true, message: t('admin.customers.debt.messages.fieldRequired') },
                        {
                          type: 'number',
                          min: 1,
                          max: liv.relicat_dette,
                          message: t('admin.customers.debt.messages.amountMustBeLessOrEqual', { amount: liv.relicat_dette })
                        }
                      ]}
                      className="m-0 flex-grow"
                      style={{ flex: 1 }}
                    >
                      <InputNumber
                        style={{ width: '100%' }}
                        placeholder={t('admin.customers.debt.modal.amountToPay')}
                        value={partialPayments[liv.livraison_id]}
                        onChange={(val) => setPartialPayments({ ...partialPayments, [liv.livraison_id]: val as number })}
                      />
                    </Form.Item>

                    <Form.Item className="m-0">
                      <Select
                        aria-label="Argent reçu par"
                        style={{ width: 150 }}
                        value={methodes[liv.livraison_id] || 'cash'}
                        onChange={(val) => setMethodes({ ...methodes, [liv.livraison_id]: val })}
                        options={MODES_REGLEMENT.map(({ value }) => ({ value, label: t(`admin.deliveries.payment.methods.${value}`) }))}
                      />
                    </Form.Item>

                    <Form.Item className="m-0">
                      <Button
                        type="primary"
                        htmlType="submit"
                        className="w-full sm:w-auto bg-[#3b0764] hover:bg-[#581c87]"
                        icon={<WalletOutlined />}
                      >{t('admin.customers.debt.modal.payButton')}</Button>
                    </Form.Item>
                  </Form>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <img src={logo1} alt="No Data" className="h-32 w-32 object-contain" />
        )}
      </Drawer>
    </div>
  );
};

export default DebtTable;
