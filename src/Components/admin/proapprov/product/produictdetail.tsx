import React, { useEffect, useState, useCallback } from "react";
import {
  ConfigProvider,
  Spin,
  Card,
  Row,
  Col,
  Typography,
  Tag,
  Tabs,
  Table,
  Statistic,
  Descriptions,
  Image,
  Button,
  App,
  Divider,
  Empty,
  Space,
  Grid,
  List,
} from "antd";
import {
  ArrowLeftOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  ShoppingOutlined,
  ContainerOutlined,
  ClockCircleOutlined,
  UserOutlined,
  WarningOutlined,
  BarcodeOutlined,
  CalendarOutlined,
  BankOutlined,
} from "@ant-design/icons";
import { Link, useParams, useNavigate } from "react-router-dom";
import { getUrlServer } from "../../../../configServer";
import PageTitle from "../../../PageTitle";
import axios from "axios";
import ProductStatusTag from "../../Produits/ProductStatusTag";
import useCompteConnecte from "../../../../hooks/useCompteConnecte";
import ValorisationArticle from "../../../../Modules/Valorisation/ValorisationArticle";
import ListeNumeros from "../../../../Modules/NumerosSerie/ListeNumeros";
import { formatMontant, useValorisation } from "../../../../Modules/Valorisation/api";
import AvatarWithPopover from "../../../super-admin/users.tsx/components/AvatarWithPopover";
import { IMAGE_ARTICLE_VIDE } from "../../../ImageArticle";

const { Title, Text, Paragraph } = Typography;

const APP_COLOR = "#3b1558";

interface Conditionnement {
  nom: string;
  facteur: number;
  prix_conditionnement: number;
}

interface MouvementStock {
  users_id?: string;
  type: string;
  quantite: number;
  date: string | { $date: string };
  acteur?: { admin_id?: string; admin_nom?: string };
  conditionnement?: Conditionnement;
}

interface Produit {
  _id: string;
  nom: string;
  description: string;
  image: string;
  prix: number;
  prix_achat?: number;
  unite: string;
  quantite: number;
  quantite_initiale: number;
  etat: string;
  categorie_id: string;
  magasin_id: string;
  fournisseur_id?: string;
  date_peremption?: string;
  seuil_alerte?: number;
  reference_fournisseur?: string;
  code_barre?: string;
  mouvements_stock: MouvementStock[];
  conditionnements: Conditionnement[];
  created_at: string | { $date: string };
}

interface Magasin {
  _id: string;
  denomination: string;
}

interface Categorie {
  _id: string;
  nom: string;
}

interface Fournisseur {
  _id: string;
  nom: string;
}

interface User {
  _id: string;
  name: string;
  first_name?: string;
  email?: string;
}

