// Libellés de dates des graphiques.

/** Date locale d'un début d'intervalle : « 2026-12-09 » ou « 2026-12-09T14:00:00 » (heure du magasin). */
export const dateIntervalle = (debut: string) => new Date(debut.includes("T") ? debut : `${debut}T00:00:00`);

/** « 14 h » en français, « 2 PM » en anglais. */
export const heureCourte = (d: Date, locale: string) =>
  locale.startsWith("en") ? d.toLocaleTimeString(locale, { hour: "numeric" }) : `${d.getHours()} h`;

/** Libellé d'axe et titre d'infobulle pour un intervalle (heure, jour, semaine ou mois). */
export const libellesIntervalle = (debut: string, granularite: "heure" | "jour" | "semaine" | "mois", locale: string) => {
  const d = dateIntervalle(debut);
  if (granularite === "heure") {
    const fin = new Date(d.getTime() + 3600_000);
    return { axe: heureCourte(d, locale), titre: `${heureCourte(d, locale)} – ${heureCourte(fin, locale)}` };
  }
  if (granularite === "mois") {
    return { axe: d.toLocaleDateString(locale, { month: "short" }), titre: d.toLocaleDateString(locale, { month: "long", year: "numeric" }) };
  }
  const court = d.toLocaleDateString(locale, { day: "numeric", month: "short" });
  if (granularite === "semaine") return { axe: court, titre: `${locale.startsWith("en") ? "Week of" : "Semaine du"} ${d.toLocaleDateString(locale, { day: "numeric", month: "long" })}` };
  return { axe: court, titre: d.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" }) };
};
