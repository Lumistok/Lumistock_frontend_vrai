// Le gérant ajoute un caissier à SA boutique : même fiche que chez l'admin (Équipe ›
// Ajouter un membre › Caissier) — identité, coordonnées, adresse, poste, contact
// d'urgence, notes — avec l'aperçu du compte. Invitation envoyée par email.
import { useMemo, useState } from "react";
import { App, ConfigProvider } from "antd";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Mail, MapPin, Send, Store, UserPlus } from "lucide-react";
import PageTitle from "../../Components/PageTitle";
import AvatarWithPopover from "../../Components/super-admin/users.tsx/components/AvatarWithPopover";
import { Drapeau, nomPays, numeroInternational } from "../../Components/admin/livaision/livraisonfinal/TelephoneInternational";
import { useTvaMagasin } from "../../Components/admin/livaision/selectionproduct/Clients/tva";
import FormulaireMembre, { Section } from "../../Components/admin/equipe/FormulaireMembre";
import { ROLES, corpsDepuisForm, formVide, messageErreur, verifierForm } from "../../Components/admin/equipe/equipeApi";
import useCompteConnecte from "../../hooks/useCompteConnecte";
import { api } from "./api";

const PURPLE_950 = "#3b0764";
const RETOUR = "/dashboard/caissiers";
// Droits d'un caissier de boutique (il vend le stock du gérant, pas celui du magasin).
const DROITS = [
  "Vend le stock de votre boutique, au prix du catalogue",
  "Ouvre et ferme sa caisse ; vous suivez ses écarts",
  "Ne voit que ses propres ventes ; annule une erreur dans les 15 minutes",
];

