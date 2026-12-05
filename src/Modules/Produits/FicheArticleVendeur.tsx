// Fiche d'un article pour le gérant et le caissier : détail, historique du stock qu'il
// vend et numéros de série. Mêmes informations que la fiche de l'admin, limitées à son
// stock et sans prix d'achat (le serveur ne les envoie pas).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Descriptions, Empty, Spin, Table, Tabs, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ChevronDown, ChevronRight, Package } from "lucide-react";
import { api, messageErreur } from "../../api/client";
import ImageArticle from "../../Components/ImageArticle";
import { formatMontant } from "../../Components/dashboard/theme";
import { useDeviseMagasin } from "../../devise";

export interface MouvementArticle {
  date: string | null; libelle: string; quantite: number; par: string | null; client: string | null;
  facture: string | null; conditionnement: string | null; motif: string | null;
}
interface EvenementNumero { date: string | null; libelle: string; par?: string | null; client?: string | null; motif?: string | null }
interface NumeroArticle {
  numero_serie: string; statut: string; statut_libelle: string; date_entree?: string | null; date_sortie?: string | null;
  historique: EvenementNumero[];
}
export interface FicheArticle {
  id: string; nom: string; description?: string | null; image?: string | null; unite?: string | null; prix: number;
  code_barre?: string | null; categorie?: string | null; seuil_alerte?: number | null; date_peremption?: string | null;
  conditionnements: { nom: string; facteur: number; prix?: number | null }[];
  portee: "boutique" | "magasin"; stock: number; valeur_vente: number;
  chiffres: { vendu_30_jours: number; derniere_vente: string | null; recu_total: number };
  historique: MouvementArticle[];
  numeros_serie: NumeroArticle[] | null;
}

const nombre = (n: number) => (Math.round((n || 0) * 100) / 100).toLocaleString("fr-FR");
const quand = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const jour = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "—");

const COULEUR_STATUT: Record<string, string> = { en_stock: "green", vendu: "blue", avarie: "red", retire: "default" };

function Chiffre({ libelle, valeur }: { libelle: string; valeur: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-100">
      <p className="text-[11px] text-slate-500">{libelle}</p>
      <p className="mt-0.5 font-bold tabular-nums text-slate-900">{valeur}</p>
    </div>
  );
}

