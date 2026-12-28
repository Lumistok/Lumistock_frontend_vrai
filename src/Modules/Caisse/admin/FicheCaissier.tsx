// Fiche détaillée d'un caissier : identité, compte, activité, statistiques, ventes
// (avec le détail de chaque vente) et caisses. Admin et manager : tout caissier du
// magasin. Gérant : seulement les caissiers qu'il a créés (le serveur refuse les autres).
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { DatePicker, Drawer, Input, Select, Spin, Tabs } from "antd";
import type { Dayjs } from "dayjs";
import { ArrowLeft, Lock } from "lucide-react";
import PageTitle from "../../../Components/PageTitle";
import { Segment } from "../../../Components/dashboard/ui";
import type { Periode, SessionCaisse, VenteCaisse } from "../api";
import { api, argent, dateHeure, heure, messageErreur } from "../api";
import { Ecart, ResumeSessionCaisse } from "../MaCaisse";
import MesStatistiques from "../MesStatistiques";
import { estGerantConnecte } from "../../../espaceRole";
import { DetailSession } from "./CaissesAdmin";
import { localeIntl } from "../../../i18n";

const date = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(localeIntl(), { day: "numeric", month: "long", year: "numeric" }) : "—";

function Info({ libelle, valeur }: { libelle: string; valeur: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{libelle}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium text-slate-900">{valeur || "—"}</dd>
    </div>
  );
}

function Chiffre({ libelle, valeur, detail, alerte }: { libelle: string; valeur: React.ReactNode; detail?: string; alerte?: boolean }) {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-purple-100/70">
      <p className="text-xs text-slate-500">{libelle}</p>
      <p className={`mt-1 text-lg font-bold tabular-nums ${alerte ? "text-rose-700" : "text-slate-900"}`}>{valeur}</p>
      {detail && <p className="mt-0.5 text-xs text-slate-500">{detail}</p>}
    </div>
  );
}

function EtatVente({ v }: { v: VenteCaisse }) {
  if (v.annulee) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">Annulée</span>;
  if (v.reste > 0) return <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">Crédit</span>;
  return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">Payée</span>;
}

