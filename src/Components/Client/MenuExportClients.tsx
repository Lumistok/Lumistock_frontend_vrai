// Menu « Exporter » des clients : Excel, PDF ou impression, pour tous les clients
// ou seulement ceux qui ont des dettes. Admin, manager et gérant (ses clients).
import { useState } from "react";
import { App, Dropdown } from "antd";
import type { MenuProps } from "antd";
import { ChevronDown, FileDown, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { exporterClientsExcel, exporterClientsPdf, type ClientExport } from "./exportsClients";

interface Props {
  /** Clients chargés à l'écran (pour le PDF ; l'Excel est produit par le serveur). */
  clients: ClientExport[];
  /** Seulement les clients endettés (onglet « Dettes clients »). */
  dettesSeulement?: boolean;
}

const messageErreur = (e: unknown) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || "L'export n'a pas pu être préparé. Réessayez.";

export default function MenuExportClients({ clients, dettesSeulement = false }: Props) {
  const { message } = App.useApp();
  const [encours, setEncours] = useState(false);

  const lancer = async (action: () => Promise<unknown>, texte: string) => {
    const cle = "export-clients";
    setEncours(true);
    message.loading({ content: texte, key: cle });
    try {
      await action();
      message.success({ content: "Export prêt.", key: cle, duration: 2 });
    } catch (e) {
      message.error({ content: messageErreur(e), key: cle });
    } finally {
      setEncours(false);
    }
  };

  const groupe = (dettes: boolean, libelle: string): NonNullable<MenuProps["items"]>[number] => ({
    type: "group",
    label: libelle,
    children: [
      { key: `excel-${dettes}`, icon: <FileSpreadsheet size={15} className="text-emerald-700" />, label: "Excel (.xlsx)",
        onClick: () => lancer(() => exporterClientsExcel(dettes), "Préparation du fichier Excel…") },
      { key: `pdf-${dettes}`, icon: <FileText size={15} className="text-red-700" />, label: "PDF",
        onClick: () => lancer(() => exporterClientsPdf(clients, dettes, "download"), "Préparation du PDF…") },
      { key: `print-${dettes}`, icon: <Printer size={15} className="text-purple-900" />, label: "Imprimer",
        onClick: () => lancer(() => exporterClientsPdf(clients, dettes, "print"), "Préparation de l'impression…") },
    ],
  });

  const items: MenuProps["items"] = dettesSeulement
    ? [groupe(true, "Clients qui ont des dettes")]
    : [groupe(false, "Tous les clients"), { type: "divider" }, groupe(true, "Clients qui ont des dettes")];

  return (
    <Dropdown menu={{ items }} trigger={["click"]} disabled={encours}>
      <button
        type="button"
        className="group flex items-center gap-2 rounded-xl border border-purple-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#3b0764] shadow-sm transition-all duration-200 hover:bg-purple-50 disabled:opacity-60"
      >
        <FileDown className="h-4 w-4" />
        <span className="hidden sm:inline">{dettesSeulement ? "Exporter les dettes" : "Exporter"}</span>
        <ChevronDown className="h-4 w-4" />
      </button>
    </Dropdown>
  );
}
