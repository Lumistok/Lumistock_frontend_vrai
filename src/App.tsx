import EnLigneRequis from "./Modules/Bureau/EnLigneRequis";
import {
  BrowserRouter as Router,
  Route,
  Routes,
  Navigate,
} from "react-router-dom";
import AuthentificationPage from "./Modules/Authentification";
import DashboardLayouts from "./layouts/DashboardLayouts";
import ForgotPassword from "./Modules/Authentification/forgotpassword";
import ResetPassword from "./Modules/Authentification/ResetPassword";
import Adminsdashboard from "./Modules/Dashboard/index1";
import AddProduct from "./Components/admin/proapprov/product/addproduct";
import OrderTableadmin from "./Components/admin/livaision/index/index";
import ProductSelectionadmin from "./Components/admin/livaision/index/NewDeliveryadmin";
import Configurattionadmin from "./Components/admin/livaision/index/ClientSelectionadmin";
import ClientAdmin from "./Components/admin/livaision/Customer/client";
import CompanyProfiles from "./Components/admin/parameters/CompanyProfiles";
import AddClient from "./Components/admin/livaision/Customer/add_clients";
import Parents from "./Components/admin/Parents";
import PageCodesBarres from "./Modules/CodeBarre/PageCodesBarres";
import PageFournisseurs from "./Modules/Referentiels/PageFournisseurs";
import PageCategories from "./Modules/Referentiels/PageCategories";
import ConfirmationDeconnexion from "./Modules/Authentification/ConfirmationDeconnexion";
import DashboardLayoutes from "./layouts/DashboardLayoutes";
import Superadmindashboard from "./Modules/Dashboard/index2";
import StaffProfile from "./Components/super-admin/Parametres/staffparameter";
import StoreManagement from "./Components/super-admin/magasin/Magazine";
import NouveauMagasin from "./Components/super-admin/magasin/addmagasin";
import ProductDetailAdmin from "./Components/admin/proapprov/product/produictdetail";
import ProtectedRoute from "./Modules/Authentification/ProtectedRoute";
import ProductSelect from "./Components/admin/approvisonnement/ProductSelect";
import EditApprovisionnement from "./Components/admin/approvisonnement/EditApprovisionnement";
import ViewMagasin from "./Components/super-admin/magasin/ViewMagasin";
import EditMagasin from "./Components/super-admin/magasin/EditMagasin";
import AddUserpep from "./Components/super-admin/users.tsx/adduser";
import AjouterMembre from "./Components/admin/equipe/AjouterMembre";
import RecentStaffpapa from "./Components/super-admin/users.tsx/Userstaff";
import Equipe from "./Components/admin/equipe/Equipe";
import ImageManagement from "./Components/super-admin/gestion images/ImageManagement";
import MessagesContact from "./Components/super-admin/contact/MessagesContact";
import ConversationsAssistant from "./Components/super-admin/assistant/ConversationsAssistant";
import MessagerieSupport from "./Components/support/MessagerieSupport";
import SupportAdmin from "./Components/support/SupportAdmin";
import EditProduct from "./Components/admin/Produits/EditModal";
import LivraisonDetailsPage from "./Components/admin/livaision/livraisonfinal/Admindetail";
import EditLivraisonFlow from "./Components/admin/livaision/livraisonfinal/EditLivraisonFlow";
import MonStock from "./Modules/Produits/MonStock";
import AccueilAdmin from "./Modules/Dashboard/AccueilAdmin";
import Secure from "./Modules/Authentification/services/secure";
import AIChat from "./Components/admin/IA/AIChat";
import MaCaisse from "./Modules/Caisse/MaCaisse";
import MesStatistiques from "./Modules/Caisse/MesStatistiques";
import CaissesAdmin from "./Modules/Caisse/admin/CaissesAdmin";
import FicheCaissier from "./Modules/Caisse/admin/FicheCaissier";
import AjouterCaissierGerant from "./Modules/Caisse/AjouterCaissierGerant";
import DeliveryReportPage from "./Modules/Reports/DeliveryReportPage";
import FinanceIndex from "./Modules/Finance/FinanceIndex";
import Charges from "./Modules/Charges";
import Messagerie from "./Modules/Messagerie";
import EnveloppePlateforme from "./Modules/Plateforme/EnveloppePlateforme";
import JournalAudit from "./Components/super-admin/plateforme/JournalAudit";
import PagePlateforme from "./Components/super-admin/plateforme/PagePlateforme";
import PageAbonnements from "./Components/super-admin/plateforme/PageAbonnements";
import { ROUTES_FACTURATION, RetourPaiement } from "./Modules/Facturation/routes";

