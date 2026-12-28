// Lecteur de code-barres simulé pour les tests : tape comme un clavier (keydown, puis texte
// dans le champ actif, puis Entrée), avec l'heure de frappe voulue.
import { act } from "react";

export interface Reglage {
  /** Clavier de l'ordinateur ; le lecteur, lui, est toujours réglé en QWERTY (réglage d'usine). */
  clavier?: "qwerty" | "azerty";
  /** Écart entre deux touches, en ms. */
  ecart?: number;
  /** Retard ajouté avant la touche n (page lente, Bluetooth). */
  retards?: Record<number, number>;
  /** Touches envoyées après le code. */
  fin?: string[];
}

const AZERTY: Record<string, string> = {
  "1": "&", "2": "é", "3": '"', "4": "'", "5": "(", "6": "-", "7": "è", "8": "_", "9": "ç", "0": "à", "-": ")",
  A: "Q", Q: "A", Z: "W", W: "Z",
};
const codeTouche = (c: string) => (/\d/.test(c) ? `Digit${c}` : c === "-" ? "Minus" : `Key${c.toUpperCase()}`);

let heure = 0;

const appuyer = (cible: Element, init: KeyboardEventInit) => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(e, "timeStamp", { value: heure });
  return cible.dispatchEvent(e);
};

const ecrire = (champ: HTMLInputElement | HTMLTextAreaElement, texte: string) => {
  const debut = champ.selectionStart ?? champ.value.length;
  const fin = champ.selectionEnd ?? champ.value.length;
  const proto = champ instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(champ, champ.value.slice(0, debut) + texte + champ.value.slice(fin));
  champ.setSelectionRange(debut + texte.length, debut + texte.length);
  champ.dispatchEvent(new Event("input", { bubbles: true }));
};

export const pause = (ms: number) => act(() => new Promise<void>((ok) => setTimeout(ok, ms)));

/** Scanne un code là où se trouve le curseur, puis laisse le temps à la page de réagir. */
export const scanner = async (code: string, { clavier = "qwerty", ecart = 8, retards = {}, fin = ["Enter"] }: Reglage = {}) => {
  // Le scan vient de finir quand la page traite ses touches : aucune heure n'est dans le futur.
  const retard = Object.values(retards).reduce((s, r) => s + r, 0);
  heure = performance.now() - ecart * (code.length + fin.length) - retard;
  for (const [i, c] of [...code].entries()) {
    heure += ecart + (retards[i] ?? 0);
    const cible = document.activeElement ?? document.body;
    const key = clavier === "azerty" ? AZERTY[c] ?? c : c;
    await act(async () => {
      const libre = appuyer(cible, { key, code: codeTouche(c), shiftKey: /[A-Z]/.test(c) });
      if (libre && (cible instanceof HTMLInputElement || cible instanceof HTMLTextAreaElement)) ecrire(cible, key);
    });
  }
  for (const touche of fin) {
    heure += ecart;
    const cible = document.activeElement ?? document.body;
    await act(async () => {
      const libre = appuyer(cible, { key: touche, code: touche, keyCode: touche === "Enter" ? 13 : 9 });
      // Comme un navigateur : Entrée dans un champ envoie le formulaire.
      if (libre && touche === "Enter" && cible instanceof HTMLInputElement) cible.form?.requestSubmit();
    });
  }
  await pause(650);
};