function Numeros({ numeros }: { numeros: NumeroArticle[] }) {
  const [ouvert, setOuvert] = useState<string | null>(null);
  const enStock = numeros.filter((n) => n.statut === "en_stock").length;
  if (!numeros.length) return <Empty description="Aucun numéro de série enregistré." />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">{enStock} unité(s) en stock sur {numeros.length} numéro(s) enregistré(s).</p>
      <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-100">
        {numeros.map((n) => (
          <li key={n.numero_serie}>
            <button type="button" onClick={() => setOuvert(ouvert === n.numero_serie ? null : n.numero_serie)}
              className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-slate-50">
              <span className="flex min-w-0 items-center gap-2">
                {ouvert === n.numero_serie ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                <span className="truncate font-mono text-sm font-semibold text-slate-900">{n.numero_serie}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                {n.statut === "en_stock" ? `entré le ${jour(n.date_entree)}` : n.date_sortie ? `sorti le ${jour(n.date_sortie)}` : ""}
                <Tag color={COULEUR_STATUT[n.statut] ?? "default"} className="!m-0">{n.statut_libelle}</Tag>
              </span>
            </button>
            {ouvert === n.numero_serie && (
              <ol className="space-y-1.5 border-t border-slate-100 bg-slate-50/60 px-9 py-3 text-sm">
                {n.historique.length === 0 ? <li className="text-slate-500">Aucun événement.</li> : [...n.historique].reverse().map((e, i) => (
                  <li key={i}>
                    <span className="font-medium text-slate-800">{e.libelle}</span>
                    <span className="text-slate-500"> · {quand(e.date)}{e.client ? ` · client : ${e.client}` : ""}{e.par ? ` · par ${e.par}` : ""}</span>
                    {e.motif && <span className="block text-xs text-slate-500">« {e.motif} »</span>}
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function FicheArticleVendeur({ produitId, apresDetail }: { produitId: string; apresDetail?: React.ReactNode }) {
  const devise = useDeviseMagasin();
  const argent = (n: number) => formatMontant(n || 0, devise);
  const { data: f, isLoading, error } = useQuery({
    queryKey: ["fiche-article-vendeur", produitId],
    queryFn: async () => (await api.get<FicheArticle>(`/caisse/articles/${produitId}`)).data,
  });

  if (isLoading) return <div className="flex justify-center py-16"><Spin /></div>;
  if (error || !f) return <Empty description={messageErreur(error, "Impossible d'ouvrir cette fiche.")} />;

  const unite = f.unite || "u";
  const colonnes: ColumnsType<MouvementArticle> = [
    { title: "Date", key: "date", width: 150, render: (_, m) => <span className="whitespace-nowrap text-slate-600">{quand(m.date)}</span> },
    {
      title: "Mouvement", key: "libelle",
      render: (_, m) => (
        <span className="block min-w-[160px]">
          <span className="font-medium text-slate-900">{m.libelle}</span>
          {(m.client || m.facture) && (
            <span className="block text-xs text-slate-500">{m.client ? `client : ${m.client}` : ""}{m.client && m.facture ? " · " : ""}{m.facture ?? ""}</span>
          )}
          {m.motif && <span className="block text-xs text-slate-500">« {m.motif} »</span>}
        </span>
      ),
    },
    {
      title: "Quantité", key: "quantite", align: "right",
      render: (_, m) => (
        <span className={`whitespace-nowrap font-bold tabular-nums ${m.quantite >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
          {m.quantite >= 0 ? "+" : ""}{nombre(m.quantite)} {unite}
          {m.conditionnement && <span className="block text-[11px] font-normal text-slate-500">({m.conditionnement})</span>}
        </span>
      ),
    },
    { title: "Par", key: "par", render: (_, m) => <span className="text-slate-700">{m.par || "—"}</span> },
  ];

  const onglets = [
    {
      key: "detail", label: "Détails",
      children: (
        <div className="space-y-4">
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label="Catégorie">{f.categorie || "Non catégorisé"}</Descriptions.Item>
            <Descriptions.Item label="Prix de vente">{argent(f.prix)} / {unite}</Descriptions.Item>
            <Descriptions.Item label={f.portee === "boutique" ? "Stock de la boutique" : "Stock du magasin"}>{nombre(f.stock)} {unite}</Descriptions.Item>
            <Descriptions.Item label="Valeur à la vente">{argent(f.valeur_vente)}</Descriptions.Item>
            {f.seuil_alerte !== null && f.seuil_alerte !== undefined && <Descriptions.Item label="Seuil d'alerte">{nombre(f.seuil_alerte)} {unite}</Descriptions.Item>}
            {f.code_barre && <Descriptions.Item label="Code-barre">{f.code_barre}</Descriptions.Item>}
            {f.date_peremption && <Descriptions.Item label="Date de péremption">{jour(f.date_peremption)}</Descriptions.Item>}
            {f.description && <Descriptions.Item label="Description">{f.description}</Descriptions.Item>}
          </Descriptions>
          {f.conditionnements.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Conditionnements</p>
              <div className="flex flex-col gap-1.5">
                {f.conditionnements.map((c) => (
                  <div key={c.nom} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm">
                    <span className="flex items-center gap-2"><Package size={15} className="text-purple-950" />
                      <span className="font-semibold">{c.nom}</span><span className="text-xs text-slate-400">({c.facteur} {unite})</span></span>
                    <span className="font-bold text-purple-950">{argent(Number(c.prix) || c.facteur * f.prix)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {apresDetail}
        </div>
      ),
    },
    {
      key: "historique", label: `Historique (${f.historique.length})`,
      children: f.historique.length === 0 ? <Empty description="Aucun mouvement pour cet article." /> : (
        <Table rowKey={(_, i) => String(i)} dataSource={f.historique} columns={colonnes} size="small"
          pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }} scroll={{ x: "max-content" }} />
      ),
    },
    ...(f.numeros_serie ? [{ key: "series", label: "Numéros de série", children: <Numeros numeros={f.numeros_serie} /> }] : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-4">
        <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-slate-50 sm:h-32 sm:w-32">
          <ImageArticle src={f.image && f.image.startsWith("http") ? f.image : null} alt={f.nom} className="h-full w-full object-contain p-2" classeVide="h-full w-full" tailleIcone={40} />
        </div>
        <div className="grid flex-1 grid-cols-2 gap-2 self-start">
          <Chiffre libelle={f.portee === "boutique" ? "En stock (boutique)" : "En stock (magasin)"} valeur={`${nombre(f.stock)} ${unite}`} />
          <Chiffre libelle="Vendu sur 30 jours" valeur={`${nombre(f.chiffres.vendu_30_jours)} ${unite}`} />
          <Chiffre libelle="Dernière vente" valeur={f.chiffres.derniere_vente ? jour(f.chiffres.derniere_vente) : "—"} />
          <Chiffre libelle={f.portee === "boutique" ? "Reçu du magasin" : "Approvisionné"} valeur={`${nombre(f.chiffres.recu_total)} ${unite}`} />
        </div>
      </div>
      <Tabs defaultActiveKey="detail" items={onglets} />
    </div>
  );
}
