import React, { useMemo } from "react";
import { ConfigProvider, Input, Select } from "antd";
import * as Drapeaux from "country-flag-icons/react/3x2";
import {
  CountryCode,
  getCountries,
  getCountryCallingCode,
  getExampleNumber,
  isValidPhoneNumber,
  parsePhoneNumberFromString,
} from "libphonenumber-js";
import exemples from "libphonenumber-js/examples.mobile.json";
import { paysMagasin, usePaysMagasin } from "../../../../devise";
import { libelleLongueurTelephone, limiterTelephone, longueurMaxTelephone } from "../../../../telephoneLongueurs";

const CODES_CONNUS = new Set<string>(getCountries());

/** Pays proposé par défaut pour un numéro : celui du magasin (Cameroun s'il est inconnu). */
export const paysParDefaut = (): CountryCode => {
  const code = paysMagasin();
  return CODES_CONNUS.has(code) ? (code as CountryCode) : "CM";
};

const nomsPays = (() => {
  try {
    return new Intl.DisplayNames(["fr"], { type: "region" });
  } catch {
    return null;
  }
})();

export type Pays = { code: CountryCode; nom: string; indicatif: string };

/** Nom du pays en français (« Cameroun ») à partir de son code ISO. */
export const nomPays = (code?: string | null) => (code ? nomsPays?.of(code.toUpperCase()) || code : "");

// Pays connus de libphonenumber, triés par nom français (le pays du magasin
// est remonté en tête dans la liste déroulante, une fois connu).
export const LISTE_PAYS: Pays[] = getCountries()
  .map((code) => ({
    code,
    nom: nomsPays?.of(code) || code,
    indicatif: getCountryCallingCode(code),
  }))
  .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

export const Drapeau: React.FC<{ code: CountryCode | string; className?: string }> = ({ code, className }) => {
  const Svg = (
    Drapeaux as Record<
      string,
      React.ComponentType<React.SVGProps<SVGSVGElement>>
    >
  )[code];
  return Svg ? (
    <Svg
      className={className || "h-[14px] w-5 shrink-0 rounded-[2px] shadow-sm"}
      aria-hidden="true"
    />
  ) : (
    <span className={`inline-block shrink-0 rounded-[2px] bg-slate-200 ${className || "h-[14px] w-5"}`} />
  );
};

/** Nombre maximal de chiffres du numéro national (Cameroun : 9, Côte d'Ivoire : 10…). */
export const longueurAttendue = (pays: CountryCode): number => longueurMaxTelephone(pays);

/** Numéro national valide pour le pays (le Cameroun exige exactement 9 chiffres). */
export const numeroValide = (pays: CountryCode, chiffres: string): boolean => {
  if (!chiffres) return false;
  if (pays === "CM") return /^\d{9}$/.test(chiffres);
  return chiffres.length <= longueurMaxTelephone(pays) && isValidPhoneNumber(chiffres, pays);
};

/** Format international E.164 envoyé au serveur, ex. +237690123456. */
export const numeroInternational = (pays: CountryCode, chiffres: string) =>
  `+${getCountryCallingCode(pays)}${chiffres}`;

/** Découpe un numéro enregistré (« +237 690… », « 690… ») en pays + chiffres nationaux. */
export const decouperNumero = (
  valeur: string,
  paysDefaut: CountryCode = paysParDefaut(),
) => {
  const brut = (valeur || "").trim();
  let chiffres = brut.replace(/\D/g, "");
  let pays = paysDefaut;
  if (
    brut.startsWith("+") ||
    chiffres.length > (longueurAttendue(paysDefaut) ?? 9)
  ) {
    // Indicatif le plus long d'abord (ex. +1 vs +1268).
    const trouve = [...LISTE_PAYS]
      .sort((a, b) => b.indicatif.length - a.indicatif.length)
      .find((p) => chiffres.startsWith(p.indicatif));
    if (trouve) {
      pays =
        trouve.indicatif === getCountryCallingCode(paysDefaut)
          ? paysDefaut
          : trouve.code;
      chiffres = chiffres.slice(trouve.indicatif.length);
    }
  }
  return { pays, chiffres };
};

interface TelephoneInternationalProps {
  pays: CountryCode;
  chiffres: string;
  onChange: (pays: CountryCode, chiffres: string) => void;
  disabled?: boolean;
}