import { ConfigProvider, App as AntdApp } from "antd";
import type { Locale } from "antd/es/locale";
import frFR from "antd/locale/fr_FR";
import enUS from "antd/locale/en_US";
import esES from "antd/locale/es_ES";
import deDE from "antd/locale/de_DE";
import zhCN from "antd/locale/zh_CN";
import arEG from "antd/locale/ar_EG";
import { useState, useEffect, useLayoutEffect } from "react";
import { useLocation, useNavigationType, useParams } from "react-router-dom";
import { CHEMINS_SITE, URL_SITE } from "./configServer";
import { useTranslation } from "react-i18next";
import { langueDe, type CodeLangue } from "./langues";

/** Une page ouverte par un lien ou un bouton commence en haut ; « Retour » garde sa position. */
function HautDePage() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  useLayoutEffect(() => {
    if (type !== "POP") window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Textes des composants antd (calendriers, pagination, fenêtres…) dans la langue choisie.
const LOCALES_ANTD: Record<CodeLangue, Locale> = {
  fr: frFR,
  en: enUS,
  es: esES,
  de: deDE,
  zh: zhCN,
  ar: arEG,
};

/** Ancienne adresse d'une page du site public (favori, lien d'email) : on
 * renvoie vers la même page du site, devenu un projet séparé. */
const VersSite = () => {
  const { pathname, search, hash } = useLocation();
  useEffect(() => {
    window.location.replace(URL_SITE + pathname + search + hash);
  }, [pathname, search, hash]);
  return null;
};

const VersFicheArticle = () => {
  const { id } = useParams();
  return (
    <Navigate to={`/dashboard/products${id ? `?article=${id}` : ""}`} replace />
  );
};

const App = () => {
  const { i18n } = useTranslation();
  const langue = langueDe(i18n.language);
  const [primaryColor, setPrimaryColor] = useState(
    localStorage.getItem("theme_primary_color") || "#0F172A",
  );

  useEffect(() => {
    const handleThemeChange = () => {
      const newColor = localStorage.getItem("theme_primary_color") || "#0F172A";
      setPrimaryColor(newColor);
    };

    window.addEventListener("themeChange", handleThemeChange);
    return () => window.removeEventListener("themeChange", handleThemeChange);
  }, []);

  return (
    <ConfigProvider
      locale={LOCALES_ANTD[langue.code]}
      direction={langue.rtl ? "rtl" : "ltr"}
      theme={{
        token: {
          colorPrimary: primaryColor,
          colorTextBase: "#0F172A",
          borderRadius: 8,
          fontFamily:
            "'Poppins', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
        },
        components: {
          Button: {
            colorPrimary: primaryColor,
            colorPrimaryHover: `${primaryColor}cc`,
            borderRadius: 8,
            controlHeight: 40,
          },
          Input: {
            borderRadius: 8,
            controlHeight: 40,
          },

          Table: {
            rowSelectedBg: "#F5F3FF",
            rowSelectedHoverBg: "#EDE9FE",
          },
          Select: {
            optionSelectedBg: "#F5F3FF",
          },
        },
      }}
    >
      <AntdApp>
        {/* Confirmation « Se déconnecter ? » commune à toute l'application. */}
        <ConfirmationDeconnexion />
        <Router>
          <HautDePage />
          {/* Bandeau de support, annonce, écran de maintenance (voir Modules/Plateforme). */}
          <EnveloppePlateforme>
          <Routes>
            {/* ---------- Routes publiques ---------- */}
            {/* L'application commence à la connexion ; le site grand public
                (accueil, tarifs, inscription…) est un projet séparé : ../site. */}
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/login" element={<AuthentificationPage />} />
            {CHEMINS_SITE.map((chemin) => (
              <Route key={chemin} path={`${chemin}/*`} element={<VersSite />} />
            ))}
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route
              path="/resetpassword/:token"
              element={
                <ProtectedRoute requiresAuth={false}>
                  <ResetPassword />
                </ProtectedRoute>
              }
            />
            {/* Lien d'invitation : un nouveau compte choisit son mot de passe. */}
            <Route
              path="/definir-mot-de-passe/:token"
              element={
                <ProtectedRoute requiresAuth={false}>
                  <ResetPassword />
                </ProtectedRoute>
              }
            />

            {/* Retour de la page de paiement d'une recharge : vers Facturation, Crédit. */}
            <Route path="/dashboard/billing/credit" element={<RetourPaiement />} />

            {/* ---------- Routes protégées ---------- */}
            <Route
              path="/dashboard"
              element={
                <Secure>
                  <ProtectedRoute allowedRoles={["livreur", "gerant"]}>
                    {/* Même mise en page que l'admin (menu par sections, lecteur
                        de code-barre) ; Side.tsx affiche le menu du gérant. */}
                    <DashboardLayouts />
                  </ProtectedRoute>
                </Secure>
              }
            >
              <Route index element={<Navigate to="accueil" replace />} />
              <Route path="accueil" element={<AccueilAdmin />} />
              <Route path="home" element={<Adminsdashboard />} />
              {/* Ventes du gérant : mêmes écrans que l'admin et le manager
                  (venteRole.ts choisit ses routes serveur et son stock). */}
              <Route path="delivery">
                <Route index element={<OrderTableadmin />} />
                <Route
                  path="new-delivery"
                  element={<ProductSelectionadmin />}
                />
                <Route
                  path="new-delivery/client-selection"
                  element={<Configurattionadmin />}
                />
                <Route path="update/:id" element={<EditLivraisonFlow />} />
              </Route>
              {/* Stock du gérant (lecture seule) ; la fiche s'ouvre par ?article=… */}
              <Route path="products">
                <Route index element={<MonStock />} />
                <Route path="details/:id" element={<VersFicheArticle />} />
              </Route>
              {/* Clients du gérant : même écran que l'admin, limité à ses clients. */}
              <Route path="clients">
                <Route index element={<ClientAdmin />} />
                <Route
                  path="add-clients"
                  element={<AddClient onCancel={() => window.history.back()} />}
                />
              </Route>
<Route element={<EnLigneRequis />}>
              <Route path="ia">
                <Route index element={<AIChat />} />
              </Route>
</Route>
              <Route path="reports" element={<DeliveryReportPage />} />
              {/* Caissiers de la boutique du gérant : il les crée et suit leurs caisses. */}
              <Route path="caissiers" element={<CaissesAdmin />} />
              <Route path="caissiers/:id" element={<FicheCaissier />} />
<Route element={<EnLigneRequis />}>
              <Route
                path="caissiers/nouveau"
                element={<AjouterCaissierGerant />}
              />
</Route>
              <Route path="settings" element={<CompanyProfiles />} />
            </Route>

            <Route
              path="/admin/dashboard"
              element={
                <Secure>
                  <ProtectedRoute allowedRoles={["admin", "manager"]}>
                    <DashboardLayouts />
                  </ProtectedRoute>
                </Secure>
              }
            >
              <Route index element={<Navigate to="accueil" replace />} />
              <Route path="accueil" element={<AccueilAdmin />} />
              <Route path="home" element={<Adminsdashboard />} />
              <Route path="produits_approvisionnements">
                <Route index element={<Parents />} />
                <Route path="add_product" element={<AddProduct />} />
                <Route path="codes-barres" element={<PageCodesBarres />} />
                <Route path="fournisseurs" element={<PageFournisseurs />} />
                <Route path="categories" element={<PageCategories />} />
                <Route path="productselect" element={<ProductSelect />} />
                <Route
                  path="edit_approv/:id"
                  element={<EditApprovisionnement />}
                />
                <Route
                  path="add_product/productdetail/:id"
                  element={<ProductDetailAdmin />}
                />
                <Route path="edit/:id" element={<EditProduct />} />
              </Route>
              <Route path="deliverys">
                <Route index element={<OrderTableadmin />} />
                <Route path="develive" element={<ProductSelectionadmin />} />
                <Route
                  path="develive/clientselection"
                  element={<Configurattionadmin />}
                />
                <Route
                  path="detaillivrason/:id"
                  element={<LivraisonDetailsPage />}
                />
                <Route path="update/:id" element={<EditLivraisonFlow />} />
              </Route>
              <Route path="customers">
                <Route index element={<ClientAdmin />} />
                <Route
                  path="addusers"
                  element={<AddClient onCancel={() => window.history.back()} />}
                />
              </Route>
              <Route path="users">
                <Route index element={<Equipe />} />
<Route element={<EnLigneRequis />}>
                <Route path="addusersadmin" element={<AjouterMembre />} />
</Route>
              </Route>
              <Route path="parameter">
                <Route index element={<CompanyProfiles />} />
              </Route>
<Route element={<EnLigneRequis />}>
              <Route path="ia">
                <Route index element={<AIChat />} />
              </Route>
</Route>
              <Route path="reports" element={<DeliveryReportPage />} />
              <Route path="finance" element={<FinanceIndex />} />
              <Route path="charges" element={<Charges />} />
              <Route path="caisses" element={<CaissesAdmin />} />
              <Route path="caisses/:id" element={<FicheCaissier />} />
<Route element={<EnLigneRequis />}>
              <Route path="messages" element={<Messagerie />} />
              <Route path="support" element={<SupportAdmin />} />
              {ROUTES_FACTURATION}
</Route>
            </Route>

            {/* Caisse (rôle caissier) */}
            <Route
              path="/caisse"
              element={
                <Secure>
                  <ProtectedRoute allowedRoles={["caissier"]}>
                    <DashboardLayouts />
                  </ProtectedRoute>
                </Secure>
              }
            >
              {/* Mêmes écrans que l'admin : liste, choix des produits, vente finale. */}
              <Route index element={<Navigate to="ventes" replace />} />
              <Route
                path="vendre"
                element={<Navigate to="/caisse/ventes/nouvelle" replace />}
              />
              <Route path="ventes" element={<OrderTableadmin />} />
              <Route
                path="ventes/nouvelle"
                element={<ProductSelectionadmin />}
              />
              <Route
                path="ventes/nouvelle/clientselection"
                element={<Configurattionadmin />}
              />
              <Route path="session" element={<MaCaisse />} />
              <Route path="statistiques" element={<MesStatistiques />} />
              {/* Articles qu'il vend : détail, historique et numéros de série (sans prix d'achat). */}
              <Route path="articles" element={<MonStock />} />
              {/* Ses propres informations, ses préférences et sa sécurité. */}
              <Route path="parametres" element={<CompanyProfiles />} />
              <Route
                path="securite"
                element={
                  <Navigate to="/caisse/parametres?onglet=securite" replace />
                }
              />
<Route element={<EnLigneRequis />}>
              <Route path="ia" element={<AIChat />} />
</Route>
            </Route>

            {/* Superadmin Dashboard */}
            <Route
              path="/superadmin/dashboard"
              element={
                <Secure>
                  <ProtectedRoute allowedRoles={["staff"]}>
                    <DashboardLayoutes />
                  </ProtectedRoute>
                </Secure>
              }
            >
              <Route index element={<Navigate to="home" replace />} />
              <Route path="home" element={<Superadmindashboard />} />
              <Route path="magasin">
                <Route index element={<StoreManagement />} />
                <Route path="add_magasin" element={<NouveauMagasin />} />
                <Route path="update/:id" element={<EditMagasin />} />
                <Route path="view/:id" element={<ViewMagasin />} />
              </Route>
              <Route path="utilisateurs">
                <Route index element={<RecentStaffpapa />} />
                <Route
                  path="utilisateur"
                  element={
                    <AddUserpep onCancel={() => window.history.back()} />
                  }
                />
              </Route>
              <Route path="audit" element={<JournalAudit />} />
              <Route path="plateforme" element={<PagePlateforme />} />
              <Route path="abonnements" element={<PageAbonnements />} />
              <Route path="settingstaff" element={<StaffProfile />} />
              <Route path="messages" element={<MessagesContact />} />
              <Route path="assistant" element={<ConversationsAssistant />} />
              <Route
                path="support"
                element={<MessagerieSupport cote="staff" />}
              />
              <Route path="image-management">
                <Route index element={<ImageManagement />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
          </EnveloppePlateforme>
        </Router>
      </AntdApp>
    </ConfigProvider>
  );
};

export default App;
