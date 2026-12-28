// antd 5 affiche ses messages et fenêtres « statiques » (message.error(…),
// Modal.confirm(…)) avec l'ancien ReactDOM.render, retiré de React 19 : sans ce
// réglage, rien ne s'affiche (vente refusée sans explication, confirmation qui
// ne s'ouvre pas). Réglage prévu par antd : https://u.ant.design/v5-for-19
// À retirer au passage à antd 6.
import { unstableSetRender } from "antd";
import { createRoot, type Root } from "react-dom/client";

type Conteneur = (Element | DocumentFragment) & { _racineReact?: Root };

unstableSetRender((noeud, conteneur) => {
  const cible = conteneur as Conteneur;
  const racine = (cible._racineReact ??= createRoot(cible));
  racine.render(noeud);
  return async () => {
    // Démonter pendant un rendu React est interdit : on attend le tour suivant.
    await new Promise((fin) => setTimeout(fin, 0));
    racine.unmount();
    delete cible._racineReact;
  };
});
