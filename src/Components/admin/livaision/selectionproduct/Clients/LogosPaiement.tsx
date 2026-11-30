// Images des modes de paiement de la vente (dessinées ici, aux couleurs de chaque
// moyen ; ce ne sont pas les logos officiels des marques). Chaque image remplit
// son cadre (120 × 72) et garde un libellé accessible.
import React from "react";
import { symboleDevise } from "../../../../../devise";

type PropsLogo = { className?: string };

const Cadre: React.FC<{ titre: string; fond: string; className?: string; children: React.ReactNode }> = ({
  titre, fond, className, children,
}) => (
  <svg viewBox="0 0 120 72" role="img" aria-label={titre} className={className} preserveAspectRatio="xMidYMid meet">
    <title>{titre}</title>
    <rect width="120" height="72" rx="10" fill={fond} />
    {children}
  </svg>
);

/** Espèces : liasse de billets. */
export const LogoEspeces: React.FC<PropsLogo> = ({ className }) => (
  <Cadre titre="Espèces" fond="#ecfdf5" className={className}>
    <rect x="26" y="22" width="68" height="36" rx="5" fill="#047857" transform="rotate(-8 60 40)" />
    <rect x="26" y="16" width="68" height="36" rx="5" fill="#10b981" />
    <rect x="30" y="20" width="60" height="28" rx="3" fill="none" stroke="#d1fae5" strokeWidth="1.5" />
    <circle cx="60" cy="34" r="9" fill="#d1fae5" />
    <text x="60" y="37.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#047857" fontFamily="Arial, sans-serif">{symboleDevise()}</text>
    <circle cx="36" cy="34" r="2.5" fill="#d1fae5" />
    <circle cx="84" cy="34" r="2.5" fill="#d1fae5" />
  </Cadre>
);

/** Orange Money : fond orange, téléphone et nom du service. */
export const LogoOrangeMoney: React.FC<PropsLogo> = ({ className }) => (
  <Cadre titre="Orange Money" fond="#ff7900" className={className}>
    <rect x="12" y="14" width="24" height="44" rx="5" fill="#111" />
    <rect x="15" y="19" width="18" height="30" rx="2" fill="#ff7900" />
    <circle cx="24" cy="53" r="2" fill="#fff" />
    <text x="24" y="38" textAnchor="middle" fontSize="11" fontWeight="900" fill="#fff" fontFamily="Arial, sans-serif">₣</text>
    <text x="44" y="33" fontSize="15" fontWeight="900" fill="#fff" fontFamily="Arial, sans-serif">orange</text>
    <text x="44" y="51" fontSize="13" fontWeight="700" fill="#111" fontFamily="Arial, sans-serif">money</text>
  </Cadre>
);

/** MTN Mobile Money : fond jaune, nom du service en bleu foncé. */
export const LogoMomo: React.FC<PropsLogo> = ({ className }) => (
  <Cadre titre="MTN Mobile Money" fond="#ffcb05" className={className}>
    <ellipse cx="60" cy="25" rx="24" ry="11" fill="none" stroke="#004f71" strokeWidth="3" />
    <text x="60" y="29.5" textAnchor="middle" fontSize="12" fontWeight="900" fill="#004f71" fontFamily="Arial, sans-serif">MTN</text>
    <text x="60" y="56" textAnchor="middle" fontSize="17" fontWeight="900" fill="#004f71" fontFamily="Arial, sans-serif">MoMo</text>
  </Cadre>
);

/** Virement ou carte bancaire : carte avec puce. */
export const LogoBancaire: React.FC<PropsLogo> = ({ className }) => (
  <Cadre titre="Banque" fond="#eef2ff" className={className}>
    <rect x="22" y="14" width="76" height="46" rx="6" fill="#1e3a8a" />
    <rect x="22" y="22" width="76" height="8" fill="#0f172a" opacity="0.55" />
    <rect x="30" y="36" width="14" height="10" rx="2" fill="#fbbf24" />
    <path d="M30 41h14M37 36v10" stroke="#b45309" strokeWidth="1" />
    <rect x="52" y="38" width="38" height="3" rx="1.5" fill="#93c5fd" />
    <rect x="52" y="45" width="24" height="3" rx="1.5" fill="#93c5fd" />
    <circle cx="84" cy="52" r="4" fill="#ef4444" opacity="0.9" />
    <circle cx="89" cy="52" r="4" fill="#f59e0b" opacity="0.9" />
  </Cadre>
);

/** Image d'un mode de paiement (cash, om, momo, bancaire). */
export const LOGOS_PAIEMENT: Record<string, React.FC<PropsLogo>> = {
  cash: LogoEspeces,
  om: LogoOrangeMoney,
  momo: LogoMomo,
  bancaire: LogoBancaire,
};

/** Choix des modes de paiement par leurs images (plusieurs possibles).
 *  Compact sur ordinateur : la rangée ne dépasse pas 400 px. */
export const ChoixModesPaiement: React.FC<{
  options: { value: string; label: string }[];
  choisis: string[];
  onBasculer: (mode: string) => void;
}> = ({ options, choisis, onBasculer }) => (
  <div className="grid max-w-[400px] grid-cols-4 gap-2">
    {options.map((option) => {
      const actif = choisis.includes(option.value);
      const Logo = LOGOS_PAIEMENT[option.value];
      return (
        <button
          key={option.value}
          type="button"
          aria-pressed={actif}
          aria-label={option.label}
          title={option.label}
          onClick={() => onBasculer(option.value)}
          className={`relative rounded-lg border-2 bg-white p-0.5 transition ${
            actif
              ? "border-purple-950 shadow-[0_3px_10px_rgba(59,7,100,0.22)]"
              : "border-slate-200 opacity-80 grayscale-[35%] hover:border-purple-300 hover:opacity-100 hover:grayscale-0"
          }`}
        >
          {Logo ? <Logo className="block h-auto w-full" /> : <span className="block py-3 text-xs font-semibold">{option.label}</span>}
          <span
            className={`absolute -end-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full border-2 transition ${
              actif ? "border-purple-950 bg-purple-950 text-white" : "border-slate-300 bg-white text-transparent"
            }`}
          >
            <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden="true">
              <path d="M2.5 6.2l2.3 2.3 4.7-4.9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
      );
    })}
  </div>
);
