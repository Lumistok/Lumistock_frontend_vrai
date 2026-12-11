// Logo officiel Lumistok (le mot entier, proportions d'origine), lien vers
// l'accueil du site public (projet séparé, adresse VITE_SITE_URL).
import React from "react";
import logo from "../../../assets/logo-lumistok.png";
import { versSite } from "../../../configServer";

const Logo: React.FC<{ hauteur?: number }> = ({ hauteur = 28 }) => (
  <a
    href={versSite("/")}
    aria-label="Lumistok, accueil"
    className="inline-flex shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marque"
  >
    <img src={logo} alt="Lumistok" style={{ height: hauteur, width: (hauteur * 1440) / 261 }} />
  </a>
);

export default Logo;
