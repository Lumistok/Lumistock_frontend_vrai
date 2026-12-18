// Bandeau discret en haut de l'application, réservé à l'administrateur : essai
// presque fini (5 jours ou moins), paiement en retard ou abonnement expiré.
// Le manager et les autres rôles ne voient rien (et rien n'est demandé au serveur).
import React from "react";
import { Link, useLocation } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { useVueAbonnement } from "./hooks";
import { finDeGrace, joursRestants, sujetBandeau } from "./logique";
import { useBt } from "./useBt";
import { useFormateurs } from "./format";
import { BASE_FACTURATION } from "./ui";

const lireRole = () => {
  try {
    return localStorage.getItem("role");
  } catch {
    return null;
  }
};

export const BandeauAbonnement: React.FC = () => {
  const estAdmin = lireRole() === "admin";
  const bt = useBt();
  const f = useFormateurs();
  const { pathname } = useLocation();
  const vue = useVueAbonnement(estAdmin);
  if (!estAdmin) return null;
  const sub = vue.data?.subscription;
  const sujet = sujetBandeau(sub);
  // La page Abonnement dit déjà tout : pas de doublon.
  if (!sub || !sujet || pathname.startsWith(`${BASE_FACTURATION}/abonnement`)) return null;

  const texte =
    sujet === "trial"
      ? joursRestants(sub.current_period_end) === 0
        ? bt("billing.banner.trial_last")
        : bt("billing.banner.trial", { count: joursRestants(sub.current_period_end) })
      : sujet === "past_due"
        ? bt("billing.banner.past_due", { deadline: f.dateLongue(finDeGrace(sub)) })
        : bt("billing.banner.expired");
  const urgent = sujet !== "trial";

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-[13px] ${
        urgent ? "border-red-200 bg-red-50 text-red-900" : "border-amber-200 bg-amber-50 text-amber-900"
      }`}
    >
      <AlertTriangle size={15} className="shrink-0" />
      <span className="min-w-0 flex-1">{texte}</span>
      <Link to={`${BASE_FACTURATION}/abonnement`} className="shrink-0 font-semibold underline">
        {bt("billing.banner.link")}
      </Link>
    </div>
  );
};
