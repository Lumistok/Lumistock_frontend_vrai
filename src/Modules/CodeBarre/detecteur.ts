// Reconnaît un lecteur de code-barres « clavier » (USB, sans pilote).
//
// Un lecteur tape le code beaucoup plus vite qu'un humain (quelques ms par
// caractère) puis envoie Entrée. On juge la vitesse MOYENNE du code entier, pas chaque
// écart : un seul caractère en retard (ordinateur lent, page qui se redessine, Bluetooth)
// ne doit ni faire perdre le scan, ni surtout couper le début du code
// (« 6001087003142 » était lu « 001087003142 »).
//
// Piège des claviers AZERTY : un lecteur réglé en QWERTY (réglage d'usine) qui
// « tape » 6001234 sur un PC AZERTY produit « §àà&é"' ». On garde aussi la
// position physique des touches (event.code) pour retrouver le vrai code.

export interface ToucheLue {
  key: string;
  code: string;
  shift: boolean;
  t: number;
}

export interface ScanDetecte {
  /** Code tel qu'il a été reçu (ou reconstitué s'il était déformé). */
  code: string;
  /** Écritures possibles du code, à essayer dans l'ordre. */
  variantes: string[];
  /** Texte que le clavier a écrit, avant toute correction. */
  brut: string;
}

/** Écart maximal entre deux touches d'un même code ; au-delà, une nouvelle saisie commence. */
export const PAUSE_MAX_MS = 150;
/** Écart moyen maximal d'un lecteur. Une frappe humaine rapide dépasse 80 ms. */
export const MOYENNE_MAX_MS = 60;
const LONGUEUR_MIN = 4; // avec Entrée à la fin
const LONGUEUR_MIN_SANS_ENTREE = 6; // lecteurs réglés sans suffixe

