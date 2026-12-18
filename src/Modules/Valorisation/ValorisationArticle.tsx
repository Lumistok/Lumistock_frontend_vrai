// Onglet « Valorisation » de la fiche article : méthode du magasin, coût
// d'achat calculé, valeur du stock et détail des lots d'achat.
import { Alert, Empty, Grid, List, Spin, Table, Tag } from "antd";
import dayjs from "dayjs";
import { formatMontant, useValorisation, type Lot } from "./api";

const EXPLICATION = {
  CMUP: "Le coût d'achat est la moyenne pondérée de tous les lots en stock. Il est recalculé à chaque approvisionnement ; une vente ne le change pas.",
  FIFO: "Premier entré, premier sorti : chaque vente consomme d'abord les lots les plus anciens. Le coût d'achat est celui des lots qui restent.",
  LIFO: "Dernier entré, premier sorti : chaque vente consomme d'abord les lots les plus récents. Le coût d'achat est celui des lots qui restent.",
};

/** Un chiffre clé : le montant passe à la ligne entier, jamais coupé. */
const Chiffre = ({ titre, valeur, devise }: { titre: string; valeur: string; devise: string }) => (
  <div className="min-w-0 rounded-xl border border-gray-100 bg-gray-50 px-3 py-2.5">
    <p className="mb-1 text-xs leading-snug text-gray-500">{titre}</p>
    <p className="mb-0 flex flex-wrap items-baseline gap-x-1 font-semibold leading-tight text-gray-800">
      <span className="whitespace-nowrap text-base sm:text-lg">{valeur}</span>
      <span className="text-xs font-normal text-gray-500">{devise}</span>
    </p>
  </div>
);

/** Montant de tableau : le nombre ne se coupe pas, la devise peut passer dessous. */
const Montant = ({ valeur, devise }: { valeur: number; devise: string }) => (
  <span>
    <span className="whitespace-nowrap">{formatMontant(valeur)}</span> <span className="text-xs text-gray-500">{devise}</span>
  </span>
);

const ValorisationArticle = ({ articleId, devise = "FCFA" }: { articleId: string; devise?: string }) => {
  const { data: v, isLoading, isError } = useValorisation(articleId);
  // Moins de 768 px : les lots s'affichent en cartes (6 colonnes ne tiennent pas).
  const tableauLisible = !!Grid.useBreakpoint().md;
  if (isLoading) return <div className="py-10 text-center"><Spin /></div>;
  if (isError || !v) return <Empty description="Valorisation indisponible" />;

  const colonnes = [
    { title: "Date d'entrée", dataIndex: "date", key: "date",
      render: (d: string) =>
        d ? (
          <>
            <div className="whitespace-nowrap">{dayjs(d).format("DD/MM/YYYY")}</div>
            <div className="text-xs text-gray-400">{dayjs(d).format("HH:mm")}</div>
          </>
        ) : "—" },
    { title: "Origine", dataIndex: "origine", key: "origine",
      render: (o: string) => <span className="capitalize">{o}</span> },
    { title: "Qté reçue", dataIndex: "quantite_initiale", key: "qi", align: "right" as const },
    { title: "Qté restante", dataIndex: "quantite_restante", key: "qr", align: "right" as const,
      render: (q: number) => (q > 0 ? <b>{q}</b> : <Tag>Épuisé</Tag>) },
    { title: "Coût unitaire", dataIndex: "prix_unitaire", key: "pu", align: "right" as const,
      render: (p: number) => <Montant valeur={p} devise={devise} /> },
    { title: "Valeur restante", key: "valeur", align: "right" as const,
      render: (_: unknown, l: Lot) => <Montant valeur={l.quantite_restante * l.prix_unitaire} devise={devise} /> },
  ];

  return (
    <div className="flex flex-col gap-4 py-2">
      <Alert type="info" showIcon message={v.methode_nom} description={EXPLICATION[v.methode]} />
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {/* Coût d'achat selon la méthode (celui de la prochaine unité vendue) ; la
            moyenne des lots restants donne la valeur du stock. En CMUP, les deux sont égaux. */}
        <Chiffre titre={`Coût d'achat (${v.methode})`} valeur={formatMontant(v.cout_prochaine_sortie)} devise={devise} />
        <Chiffre titre="Valeur du stock" valeur={formatMontant(v.valeur_stock)} devise={devise} />
        <Chiffre titre="Coût moyen du stock" valeur={formatMontant(v.cout_achat)} devise={devise} />
        <Chiffre titre="Dernier prix payé" valeur={formatMontant(v.dernier_prix_achat)} devise={devise} />
      </div>
      {!tableauLisible ? (
        <List
          dataSource={v.lots}
          rowKey="id"
          pagination={v.lots.length > 10 ? { pageSize: 10, size: "small", align: "center" } : false}
          locale={{ emptyText: "Aucun lot" }}
          renderItem={(l: Lot) => (
            <li className={`mb-2 rounded-xl border border-gray-100 bg-white p-3 text-sm shadow-sm ${l.quantite_restante > 0 ? "" : "opacity-50"}`}>
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 font-semibold capitalize text-gray-800">{l.origine}</span>
                <span className="whitespace-nowrap text-xs text-gray-500">
                  {l.date ? dayjs(l.date).format("DD/MM/YYYY HH:mm") : "—"}
                </span>
              </div>
              <dl className="mb-0 mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-gray-500">Qté reçue / restante</dt>
                <dd className="mb-0 text-right">
                  {l.quantite_initiale} / {l.quantite_restante > 0 ? <b>{l.quantite_restante}</b> : <Tag className="!me-0">Épuisé</Tag>}
                </dd>
                <dt className="text-gray-500">Coût unitaire</dt>
                <dd className="mb-0 text-right">{formatMontant(l.prix_unitaire)} {devise}</dd>
                <dt className="text-gray-500">Valeur restante</dt>
                <dd className="mb-0 text-right font-semibold">{formatMontant(l.quantite_restante * l.prix_unitaire)} {devise}</dd>
              </dl>
            </li>
          )}
        />
      ) : (
      <Table
        dataSource={v.lots}
        columns={colonnes}
        rowKey="id"
        size="small"
        pagination={{ pageSize: 10 }}
        rowClassName={(l: Lot) => (l.quantite_restante > 0 ? "" : "opacity-50")}
      />
      )}
    </div>
  );
};

export default ValorisationArticle;
