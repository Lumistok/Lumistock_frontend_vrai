// Sécurité et activité : ce que dit le journal d'audit sur les dernières heures
// (connexions, échecs, comptes verrouillés, actions d'administration), les
// adresses aux échecs répétés et les derniers événements. Lien vers le journal complet.
import React, { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, KeyRound, LogIn, LogOut, ShieldAlert, ShieldCheck, Settings2, Lock, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import "../../../Modules/Plateforme/i18n";
import { lireResumeAudit } from "../../../Modules/Plateforme/api";
import type { LigneAudit } from "../../../Modules/Plateforme/types";
import { Carte, MessageVide, Segment, Squelette } from "../../dashboard/ui";
import { formatNombre } from "../../dashboard/theme";

const ALERTES = new Set(["auth.login_failed", "auth.login_blocked", "auth.locked", "auth.2fa_failed", "auth.login_refused"]);

const ROLES: Record<string, string> = {
  staff: "Staff", admin: "Admin", manager: "Manager", gerant: "Gérant", caissier: "Caissier", systeme: "Système",
};

/** Icône et teinte d'un événement : rouge pour une alerte, vert pour une connexion, violet sinon. */
const apparence = (action: string) => {
  if (ALERTES.has(action)) {
    const Icone = action === "auth.locked" ? Lock : ShieldAlert;
    return { icone: <Icone size={15} />, classe: "bg-red-50 text-red-700" };
  }
  if (action === "auth.login") return { icone: <LogIn size={15} />, classe: "bg-green-50 text-green-700" };
  if (action.startsWith("auth.logout")) return { icone: <LogOut size={15} />, classe: "bg-slate-100 text-slate-600" };
  if (action.startsWith("auth.")) return { icone: <KeyRound size={15} />, classe: "bg-purple-50 text-purple-900" };
  return { icone: <Settings2 size={15} />, classe: "bg-purple-50 text-purple-900" };
};

/** « à l'instant », « il y a 12 min », « il y a 3 h », sinon la date. */
const ilYa = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const minutes = Math.round((Date.now() - d.getTime()) / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  if (minutes < 24 * 60) return `il y a ${Math.round(minutes / 60)} h`;
  return d.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

/** Précision utile d'un événement (raison d'un refus, email tenté…), sans rien de secret. */
const RAISONS: Record<string, string> = {
  mot_de_passe: "mot de passe incorrect",
  compte_inconnu: "compte inexistant",
  compte_verrouille: "compte verrouillé",
  trop_de_tentatives_adresse: "trop de tentatives depuis cette adresse",
  trop_de_codes_2fa: "trop de codes essayés",
  compte_inactif: "compte inactif",
  magasin_inactif: "magasin inactif",
  magasin_introuvable: "magasin introuvable",
  maintenance: "plateforme en maintenance",
};
const precision = (ligne: LigneAudit) => {
  const d = (ligne.details && typeof ligne.details === "object" ? ligne.details : {}) as Record<string, unknown>;
  const morceaux: string[] = [];
  if (typeof d.raison === "string") morceaux.push(RAISONS[d.raison] ?? d.raison);
  if (typeof d.email === "string") morceaux.push(d.email);
  if (typeof d.en_tant_que === "string") morceaux.push("pendant une session de support");
  return morceaux.join(" · ");
};

const Chiffre: React.FC<{ libelle: string; valeur: number; detail?: string; alerte?: boolean }> = ({ libelle, valeur, detail, alerte }) => (
  <div className={`min-w-0 rounded-xl border p-3 ${alerte ? "border-red-100 bg-red-50/60" : "border-slate-100 bg-slate-50/60"}`}>
    <p className="text-xs leading-snug text-slate-500">{libelle}</p>
    <p className={`mt-1 text-xl font-bold tabular-nums ${alerte ? "text-red-700" : "text-slate-900"}`}>{formatNombre(valeur)}</p>
    {detail && <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{detail}</p>}
  </div>
);

const FENETRES = [
  { valeur: 24, libelle: "24 h" },
  { valeur: 168, libelle: "7 j" },
  { valeur: 720, libelle: "30 j" },
];

const SecuriteCard: React.FC = () => {
  const { t } = useTranslation();
  const [heures, setHeures] = useState(24);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["staff-audit-resume", heures],
    queryFn: () => lireResumeAudit(heures),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const libelle = (code: string) => t(`plateforme.audit.actions.${code}`, { defaultValue: code });
  const fenetre = FENETRES.find((f) => f.valeur === heures)!.libelle;

  return (
    <Carte
      titre="Sécurité et activité"
      sousTitre={`D'après le journal d'audit · ${heures === 24 ? "dernières 24 h" : `derniers ${fenetre}`} · mis à jour chaque minute`}
      icone={<ShieldCheck size={18} />}
      action={<Segment libelle="Fenêtre analysée" options={FENETRES} valeur={heures} onChange={setHeures} />}
    >
      {isError && !data ? (
        <div className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
          Impossible de lire le journal.{" "}
          <button type="button" onClick={() => refetch()} className="font-semibold underline">Réessayer</button>
        </div>
      ) : isLoading || !data ? (
        <Squelette hauteur={260} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Chiffre libelle="Connexions réussies" valeur={data.connexions} detail={`${formatNombre(data.comptes_connectes)} compte(s) différent(s)`} />
            <Chiffre libelle="Échecs de connexion" valeur={data.echecs} alerte={data.echecs > 0}
              detail={data.blocages ? `${formatNombre(data.blocages)} tentative(s) bloquée(s)` : "mot de passe ou code faux"} />
            <Chiffre libelle="Comptes verrouillés" valeur={data.verrouillages} alerte={data.verrouillages > 0} detail="après 5 échecs" />
            <Chiffre libelle="Actions d'administration" valeur={data.administration}
              detail={data.mots_de_passe ? `+ ${formatNombre(data.mots_de_passe)} mot(s) de passe changé(s)` : "magasins, comptes, abonnements"} />
          </div>

          {data.adresses_suspectes.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3" role="alert">
              <p className="flex items-center gap-2 text-sm font-semibold text-red-800">
                <ShieldAlert size={16} /> Échecs répétés depuis la même adresse
              </p>
              <ul className="mt-2 flex flex-col gap-1.5">
                {data.adresses_suspectes.map((a) => (
                  <li key={a.ip} className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
                    <Link to={`/superadmin/dashboard/audit?q=${encodeURIComponent(a.ip)}`} className="font-mono !text-red-800 hover:underline">{a.ip}</Link>
                    <span className="text-xs text-red-700">{formatNombre(a.echecs)} échec(s) · dernier {ilYa(a.dernier)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Derniers événements</p>
            {data.recents.length === 0 ? (
              <MessageVide texte="Aucun événement dans le journal." />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.recents.map((l) => {
                  const a = apparence(l.action);
                  const plus = precision(l);
                  return (
                    <li key={l.id} className="flex items-start gap-3 py-2.5">
                      <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${a.classe}`}>{a.icone}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-800">{libelle(l.action)}</p>
                        <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <UserRound size={11} /> {l.acteur_nom || "Inconnu"}
                            {l.acteur_role && <span className="text-slate-400">· {ROLES[l.acteur_role] ?? l.acteur_role}</span>}
                          </span>
                          {l.magasin_nom && <span>{l.magasin_nom}</span>}
                          {plus && <span className="break-all">{plus}</span>}
                          {l.ip && <span className="font-mono text-[11px] text-slate-400">{l.ip}</span>}
                        </p>
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-xs text-slate-500" title={l.created_at ?? ""}>{ilYa(l.created_at)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <Link to="/superadmin/dashboard/audit" className="inline-flex items-center gap-1 self-start text-sm font-semibold !text-purple-900 hover:underline">
            Ouvrir le journal complet <ChevronRight size={16} />
          </Link>
        </div>
      )}
    </Carte>
  );
};

export default SecuriteCard;
