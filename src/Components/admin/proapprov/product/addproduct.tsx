import React, { useState, useEffect } from "react";
import { useScanCodeBarre } from "../../../../Modules/CodeBarre/LecteurCodeBarre";
import {
  ConfigProvider,
  Form,
  Input,
  InputNumber,
  Select,
  Button,
  Card,
  Space,
  Typography,
  Divider,
  App,
  Upload,
  Spin,
  Tooltip,
  DatePicker,
  Switch,
} from "antd";
import SaisieNumeros from "../../../../Modules/NumerosSerie/SaisieNumeros";
import { useSuiviSerieActif } from "../../../../Modules/NumerosSerie/api";
import { useTranslation } from "react-i18next";
import {
  PlusOutlined,
  DeleteOutlined,
  ShoppingOutlined,
  ArrowLeftOutlined,
  CloudUploadOutlined,
  CheckCircleFilled,
  InfoCircleOutlined,
  BarcodeOutlined,
} from "@ant-design/icons";
import { Link, useNavigate } from "react-router-dom";
import { getUrlServer } from "../../../../../configServer";
import axios from "axios";
import PageTitle from "../../../PageTitle";
import InlineSupplierForm from "./parts/InlineSupplierForm";
import ConditionnementsEditor, { type ConditionnementSaisi } from "../../Produits/ConditionnementsEditor";

const { Title, Text, Paragraph } = Typography;
const { Option } = Select;
const { TextArea } = Input;

const APP_COLOR = "#3b1558";

interface Category {
  _id: string;
  nom: string;
}

type Conditionnement = ConditionnementSaisi;

interface ApiImage {
  _id: string;
  filename: string;
  nom: string;
  description: string;
  categorie: string;
  tags: string[];
}

interface Fournisseur {
  _id: string;
  nom: string;
  ville: string;
}

interface Unite {
  _id: string;
  unite: string;
}

