import { describe, expect, it } from "vitest";
import { DetecteurScan, memeCode, PAUSE_MAX_MS, remettreChiffres, variantesDepuisTouches, variantesSaisie, type ToucheLue } from "./detecteur";

const AZERTY: Record<string, string> = { "1": "&", "2": "é", "3": '"', "4": "'", "5": "(", "6": "-", "7": "è", "8": "_", "9": "ç", "0": "à", "-": ")", A: "Q" };

/** Touches d'un lecteur QWERTY ; ecarts[i] = temps avant la touche i. */
const touches = (code: string, ecarts: number | number[] = 8, azerty = false): ToucheLue[] => {
  let t = 0;
  return [...code].map((c, i) => {
    t += Array.isArray(ecarts) ? ecarts[i] : ecarts;
    return {
      key: azerty ? AZERTY[c] ?? c : c,
      code: /\d/.test(c) ? `Digit${c}` : c === "-" ? "Minus" : `Key${c.toUpperCase()}`,
      shift: /[A-Z]/.test(c),
      t,
    };
  });
};
const lire = (liste: ToucheLue[], entree = true) => {
  const d = new DetecteurScan();
  liste.forEach((x) => d.ajouter(x));
  const t = liste[liste.length - 1].t;
  return entree ? d.terminer(t + 8) : d.terminerParDelai(t + PAUSE_MAX_MS + 1);
};

describe("DetecteurScan", () => {
  it("lit le code entier, zéros du début compris", () => {
    expect(lire(touches("0012345678905"))?.code).toBe("0012345678905");
    expect(lire(touches("0012345678905"), false)?.code).toBe("0012345678905");
  });

  it("ne coupe pas le code quand une touche arrive en retard", () => {
    for (const position of [1, 5, 12]) {
      const ecarts = Array(13).fill(8);
      ecarts[position] = 140;
      expect(lire(touches("6001087003142", ecarts))?.code).toBe("6001087003142");
    }
  });

  it("reconnaît un lecteur lent (55 ms par caractère)", () => {
    expect(lire(touches("6001087003142", 55))?.code).toBe("6001087003142");
  });

  it("ignore une frappe humaine", () => {
    expect(lire(touches("6001087003142", 90))).toBeNull();
    expect(lire(touches("SUCRE", [0, 90, 70, 110, 80]))).toBeNull();
    expect(lire(touches("RIZ"))).toBeNull();
  });
});

describe("clavier AZERTY, lecteur QWERTY", () => {
  it("remet en place chiffres, lettres et tiret", () => {
    expect(variantesDepuisTouches(touches("6001087003142", 8, true))[0]).toBe("6001087003142");
    expect(variantesDepuisTouches(touches("ABC-1234", 8, true))[0]).toBe("ABC-1234");
  });

  it("garde tel quel un code venant d'un lecteur bien réglé en AZERTY", () => {
    // « A-1 » : tiret = touche 6 sans Maj, 1 = touche 1 avec Maj.
    const liste: ToucheLue[] = [
      { key: "A", code: "KeyQ", shift: true, t: 0 },
      { key: "-", code: "Digit6", shift: false, t: 8 },
      { key: "1", code: "Digit1", shift: true, t: 16 },
    ];
    expect(variantesDepuisTouches(liste)[0]).toBe("A-1");
  });

  it("corrige un texte déjà écrit", () => {
    expect(remettreChiffres("-àà&à_èàà\"&'é")).toBe("6001087003142");
    expect(remettreChiffres("2024-001")).toBe("2024-001");
    expect(variantesSaisie("&é\"'")).toEqual(["&é\"'", "1234"]);
  });
});

it("memeCode : UPC-A et EAN-13 sont le même code, un code vide n'est jamais le même", () => {
  expect(memeCode("012345678905", "0012345678905")).toBe(true);
  expect(memeCode("6001087003142", "001087003142")).toBe(false);
  expect(memeCode(null, "")).toBe(false);
});
