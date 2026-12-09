// Routes de la facturation, branchées dans App.tsx sous /admin/dashboard.
// Réservées à l'administrateur du magasin : un manager est renvoyé à l'accueil.
import React, { lazy, Suspense } from "react";
import { Navigate, Route, useLocation } from "react-router-dom";
import { Spin } from "antd";
import ProtectedRoute from "../Authentification/ProtectedRoute";
import { BASE_FACTURATION } from "./ui";

const Abonnement = lazy(() => import("./Abonnement"));
const Credit = lazy(() => import("./Credit"));
const Factures = lazy(() => import("./Factures"));
const ParametresFacturation = lazy(() => import("./ParametresFacturation"));

const Admin: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ProtectedRoute allowedRoles={["admin"]}>
    <Suspense fallback={<div className="flex justify-center py-20"><Spin size="large" /></div>}>{children}</Suspense>
  </ProtectedRoute>
);

/** Adresse de retour de la page de paiement (/dashboard/billing/credit?topup=…) : renvoie vers la page Crédit. */
export const RetourPaiement: React.FC = () => {
  const { search } = useLocation();
  return <Navigate to={`${BASE_FACTURATION}/credit${search}`} replace />;
};

export const ROUTES_FACTURATION = (
  <Route path="facturation">
    <Route index element={<Navigate to="abonnement" replace />} />
    <Route path="abonnement" element={<Admin><Abonnement /></Admin>} />
    <Route path="credit" element={<Admin><Credit /></Admin>} />
    <Route path="factures" element={<Admin><Factures /></Admin>} />
    <Route path="parametres" element={<Admin><ParametresFacturation /></Admin>} />
  </Route>
);
