/* Essai : la vraie fenêtre de détail d'une vente, avec des données fictives. */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { App, ConfigProvider } from "antd";
import "./index.css";
import "./antdReact19";
import i18n from "./i18n";
import { langueDe } from "./langues";
import { installerTraductionInterface } from "./traduction/interface";
import Apres from "./Components/admin/livaision/livraisonfinal/DeliveryDetailsModal";
import Avant from "./Components/admin/livaision/livraisonfinal/EssaiAvant";
import type { Order } from "./Components/admin/livaision/livraisonfinal/types";

installerTraductionInterface();
const q = new URLSearchParams(location.search);
const simple = {
  id: "ce42201b00000000000000aa", etat: "validee", client: { nom: "Client divers", telephone: "00000000", email: "autres@lumistock.com", ville: "N/A", quartier: "N/A" },
  date_commande: "2026-12-28T10:00:00", quantity: 24, statut_paiement: "payé", methode_paiement: "cash", paiements: [{ methode: "cash", montant: 8000 }],
  montant_total: 8000, montant_paye: 8000, montant_restant: 0, relicat: 0, retour: 0, ristourne: 0,
  produits: [{ nom: "Eau minérale 1,5 L", quantite: 20, prix: 300, unite: "pièce" }, { nom: "Savon", quantite: 4, prix: 500, unite: "pièce" }],
};
const long = {
  ...simple, id: "dd44bb880000000000000bbb", etat: "retour_partiel",
  client: { nom: "Établissements Ngo Mbarga et Fils, Distribution Générale", telephone: "+237 690 00 00 00", email: "comptabilite.fournisseurs@etablissements-ngo-mbarga-distribution.example", ville: "Yaoundé", quartier: "Nkolbisson, face au marché central" },
  quantity: 1250, statut_paiement: "partiellement payé", paiements: [{ methode: "cash", montant: 1 }, { methode: "om", montant: 1 }, { methode: "bancaire", montant: 1 }],
  montant_brut: 131500000, reductions: [{ type: "remise", libelle: "Remise commerciale", mode: "pourcentage", valeur: 5, motif: "Client fidèle depuis 2019", base: 131500000, montant: 6575000 }],
  montant_produits: 124925000, appliquer_tva: true, taux_tva: 19.25, montant_tva: 24048063, montant_total: 148973063, montant_paye: 100000000, montant_restant: 48973063, relicat: 1500000,
  abandon_en_attente: true, abandon_reste: { statut: "en_attente", montant: 48973063, demande_par_nom: "Gérant Essai", demande_le: "2026-12-28T10:00:00", motif: "Client en difficulté" }, retour: 250000,
  produits: [{ nom: "Riz parfumé long grain qualité supérieure, sac de 25 kg", quantite: 850, prix: 15000, unite: "sac", is_conditionne: true, conditionnement_nom: "Palette de quarante sacs filmée", facteur: 40 }, { nom: "Savon", quantite: 400, prix: 500, unite: "pièce" }],
  remboursements: [{ date: "2026-12-28T12:00:00", montant: 1250000, mode: "om", mode_libelle: "Orange Money", reference: "OM-ESSAI-0001", telephone: "+237 690 00 00 00", motif: "Sacs abîmés à la livraison", par_nom: "Admin Essai" }],
  retours: [{ id: "a1b2c3d4", created_at: "2026-12-28T11:00:00", motif: "Sacs abîmés à la livraison", produits: [{ nom: "Riz parfumé long grain qualité supérieure, sac de 25 kg", quantite: 3 }] }],
  notes: "Livrer avant midi, demander le magasinier à l'entrée de service.",
};
const F = q.get("v") === "avant" ? Avant : Apres;
export function Essai() {
  const [vente, setVente] = useState<Order | null>((q.get("cas") === "long" ? long : simple) as unknown as Order);
  return <F order={vente} onClose={() => { setVente(null); document.body.dataset.ferme = "oui"; }} />;
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ConfigProvider direction={langueDe(i18n.language).rtl ? "rtl" : "ltr"} theme={{
      token: { colorPrimary: "#0F172A", colorTextBase: "#0F172A", borderRadius: 8, fontFamily: "'Poppins', sans-serif" },
      components: { Button: { colorPrimary: "#0F172A", colorPrimaryHover: "#0F172Acc", borderRadius: 8, controlHeight: 40 } },
    }}><App><Essai /></App></ConfigProvider>
  </StrictMode>);
