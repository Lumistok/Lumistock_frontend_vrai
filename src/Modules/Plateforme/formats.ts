// Formats d'affichage des écrans staff (dates, dollars, minuteur) selon la langue de l'interface.
import { langueDe } from "../../langues";

export const formaterDateHeure = (iso: string | null | undefined, langue: string): string => {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat(langueDe(langue).intl, { dateStyle: "medium", timeStyle: "short" }).format(date);
};

export const formaterDate = (iso: string | null | undefined, langue: string): string => {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat(langueDe(langue).intl, { dateStyle: "medium" }).format(date);
};

export const microsVersUsd = (micros: number): number => micros / 1_000_000;
export const usdVersMicros = (usd: number): number => Math.round(usd * 1_000_000);

export const formaterUsd = (usd: number | null | undefined, langue: string): string =>
  usd === null || usd === undefined
    ? "-"
    : new Intl.NumberFormat(langueDe(langue).intl, { style: "currency", currency: "USD" }).format(usd);

export const formaterNombre = (n: number | null | undefined, langue: string): string =>
  n === null || n === undefined ? "-" : new Intl.NumberFormat(langueDe(langue).intl).format(n);

/** 1799 secondes -> « 29:59 » (chiffres occidentaux, lisibles dans toutes les langues). */
export const formaterMinuteur = (secondes: number): string => {
  const s = Math.max(0, Math.floor(secondes));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
};
