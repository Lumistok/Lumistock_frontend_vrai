// Après une vente : « Vente enregistrée » avec impression du ticket (tous les rôles).
// La page des ventes reçoit ?ticket=<id> à la fin du parcours de vente.
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { VenteCaisse } from "./api";
import { api } from "./api";
import type { EnteteTicket } from "./ticket";
import VenteTerminee from "./pos/VenteTerminee";
import { estCaissier } from "../../Components/admin/livaision/venteRole";

/** Le caissier lit sa vente et son contexte ; les autres rôles passent par /caisse/tickets. */
const chargerTicket = async (id: string, caissier: boolean): Promise<{ vente: VenteCaisse; ctx: EnteteTicket }> => {
  if (caissier) {
    const [vente, ctx] = await Promise.all([api.vente(id), api.contexte()]);
    return { vente, ctx };
  }
  const { vente, magasin, boutique } = await api.ticket(id);
  return { vente, ctx: { magasin, boutique } };
};

export default function TicketApresVente() {
  const [params, setParams] = useSearchParams();
  const id = params.get("ticket");
  const caissier = estCaissier();
  const [ticket, setTicket] = useState<{ vente: VenteCaisse; ctx: EnteteTicket } | null>(null);

  useEffect(() => {
    if (!id) return;
    let actif = true;
    chargerTicket(id, caissier)
      .then((t) => actif && setTicket(t))
      .catch(() => actif && setTicket(null));
    return () => {
      actif = false;
    };
  }, [id, caissier]);

  const fermer = () => {
    setTicket(null);
    params.delete("ticket");
    setParams(params, { replace: true });
  };

  if (!ticket) return null;
  return <VenteTerminee vente={ticket.vente} monnaie={0} ctx={ticket.ctx} onNouvelle={fermer} horsCaisse={!caissier} />;
}
