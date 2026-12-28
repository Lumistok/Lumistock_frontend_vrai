// Une clé absente s'affiche telle quelle à l'écran (« admin.modals.payment.success »).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");
const LANGUES = ["fr", "en", "es", "de", "zh", "ar"];
type Arbre = { [cle: string]: unknown };

const json = (chemin: string) => JSON.parse(readFileSync(join(SRC, chemin), "utf8")) as Arbre;
const traductions = Object.fromEntries(
  LANGUES.map((l) => [
    l,
    { ...json(`locales/${l}/translation.json`), plateforme: json(`Modules/Plateforme/locales/${l}.json`) } as Arbre,
  ]),
);

const existe = (arbre: Arbre, cle: string): boolean => {
  const morceaux = cle.split(".");
  const feuille = morceaux.pop()!;
  const parent = morceaux.reduce<unknown>((o, m) => (o as Arbre | undefined)?.[m], arbre) as Arbre | undefined;
  return !!parent && typeof parent === "object" && ["", "_one", "_other"].some((s) => parent[feuille + s] !== undefined);
};

const fichiers = (dossier: string): string[] =>
  readdirSync(dossier).flatMap((nom) => {
    const chemin = join(dossier, nom);
    return statSync(chemin).isDirectory() ? fichiers(chemin) : /\.tsx?$/.test(nom) ? [chemin] : [];
  });

/** Fichiers réellement chargés par l'application (l'ancien code non importé est ignoré). */
const charges = (): string[] => {
  const tous = new Set(fichiers(SRC));
  const vus = new Set<string>();
  const pile = [join(SRC, "main.tsx")];
  while (pile.length) {
    const fichier = pile.pop()!;
    if (vus.has(fichier)) continue;
    vus.add(fichier);
    for (const [, cible] of readFileSync(fichier, "utf8").matchAll(/(?:from|import)\s*\(?\s*["']((?:\.|@\/)[^"']+)["']/g)) {
      const base = cible.startsWith("@/") ? join(SRC, cible.slice(2)) : join(fichier, "..", cible);
      const trouve = ["", ".tsx", ".ts", "/index.tsx", "/index.ts"].map((s) => join(base + s)).find((c) => tous.has(c));
      if (trouve) pile.push(trouve);
    }
  }
  return [...vus];
};

describe("traductions", () => {
  it("chaque clé utilisée sans texte par défaut existe dans les 6 langues", () => {
    const absentes: string[] = [];
    for (const fichier of charges()) {
      // t("a.b.c") seul : avec un second argument, le code fournit son texte par défaut ou ses variables.
      for (const [, , cle] of readFileSync(fichier, "utf8").matchAll(/(?<![\w.])t\(\s*(["'])([\w-]+(?:\.[\w-]+)+)\1\s*,?\s*\)/g)) {
        const langues = LANGUES.filter((l) => !existe(traductions[l], cle));
        if (langues.length) absentes.push(`${relative(SRC, fichier)} : ${cle} (${langues.join(", ")})`);
      }
    }
    expect(absentes).toEqual([]);
  });
});
