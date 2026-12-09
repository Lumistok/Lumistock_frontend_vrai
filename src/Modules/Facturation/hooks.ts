// Données de la facturation avec React Query (aucun état conservé dans le navigateur).
// Les clés contiennent l'identifiant du magasin : deux comptes qui se suivent
// dans le même onglet ne partagent jamais leurs données.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  annulerAbonnement,
  changerDeForfait,
  creerRecharge,
  definirRenouvellementAuto,
  enregistrerProfilFacturation,
  getCredit,
  getDevisChangement,
  getFacture,
  getFactures,
  getForfaits,
  getProfilFacturation,
  getRecharge,
  getTauxChange,
  getVueAbonnement,
  reprendreAbonnement,
  souscrire,
  type CodePlan,
  type Periode,
  type ProfilFacturation,
  type VueAbonnement,
} from "./api";

const magasin = () => {
  try {
    return localStorage.getItem("magasin_id") || "";
  } catch {
    return "";
  }
};

/** Préfixe commun : invalider ["facturation"] relit tout. */
export const cle = (...parties: (string | number)[]) => ["facturation", magasin(), ...parties] as const;

export const useVueAbonnement = (actif = true) =>
  useQuery({ queryKey: cle("overview"), queryFn: getVueAbonnement, staleTime: 30_000, enabled: actif });

export const useForfaits = () => useQuery({ queryKey: cle("plans"), queryFn: getForfaits, staleTime: 5 * 60_000 });

export const useTauxChange = () => useQuery({ queryKey: cle("fx"), queryFn: getTauxChange, staleTime: 60_000 });

export const useDevisChangement = (plan: CodePlan, periode: Periode, actif: boolean) =>
  useQuery({
    queryKey: cle("quote", plan, periode),
    queryFn: () => getDevisChangement(plan, periode),
    enabled: actif,
    staleTime: 0,
    gcTime: 0,
  });

export const useCredit = (page: number, limite: number) =>
  useQuery({
    queryKey: cle("credit", page, limite),
    queryFn: () => getCredit(page, limite),
    placeholderData: (precedent) => precedent,
  });

/** Statut d'une recharge : relu toutes les 4 s tant qu'elle est en attente. */
export const useRecharge = (facture: string) =>
  useQuery({
    queryKey: cle("topup", facture),
    queryFn: () => getRecharge(facture),
    refetchInterval: (q) => (q.state.data && q.state.data.etat !== "pending" ? false : 4000),
    refetchIntervalInBackground: false,
    gcTime: 0,
  });

export const useFactures = () => useQuery({ queryKey: cle("invoices"), queryFn: getFactures });

export const useFacture = (id: string | null) =>
  useQuery({ queryKey: cle("invoice", id ?? ""), queryFn: () => getFacture(id as string), enabled: !!id });

export const useProfilFacturation = () => useQuery({ queryKey: cle("profile"), queryFn: getProfilFacturation });

/** Relit tout ce qui dépend du crédit ou de l'abonnement. */
export const useActualiserFacturation = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["facturation"] });
};

export const useCreerRecharge = () => useMutation({ mutationFn: (montant: number) => creerRecharge(montant) });

export const useSouscrire = () => {
  const actualiser = useActualiserFacturation();
  return useMutation({
    mutationFn: ({ plan, periode, mode }: { plan: CodePlan; periode: Periode; mode: "subscribe" | "upgrade" }) =>
      mode === "upgrade" ? changerDeForfait(plan, periode) : souscrire(plan, periode),
    onSuccess: actualiser,
  });
};

export const useAnnuler = () => {
  const actualiser = useActualiserFacturation();
  return useMutation({ mutationFn: annulerAbonnement, onSuccess: actualiser });
};

export const useReprendre = () => {
  const actualiser = useActualiserFacturation();
  return useMutation({ mutationFn: reprendreAbonnement, onSuccess: actualiser });
};

/** Interrupteur de renouvellement : appliqué tout de suite, annulé si le serveur refuse. */
export const useRenouvellementAuto = (surErreur: (err: unknown) => void) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (actif: boolean) => definirRenouvellementAuto(actif),
    onMutate: async (actif) => {
      await qc.cancelQueries({ queryKey: cle("overview") });
      const avant = qc.getQueryData<VueAbonnement>(cle("overview"));
      if (avant?.subscription) qc.setQueryData<VueAbonnement>(cle("overview"), { ...avant, subscription: { ...avant.subscription, auto_renew: actif } });
      return { avant };
    },
    onError: (err, _actif, contexte) => {
      if (contexte?.avant) qc.setQueryData(cle("overview"), contexte.avant);
      surErreur(err);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["facturation"] }),
  });
};

export const useEnregistrerProfil = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (profil: ProfilFacturation) => enregistrerProfilFacturation(profil),
    onSuccess: (profil) => {
      qc.setQueryData(cle("profile"), profil);
      qc.invalidateQueries({ queryKey: cle("overview") });
    },
  });
};