// Caractère produit par chaque touche sur un clavier QWERTY : [normal, Maj].
const QWERTY: Record<string, [string, string]> = {
  Digit1: ["1", "!"], Digit2: ["2", "@"], Digit3: ["3", "#"], Digit4: ["4", "$"], Digit5: ["5", "%"],
  Digit6: ["6", "^"], Digit7: ["7", "&"], Digit8: ["8", "*"], Digit9: ["9", "("], Digit0: ["0", ")"],
  Minus: ["-", "_"], Equal: ["=", "+"], BracketLeft: ["[", "{"], BracketRight: ["]", "}"],
  Semicolon: [";", ":"], Quote: ["'", '"'], Backquote: ["`", "~"], Backslash: ["\\", "|"],
  Comma: [",", "<"], Period: [".", ">"], Slash: ["/", "?"], Space: [" ", " "],
  Numpad0: ["0", "0"], Numpad1: ["1", "1"], Numpad2: ["2", "2"], Numpad3: ["3", "3"], Numpad4: ["4", "4"],
  Numpad5: ["5", "5"], Numpad6: ["6", "6"], Numpad7: ["7", "7"], Numpad8: ["8", "8"], Numpad9: ["9", "9"],
  NumpadSubtract: ["-", "-"], NumpadAdd: ["+", "+"], NumpadDecimal: [".", "."], NumpadDivide: ["/", "/"],
  NumpadMultiply: ["*", "*"],
};
for (const lettre of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") QWERTY[`Key${lettre}`] = [lettre.toLowerCase(), lettre];

const caractereQwerty = (t: ToucheLue) => {
  const paire = QWERTY[t.code];
  return paire ? paire[t.shift ? 1 : 0] : t.key;
};

const chiffreDeLaTouche = (code: string) => {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
  return m ? m[1] : null;
};

/** Une touche de chiffre frappée sans Maj a écrit & é " ' ( è ç à : le lecteur est réglé en QWERTY,
 * le clavier de l'ordinateur en AZERTY. Un lecteur bien réglé en AZERTY frappe les chiffres avec Maj.
 * Le tiret et le « _ » ne prouvent rien : ils existent dans de vrais codes (« 2024-001 »). */
const lecteurQwertySurAzerty = (touches: ToucheLue[]) =>
  touches.some((t) => !t.shift && /^Digit\d$/.test(t.code) && /[&é"'(èçà]/.test(t.key)) &&
  !touches.some((t) => t.shift && /^\d$/.test(t.key));

/** Écritures possibles d'un code lu touche par touche. */
export const variantesDepuisTouches = (touches: ToucheLue[]): string[] => {
  const parCaractere = touches.map((t) => t.key).join("");
  const parPosition = touches.map(caractereQwerty).join("");
  const chiffres = touches.map((t) => chiffreDeLaTouche(t.code));
  const toutEnChiffres = chiffres.every((c) => c !== null) ? chiffres.join("") : null;
  const liste = [parCaractere, toutEnChiffres, parPosition].filter((v): v is string => !!v && v.trim().length > 0);
  // Code avec des lettres : « ABC1234 » devient « QBC&é"' » en AZERTY, on relit les positions.
  if (lecteurQwertySurAzerty(touches)) liste.unshift(parPosition);
  // Si le code reçu a été déformé par le clavier, l'écriture reconstituée passe devant.
  if (toutEnChiffres && !/^\d+$/.test(parCaractere)) liste.unshift(toutEnChiffres);
  return [...new Set(liste.map((v) => v.trim()))];
};

/** Touche qui peut faire partie d'un code (les touches mortes comme ^ comprises).
 *
 * Linux (IBus) fait passer les caractères accentués d'un champ de saisie par sa méthode de
 * saisie : sur un PC AZERTY, les chiffres 7, 0 et 9 d'un lecteur QWERTY (è, à, ç) arrivent
 * alors avec key = « Process » ou « Unidentified ». La touche physique (code) reste fiable. */
export const estToucheDeCode = (key: string, code: string) =>
  key.length === 1 || ((key === "Dead" || key === "Process" || key === "Unidentified") && code in QWERTY);

/** Caractère connu de la touche : à défaut (méthode de saisie), celui de sa position QWERTY. */
export const caractereDeLaTouche = (key: string, code: string, shift: boolean) =>
  key.length === 1 ? key : QWERTY[code]?.[shift ? 1 : 0] ?? key;

const CHIFFRES_AZERTY: Record<string, string> = { "&": "1", "é": "2", '"': "3", "'": "4", "(": "5", "-": "6", "è": "7", "_": "8", "ç": "9", "à": "0" };
// Caractères qui trahissent un lecteur QWERTY sur un clavier AZERTY (le tiret seul ne suffit pas : « 2024-001 »).
const MARQUES_AZERTY = /[&é"'(è_çà]/;

/** Texte d'un champ de code avec les chiffres déformés par l'AZERTY remis en chiffres.
 *
 * Mot par mot (espaces, virgules, points-virgules et retours à la ligne séparent plusieurs
 * numéros) : un mot n'est converti que s'il porte une marque AZERTY et ne contient alors
 * que des chiffres. « _(àààà(ç'_'( » devient « 850000594845 » ; « ABC-1 » ne change pas. */
export const remettreChiffres = (texte: string): string =>
  texte.split(/([\s,;]+)/).map((mot) => {
    if (!MARQUES_AZERTY.test(mot)) return mot;
    const chiffres = [...mot].map((c) => CHIFFRES_AZERTY[c] ?? c).join("");
    return /^\d+$/.test(chiffres) ? chiffres : mot;
  }).join("");

/** Variantes d'un code saisi à la main (ou collé). */
export const variantesSaisie = (texte: string): string[] => {
  const code = texte.trim();
  if (!code) return [];
  // Chiffres tapés sans Maj sur un clavier AZERTY : &é"'(-è_çà → 1234567890.
  const azerty: Record<string, string> = { "&": "1", "é": "2", '"': "3", "'": "4", "(": "5", "-": "6", "è": "7", "_": "8", "ç": "9", "à": "0" };
  const reconstitue = [...code].map((c) => azerty[c] ?? c).join("");
  return /^\d+$/.test(reconstitue) && reconstitue !== code ? [code, reconstitue] : [code];
};

/** Accumule les touches et dit quand elles forment un scan. */
export class DetecteurScan {
  private touches: ToucheLue[] = [];

  get enCours() {
    return this.touches.length;
  }

  /** Touche imprimable. Renvoie true si elle commence une nouvelle saisie. */
  ajouter(touche: ToucheLue): boolean {
    const derniere = this.touches[this.touches.length - 1];
    const nouvelle = !derniere || touche.t - derniere.t > PAUSE_MAX_MS;
    if (nouvelle) this.touches = [];
    this.touches.push(touche);
    return nouvelle;
  }

  /** Entrée ou Tab reçue : renvoie le scan, ou null si c'était une frappe humaine. */
  terminer(t: number): ScanDetecte | null {
    const derniere = this.touches[this.touches.length - 1];
    const ok = !!derniere && t - derniere.t <= PAUSE_MAX_MS;
    const scan = ok ? this.scan(LONGUEUR_MIN) : null;
    this.touches = [];
    return scan;
  }

  /** Plus rien depuis un moment : scan sans Entrée finale, si le code est assez long. */
  terminerParDelai(t: number): ScanDetecte | null {
    const derniere = this.touches[this.touches.length - 1];
    if (!derniere || t - derniere.t <= PAUSE_MAX_MS) return null;
    const scan = this.scan(LONGUEUR_MIN_SANS_ENTREE);
    this.touches = [];
    return scan;
  }

  vider() {
    this.touches = [];
  }

  /** Le code, si les touches sont assez nombreuses et assez rapprochées pour venir d'un lecteur. */
  private scan(longueurMin: number): ScanDetecte | null {
    const n = this.touches.length;
    if (n < longueurMin || (this.touches[n - 1].t - this.touches[0].t) / (n - 1) > MOYENNE_MAX_MS) return null;
    const variantes = variantesDepuisTouches(this.touches);
    return variantes.length ? { code: variantes[0], variantes, brut: this.touches.map((t) => t.key).join("") } : null;
  }
}

/** Deux écritures du même code : un UPC-A (12 chiffres) est un EAN-13 qui commence par 0. */
export const memeCode = (a?: string | null, b?: string | null) => {
  const cle = (c?: string | null) => (c ?? "").trim().replace(/^0(?=\d{12}$)/, "");
  return cle(a) !== "" && cle(a) === cle(b);
};
