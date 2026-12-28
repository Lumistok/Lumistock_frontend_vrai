// Lecteur de code-barres : écoute globale du clavier, état de connexion et
// distribution des scans à l'écran ouvert (vente, codes-barres, fiche produit…).
//
// - Un écran s'abonne avec useScanCodeBarre(gestionnaire) ; le dernier abonné reçoit le scan.
// - Un champ marqué data-saisie-code-barre garde la frappe pour lui (formulaire produit,
//   numéros de série) : le scan y est tapé normalement, sans être intercepté. Avec la valeur
//   « unique », le champ ne contient qu'un code : un nouveau scan remplace le précédent.
// - Si le scan arrive dans un autre champ (recherche client, quantité…) alors qu'un écran
//   attend les scans, les caractères tapés par le lecteur sont retirés du champ. Sinon
//   (ex. recherche d'articles), le code va dans le champ.
// - Dans tous les cas, le champ reçoit le code reconstitué : un lecteur réglé en QWERTY
//   sur un clavier AZERTY tape « &é"'(-è_çà » au lieu de « 1234567890 » (voir detecteur.ts).
//
// Connexion : un lecteur se présente comme un clavier, une page web ne voit donc pas
// son branchement. Le message « Lecteur connecté » s'affiche au premier scan reconnu.
// Dans l'application de bureau (Electron), le branchement USB est signalé par le pont
// window.lumistokBureau (ou l'évènement window « lumistok:lecteur ») : voir electron/lecteur-usb.cjs.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { App } from "antd";
import { caractereDeLaTouche, DetecteurScan, estToucheDeCode, PAUSE_MAX_MS, remettreChiffres, type ScanDetecte } from "./detecteur";

export type EtatLecteur = "attente" | "connecte" | "deconnecte";
export type GestionnaireScan = (scan: ScanDetecte) => void;

interface ContexteLecteur {
  etat: EtatLecteur;
  nom: string | null;
  dernierCode: string | null;
  abonner: (gestionnaire: GestionnaireScan) => () => void;
}

const Contexte = createContext<ContexteLecteur | null>(null);
const CLE_SESSION = "lecteur_code_barre_connecte";
const ATTENTE_MAX_MS = 2500;
// Laisse à la méthode de saisie (IBus) le temps de livrer ses derniers caractères.
const DELAI_SAISIE_MS = 300;
// Certains lecteurs envoient deux fins de ligne (CR + LF) : la seconde ne doit rien valider.
const DOUBLE_ENTREE_MS = 300;
export const EVENEMENT_LECTEUR = "lumistok:lecteur";

interface DetailLecteur {
  connecte: boolean;
  nom?: string;
}
interface PontBureau {
  etatLecteur?: () => Promise<DetailLecteur | null>;
  surLecteur?: (rappel: (detail: DetailLecteur) => void) => void | (() => void);
}

const lireSession = () => {
  try {
    return sessionStorage.getItem(CLE_SESSION) === "1";
  } catch {
    return false;
  }
};
const ecrireSession = (connecte: boolean) => {
  try {
    if (connecte) sessionStorage.setItem(CLE_SESSION, "1");
    else sessionStorage.removeItem(CLE_SESSION);
  } catch {
    /* stockage indisponible */
  }
};

type ChampTexte = HTMLInputElement | HTMLTextAreaElement;
const estChampTexte = (el: EventTarget | null): el is ChampTexte =>
  (el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "file"].includes(el.type)) ||
  el instanceof HTMLTextAreaElement;

const champReserve = (el: EventTarget | null) =>
  el instanceof Element && !!el.closest("[data-saisie-code-barre]");

const champUnique = (el: Element) => !!el.closest('[data-saisie-code-barre="unique"]');

/** Texte de part et d'autre de la sélection : ce qui reste du champ autour de la frappe à venir. */
const autourDuCurseur = (champ: ChampTexte): [string, string] => {
  let debut: number | null = null, fin: number | null = null;
  try {
    ({ selectionStart: debut, selectionEnd: fin } = champ);
  } catch {
    /* type de champ sans sélection */
  }
  return [champ.value.slice(0, debut ?? champ.value.length), champ.value.slice(fin ?? champ.value.length)];
};

