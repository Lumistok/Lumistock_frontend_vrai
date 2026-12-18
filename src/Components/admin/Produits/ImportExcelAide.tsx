// Aide du bouton « Importer Excel » : les colonnes du fichier telles qu'elles
// doivent apparaître dans Excel (lettre de colonne, en-tête exact en ligne 1,
// exemple en ligne 2). La liste vient du serveur (GET /produits/import/colonnes),
// la même que celle qu'il utilise pour lire le fichier : elles ne peuvent pas diverger.
import { useEffect, useState } from "react";
import axios from "axios";
import { Download, FileSpreadsheet, FileUp } from "lucide-react";
import { getUrlServer } from "../../../configServer";

export interface ColonneImport {
  entete: string;
  cle: string;
  obligatoire: boolean;
  type: string;
  aide: string;
  exemple: string | number;
}

const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem("access_token") ?? ""}` });

let cache: ColonneImport[] | null = null;

export const useColonnesImport = () => {
  const [colonnes, setColonnes] = useState<ColonneImport[] | null>(cache);
  useEffect(() => {
    if (cache) return;
    axios
      .get<ColonneImport[]>(`${getUrlServer()}/produits/import/colonnes`, { headers: entetes() })
      .then(({ data }) => {
        cache = data;
        setColonnes(data);
      })
      .catch(() => setColonnes([]));
  }, []);
  return colonnes;
};

/** Télécharge le modèle Excel vide (en-têtes exacts + feuille « Mode d'emploi »). */
export const telechargerModeleImport = async () => {
  const r = await axios.get(`${getUrlServer()}/produits/import/modele`, { headers: entetes(), responseType: "blob" });
  const url = URL.createObjectURL(r.data as Blob);
  const lien = document.createElement("a");
  lien.href = url;
  lien.download = "modele_import_articles.xlsx";
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const lettre = (i: number) => String.fromCharCode(65 + i);

interface ImportExcelAideProps {
  /** Sur écran tactile : bouton pour choisir le fichier une fois l'aide lue. */
  onChoisirFichier?: () => void;
}

const ImportExcelAide = ({ onChoisirFichier }: ImportExcelAideProps) => {
  const colonnes = useColonnesImport();
  const [envoi, setEnvoi] = useState(false);

  if (colonnes === null) return <p className="m-0 p-2 text-xs text-slate-500">Chargement des colonnes…</p>;
  if (!colonnes.length) return <p className="m-0 p-2 text-xs text-red-600">Colonnes indisponibles : réessayez.</p>;

  return (
    <div className="w-[min(calc(100vw-3rem),620px)] text-sm">
      <p className="mb-2 text-xs leading-relaxed text-slate-600">
        Dans la <b>première ligne</b> de votre fichier, écrivez ces en-têtes <b>exactement</b>, dans cet ordre, puis un
        article par ligne. Les colonnes <span className="font-semibold text-purple-950">en violet foncé</span> sont
        obligatoires.
      </p>

      {/* Mini-feuille Excel */}
      <div className="max-w-full overflow-x-auto rounded-lg border border-slate-300">
        <table className="border-collapse text-[11px]">
          <thead>
            <tr className="bg-slate-100 text-slate-500">
              <th className="w-7 border border-slate-300 px-1 font-normal" />
              {colonnes.map((c, i) => (
                <th key={c.cle} className="border border-slate-300 px-2 py-0.5 text-center font-normal">{lettre(i)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-slate-300 bg-slate-100 px-1 text-center text-slate-500">1</td>
              {colonnes.map((c) => (
                <td key={c.cle} title={c.aide}
                  className={`whitespace-nowrap border border-slate-300 px-2 py-1 font-semibold text-white ${c.obligatoire ? "bg-purple-950" : "bg-purple-600"}`}>
                  {c.entete}
                </td>
              ))}
            </tr>
            <tr>
              <td className="border border-slate-300 bg-slate-100 px-1 text-center text-slate-500">2</td>
              {colonnes.map((c) => (
                <td key={c.cle} className={`whitespace-nowrap border border-slate-300 px-2 py-1 text-slate-600 ${c.type === "texte" ? "" : "text-right"}`}>
                  {String(c.exemple)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Détail des colonnes */}
      <ul className="mb-0 mt-3 grid grid-cols-1 gap-x-4 gap-y-1 pl-0 sm:max-h-44 sm:grid-cols-2 sm:overflow-y-auto">
        {colonnes.map((c, i) => (
          <li key={c.cle} className="flex list-none gap-1.5 text-[11px] leading-snug text-slate-600">
            <span className="font-mono text-slate-400">{lettre(i)}</span>
            <span>
              <b className="text-slate-800">{c.entete}</b>
              {c.obligatoire ? <span className="text-red-600"> *</span> : null} — {c.aide}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <span className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <FileSpreadsheet size={13} className="text-emerald-600" /> Un article déjà présent (même nom) est ignoré.
        </span>
        <button
          type="button"
          disabled={envoi}
          onClick={async () => {
            setEnvoi(true);
            try {
              await telechargerModeleImport();
            } finally {
              setEnvoi(false);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          <Download size={13} /> {envoi ? "Téléchargement…" : "Télécharger le modèle Excel"}
        </button>
      </div>

      {onChoisirFichier && (
        <button
          type="button"
          onClick={onChoisirFichier}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-[#3b1558] px-3 py-2.5 text-sm font-semibold text-white active:bg-[#5b2286]"
        >
          <FileUp size={16} /> Choisir le fichier Excel
        </button>
      )}
    </div>
  );
};

export default ImportExcelAide;
