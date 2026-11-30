// Monnaie du magasin connecté : affichage des montants partout dans l'application.
// Franc CFA (XAF, XOF) : « FCFA », sans centimes. Euro et autres monnaies :
// symbole du pays (« € ») et 2 décimales. La monnaie vient du serveur
// (GET /livraisons/tva, ouvert à tous les rôles) et est gardée dans
// localStorage pour un affichage immédiat aux visites suivantes.
import { useEffect, useState } from "react";
import axios from "axios";
import { getUrlServer } from "./configServer";

const CLE = "devise_magasin";
const CLE_INDICATIF = "indicatif_magasin";
const CLE_PAYS = "pays_magasin";
const SANS_DECIMALES = new Set(["XAF", "XOF", "FCFA", "CFA", "KMF", "GNF", "RWF", "BIF", "DJF", "UGX", "XPF", "JPY", "KRW", "CLP", "ISK", "PYG", "VND", "VUV"]);

const lire = (cle: string) => {
  try {
    return localStorage.getItem(cle);
  } catch {
    return null;
  }
};

/** Code ISO de la monnaie du magasin (XAF par défaut, comme le serveur). */
export const deviseMagasin = (): string => (lire(CLE) || "XAF").toUpperCase();

/** Indicatif téléphonique du pays du magasin (« +237 » par défaut). */
export const indicatifMagasin = (): string => lire(CLE_INDICATIF) || "+237";

/** Code ISO du pays du magasin (« CM », « CI », « FR »…) ; vide s'il n'est pas encore connu. */
export const paysMagasin = (): string => (lire(CLE_PAYS) || "").toUpperCase();

/** Nombre de décimales des montants : 0 pour le franc CFA, 2 pour l'euro. */
export const decimalesDevise = (devise: string = deviseMagasin()): number =>
  SANS_DECIMALES.has(devise.toUpperCase()) ? 0 : 2;

/** Libellé court de la monnaie : « FCFA », « € », « $ », « CHF »… */
export const symboleDevise = (devise: string = deviseMagasin()): string => {
  const code = devise.toUpperCase();
  if (code === "XAF" || code === "XOF" || code === "FCFA" || code === "CFA") return "FCFA";
  try {
    const partie = new Intl.NumberFormat("fr-FR", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" })
      .formatToParts(0)
      .find((p) => p.type === "currency");
    return partie?.value || code;
  } catch {
    return code;
  }
};

/** Nombre formaté selon la monnaie (« 12 500 » en FCFA, « 10,76 » en euros), sans symbole. */
export const nombreDevise = (valeur: number | null | undefined, devise: string = deviseMagasin()): string => {
  const d = decimalesDevise(devise);
  return (Number(valeur) || 0).toLocaleString("fr-FR", { minimumFractionDigits: d === 0 ? 0 : d, maximumFractionDigits: d });
};

/** Montant avec sa monnaie : « 12 500 FCFA », « 10,76 € ». */
export const montantDevise = (valeur: number | null | undefined, devise: string = deviseMagasin()): string =>
  `${nombreDevise(valeur, devise)} ${symboleDevise(devise)}`;

let chargement: Promise<string> | null = null;
// Magasin pour lequel `chargement` a été lancé : un autre magasin relit tout.
let magasinCharge: string | null = null;

/** Événement émis quand la monnaie / le pays du magasin viennent d'être relus. */
export const EVENEMENT_PAYS_MAGASIN = "lumistock:pays-magasin";

/** Lit la monnaie du magasin sur le serveur (une fois par session et par magasin). */
export const chargerDeviseMagasin = (): Promise<string> => {
  if (!lire("access_token")) return Promise.resolve(deviseMagasin());
  const magasin = lire("magasin_id") || "";
  if (chargement && magasinCharge !== magasin) chargement = null;
  if (!chargement) {
    magasinCharge = magasin;
    chargement = axios
      .get(`${getUrlServer()}/livraisons/tva`, { headers: { Authorization: `Bearer ${lire("access_token")}` } })
      .then(({ data }) => {
        try {
          if (data?.devise) localStorage.setItem(CLE, String(data.devise).toUpperCase());
          if (data?.indicatif) localStorage.setItem(CLE_INDICATIF, String(data.indicatif));
          if (data?.code) localStorage.setItem(CLE_PAYS, String(data.code).toUpperCase());
          else localStorage.removeItem(CLE_PAYS);
        } catch {
          /* stockage indisponible : on garde la valeur par défaut */
        }
        try {
          window.dispatchEvent(new Event(EVENEMENT_PAYS_MAGASIN));
        } catch {
          /* hors navigateur */
        }
        return deviseMagasin();
      })
      .catch(() => {
        chargement = null;
        return deviseMagasin();
      });
  }
  return chargement;
};

/** À la déconnexion : la prochaine session (peut-être un autre magasin) relit la monnaie. */
export const oublierDeviseMagasin = () => {
  chargement = null;
  magasinCharge = null;
  // Les valeurs du magasin précédent ne doivent pas servir au suivant
  // (ex. Cameroun proposé dans un magasin en France).
  try {
    [CLE, CLE_INDICATIF, CLE_PAYS].forEach((cle) => localStorage.removeItem(cle));
  } catch {
    /* stockage indisponible */
  }
};

/** Code ISO du pays du magasin ; le composant se met à jour quand il est relu sur le serveur. */
export const usePaysMagasin = (): string => {
  const [pays, setPays] = useState(paysMagasin());
  useEffect(() => {
    const maj = () => setPays(paysMagasin());
    window.addEventListener(EVENEMENT_PAYS_MAGASIN, maj);
    chargerDeviseMagasin().then(maj);
    return () => window.removeEventListener(EVENEMENT_PAYS_MAGASIN, maj);
  }, []);
  return pays;
};

/** Monnaie du magasin ; le composant se met à jour quand elle est chargée. */
export const useDeviseMagasin = (): string => {
  const [devise, setDevise] = useState(deviseMagasin());
  useEffect(() => {
    let actif = true;
    chargerDeviseMagasin().then((d) => actif && setDevise(d));
    return () => {
      actif = false;
    };
  }, []);
  return devise;
};