const ProductDetailAdmin: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { notification } = App.useApp();
  const { estAdmin } = useCompteConnecte();
  const { data: valorisation } = useValorisation(id, estAdmin);

  // Téléphone (< 576 px) : libellés courts et marges réduites.
  // Moins de 768 px : l'historique s'affiche en cartes, un tableau n'y tiendrait pas.
  const ecrans = Grid.useBreakpoint();
  const grandEcran = !!ecrans.sm;
  const tableauLisible = !!ecrans.md;
  const [produit, setProduit] = useState<Produit | null>(null);
  const [magasin, setMagasin] = useState<Magasin | null>(null);
  const [categorie, setCategorie] = useState<Categorie | null>(null);
  const [fournisseur, setFournisseur] = useState<Fournisseur | null>(null);
  const [users, setUsers] = useState<{ [key: string]: User }>({});
  const [loading, setLoading] = useState(true);

  const extractDate = (dateValue: string | { $date: string }): string => {
    if (typeof dateValue === "string") return dateValue;
    return dateValue?.$date || "";
  };

  const getImageUrl = (imagePath: string): string => {
    if (!imagePath) return IMAGE_ARTICLE_VIDE;
    if (imagePath.startsWith("http")) return imagePath;
    const cleanPath = imagePath.startsWith("uploads")
      ? imagePath
      : `uploads/images/${imagePath}`;
    return `${getUrlServer()}/${cleanPath}`;
  };

  const fetchData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const token = localStorage.getItem("access_token");
      const headers = { Authorization: `Bearer ${token}` };

      const prodRes = await axios.get(`${getUrlServer()}/produits/${id}`, {
        headers,
      });
      const data = prodRes.data;
      setProduit(data);

      const promises = [];
      if (data.magasin_id) {
        promises.push(
          axios
            .get(`${getUrlServer()}/magasin/${data.magasin_id}`, { headers })
            .then((res) => setMagasin(res.data.magasin || res.data))
            .catch(() => {}),
        );
      }
      if (data.categorie_id) {
        promises.push(
          axios
            .get(`${getUrlServer()}/categorie/${data.categorie_id}`, {
              headers,
            })
            .then((res) => setCategorie(res.data.categorie || res.data))
            .catch(() => {}),
        );
      }
      if (data.fournisseur_id) {
        promises.push(
          axios
            .get(`${getUrlServer()}/fournisseurs`, { headers })
            .then((res) => {
               const list = res.data;
               const f = list.find((item: any) => item._id === data.fournisseur_id || item.id === data.fournisseur_id);
               if (f) setFournisseur(f);
            })
            .catch(() => {}),
        );
      }

      if (data.mouvements_stock?.length > 0) {
        const actorIds = [
          ...new Set(
            data.mouvements_stock
              .map((m: any) => m.acteur?.admin_id)
              .filter(Boolean),
          ),
        ];
        actorIds.forEach((uid: any) => {
          promises.push(
            axios
              .get(`${getUrlServer()}/users/${uid}`, { headers })
              .then((res) => {
                const u = res.data.user || res.data;
                setUsers((prev) => ({ ...prev, [uid]: u }));
              })
              .catch(() => {}),
          );
        });
      }

      await Promise.all(promises);
    } catch (_err) {
      notification.error({
        message: "Erreur",
        description: "Impossible de charger les détails de l'article",
      });
    } finally {
      setLoading(false);
    }
  }, [id, notification]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spin size="large" tip="Chargement de l'article..." />
      </div>
    );
  }

  if (!produit) {
    return (
      <div className="p-8">
        <Empty description="Aucune donnée" />
        <div className="text-center mt-4">
          <Button onClick={() => navigate(-1)}>
            Retour
          </Button>
        </div>
      </div>
    );
  }

  // Le signe de la quantité fait foi (un approvisionnement du livreur est une
  // sortie du magasin) ; le type ne sert que pour une quantité nulle.
  const estEntree = (m: MouvementStock) =>
    m.quantite !== 0 ? m.quantite > 0 : m.type.toLowerCase().includes("approv");
  // Nom complet si l'utilisateur a pu être chargé, sinon le nom enregistré
  // dans le mouvement ; vide s'il n'y a pas d'acteur (« Système »).
  const acteurDe = (m: MouvementStock) => {
    const user = users[m.acteur?.admin_id || ""];
    const nom =
      (user ? `${user.first_name || ""} ${user.name || ""}`.trim() : "") ||
      m.acteur?.admin_nom ||
      "";
    return { nom, email: user?.email || "—" };
  };
  const tagMouvement = (m: MouvementStock) => (
    <Tag
      icon={estEntree(m) ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
      color={estEntree(m) ? "success" : "error"}
      className="!me-0 max-w-full !whitespace-normal !break-words"
    >
      {m.type.replace(/_/g, " ").toUpperCase()}
    </Tag>
  );
  const quantiteMouvement = (m: MouvementStock) => (
    <Text strong className={`whitespace-nowrap ${m.quantite >= 0 ? "!text-green-600" : "!text-red-600"}`}>
      {m.quantite >= 0 ? "+" : ""}
      {m.quantite} {produit.unite}
    </Text>
  );
  const mouvementsTries = [...(produit.mouvements_stock ?? [])].sort(
    (a, b) => new Date(extractDate(b.date)).getTime() - new Date(extractDate(a.date)).getTime(),
  );

  const columns = [
    {
      title: "Date",
      dataIndex: "date",
      key: "date",
      width: "19%",
      render: (date: any) => (
        <Space direction="vertical" size={0}>
          <Text strong>{new Date(extractDate(date)).toLocaleDateString()}</Text>
          <Text type="secondary" style={{ fontSize: "12px" }}>
            {new Date(extractDate(date)).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Text>
        </Space>
      ),
    },
    {
      title: "Mouvement",
      key: "mouvement",
      width: "38%",
      render: (record: MouvementStock) => tagMouvement(record),
    },
    {
      title: "Quantité",
      dataIndex: "quantite",
      key: "quantite",
      width: "17%",
      render: (_: number, record: MouvementStock) => (
        <>
          {quantiteMouvement(record)}
          {record.conditionnement && (
            <div style={{ fontSize: "11px", color: "gray" }}>({record.conditionnement.nom})</div>
          )}
        </>
      ),
    },
    {
      title: "Acteur",
      key: "acteur",
      width: "26%",
      render: (record: MouvementStock) => {
        const { nom, email } = acteurDe(record);
        if (!nom) {
          return (
            <Space>
              <UserOutlined style={{ color: APP_COLOR }} />
              <Text type="secondary">Système</Text>
            </Space>
          );
        }
        return (
          <div className="flex min-w-0 items-center gap-2">
            <AvatarWithPopover name={nom} email={email} size={32} />
            <Text className="min-w-0 break-words">{nom}</Text>
          </div>
        );
      },
    },
  ];

  const stockCritical = produit.seuil_alerte !== undefined && produit.seuil_alerte !== null && produit.quantite <= produit.seuil_alerte;

  return (
    <ConfigProvider theme={{ token: { colorPrimary: APP_COLOR, borderRadius: 8 } }}>
      <>
        <PageTitle>
          {produit.nom} - Détails
        </PageTitle>
        <div className="p-4 sm:p-6 bg-white min-h-screen">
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
              {produit.nom}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-8">
            <div>
              <Title level={2} style={{ marginBottom: 4 }} className="flex items-center gap-3">
                {produit.nom}
                {stockCritical && (
                  <Tag color="error" icon={<WarningOutlined />} className="ml-2">
                    Stock Faible
                  </Tag>
                )}
              </Title>
              <Space split={<Divider type="vertical" />}>
                <Text type="secondary">
                  <ShoppingOutlined />{" "}
                  {categorie?.nom || "Non catégorisé"}
                </Text>
                <Text type="secondary">
                  <ClockCircleOutlined /> Créé le{" "}
                  {new Date(extractDate(produit.created_at)).toLocaleDateString()}
                </Text>
              </Space>
            </div>
            <Space>
              <Button className="!bg-gray-200 !text-gray-700 hover:!bg-gray-300 !border-none" icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)}>
                Retour
              </Button>
              <Button
                type="primary"
                style={{ backgroundColor: APP_COLOR }}
                onClick={() =>
                  navigate(`/admin/dashboard/produits_approvisionnements/edit/${id}`)
                }
              >
                Modifier
              </Button>
            </Space>
          </div>

          <Row gutter={[24, 24]}>
            {/* Main Info */}
            {/* Tablette : la fiche passe en pleine largeur, image à gauche et
                chiffres à droite ; les onglets ont toute la largeur dessous. */}
            <Col xs={24} xl={8}>
              <Card className="overflow-hidden border-0 shadow-sm" styles={{ body: { padding: grandEcran ? 24 : 14 } }}>
                <div className="md:grid md:grid-cols-[minmax(0,260px)_minmax(0,1fr)] md:items-start md:gap-8 xl:block">
                <div className="p-2 bg-purple-50 rounded-xl mb-6 md:mb-0 xl:mb-6 max-w-sm mx-auto w-full md:max-w-none">
                  <Image
                    src={getImageUrl(produit.image)}
                    fallback={IMAGE_ARTICLE_VIDE}
                    className="w-full aspect-square object-contain rounded-lg"
                    preview={!produit.image ? false : {
                      mask: (
                        <div className="flex items-center gap-2">
                          <InfoCircleOutlined /> Aperçu
                        </div>
                      ),
                    }}
                  />
                </div>

                <div className="space-y-4">
                  <Statistic
                    title="Prix de vente"
                    value={produit.prix}
                    valueStyle={{ color: APP_COLOR, fontWeight: "bold" }}
                  />
                  {estAdmin && (
                    <>
                      <Divider style={{ margin: "12px 0" }} />
                      <Statistic
                        title={`Coût d'achat${valorisation ? ` (${valorisation.methode})` : ""}`}
                        // Selon la méthode : FIFO = lot le plus ancien restant, LIFO = le plus récent, CMUP = moyenne.
                        value={formatMontant(valorisation?.cout_prochaine_sortie ?? valorisation?.cout_achat ?? produit.prix_achat ?? 0)}
                        valueStyle={{ fontSize: "1.2rem", color: "#6b7280" }}
                      />
                      <Divider style={{ margin: "12px 0" }} />
                      <Statistic
                        title="Valeur du stock (au coût)"
                        value={formatMontant(valorisation?.valeur_stock ?? (produit.prix_achat ?? 0) * produit.quantite)}
                        valueStyle={{ fontSize: "1.2rem", fontWeight: "bold" }}
                      />
                    </>
                  )}
                  <Divider style={{ margin: "12px 0" }} />
                  <Statistic
                    title="Valeur du stock (à la vente)"
                    value={produit.prix * produit.quantite}
                    valueStyle={{ fontSize: "1.2rem", fontWeight: estAdmin ? undefined : "bold" }}
                  />
                </div>
                </div>
              </Card>
            </Col>

            {/* Details & History Tabs */}
            <Col xs={24} xl={16}>
              <Card className="border-0 h-full shadow-sm" styles={{ body: { padding: grandEcran ? 24 : 12 } }}>
                {/* Onglets en pastilles qui passent à la ligne : aucun n'est caché derrière « … ». */}
                <Tabs
                  defaultActiveKey="1"
                  className="onglets-lumistock"
                  items={[
                    {
                      key: "1",
                      label: (
                        <span>
                          <InfoCircleOutlined /> {grandEcran ? "Détails de l'article" : "Détails"}
                        </span>
                      ),
                      children: (
                        <div className="py-2 animate-in fade-in slide-in-from-bottom-2 duration-300">
                          {/* Libellé à gauche (largeur fixe), valeur à droite : une ligne
                              par information, et une valeur longue passe à la ligne. */}
                          <Descriptions
                            bordered
                            size={grandEcran ? "default" : "small"}
                            className="[&_table]:!table-fixed [&_.ant-descriptions-item-content]:break-words"
                            styles={{ label: { width: grandEcran ? "34%" : "40%", whiteSpace: "normal" } }}
                            column={1}
                          >
                            <Descriptions.Item label={<><BarcodeOutlined /> Code / ID</>}>
                              <span className="font-mono break-all">{produit.code_barre || produit._id}</span>
                            </Descriptions.Item>
                            <Descriptions.Item label="État">
                              <ProductStatusTag
                                inStock={produit.etat?.toLowerCase() === "en stock"}
                              />
                            </Descriptions.Item>
                            
                            <Descriptions.Item label={<><BankOutlined /> Magasin</>}>
                              {magasin?.denomination || "N/A"}
                            </Descriptions.Item>
                            <Descriptions.Item label="Fournisseur">
                              {fournisseur?.nom || "Non renseigné"}
                            </Descriptions.Item>

                            <Descriptions.Item label="Unité de mesure">
                              <Tag color="purple">{produit.unite}</Tag>
                            </Descriptions.Item>
                            <Descriptions.Item label="Réf. Fournisseur">
                              {produit.reference_fournisseur || "N/A"}
                            </Descriptions.Item>

                            <Descriptions.Item label="Stock actuel">
                              <Text strong className={produit.quantite > 0 ? "text-green-600" : "text-red-600"}>
                                {produit.quantite} {produit.unite}
                              </Text>
                            </Descriptions.Item>
                            <Descriptions.Item label="Seuil d'alerte">
                              <Text strong className={stockCritical ? "text-red-500" : ""}>
                                {produit.seuil_alerte !== undefined && produit.seuil_alerte !== null ? produit.seuil_alerte : "Non défini"}
                              </Text>
                            </Descriptions.Item>
                            
                            {produit.date_peremption && (
                              <Descriptions.Item label={<><CalendarOutlined /> Date de péremption</>}>
                                <Tag color="warning" className="text-sm px-2 py-1">
                                  {new Date(produit.date_peremption).toLocaleDateString()}
                                </Tag>
                              </Descriptions.Item>
                            )}
                          </Descriptions>

                          <div className="mt-8">
                            <Title level={4}>
                              <ContainerOutlined /> Description
                            </Title>
                            <Paragraph className="text-gray-600 leading-relaxed bg-gray-50 p-4 rounded-lg">
                              {produit.description || "Aucune description renseignée."}
                            </Paragraph>
                          </div>

                          {produit.conditionnements?.length > 0 && (
                            <div className="mt-8">
                              <Title level={4}>
                                <ShoppingOutlined /> Conditionnements
                              </Title>
                              <Row gutter={[16, 16]}>
                                {produit.conditionnements.map((c, i) => (
                                  <Col xs={24} sm={12} key={i}>
                                    <Card
                                      size="small"
                                      className="bg-purple-50 border-purple-100"
                                    >
                                      <div className="flex justify-between items-center">
                                        <Text strong style={{ color: APP_COLOR }}>{c.nom}</Text>
                                        <Tag color="purple">
                                          {c.facteur} {produit.unite}
                                        </Tag>
                                      </div>
                                      <div className="mt-2 flex justify-between items-center">
                                        <Text type="secondary">Prix unitaire:</Text>
                                        <Text strong style={{ color: APP_COLOR }}>
                                          {c.prix_conditionnement?.toLocaleString() || "N/A"}
                                        </Text>
                                      </div>
                                    </Card>
                                  </Col>
                                ))}
                              </Row>
                            </div>
                          )}
                        </div>
                      ),
                    },
                    {
                      key: "2",
                      label: (
                        <span>
                          <HistoryOutlined /> {grandEcran ? "Historique des stocks" : "Historique"}
                        </span>
                      ),
                      children: (
                        <div className="py-2 animate-in fade-in slide-in-from-bottom-2 duration-300">
                          {tableauLisible ? (
                            <Table
                              dataSource={mouvementsTries}
                              columns={columns}
                              pagination={{ pageSize: 5 }}
                              rowKey={(_, index) => index?.toString() || ""}
                              tableLayout="fixed"
                            />
                          ) : (
                            // Téléphone : une carte par mouvement, tout est visible sans défiler de côté.
                            <List
                              dataSource={mouvementsTries}
                              pagination={{ pageSize: 5, size: "small", align: "center" }}
                              locale={{ emptyText: "Aucun mouvement" }}
                              renderItem={(m, i) => {
                                const { nom } = acteurDe(m);
                                const date = new Date(extractDate(m.date));
                                return (
                                  <li key={i} className="mb-2 rounded-xl border border-gray-100 bg-white p-3 shadow-sm">
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="min-w-0">{tagMouvement(m)}</div>
                                      <div className="text-right">
                                        {quantiteMouvement(m)}
                                        {m.conditionnement && (
                                          <div className="text-[11px] text-gray-500">({m.conditionnement.nom})</div>
                                        )}
                                      </div>
                                    </div>
                                    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-gray-500">
                                      <span>
                                        <ClockCircleOutlined /> {date.toLocaleDateString()}{" "}
                                        {date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                      </span>
                                      <span className="min-w-0 truncate">
                                        <UserOutlined style={{ color: APP_COLOR }} /> {nom || "Système"}
                                      </span>
                                    </div>
                                  </li>
                                );
                              }}
                            />
                          )}
                        </div>
                      ),
                    },
                    ...((produit as { suivi_serie?: boolean }).suivi_serie && id
                      ? [
                          {
                            key: "4",
                            label: (
                              <span>
                                <BarcodeOutlined /> Numéros de série
                              </span>
                            ),
                            children: <ListeNumeros articleId={id} />,
                          },
                        ]
                      : []),
                    ...(estAdmin && id
                      ? [
                          {
                            key: "3",
                            label: (
                              <span>
                                <ContainerOutlined /> Valorisation
                              </span>
                            ),
                            children: <ValorisationArticle articleId={id} />,
                          },
                        ]
                      : []),
                  ]}
                />
              </Card>
            </Col>
          </Row>
        </div>
      </>
    </ConfigProvider>
  );
};

export default ProductDetailAdmin;
