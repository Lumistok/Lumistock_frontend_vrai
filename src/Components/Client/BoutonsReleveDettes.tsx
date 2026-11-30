// Relevé des dettes d'un client (PDF, Excel, impression), depuis sa fiche :
// pour lui montrer chacune de ses dettes (d'avant Lumistock et ventes impayées),
// avec l'en-tête de l'entreprise.
import { useState } from "react";
import { App } from "antd";
import { FileSpreadsheet, FileText, Printer, ReceiptText } from "lucide-react";
import { exporterDettesClientExcel, exporterDettesClientPdf } from "./exportsClients";

const messageErreur = (e: unknown) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || "Le relevé n'a pas pu être préparé. Réessayez.";

export default function BoutonsReleveDettes({ clientId, nom }: { clientId: string; nom: string }) {
  const { message } = App.useApp();
  const [encours, setEncours] = useState<string | null>(null);

  const lancer = async (cle: string, action: () => Promise<unknown>) => {
    setEncours(cle);
    try {
      await action();
    } catch (e) {
      message.error(messageErreur(e));
    } finally {
      setEncours(null);
    }
  };

  const bouton = "flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold transition disabled:opacity-50";
  return (
    <section className="rounded-2xl border border-purple-100 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-50 text-purple-950"><ReceiptText size={16} /></span>
        <div className="min-w-0">
          <p className="text-sm font-bold text-purple-950">Relevé des dettes</p>
          <p className="text-xs text-slate-500">Chaque dette du client, avec l'en-tête de l'entreprise : à lui remettre ou envoyer.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!!encours} onClick={() => lancer("pdf", () => exporterDettesClientPdf(clientId, "download"))}
          className={`${bouton} border-red-200 text-red-700 hover:bg-red-50`}>
          <FileText size={15} /> {encours === "pdf" ? "Préparation…" : "PDF"}
        </button>
        <button type="button" disabled={!!encours} onClick={() => lancer("excel", () => exporterDettesClientExcel(clientId, nom))}
          className={`${bouton} border-emerald-200 text-emerald-700 hover:bg-emerald-50`}>
          <FileSpreadsheet size={15} /> {encours === "excel" ? "Préparation…" : "Excel"}
        </button>
        <button type="button" disabled={!!encours} onClick={() => lancer("print", () => exporterDettesClientPdf(clientId, "print"))}
          className={`${bouton} border-purple-200 text-purple-950 hover:bg-purple-50`}>
          <Printer size={15} /> {encours === "print" ? "Préparation…" : "Imprimer"}
        </button>
      </div>
    </section>
  );
}