const AddProduct: React.FC = () => {
  const { t } = useTranslation();
  const { message: msg } = App.useApp();
  const [form] = Form.useForm();
  // Numéros de série : seulement si l'option est activée dans les paramètres.
  const optionSerie = useSuiviSerieActif();
  const suiviSerie = Form.useWatch("suivi_serie", form);
  const prixSaisi = Form.useWatch("price", form);
  const coutSaisi = Form.useWatch("purchasePrice", form);
  const uniteSaisie = Form.useWatch("unit", form);
  const numerosSaisis = Form.useWatch("numeros_serie", form) as string[] | undefined;
  // Article suivi : la quantité initiale = le nombre de numéros saisis.
  useEffect(() => {
    if (suiviSerie) form.setFieldValue("quantity", (numerosSaisis || []).length);
  }, [suiviSerie, numerosSaisis, form]);
  const navigate = useNavigate();

  // States
  const [categories, setCategories] = useState<Category[]>([]);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [unites, setUnites] = useState<Unite[]>([]);
  const [availableImages, setAvailableImages] = useState<ApiImage[]>([]);
  const [barcodeMode, setBarcodeMode] = useState(false);
  const [codeScanne, setCodeScanne] = useState(false);

  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  const [conditionnements, setConditionnements] = useState<Conditionnement[]>([]);

  // Loading states
  const [loading, setLoading] = useState(false);
  const [entityLoading, setEntityLoading] = useState(false);
  const [imagesLoading, setImagesLoading] = useState(true);
  const [isDownloadingImage, setIsDownloadingImage] = useState(false);

  // Inline forms visibility & data
  const [showCategoryInline, setShowCategoryInline] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");

  const [showFournisseurInline, setShowFournisseurInline] = useState(false);

  const [showUnitInline, setShowUnitInline] = useState(false);
  const [newUnitName, setNewUnitName] = useState("");


  useEffect(() => {
    fetchCategories();
    fetchAvailableImages();
    fetchFournisseurs();
    fetchUnites();
    fetchUserInfo();
  }, []);

  const fetchUserInfo = async () => {
    try {
      const token = localStorage.getItem("access_token");
      const response = await axios.get(`${getUrlServer()}/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setBarcodeMode(response.data.barcode_mode || false);
    } catch (err) {
      console.error("Erreur info utilisateur:", err);
    }
  };

  const fetchCategories = async () => {
    try {
      const token = localStorage.getItem("access_token");
      const response = await axios.get(`${getUrlServer()}/categorie/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setCategories(response.data);
      return response.data;
    } catch (err) {
      console.error("Erreur catégories:", err);
      return [];
    }
  };

  const fetchFournisseurs = async () => {
    try {
      const token = localStorage.getItem("access_token");
      const response = await axios.get(`${getUrlServer()}/fournisseurs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setFournisseurs(response.data);
      return response.data;
    } catch (err) {
      console.error("Erreur fournisseurs:", err);
      return [];
    }
  };

  const fetchUnites = async () => {
    try {
      const token = localStorage.getItem("access_token");
      const response = await axios.get(`${getUrlServer()}/unites/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setUnites(response.data);
      return response.data;
    } catch (err) {
      console.error("Erreur unités:", err);
      return [];
    }
  };

  const fetchAvailableImages = async () => {
    setImagesLoading(true);
    try {
      const token = localStorage.getItem("access_token");
      const response = await axios.get(
        `${getUrlServer()}/produits/suggestions`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setAvailableImages(response.data.images || []);
    } catch (err) {
      console.error("Erreur images:", err);
    } finally {
      setImagesLoading(false);
    }
  };

  const downloadImageAsFile = async (imageUrl: string, imageName: string): Promise<File> => {
    const response = await fetch(imageUrl);
    const blob = await response.blob();
    const extension = imageUrl.split(".").pop()?.split("?")[0] || "jpg";
    const fileName = `${imageName.replace(/[^a-zA-Z0-9]/g, "_")}.${extension}`;
    return new File([blob], fileName, { type: blob.type });
  };

  const handleSelectSuggestedImage = async (image: ApiImage) => {
    setIsDownloadingImage(true);
    try {
      const file = await downloadImageAsFile(image.filename, image.nom);
      setSelectedImageFile(file);
      setSelectedImageUrl(URL.createObjectURL(file));
      msg.info(`${t("admin.products.image.suggestions")} : ${image.nom}`);
    } catch (_error) {
      msg.error("Impossible de charger l'image suggérée");
    } finally {
      setIsDownloadingImage(false);
    }
  };

  const handleCustomUpload = (file: any) => {
    setSelectedImageFile(file);
    setSelectedImageUrl(URL.createObjectURL(file));
    return false;
  };

  const handleCreateCategory = async () => {
    if (!newCategoryName.trim()) return;
    setEntityLoading(true);
    try {
      const token = localStorage.getItem("access_token");
      const response = await axios.post(
        `${getUrlServer()}/categorie/create`,
        { nom: newCategoryName },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const freshData = await fetchCategories();
      let newId = null;
      if (Array.isArray(response.data)) {
        const found = response.data.find((item: any) => item.nom?.trim() === newCategoryName.trim());
        newId = found?._id || found?.id;
      } else if (response.data?._id || response.data?.id) {
        newId = response.data._id || response.data.id;
      }
      if (!newId && Array.isArray(freshData)) {
        const found = freshData.find((item: any) => item.nom?.trim() === newCategoryName.trim());
        newId = found?._id || found?.id;
      }
      if (newId) {
        form.setFieldsValue({ category: newId });
        msg.success(t("admin.products.categories.new"));
      }
      setShowCategoryInline(false);
      setNewCategoryName("");
    } catch (err: any) {
      msg.error(err.response?.data?.message || err.response?.data?.error || "Action échouée");
    } finally {
      setEntityLoading(false);
    }
  };


  const handleCreateUnite = async () => {
    if (!newUnitName.trim()) return;
    setEntityLoading(true);
    try {
      const token = localStorage.getItem("access_token");
      const response = await axios.post(`${getUrlServer()}/unites/`, { unite: newUnitName }, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const freshData = await fetchUnites();
      let newId = null;
      if (Array.isArray(response.data)) {
        const found = response.data.find((item: any) => item.unite?.trim() === newUnitName.trim());
        newId = found?._id || found?.id || newUnitName;
      } else if (response.data?._id || response.data?.id) {
        newId = response.data._id || response.data.id || response.data.unite;
      }
      if (!newId && Array.isArray(freshData)) {
        const found = freshData.find((item: any) => item.unite?.trim() === newUnitName.trim());
        newId = found?._id || found?.id || newUnitName;
      }
      form.setFieldsValue({ unit: newUnitName });
      msg.success(t("admin.dashboard.success"));
      setShowUnitInline(false);
      setNewUnitName("");
    } catch (err: any) {
      msg.error(err.response?.data?.message || err.response?.data?.error || "Action échouée");
    } finally {
      setEntityLoading(false);
    }
  };


  // Un scan fait n'importe où sur la page remplit le champ code-barre, et l'affiche si l'option
  // « Lecteur de code-barre » est désactivée (sinon le code finissait dans le nom de l'article).
  useScanCodeBarre((scan) => {
    setCodeScanne(true);
    form.setFieldsValue({ code_barre: scan.code });
    msg.success(`Code-barre lu : ${scan.code}`);
  });

  const handleGenerateBarcode = async () => {
    try {
      const token = localStorage.getItem("access_token");
      const response = await axios.get(
        `${getUrlServer()}/produits/generate-barcode`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      form.setFieldsValue({ code_barre: response.data.code_barre });
      msg.success(t("admin.dashboard.success"));
    } catch {
      msg.error(t("admin.dashboard.error"));
    }
  };

  const onFinish = async (values: any) => {
    setLoading(true);
    try {
      const token = localStorage.getItem("access_token");
      const formData = new FormData();
      formData.append("nom", values.productName);
      formData.append("description", values.description || "");
      formData.append("prix", String(values.price));
      // Coût d'achat obligatoire (0 accepté) : premier lot de la valorisation.
      formData.append("prix_achat", String(values.purchasePrice ?? 0));
      formData.append("quantite", String(values.quantity ?? 0));
      // Catégorie et fournisseur : envoyés seulement s'ils sont choisis
      // (sinon le texte « undefined » partait au serveur).
      if (values.category) formData.append("categorie_id", values.category);
      if (values.fournisseur) formData.append("fournisseur_id", values.fournisseur);
      formData.append("unite", values.unit);
      
      if (values.date_peremption) {
        formData.append("date_peremption", values.date_peremption.format("YYYY-MM-DD"));
      }
      if (values.seuil_alerte) {
        formData.append("seuil_alerte", values.seuil_alerte.toString());
      }
      if (values.reference_fournisseur) {
        formData.append("reference_fournisseur", values.reference_fournisseur);
      }

      if (selectedImageFile) {
        formData.append("image", selectedImageFile);
      }
      if (values.code_barre) {
        formData.append("code_barre", values.code_barre);
      }
      if (conditionnements.length > 0 && !values.suivi_serie) {
        formData.append("conditionnements", JSON.stringify(conditionnements));
      }
      if (values.suivi_serie) {
        formData.append("suivi_serie", "true");
        formData.append("numeros_serie", JSON.stringify(values.numeros_serie || []));
      }

      await axios.post(`${getUrlServer()}/produits`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "multipart/form-data",
        },
      });

      msg.success("Article créé avec succès.");
      navigate("/admin/dashboard/produits_approvisionnements");
    } catch (err: any) {
      const d = err.response?.data;
      // Erreurs de validation : chaque champ fautif est aussi signalé dans le formulaire.
      if (d?.errors && typeof d.errors === "object") {
        const champs: Record<string, string> = {
          nom: "productName", prix: "price", prix_achat: "purchasePrice", quantite: "quantity",
          categorie_id: "category", fournisseur_id: "fournisseur", unite: "unit", code_barre: "code_barre",
          date_peremption: "date_peremption", seuil_alerte: "seuil_alerte", reference_fournisseur: "reference_fournisseur",
        };
        form.setFields(
          Object.entries(d.errors)
            .filter(([cle]) => champs[cle])
            .map(([cle]) => ({ name: champs[cle], errors: ["Champ obligatoire ou valeur invalide."] })),
        );
      }
      msg.error(
        d?.message ||
        d?.error ||
        "Une erreur est survenue lors de la création de l'article."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <ConfigProvider theme={{ token: { colorPrimary: APP_COLOR, borderRadius: 8 } }}>
      <>
        <PageTitle>Nouvel Article</PageTitle>

      <div className="p-4 sm:p-6 bg-white min-h-screen">
        <div className="w-full">
          <div className="mb-6 flex items-center gap-2 text-sm font-medium animate-in fade-in slide-in-from-top-2 duration-300">
            <Link
              to="/admin/dashboard/produits_approvisionnements"
              className="transition-all duration-200 flex items-center gap-2 px-3 py-1.5 rounded-lg shadow-sm !text-white hover:!text-white hover:opacity-90"
              style={{ backgroundColor: APP_COLOR }}
            >
              <ArrowLeftOutlined className="text-xs" />
              Articles
            </Link>
            <span style={{ color: APP_COLOR }} className="font-bold px-1 opacity-50">{">"}</span>
            <span className="!text-white px-3 py-1.5 rounded-lg shadow-sm" style={{ backgroundColor: APP_COLOR }}>
              Nouvel Article
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div>
              <Title level={2} className="!mb-1 flex items-center gap-3">
                <ShoppingOutlined style={{ color: APP_COLOR }} />
                Nouvel Article
              </Title>
              <Text type="secondary">Créer et configurer un nouvel article</Text>
            </div>
            <Button className="!bg-gray-200 !text-gray-700 hover:!bg-gray-300 !border-none" icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)}>
              Annuler
            </Button>
          </div>

          <Form
            form={form}
            layout="vertical"
            onFinish={onFinish}
            onFinishFailed={({ errorFields }) => {
              // Sinon rien ne se passe en apparence : on dit ce qui bloque.
              const premiere = errorFields[0]?.errors[0];
              msg.error(premiere ? `Article non enregistré : ${premiere}` : "Vérifiez les champs signalés en rouge.");
            }}
            scrollToFirstError={{ behavior: "smooth", block: "center" }}
            size="large"
            requiredMark="optional"
            initialValues={{ unit: "pièce", quantity: 0 }}
          >
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-6">
                <Card title="Informations de l'article" className="!rounded-xl shadow-sm border-gray-100">
                  <Form.Item
                    name="productName"
                    label="Nom de l'article"
                    rules={[{ required: true, message: "Le nom de l'article est requis" }]}
                  >
                    <Input placeholder="Ex: Ciment, Chocolat, Lait..." />
                  </Form.Item>

                  <Form.Item name="description" label="Description">
                    <TextArea rows={4} placeholder="Description détaillée..." />
                  </Form.Item>

                  {/* Champ affiché si « Lecteur de code-barre » est activé dans Paramètres, ou dès qu'un code est scanné. */}
                  {(barcodeMode || codeScanne) && (
                    <div data-saisie-code-barre="unique">
                      <Form.Item
                        name="code_barre"
                        label="Code-barre"
                        rules={[{ required: barcodeMode, message: "Code-barre requis (mode Lecteur activé)" }]}
                        extra="Scannez le code imprimé sur l'emballage. Si l'article n'en a pas, cliquez sur « Générer » puis imprimez l'étiquette (Articles › Codes-barres)."
                      >
                        <Input
                          placeholder="Scanner ou saisir le code-barre"
                          prefix={<BarcodeOutlined className="text-gray-400" />}
                          onKeyDown={(e) => {
                            // Le lecteur termine par Entrée : ne pas enregistrer le formulaire.
                            if (e.key === "Enter") e.preventDefault();
                          }}
                          allowClear
                          suffix={
                            <Button
                              type="text"
                              size="small"
                              onClick={handleGenerateBarcode}
                              style={{ color: APP_COLOR }}
                              className="font-medium hover:bg-purple-50"
                            >
                              Générer
                            </Button>
                          }
                        />
                      </Form.Item>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="flex flex-col">
                      <Form.Item name="category" label="Catégorie" className="!mb-2">
                        <Select
                          placeholder="Sélectionner une catégorie"
                          showSearch
                          optionFilterProp="children"
                          popupRender={(menu) => (
                            <>
                              {menu}
                              <Divider style={{ margin: "8px 0" }} />
                              <Button
                                type="text"
                                block
                                icon={<PlusOutlined />}
                                onClick={() => {
                                  setShowCategoryInline(!showCategoryInline);
                                  const el = document.activeElement as HTMLElement;
                                  if (el) el.blur();
                                }}
                                style={{ color: APP_COLOR }}
                                className="font-medium"
                              >
                                Nouvelle catégorie
                              </Button>
                            </>
                          )}
                        >
                          {categories.map((c) => (
                            <Option key={c._id} value={c._id}>{c.nom}</Option>
                          ))}
                        </Select>
                      </Form.Item>
                      {showCategoryInline && (
                        <div className="p-3 bg-purple-50 border border-purple-100 rounded-lg flex flex-col gap-2 mb-4 animate-in fade-in zoom-in-95 duration-200">
                          <Input size="middle" placeholder="Nom de la catégorie" value={newCategoryName} onChange={(e) => setNewCategoryName(e.target.value)} />
                          <div className="flex justify-end gap-2">
                            <Button size="middle" className="!bg-gray-200 !text-gray-700 hover:!bg-gray-300 !border-none" onClick={() => setShowCategoryInline(false)}>Annuler</Button>
                            <Button size="middle" type="primary" style={{ backgroundColor: APP_COLOR }} loading={entityLoading} onClick={handleCreateCategory}>Ajouter</Button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col">
                      <Form.Item name="fournisseur" label="Fournisseur" rules={[{ required: true, message: "Choisissez le fournisseur" }]} className="!mb-2">
                        <Select
                          placeholder="Sélectionner un fournisseur"
                          showSearch
                          optionFilterProp="children"
                          popupRender={(menu) => (
                            <>
                              {menu}
                              <Divider style={{ margin: "8px 0" }} />
                              <Button
                                type="text"
                                block
                                icon={<PlusOutlined />}
                                onClick={() => {
                                  setShowFournisseurInline(!showFournisseurInline);
                                  const el = document.activeElement as HTMLElement;
                                  if (el) el.blur();
                                }}
                                style={{ color: APP_COLOR }}
                                className="font-medium"
                              >
                                Nouveau fournisseur
                              </Button>
                            </>
                          )}
                        >
                          {fournisseurs.map((f) => (
                            <Option key={f._id} value={f._id}>{f.nom}</Option>
                          ))}
                        </Select>
                      </Form.Item>
                      {showFournisseurInline && (
                        <InlineSupplierForm
                          appColor={APP_COLOR}
                          onCancel={() => setShowFournisseurInline(false)}
                          onSuccess={async (newId) => {
                            await fetchFournisseurs();
                            form.setFieldsValue({ fournisseur: newId });
                            setShowFournisseurInline(false);
                          }}
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Form.Item name="date_peremption" label="Date de péremption">
                       <DatePicker className="w-full" format="YYYY-MM-DD" placeholder="Sélectionner une date" />
                    </Form.Item>
                    
                    <Form.Item name="seuil_alerte" label="Seuil d'alerte (Stock min)" tooltip="Alerte lorsque le stock descend sous ce seuil">
                       <InputNumber className="w-full" min={0} placeholder="Ex: 10" style={{ width: '100%' }} />
                    </Form.Item>

                    <Form.Item name="reference_fournisseur" label="Référence Fournisseur" className="md:col-span-2">
                       <Input placeholder="Code ou référence chez le fournisseur" />
                    </Form.Item>
                  </div>
                </Card>

                <Card title="Prix & Stock Initial" className="!rounded-xl shadow-sm border-gray-100">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
                    <div className="flex flex-col">
                      <Form.Item name="unit" label="Unité de mesure" rules={[{ required: true, message: "Choisissez l'unité de mesure" }]} className="!mb-2">
                        <Select
                          placeholder="Sélectionner"
                          showSearch
                          optionFilterProp="children"
                          popupRender={(menu) => (
                            <>
                              {menu}
                              <Divider style={{ margin: "8px 0" }} />
                              <Button
                                type="text"
                                block
                                icon={<PlusOutlined />}
                                onClick={() => {
                                  setShowUnitInline(!showUnitInline);
                                  const el = document.activeElement as HTMLElement;
                                  if (el) el.blur();
                                }}
                                style={{ color: APP_COLOR }}
                                className="font-medium"
                              >
                                Nouvelle unité
                              </Button>
                            </>
                          )}
                        >
                          {unites.map((u) => (
                            <Option key={u._id || u.unite} value={u.unite}>{u.unite}</Option>
                          ))}
                        </Select>
                      </Form.Item>
                      {showUnitInline && (
                        <div className="p-3 bg-purple-50 border border-purple-100 rounded-lg flex flex-col gap-2 mb-4 animate-in fade-in zoom-in-95 duration-200">
                          <Input size="middle" placeholder="Unité (ex: Sac)" value={newUnitName} onChange={(e) => setNewUnitName(e.target.value)} />
                          <div className="flex justify-end gap-2">
                            <Button size="middle" className="!bg-gray-200 !text-gray-700 hover:!bg-gray-300 !border-none" onClick={() => setShowUnitInline(false)}>Annuler</Button>
                            <Button size="middle" type="primary" style={{ backgroundColor: APP_COLOR }} loading={entityLoading} onClick={handleCreateUnite}>Ajouter</Button>
                          </div>
                        </div>
                      )}
                    </div>

                    <Form.Item
                      name="quantity"
                      label="Quantité initiale"
                      rules={[{ required: true, message: "Indiquez la quantité initiale (0 si aucun stock)" }]}
                      extra={suiviSerie ? "Calculée : un numéro de série saisi = une unité." : undefined}
                    >
                      <InputNumber className="w-full" min={0} placeholder="0" style={{ width: '100%' }} disabled={Boolean(suiviSerie)} />
                    </Form.Item>

                    {optionSerie && (
                      <div className="md:col-span-2 rounded-lg border border-purple-100 bg-purple-50/50 p-3">
                        <Form.Item
                          name="suivi_serie"
                          valuePropName="checked"
                          label="Suivi par numéro de série"
                          tooltip="Chaque unité a un numéro unique (machine, téléphone…) : il est enregistré à l'arrivée et désigné à chaque vente. L'article se vend alors à l'unité (pas de conditionnement)."
                          className="!mb-2"
                        >
                          <Switch />
                        </Form.Item>
                        {suiviSerie && (
                          <Form.Item
                            name="numeros_serie"
                            label="Numéros de série des unités en stock"
                            className="!mb-0"
                          >
                            <SaisieNumeros />
                          </Form.Item>
                        )}
                      </div>
                    )}

                    <Form.Item
                      name="purchasePrice"
                      label="Coût d'achat unitaire"
                      className="md:col-span-2"
                      tooltip="Prix payé au fournisseur pour la quantité initiale. Il devient le premier lot de la valorisation (CMUP, FIFO ou LIFO)."
                      rules={[{ required: true, message: "Indiquez le coût d'achat (0 si l'article n'a rien coûté)" }]}
                    >
                      <InputNumber
                        className="w-full"
                        style={{ width: '100%' }}
                        min={0}
                        formatter={(value) => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, " ")}
                        parser={(value) => value!.replace(/\s?/g, "") as any}
                        placeholder="0"
                      />
                    </Form.Item>

                    <Form.Item name="price" label="Prix de vente unitaire" className="md:col-span-2" rules={[{ required: true, message: "Indiquez le prix de vente" }]}>
                      <InputNumber
                        className="w-full"
                        style={{ width: '100%' }}
                        min={0}
                        formatter={(value) => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, " ")}
                        parser={(value) => value!.replace(/\s?/g, "") as any}
                        placeholder="0"
                      />
                    </Form.Item>
                  </div>
                </Card>

                {!suiviSerie && (
                  <ConditionnementsEditor
                    value={conditionnements}
                    onChange={setConditionnements}
                    prixUnitaire={Number(prixSaisi) || 0}
                    coutUnitaire={Number(coutSaisi) || 0}
                    unite={typeof uniteSaisie === "string" ? uniteSaisie : undefined}
                    onError={(texte) => msg.error(texte)}
                  />
                )}
              </div>

              <div className="space-y-6">
                <Card title="Image de l'article" className="!rounded-xl shadow-sm border-gray-100">
                  <div className="flex flex-col items-center">
                    <div className="w-full aspect-square bg-gray-50 rounded-xl border-2 border-dashed flex items-center justify-center overflow-hidden relative group transition-colors border-gray-300">
                      {selectedImageUrl ? (
                        <>
                          <img src={selectedImageUrl} alt="Preview" className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <Button danger icon={<DeleteOutlined />} onClick={() => { setSelectedImageUrl(null); setSelectedImageFile(null); }}>
                              Retirer
                            </Button>
                          </div>
                        </>
                      ) : (
                        <div className="text-center p-6">
                          <CloudUploadOutlined className="text-4xl text-gray-300 mb-2" />
                          <Paragraph className="text-gray-400 text-sm">Importer une image</Paragraph>
                        </div>
                      )}
                      {isDownloadingImage && (
                        <div className="absolute inset-0 bg-white/60 flex items-center justify-center">
                          <Spin tip="Préparation..." />
                        </div>
                      )}
                    </div>
                    <Upload beforeUpload={handleCustomUpload} showUploadList={false} className="w-full mt-4">
                      <Button block icon={<CloudUploadOutlined />}>Parcourir</Button>
                    </Upload>
                  </div>

                  <Divider />

                  <div className="flex items-center justify-between mb-3">
                    <Text strong>Suggestions d'images</Text>
                    <Tooltip title="Images suggérées selon les catégories">
                      <InfoCircleOutlined className="text-gray-400" />
                    </Tooltip>
                  </div>

                  <div className="grid grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                    {imagesLoading ? (
                      <div className="col-span-3 py-6 text-center"><Spin /></div>
                    ) : availableImages.length > 0 ? (
                      availableImages.map((img) => (
                        <div
                          key={img._id}
                          className={`relative aspect-square rounded-lg border-2 cursor-pointer transition-all overflow-hidden ${selectedImageFile?.name.includes(img.nom.replace(/ /g, "_")) ? "border-[#3b1558]" : "border-transparent hover:border-gray-200"}`}
                          onClick={() => handleSelectSuggestedImage(img)}
                        >
                          <img src={img.filename} alt={img.nom} className="w-full h-full object-cover" />
                          {selectedImageFile?.name.includes(img.nom.replace(/ /g, "_")) && (
                            <div className="absolute inset-0 bg-[#3b1558]/20 flex items-center justify-center text-white">
                              <CheckCircleFilled className="text-xl" />
                            </div>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="col-span-3 text-center py-4">
                        <Text type="secondary">Aucune suggestion</Text>
                      </div>
                    )}
                  </div>
                </Card>

                <div className="sticky top-6">
                  <Card className="border-l-4 border-l-[#3b1558] shadow-md">
                    <Paragraph className="text-gray-500 text-sm mb-6">
                      Assurez-vous d'avoir rempli tous les champs obligatoires avant de valider.
                    </Paragraph>
                    <Space direction="vertical" className="w-full">
                      <Button
                        type="primary"
                        size="large"
                        block
                        htmlType="submit"
                        loading={loading}
                        style={{ backgroundColor: APP_COLOR, borderColor: APP_COLOR }}
                        className="h-12 text-lg font-semibold"
                      >
                        Créer l'article
                      </Button>
                      <Button size="large" block className="!bg-gray-200 !text-gray-700 hover:!bg-gray-300 !border-none" onClick={() => navigate(-1)}>
                        Annuler
                      </Button>
                    </Space>
                  </Card>
                </div>
              </div>
            </div>
          </Form>
        </div>
      </div>
      </>
    </ConfigProvider>
  );
};

export default AddProduct;
