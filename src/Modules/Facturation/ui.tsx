// Éléments d'écran communs aux pages de facturation.
import React from "react";
import { NavLink } from "react-router-dom";
import { Alert, Button, Skeleton } from "antd";
import { CreditCard, FileText, ReceiptText, Settings2, Wallet } from "lucide-react";
import { EnteteRapport, PURPLE_950 } from "../Reports/ReportUi";
import { useBt } from "./useBt";

export const BASE_FACTURATION = "/admin/dashboard/facturation";

/** Fond blanc sur toute la zone de contenu (le layout est gris, avec une marge de p-6), comme les autres pages. */
export const PageFacturation: React.FC<{
  icone: React.ReactNode;
  titre: string;
  description: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}> = ({ icone, titre, description, actions, children }) => (
  <div className="-m-6 min-h-[calc(100%+3rem)] bg-white p-4 lg:p-6">
    <NavFacturation />
    <EnteteRapport icone={icone} titre={titre} description={description} actions={actions} />
    <div className="flex flex-col gap-4">{children}</div>
  </div>
);

/** Les quatre pages : sur téléphone le menu latéral est caché, ce rang reste à portée de pouce. */
const NavFacturation: React.FC = () => {
  const bt = useBt();
  const liens = [
    { chemin: "abonnement", libelle: bt("billing.menu.subscription"), icone: <Wallet size={15} /> },
    { chemin: "credit", libelle: bt("billing.menu.credit"), icone: <CreditCard size={15} /> },
    { chemin: "factures", libelle: bt("billing.menu.invoices"), icone: <ReceiptText size={15} /> },
    { chemin: "parametres", libelle: bt("billing.menu.settings"), icone: <Settings2 size={15} /> },
  ];
  return (
    <nav aria-label={bt("billing.menu.group")} className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide">
      {liens.map((l) => (
        <NavLink
          key={l.chemin}
          to={`${BASE_FACTURATION}/${l.chemin}`}
          className={({ isActive }) =>
            `flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors ${
              isActive ? "!text-white" : "border-slate-200 !text-slate-600 hover:bg-slate-50"
            }`
          }
          style={({ isActive }) => (isActive ? { backgroundColor: PURPLE_950, borderColor: PURPLE_950 } : undefined)}
        >
          {l.icone}
          {l.libelle}
        </NavLink>
      ))}
    </nav>
  );
};

export const Cadre: React.FC<{ titre?: React.ReactNode; actions?: React.ReactNode; className?: string; children: React.ReactNode }> = ({
  titre,
  actions,
  className = "",
  children,
}) => (
  <section className={`rounded-xl border border-slate-200 bg-white p-4 sm:p-5 ${className}`}>
    {(titre || actions) && (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {titre && <h3 className="m-0 text-base font-semibold text-purple-950">{titre}</h3>}
        {actions}
      </div>
    )}
    {children}
  </section>
);

/** Montant affiché de gauche à droite, sans retour à la ligne (même en arabe). */
export const Valeur: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = "" }) => (
  <span dir="ltr" className={`whitespace-nowrap ${className}`}>
    {children}
  </span>
);

/** Montant en USD avec, dessous ou à côté, l'estimation en FCFA. */
export const MontantUsd: React.FC<{ usd: string; approx: string | null; grand?: boolean; ligne?: boolean }> = ({
  usd,
  approx,
  grand,
  ligne,
}) => (
  <span className={ligne ? "inline-flex flex-wrap items-baseline gap-x-2" : "flex flex-col"}>
    <Valeur className={grand ? "text-2xl font-bold text-purple-950" : "font-semibold text-slate-900"}>{usd}</Valeur>
    {approx && <span className="text-xs text-slate-500">{approx}</span>}
  </span>
);

export const ChargementPage: React.FC = () => (
  <div className="flex flex-col gap-4" aria-busy="true">
    <Skeleton active paragraph={{ rows: 4 }} />
    <Skeleton active paragraph={{ rows: 3 }} />
  </div>
);

export const ErreurChargement: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => {
  const bt = useBt();
  return (
    <Alert
      type="error"
      showIcon
      message={message}
      action={
        <Button size="small" onClick={onRetry}>
          {bt("billing.common.retry")}
        </Button>
      }
    />
  );
};

export const Vide: React.FC<{ titre: string; texte?: string; action?: React.ReactNode }> = ({ titre, texte, action }) => (
  <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center">
    <FileText size={28} className="text-slate-400" />
    <p className="m-0 font-semibold text-slate-700">{titre}</p>
    {texte && <p className="m-0 max-w-md text-sm text-slate-500">{texte}</p>}
    {action}
  </div>
);