export default function AjouterCaissierGerant() {
  const { message, notification } = App.useApp();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { tva } = useTvaMagasin();
  const { utilisateur } = useCompteConnecte();
  const equipe = useQuery({ queryKey: ["caisse", "admin", "caissiers"], queryFn: api.caissiers });
  const [valeurs, setValeurs] = useState(() => formVide((tva?.code as never) || undefined));
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const nom = `${valeurs.first_name} ${valeurs.name}`.trim();
  const telephone = useMemo(
    () => (valeurs.telephone.chiffres ? numeroInternational(valeurs.telephone.pays, valeurs.telephone.chiffres) : ""),
    [valeurs.telephone],
  );
  const boutique = (utilisateur as { boutique?: { nom?: string }; nom_boutique?: string } | null);
  const nomBoutique = boutique?.boutique?.nom || boutique?.nom_boutique || "Votre boutique";
  const plein = !!equipe.data && equipe.data.utilises >= equipe.data.limite;

  const enregistrer = async () => {
    const probleme = verifierForm(valeurs, "caissier");
    if (probleme) { setErreur(probleme); message.error(probleme); return; }
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await api.creerCaissierGerant(corpsDepuisForm(valeurs, "caissier") as never) as { message: string; invitation_envoyee?: boolean };
      qc.invalidateQueries({ queryKey: ["caisse", "admin"] });
      if (r?.invitation_envoyee === false) notification.warning({ message: r.message, duration: 8 });
      else notification.success({ message: "Caissier ajouté", description: `Une invitation a été envoyée à ${valeurs.email.trim()} pour choisir son mot de passe.` });
      navigate(RETOUR);
    } catch (e) {
      const texte = messageErreur(e, "Le compte n'a pas pu être créé.");
      setErreur(texte);
      message.error(texte);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <ConfigProvider theme={{ token: { colorPrimary: PURPLE_950, borderRadius: 10 } }}>
      <PageTitle>Ajouter un caissier</PageTitle>
      <div className="min-h-screen w-full bg-white p-4 pb-16 sm:p-6">
        {/* Fil d'Ariane */}
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm font-medium">
          <Link to={RETOUR} style={{ backgroundColor: PURPLE_950 }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold !text-white shadow-sm hover:opacity-90">
            <ArrowLeft size={14} /> Caissiers
          </Link>
          <span className="font-bold text-gray-300">›</span>
          <span className="rounded-xl bg-purple-100 px-3 py-1.5 text-xs font-semibold text-purple-950">Nouveau caissier</span>
        </div>

        {/* En-tête */}
        <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-purple-100 bg-gradient-to-br from-purple-50 to-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-md shadow-purple-950/20" style={{ backgroundColor: PURPLE_950 }}>
              <UserPlus size={22} />
            </span>
            <div>
              <h1 className="text-lg font-bold text-purple-950">Nouveau caissier</h1>
              <p className="text-xs text-slate-500">
                Aucun mot de passe à saisir : le caissier reçoit un lien par email pour choisir le sien.
              </p>
            </div>
          </div>
          {equipe.data && (
            <span className={`w-fit rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${plein ? "bg-red-50 text-red-700 ring-red-200" : "bg-slate-50 text-slate-600 ring-slate-200"}`}>
              Licence : {equipe.data.utilises} / {equipe.data.limite} caissiers
            </span>
          )}
        </div>

        {plein && (
          <div className="mb-5 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
            La licence du magasin est complète : demandez à l'administrateur de libérer une place ou d'augmenter la
            licence pour ajouter un caissier à votre boutique.
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Aperçu */}
          <div className="lg:order-2 lg:col-span-1">
            <div className="space-y-5 lg:sticky lg:top-4">
              <Section icone={<UserPlus size={18} />} titre="Aperçu" sousTitre="Ce que vous verrez dans vos caissiers">
                <div className="flex flex-col items-center rounded-xl bg-purple-50/50 px-4 py-6 text-center">
                  <AvatarWithPopover name={nom || "Nouveau caissier"} email={valeurs.email || null} size={72} />
                  <p className="mt-3 text-base font-bold text-slate-900">{nom || "Prénom Nom"}</p>
                  <span className={`mt-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${ROLES.caissier.badge}`}>{ROLES.caissier.libelle}</span>
                  {valeurs.fonction && <p className="mt-2 text-xs text-slate-500">{valeurs.fonction}</p>}
                  <div className="mt-4 w-full space-y-2 text-left text-sm text-slate-600">
                    <p className="flex items-center gap-2 truncate"><Mail size={14} className="shrink-0 text-purple-700" /> {valeurs.email || "Email"}</p>
                    <p className="flex items-center gap-2"><Drapeau code={valeurs.telephone.pays} /> {telephone || "Téléphone"}</p>
                    <p className="flex items-center gap-2 truncate"><MapPin size={14} className="shrink-0 text-purple-700" />
                      {[valeurs.quartier, valeurs.ville, nomPays(valeurs.telephone.pays)].filter(Boolean).join(", ")}</p>
                    <p className="flex items-center gap-2 truncate"><Store size={14} className="shrink-0 text-purple-700" /> {nomBoutique}</p>
                  </div>
                </div>
                <ul className="mt-4 space-y-1.5">
                  {DROITS.map((d) => (
                    <li key={d} className="flex items-start gap-2 text-xs text-slate-600"><Check size={14} className="mt-0.5 shrink-0 text-emerald-600" /> {d}</li>
                  ))}
                </ul>
              </Section>
            </div>
          </div>

          {/* Fiche : la même que chez l'admin */}
          <div className="space-y-5 lg:order-1 lg:col-span-2">
            <FormulaireMembre role="caissier" valeurs={valeurs} onChange={setValeurs} disabled={envoi || plein} />
            {erreur && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{erreur}</div>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Link to={RETOUR}
                className="rounded-xl border border-purple-200 px-5 py-2.5 text-center text-sm font-semibold !text-purple-950 hover:bg-purple-50">
                Annuler
              </Link>
              <button type="button" onClick={enregistrer} disabled={envoi || plein} style={{ backgroundColor: PURPLE_950 }}
                className="flex items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-md shadow-purple-950/20 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60">
                {envoi ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" /> : <Send size={16} />}
                Créer le compte et envoyer l'invitation
              </button>
            </div>
          </div>
        </div>
      </div>
    </ConfigProvider>
  );
}
