import { useBt } from "./useBt";
import { useFormateurs } from "./format";

/** Formateurs + « environ X FCFA » dans la langue de l'interface. */
export const useMontants = () => {
  const f = useFormateurs();
  const bt = useBt();
  return {
    ...f,
    /** « environ 4 800 FCFA » (estimation au taux du jour), null sans taux. */
    environ: (micros: number, taux: number | null | undefined): string | null => {
      const s = f.fcfaDe(micros, taux);
      return s === null ? null : bt("billing.common.approx", { amount: f.iso(s) });
    },
  };
};
