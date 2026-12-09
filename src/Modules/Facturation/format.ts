// Formateur unique des montants et dates de la facturation.
// Dollars : « 7,99 USD » (jusqu'à 6 décimales si le montant en micros l'exige,
// pour afficher exactement ce qui est débité). Francs : arrondi au franc
// supérieur, estimation au taux du jour (« environ 4 800 FCFA »).
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { langueDe } from "../../langues";
import { MICROS } from "./api";

const LOCALES: Record<string, string> = {
  fr: "fr-FR", // espace fine insécable entre les milliers
  en: "en-GB",
  es: "es-ES",
  de: "de-DE",
  zh: "zh-CN",
  ar: "ar-u-nu-latn", // chiffres occidentaux, comme les autres montants de l'application
};

/** Isole un texte de gauche à droite (montant) au milieu d'une phrase arabe. */
const LRI = "⁦";
const PDI = "⁩";

export const fcfaDepuisMicros = (micros: number, taux: number | null | undefined): number | null =>
  taux && taux > 0 ? Math.max(0, Math.ceil((micros / MICROS) * taux - 1e-7)) : null;

export interface Formateurs {
  /** Nombre dans la langue de l'interface (milliers, décimales). */
  nombre: (n: number, decimales?: { min: number; max: number }) => string;
  /** « 7,99 USD » */
  usd: (micros: number) => string;
  /** « 4 800 FCFA » : montant déjà en francs. */
  fcfa: (francs: number) => string;
  /** « 4 800 FCFA » converti depuis des micros de dollar, arrondi au franc supérieur ; null sans taux. */
  fcfaDe: (micros: number, taux: number | null | undefined) => string | null;
  /** Montant isolé pour une phrase (arabe : de gauche à droite). */
  iso: (s: string) => string;
  /** « 9 décembre 2026 » */
  dateLongue: (iso: string | null | undefined) => string;
  /** « 9 déc. 2026 » */
  dateCourte: (iso: string | null | undefined) => string;
  dateHeure: (iso: string | null | undefined) => string;
  rtl: boolean;
}

export const useFormateurs = (): Formateurs => {
  const { i18n } = useTranslation();
  const langue = langueDe(i18n.language);
  return useMemo(() => {
    const locale = LOCALES[langue.code] ?? "fr-FR";
    const fmt = (min: number, max: number) =>
      new Intl.NumberFormat(locale, { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: "always" as unknown as boolean });
    const usdFmt = fmt(2, 6);
    const entierFmt = fmt(0, 0);
    const iso = (s: string) => (langue.rtl ? `${LRI}${s}${PDI}` : s);
    const date = (style: "long" | "medium") => (valeur: string | null | undefined) => {
      if (!valeur) return "-";
      const d = new Date(valeur);
      return Number.isNaN(d.getTime()) ? "-" : new Intl.DateTimeFormat(locale, { dateStyle: style }).format(d);
    };
    return {
      nombre: (n, d) => (d ? fmt(d.min, d.max).format(n) : entierFmt.format(n)),
      usd: (micros) => `${usdFmt.format(micros / MICROS)} USD`,
      fcfa: (francs) => `${entierFmt.format(francs)} FCFA`,
      fcfaDe: (micros, taux) => {
        const f = fcfaDepuisMicros(micros, taux);
        return f === null ? null : `${entierFmt.format(f)} FCFA`;
      },
      iso,
      dateLongue: date("long"),
      dateCourte: date("medium"),
      dateHeure: (valeur) => {
        if (!valeur) return "-";
        const d = new Date(valeur);
        return Number.isNaN(d.getTime()) ? "-" : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(d);
      },
      rtl: langue.rtl,
    };
  }, [langue.code, langue.rtl]);
};