// Heure de la frappe, pas de son traitement : quand la page est occupée à se redessiner, les
// touches attendent leur tour et sembleraient tapées lentement.
const heureDe = (e: Event) => (e.timeStamp > 0 ? e.timeStamp : performance.now());

// Remet la valeur d'un champ contrôlé par React (le setter natif + évènement input).
const remettreValeur = (champ: ChampTexte, valeur: string) => {
  const proto = champ instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(champ, valeur);
  champ.dispatchEvent(new Event("input", { bubbles: true }));
};

export const LecteurCodeBarreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { notification, message } = App.useApp();
  const [etat, setEtat] = useState<EtatLecteur>(() => (lireSession() ? "connecte" : "attente"));
  const [nom, setNom] = useState<string | null>(null);
  const [dernierCode, setDernierCode] = useState<string | null>(null);
  const abonnes = useRef<GestionnaireScan[]>([]);
  const enAttente = useRef<ScanDetecte[]>([]);
  const etatRef = useRef(etat);
  etatRef.current = etat;

  const annoncerConnexion = useCallback(
    (nomLecteur?: string | null) => {
      if (etatRef.current !== "connecte") {
        notification.success({
          key: "lecteur-code-barre",
          message: "Lecteur de code-barre connecté avec succès",
          description: nomLecteur
            ? `${nomLecteur} est prêt. Scannez un article pour l'ajouter à la vente.`
            : "Scannez un article pour l'ajouter à la vente.",
          placement: "topRight",
          duration: 4,
        });
      }
      ecrireSession(true);
      setEtat("connecte");
      if (nomLecteur) setNom(nomLecteur);
    },
    [notification],
  );

  // Application de bureau : branchement / débranchement USB.
  useEffect(() => {
    const traiter = (detail?: DetailLecteur | null) => {
      if (!detail) return;
      if (detail.connecte) annoncerConnexion(detail.nom ?? null);
      else {
        ecrireSession(false);
        setEtat("deconnecte");
        notification.warning({
          key: "lecteur-code-barre",
          message: "Lecteur de code-barre déconnecté",
          description: "Rebranchez le câble USB du lecteur pour continuer à scanner.",
          placement: "topRight",
          duration: 6,
        });
      }
    };
    const surEvenement = (e: Event) => traiter((e as CustomEvent<DetailLecteur>).detail);
    window.addEventListener(EVENEMENT_LECTEUR, surEvenement);
    // Pont exposé par le preload Electron (electron/lecteur-usb.cjs).
    const pont = (window as unknown as { lumistokBureau?: PontBureau }).lumistokBureau;
    let actif = true;
    pont?.etatLecteur?.().then((d) => actif && d?.connecte && traiter(d)).catch(() => undefined);
    const arreter = pont?.surLecteur?.((d) => actif && traiter(d));
    return () => {
      actif = false;
      window.removeEventListener(EVENEMENT_LECTEUR, surEvenement);
      if (typeof arreter === "function") arreter();
    };
  }, [annoncerConnexion, notification]);

  // Écoute du clavier (phase de capture : avant les champs et les formulaires).
  useEffect(() => {
    const detecteur = new DetecteurScan();
    let champ: ChampTexte | null = null;
    let valeurAvant = "";
    let autour: [string, string] = ["", ""];
    let finDuScan = -Infinity;
    let minuteur: number | undefined;

    // Remet en chiffres le texte d'un champ, tout de suite puis une fois les caractères
    // en retard arrivés (méthode de saisie).
    const corrigerChamp = (cibleChamp: ChampTexte, ensuite?: () => void) => {
      const corriger = () => {
        const propre = remettreChiffres(cibleChamp.value);
        if (propre !== cibleChamp.value) remettreValeur(cibleChamp, propre);
      };
      corriger();
      window.setTimeout(() => {
        corriger();
        ensuite?.();
      }, DELAI_SAISIE_MS);
    };

    // Ne touche qu'à ce que le lecteur vient d'écrire entre avant et apres. Si le texte est
    // exactement celui des touches lues, il prend l'écriture reconstituée (lettres comprises).
    const rangerScan = (cibleChamp: ChampTexte, scan: ScanDetecte, [avant, apres]: [string, string]) => {
      const texte = cibleChamp.value;
      if (texte.length < avant.length + apres.length || !texte.startsWith(avant) || !texte.endsWith(apres)) return;
      const lu = texte.slice(avant.length, texte.length - apres.length);
      const propre = lu === scan.brut ? scan.code : lu;
      const nouveau = champUnique(cibleChamp) ? propre : avant + propre + apres;
      if (nouveau !== texte) remettreValeur(cibleChamp, nouveau);
    };

    // Champ de code (data-saisie-code-barre) : même sans scan reconnu (touches trop espacées
    // par la méthode de saisie), le texte est remis en chiffres quand la saisie s'arrête.
    const minuteursSaisie = new WeakMap<ChampTexte, number>();
    const surSaisie = (e: Event) => {
      const cibleChamp = e.target;
      if (!estChampTexte(cibleChamp) || !champReserve(cibleChamp)) return;
      window.clearTimeout(minuteursSaisie.get(cibleChamp));
      minuteursSaisie.set(cibleChamp, window.setTimeout(() => {
        const propre = remettreChiffres(cibleChamp.value);
        if (propre !== cibleChamp.value) remettreValeur(cibleChamp, propre);
      }, DELAI_SAISIE_MS));
    };
    window.addEventListener("input", surSaisie, true);

    const livrer = (scan: ScanDetecte, cible: EventTarget | null, sansSuffixe = false) => {
      setDernierCode(scan.code);
      annoncerConnexion();
      const dansLeChamp = !!champ && champ === cible && estChampTexte(champ);
      if (champReserve(cible)) {
        // Le champ garde ce que le lecteur a tapé ; seuls les caractères déformés par l'AZERTY
        // sont corrigés, dans le champ lui-même (voir surSaisie). Le texte n'est remplacé par
        // le code lu que s'il est complet : sous Linux, IBus livre certains caractères
        // accentués (è, à, ç = 7, 0, 9) en retard, et ils seraient écrasés.
        if (!dansLeChamp || !champ) return;
        const cibleChamp = champ;
        rangerScan(cibleChamp, scan, autour);
        corrigerChamp(cibleChamp, () => {
          // Lecteur réglé sans Entrée finale : la validation est faite à sa place, sinon deux
          // numéros de série scannés à la suite se collent l'un à l'autre.
          if (!sansSuffixe || champUnique(cibleChamp) || !cibleChamp.isConnected || !cibleChamp.value) return;
          cibleChamp.dispatchEvent(new KeyboardEvent("keydown", {
            key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true,
          } as KeyboardEventInit));
        });
        return;
      }
      const gestionnaire = abonnes.current[abonnes.current.length - 1];
      if (gestionnaire) {
        if (dansLeChamp && champ) {
          // Le scan ne pollue pas le champ : on retire ce que le lecteur y a tapé, y compris
          // les caractères livrés en retard par la méthode de saisie.
          const cibleChamp = champ, avant = valeurAvant;
          remettreValeur(cibleChamp, avant);
          window.setTimeout(() => { if (cibleChamp.value !== avant) remettreValeur(cibleChamp, avant); }, DELAI_SAISIE_MS);
        }
        gestionnaire(scan);
        return;
      }
      if (dansLeChamp && champ) {
        // Aucun écran n'attend de scan (ex. recherche d'articles) : le code reste dans le
        // champ, remis en chiffres.
        corrigerChamp(champ);
        return;
      }
      // Personne n'écoute (changement de page en cours, ex. étape 1 → étape 2) :
      // le scan attend un peu l'écran suivant au lieu d'être perdu.
      enAttente.current.push(scan);
      window.setTimeout(() => {
        const i = enAttente.current.indexOf(scan);
        if (i === -1) return;
        enAttente.current.splice(i, 1);
        if (!estChampTexte(cible)) message.info(`Code lu : ${scan.code}. Ouvrez « Nouvelle vente » pour vendre cet article.`);
      }, ATTENTE_MAX_MS);
    };

    const surTouche = (e: KeyboardEvent) => {
      // Une composition (IBus sous Linux : è, à, ç dans un champ) n'interrompt pas un scan :
      // ces touches arrivent pendant la saisie rapide du lecteur et gardent leur position (code).
      const composition = e.isComposing || e.key === "Process" || e.key === "Unidentified";
      if (e.ctrlKey || e.altKey || e.metaKey || (composition && !estToucheDeCode(e.key, e.code))) {
        detecteur.vider();
        return;
      }
      // Touche gardée enfoncée : aucun lecteur ne fait ça.
      if (e.repeat) {
        detecteur.vider();
        return;
      }
      const maintenant = heureDe(e);
      if (e.key === "Enter" || e.key === "Tab") {
        window.clearTimeout(minuteur);
        const scan = detecteur.terminer(maintenant);
        if (!scan) {
          if (maintenant - finDuScan < DOUBLE_ENTREE_MS && !champReserve(e.target)) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        finDuScan = maintenant;
        if (!champReserve(e.target)) {
          // Le scan ne doit ni valider un formulaire ni déplacer le curseur.
          e.preventDefault();
          e.stopPropagation();
        }
        livrer(scan, e.target);
        return;
      }
      if (!estToucheDeCode(e.key, e.code)) return;
      const nouvelle = detecteur.ajouter({
        key: caractereDeLaTouche(e.key, e.code, e.shiftKey), code: e.code, shift: e.shiftKey, t: maintenant,
      });
      if (nouvelle) {
        champ = estChampTexte(e.target) ? e.target : null;
        valeurAvant = champ?.value ?? "";
        autour = champ ? autourDuCurseur(champ) : ["", ""];
      }
      const cible = e.target;
      window.clearTimeout(minuteur);
      minuteur = window.setTimeout(() => {
        // Page occupée : on laisse passer les touches encore en attente avant de conclure.
        minuteur = window.setTimeout(() => {
          const scan = detecteur.terminerParDelai(performance.now());
          if (!scan) return;
          finDuScan = performance.now();
          livrer(scan, cible, true);
        }, 30);
      }, PAUSE_MAX_MS);
    };

    window.addEventListener("keydown", surTouche, true);
    return () => {
      window.clearTimeout(minuteur);
      window.removeEventListener("keydown", surTouche, true);
      window.removeEventListener("input", surSaisie, true);
    };
  }, [annoncerConnexion, message]);

  const abonner = useCallback((gestionnaire: GestionnaireScan) => {
    abonnes.current.push(gestionnaire);
    // Scans arrivés pendant le changement de page : livrés dans l'ordre.
    const enRetard = enAttente.current.splice(0);
    enRetard.forEach((scan) => gestionnaire(scan));
    return () => {
      abonnes.current = abonnes.current.filter((g) => g !== gestionnaire);
    };
  }, []);

  const valeur = useMemo(() => ({ etat, nom, dernierCode, abonner }), [etat, nom, dernierCode, abonner]);
  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
};

/** État du lecteur (connecté, nom, dernier code lu). */
export const useLecteurCodeBarre = () => {
  const ctx = useContext(Contexte);
  return ctx ?? { etat: "attente" as EtatLecteur, nom: null, dernierCode: null, abonner: () => () => undefined };
};

/** Reçoit les scans tant que l'écran est affiché (et que actif vaut true). */
export const useScanCodeBarre = (gestionnaire: GestionnaireScan, actif = true) => {
  const { abonner } = useLecteurCodeBarre();
  const ref = useRef(gestionnaire);
  ref.current = gestionnaire;
  useEffect(() => {
    if (!actif) return;
    return abonner((scan) => ref.current(scan));
  }, [abonner, actif]);
};