/** Détail complet d'une vente : articles, remises, TVA, paiements, annulation. */
function DetailVente({ vente, onFermer }: { vente: VenteCaisse | null; onFermer: () => void }) {
  return (
    <Drawer open={!!vente} onClose={onFermer} width={Math.min(620, window.innerWidth)} title={vente ? `Vente ${vente.numero}` : ""}>
      {vente && (
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-slate-500">{dateHeure(vente.date)} · client : <span className="font-medium text-slate-800">{vente.client.nom}</span>
              {vente.client.telephone && ` (${vente.client.telephone})`}</p>
            <EtatVente v={vente} />
          </div>
          <table className="w-full">
            <thead className="text-xs uppercase tracking-wider text-slate-500">
              <tr><th className="py-2 text-left font-semibold">Article</th><th className="py-2 text-right font-semibold">Qté</th>
                <th className="py-2 text-right font-semibold">Prix</th><th className="py-2 text-right font-semibold">Total</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {vente.lignes.map((l, i) => (
                <tr key={`${l.produit_id}-${i}`}>
                  <td className="py-2 pr-2">
                    <p className="font-medium text-slate-900">{l.nom}</p>
                    {l.conditionnement && <p className="text-xs text-slate-500">{l.quantite_conditionnement} × {l.conditionnement} de {l.facteur}</p>}
                    {l.numeros_serie?.length ? <p className="text-xs text-slate-500">N° de série : {l.numeros_serie.join(", ")}</p> : null}
                  </td>
                  <td className="py-2 text-right tabular-nums">{l.quantite}</td>
                  <td className="py-2 text-right tabular-nums">{argent(l.prix_unitaire)}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{argent(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="space-y-1.5 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
            {vente.total_reductions > 0 && (
              <>
                <div className="flex justify-between"><dt className="text-slate-500">Montant brut</dt><dd className="tabular-nums">{argent(vente.montant_brut)}</dd></div>
                {vente.reductions.map((r, i) => (
                  <div key={i} className="flex justify-between"><dt className="text-slate-500">{r.libelle}{r.motif ? ` (${r.motif})` : ""}</dt>
                    <dd className="tabular-nums text-rose-700">− {argent(r.montant)}</dd></div>
                ))}
              </>
            )}
            <div className="flex justify-between"><dt className="text-slate-500">Montant HT</dt><dd className="tabular-nums">{argent(vente.montant_ht)}</dd></div>
            {vente.appliquer_tva && (
              <div className="flex justify-between"><dt className="text-slate-500">TVA ({vente.taux_tva} %)</dt><dd className="tabular-nums">{argent(vente.montant_tva)}</dd></div>
            )}
            <div className="flex justify-between font-bold text-slate-900"><dt>Total</dt><dd className="tabular-nums">{argent(vente.montant_total)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Payé</dt><dd className="tabular-nums">{argent(vente.montant_paye)}</dd></div>
            {vente.credit_client_utilise > 0 && (
              <div className="flex justify-between"><dt className="text-slate-500">dont avoir du client utilisé</dt><dd className="tabular-nums">{argent(vente.credit_client_utilise)}</dd></div>
            )}
            {vente.reste > 0 && (
              <div className="flex justify-between font-semibold text-amber-800"><dt>Reste dû</dt><dd className="tabular-nums">{argent(vente.reste)}</dd></div>
            )}
          </dl>
          <div>
            <p className="mb-2 font-semibold text-slate-900">Paiements</p>
            {vente.paiements.length === 0 ? <p className="text-slate-500">Aucun paiement reçu.</p> : (
              <ul className="divide-y divide-slate-100">
                {vente.paiements.map((p, i) => (
                  <li key={i} className="flex justify-between py-2">
                    <span className="text-slate-700">{p.libelle}{p.date && <span className="ml-2 text-xs text-slate-400">{dateHeure(p.date)}</span>}</span>
                    <span className="font-semibold tabular-nums">{argent(p.montant)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {vente.annulee && vente.annulation && (
            <div className="rounded-2xl bg-rose-50 p-4 text-rose-900 ring-1 ring-rose-200">
              <p className="font-semibold">Vente annulée{vente.annulation.date ? ` le ${dateHeure(vente.annulation.date)}` : ""}</p>
              {vente.annulation.par_nom && <p className="text-xs">par {vente.annulation.par_nom}</p>}
              {vente.annulation.motif && <p className="mt-1 text-xs">Motif : « {vente.annulation.motif} »</p>}
              {!!vente.annulation.montant_rendu && <p className="mt-1 text-xs">Montant rendu : {argent(vente.annulation.montant_rendu)}</p>}
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}

const PERIODES_VENTES: { valeur: Periode; libelle: string }[] = [
  { valeur: "jour", libelle: "Aujourd'hui" },
  { valeur: "semaine", libelle: "Cette semaine" },
  { valeur: "mois", libelle: "Ce mois" },
  { valeur: "personnalisee", libelle: "Dates" },
];

function VentesDuCaissier({ id }: { id: string }) {
  const [periode, setPeriode] = useState<Periode>("jour");
  const [plage, setPlage] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [statut, setStatut] = useState<string | undefined>();
  const [recherche, setRecherche] = useState("");
  const [choisie, setChoisie] = useState<VenteCaisse | null>(null);
  const params = useMemo(() => ({
    periode, statut, q: recherche.trim() || undefined,
    ...(periode === "personnalisee" ? { debut: plage?.[0]?.format("YYYY-MM-DD"), fin: plage?.[1]?.format("YYYY-MM-DD") } : {}),
  }), [periode, plage, statut, recherche]);
  const pret = periode !== "personnalisee" || !!plage?.[0];
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["caisse", "admin", "fiche", id, "ventes", params],
    queryFn: () => api.ventesCaissier(id, params),
    enabled: pret,
    placeholderData: keepPreviousData,
  });
  const t = data?.totaux;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Segment libelle="Période" taille="md" valeur={periode} onChange={setPeriode} options={PERIODES_VENTES} />
          {periode === "personnalisee" && (
            <DatePicker.RangePicker value={plage} onChange={(v) => setPlage(v as [Dayjs | null, Dayjs | null] | null)} format="DD/MM/YYYY" />
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Select allowClear placeholder="Toutes les ventes" className="w-full sm:w-44" value={statut} onChange={setStatut}
            options={[{ value: "payee", label: "Payées" }, { value: "credit", label: "À crédit" }, { value: "annulee", label: "Annulées" }]} />
          <Input.Search allowClear placeholder="N°, client ou article" className="w-full sm:w-60" onSearch={setRecherche}
            onChange={(e) => !e.target.value && setRecherche("")} />
        </div>
      </div>

      {t && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Chiffre libelle="Ventes" valeur={t.ventes} />
          <Chiffre libelle="Chiffre d'affaires HT" valeur={argent(t.chiffre_affaires)} />
          <Chiffre libelle="Encaissé" valeur={argent(t.encaisse)} />
          <Chiffre libelle="Reste dû" valeur={argent(t.reste)} alerte={t.reste > 0} />
          <Chiffre libelle="Annulées" valeur={t.annulees} alerte={t.annulees > 0} />
        </div>
      )}

      <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-purple-100/70">
        {!pret ? (
          <p className="py-12 text-center text-sm text-slate-400">Choisissez les dates à afficher.</p>
        ) : isLoading ? (
          <div className="flex justify-center py-12"><Spin /></div>
        ) : (data?.ventes.length ?? 0) === 0 ? (
          <p className="py-12 text-center text-sm text-slate-400">Aucune vente sur cette sélection.</p>
        ) : (
          <div className={`overflow-x-auto scrollbar-hide ${isFetching ? "opacity-60" : ""}`}>
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 text-left font-semibold">N°</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Date</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Client</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Articles</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Total</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Payé</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Reste</th>
                  <th className="px-4 py-2.5 text-left font-semibold">État</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.ventes.map((v) => (
                  <tr key={v.id} onClick={() => setChoisie(v)} className={`cursor-pointer hover:bg-purple-50/50 ${v.annulee ? "text-slate-400" : ""}`}>
                    <td className="px-4 py-3 font-medium">{v.numero}</td>
                    <td className="px-4 py-3">{dateHeure(v.date)}</td>
                    <td className="max-w-[220px] truncate px-4 py-3">{v.client.nom}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{v.articles}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{argent(v.montant_total)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{argent(v.montant_paye)}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${v.reste > 0 && !v.annulee ? "font-semibold text-amber-800" : ""}`}>{argent(v.reste)}</td>
                    <td className="px-4 py-3"><EtatVente v={v} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <DetailVente vente={choisie} onFermer={() => setChoisie(null)} />
    </div>
  );
}

function CaissesDuCaissier({ id }: { id: string }) {
  const qc = useQueryClient();
  const [choisie, setChoisie] = useState<SessionCaisse | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["caisse", "admin", "sessions", { caissier_id: id }],
    queryFn: () => api.sessions({ caissier_id: id }),
  });
  const rafraichir = async () => {
    await qc.invalidateQueries({ queryKey: ["caisse", "admin"] });
    const maj = (await api.sessions({ caissier_id: id })).sessions.find((s) => s.id === choisie?.id);
    setChoisie(maj ?? null);
  };
  const t = data?.totaux;

  return (
    <div className="space-y-4">
      {t && (
        <p className="text-sm text-slate-500">
          {t.sessions} session{t.sessions > 1 ? "s" : ""} · {argent(t.chiffre_affaires)} vendus ·{" "}
          <span className={t.sessions_avec_ecart ? "font-semibold text-rose-700" : ""}>
            {t.sessions_avec_ecart} avec écart (total {argent(t.ecart_total)})
          </span>
        </p>
      )}
      <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-purple-100/70">
        {isLoading ? <div className="flex justify-center py-12"><Spin /></div>
          : (data?.sessions.length ?? 0) === 0 ? <p className="py-12 text-center text-sm text-slate-400">Aucune caisse ouverte pour l'instant.</p> : (
            <div className="overflow-x-auto scrollbar-hide">
              <table className="w-full min-w-[700px] text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold">Ouverture</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Fermeture</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Ventes</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Chiffre d'affaires</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Espèces attendues</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Compté</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Écart</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.sessions.map((s) => (
                    <tr key={s.id} onClick={() => setChoisie(s)} className="cursor-pointer hover:bg-purple-50/50">
                      <td className="px-4 py-3">{dateHeure(s.ouverte_le)}</td>
                      <td className="px-4 py-3">{s.fermee_le ? heure(s.fermee_le) : <span className="font-semibold text-emerald-700">En cours</span>}
                        {s.fermee_par && !s.fermee_par_caissier && <span className="ml-1 text-xs text-amber-700">(par {s.fermee_par})</span>}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{s.resume.ventes}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">{argent(s.resume.chiffre_affaires)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{argent(s.resume.especes_attendues)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{s.montant_compte === null ? "—" : argent(s.montant_compte)}</td>
                      <td className="px-4 py-3 text-right">{s.statut === "fermee" ? <Ecart ecart={s.ecart} /> : <span className="text-slate-400">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>
      <DetailSession session={choisie} onFermer={() => setChoisie(null)} onMaj={rafraichir} />
    </div>
  );
}

/** Caisse ouverte du caissier (en direct), sinon sa dernière caisse fermée. */
function CaisseEnCours({ id, session }: { id: string; session: SessionCaisse | null }) {
  const qc = useQueryClient();
  const [aFermer, setAFermer] = useState<SessionCaisse | null>(null);
  const derniere = useQuery({
    queryKey: ["caisse", "admin", "sessions", { caissier_id: id, statut: "fermee" }],
    queryFn: () => api.sessions({ caissier_id: id, statut: "fermee" }),
    enabled: !session,
  });
  const s = session ?? derniere.data?.sessions[0] ?? null;
  const rafraichir = async () => {
    setAFermer(null);
    await qc.invalidateQueries({ queryKey: ["caisse", "admin"] });
  };

  if (!session && derniere.isLoading) return <div className="flex justify-center py-12"><Spin /></div>;
  if (!s) return <p className="rounded-2xl bg-white py-12 text-center text-sm text-slate-400 ring-1 ring-purple-100/70">Ce caissier n'a encore jamais ouvert de caisse.</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-purple-100/70 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm">
          {session ? (
            <p className="font-semibold text-emerald-800">Caisse ouverte depuis le {dateHeure(s.ouverte_le)} · chiffres en direct</p>
          ) : (
            <p className="font-semibold text-slate-800">Caisse fermée · dernière caisse du {dateHeure(s.ouverte_le)} au {dateHeure(s.fermee_le)}</p>
          )}
          {s.note_ouverture && <p className="text-xs text-slate-500">Note d'ouverture : « {s.note_ouverture} »</p>}
          {!session && (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              Compté : {s.montant_compte === null ? "—" : argent(s.montant_compte)} · écart : <Ecart ecart={s.ecart} />
              {s.fermee_par && !s.fermee_par_caissier && <span className="text-amber-700">fermée par {s.fermee_par}</span>}
              {s.note_fermeture && <span>· « {s.note_fermeture} »</span>}
            </p>
          )}
        </div>
        {session && (
          <button onClick={() => setAFermer(session)}
            className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100">
            <Lock size={15} /> Fermer cette caisse
          </button>
        )}
      </div>
      <ResumeSessionCaisse s={s} />
      <DetailSession session={aFermer} onFermer={() => setAFermer(null)} onMaj={rafraichir} />
    </div>
  );
}

export default function FicheCaissier() {
  const { id = "" } = useParams();
  const retour = estGerantConnecte() ? "/dashboard/caissiers" : "/admin/dashboard/caisses";
  // Rafraîchie toutes les 30 s : la caisse en cours est suivie en direct.
  const { data: f, isLoading, error } = useQuery({
    queryKey: ["caisse", "admin", "fiche", id], queryFn: () => api.ficheCaissier(id), refetchInterval: 30_000,
  });
  const d = f?.depuis_creation;

  return (
    <>
      <PageTitle>{f ? `Caissier · ${f.nom}` : "Fiche du caissier"}</PageTitle>
      <div className="mx-auto w-full max-w-[1400px] space-y-6">
        <Link to={retour} className="inline-flex items-center gap-1.5 text-sm font-semibold !text-purple-900 hover:underline">
          <ArrowLeft size={16} /> Retour aux caisses
        </Link>

        {isLoading ? <div className="flex justify-center py-16"><Spin /></div> : error || !f || !d ? (
          <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-purple-100/70">
            {messageErreur(error, "Ce caissier est introuvable.")}
          </div>
        ) : (
          <>
            <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-purple-100/70 sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-center gap-4">
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-purple-950 text-lg font-bold text-white">
                    {f.nom.split(" ").map((m) => m[0]).join("").slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-xl font-bold text-slate-900">{f.nom}</h2>
                    <p className="truncate text-sm text-slate-500">Caissier{f.gerant ? ` · boutique de ${f.gerant.nom}` : ""}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${f.actif ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-slate-100 text-slate-500 ring-slate-200"}`}>
                    {f.actif ? "Compte actif" : "Compte désactivé"}
                  </span>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${f.session ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-slate-50 text-slate-500 ring-slate-200"}`}>
                    {f.session ? `Caisse ouverte depuis ${heure(f.session.ouverte_le)}` : "Caisse fermée"}
                  </span>
                </div>
              </div>
              <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 md:grid-cols-3 xl:grid-cols-6">
                <Info libelle="Email" valeur={f.email} />
                <Info libelle="Téléphone" valeur={f.telephone} />
                <Info libelle="Compte créé le" valeur={date(f.cree_le)} />
                <Info libelle="Dernière connexion" valeur={f.derniere_connexion ? dateHeure(f.derniere_connexion) : "Jamais connecté"} />
                <Info libelle="Première vente" valeur={date(d.premiere_vente)} />
                <Info libelle="Dernière vente" valeur={d.derniere_vente ? dateHeure(d.derniere_vente) : "—"} />
              </dl>
            </div>

            <div>
              <p className="mb-3 text-sm font-semibold text-slate-700">Depuis la création du compte</p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                <Chiffre libelle="Chiffre d'affaires HT" valeur={argent(d.chiffre_affaires)} detail={`${d.ventes} vente(s) · ${d.articles} article(s)`} />
                <Chiffre libelle="Encaissé" valeur={argent(d.encaisse)} />
                <Chiffre libelle="Reste dû par ses clients" valeur={argent(d.reste_du)} alerte={d.reste_du > 0} />
                <Chiffre libelle="Panier moyen" valeur={argent(d.panier_moyen)} detail={`aujourd'hui : ${f.aujourdhui.ventes} vente(s), ${argent(f.aujourdhui.chiffre_affaires)}`} />
                <Chiffre libelle="Ventes annulées" valeur={d.annulations} alerte={d.annulations > 0} />
                <Chiffre libelle="Écarts de caisse" valeur={argent(d.ecart_total)} alerte={d.sessions_avec_ecart > 0}
                  detail={`${d.sessions_avec_ecart} fermeture(s) avec écart sur ${d.sessions_fermees}`} />
              </div>
            </div>

            <Tabs
              defaultActiveKey="caisse"
              items={[
                { key: "caisse", label: f.session ? "Caisse en cours" : "Dernière caisse", children: <CaisseEnCours id={id} session={f.session} /> },
                { key: "statistiques", label: "Statistiques", children: <MesStatistiques caissierId={id} /> },
                { key: "ventes", label: "Ventes", children: <VentesDuCaissier id={id} /> },
                { key: "caisses", label: "Ouvertures et fermetures de caisse", children: <CaissesDuCaissier id={id} /> },
              ]}
            />
          </>
        )}
      </div>
    </>
  );
}