// Saisie d'un numéro : drapeau + initiales + indicatif, puis le numéro national.
const TelephoneInternational: React.FC<TelephoneInternationalProps> = ({
  pays,
  chiffres,
  onChange,
  disabled,
}) => {
  const longueur = longueurAttendue(pays);
  const valide = numeroValide(pays, chiffres);
  const paysDuMagasin = usePaysMagasin();

  const options = useMemo(
    () =>
      [
        ...LISTE_PAYS.filter((p) => p.code === paysDuMagasin),
        ...LISTE_PAYS.filter((p) => p.code !== paysDuMagasin),
      ].map((p) => ({
        value: p.code,
        recherche: `${p.nom} ${p.code} +${p.indicatif}`.toLowerCase(),
        label: (
          <span className="flex items-center gap-2">
            <Drapeau code={p.code} />
            <span className="font-semibold">{p.code}</span>
            <span className="text-slate-500">+{p.indicatif}</span>
            <span className="truncate text-xs text-slate-400">{p.nom}</span>
          </span>
        ),
        affichage: (
          <span className="flex items-center gap-1.5 font-semibold text-slate-700">
            <Drapeau code={p.code} />
            <span className="@max-[300px]/telephone:hidden">{p.code}</span>
            <span dir="ltr">+{p.indicatif}</span>
          </span>
        ),
      })),
    [paysDuMagasin],
  );

  // Bloque la saisie au nombre de chiffres du pays (9 au Cameroun, 10 en Côte d'Ivoire…).
  const saisir = (texte: string) => onChange(pays, limiterTelephone(pays, texte));

  return (
    <ConfigProvider
      theme={{
        components: {
          Select: { optionSelectedBg: "#f3e8ff", optionActiveBg: "#faf5ff" },
        },
      }}
    >
      {/* Largeur suivie par conteneur : dans un champ étroit (carte à côté d'une autre),
          l'indicatif perd les initiales du pays ; très étroit, le numéro passe dessous. */}
      <div className="@container/telephone min-w-0">
        <div className="flex min-w-0 @max-[260px]/telephone:flex-col @max-[260px]/telephone:gap-2">
          <Select
            value={pays}
            onChange={(code: CountryCode) => onChange(code, limiterTelephone(code, chiffres))}
            options={options}
            optionLabelProp="affichage"
            showSearch
            filterOption={(saisie, option) =>
              !!option?.recherche.includes(
                saisie.toLowerCase().replace(/^\+/, ""),
              )
            }
            popupMatchSelectWidth={300}
            disabled={disabled}
            className="!w-[140px] shrink-0 @max-[300px]/telephone:!w-[108px] @max-[260px]/telephone:!w-full @min-[260px]/telephone:[&_.ant-select-selector]:!rounded-e-none"
            size="large"
            aria-label="Pays"
          />
          <Input
            value={chiffres}
            onChange={(e) => saisir(e.target.value)}
            inputMode="numeric"
            placeholder={
              getExampleNumber(pays, exemples)?.nationalNumber || "Numéro"
            }
            disabled={disabled}
            className="!min-w-0 @min-[260px]/telephone:!-ms-px @min-[260px]/telephone:!rounded-s-none"
            size="large"
            status={chiffres.length > 0 && !valide ? "error" : undefined}
            suffix={
              longueur ? (
                <span
                  className={`text-[11px] ${valide ? "text-emerald-600" : "text-slate-400"}`}
                >
                  {chiffres.length}/{longueur}
                </span>
              ) : undefined
            }
          />
        </div>
        {chiffres.length > 0 && !valide && (
          <span className="mt-1 block text-xs text-red-600">
            {pays === "CM"
              ? "Le numéro doit avoir exactement 9 chiffres."
              : `Numéro invalide pour ${nomsPays?.of(pays) || pays} (${libelleLongueurTelephone(pays)} attendus).`}
          </span>
        )}
      </div>
    </ConfigProvider>
  );
};

export default TelephoneInternational;

/** Numéro enregistré → forme internationale (sans indicatif : pays du magasin). */
export const versInternational = (numero?: string | null): string | null => {
  const brut = (numero || "").trim();
  const chiffres = brut.replace(/\D/g, "");
  if (!chiffres || /^0+$/.test(chiffres)) return null;
  if (brut.startsWith("+")) return `+${chiffres}`;
  // Numéro national sans indicatif : il est du pays du magasin (Cameroun s'il est inconnu).
  const pays = paysParDefaut();
  const indicatif = getCountryCallingCode(pays);
  const max = longueurMaxTelephone(pays);
  if (chiffres.length === max) return `+${indicatif}${chiffres}`;
  // « 06 12 34 56 78 » en France : le 0 national tombe dans la forme internationale.
  if (chiffres.startsWith("0") && chiffres.length === max + 1) return `+${indicatif}${chiffres.slice(1)}`;
  if (chiffres.length === indicatif.length + max && chiffres.startsWith(indicatif)) return `+${chiffres}`;
  // Anciens numéros camerounais à 9 chiffres (avant le choix du pays).
  if (chiffres.length === 9) return `+237${chiffres}`;
  if (chiffres.length === 12 && chiffres.startsWith("237")) return `+${chiffres}`;
  return null;
};

/** Affichage d'un numéro : drapeau du pays + « +237 6 90 12 34 56 ». */
export const NumeroAvecDrapeau: React.FC<{ numero?: string | null; className?: string }> = ({ numero, className }) => {
  const international = versInternational(numero);
  const analyse = international ? parsePhoneNumberFromString(international) : undefined;
  if (!analyse) {
    return <span className={className}>{numero && !/^0+$/.test(numero) ? numero : "—"}</span>;
  }
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${className || ""}`}>
      {analyse.country && <Drapeau code={analyse.country} />}
      {analyse.formatInternational()}
    </span>
  );
};
