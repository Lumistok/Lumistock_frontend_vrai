// Largeur réelle d'un bloc (et non de l'écran) : un tableau choisit sa forme
// (cartes, tableau compact, tableau complet) selon la place qu'il a vraiment.
// Sur tablette paysage, le menu latéral en prend une bonne part.
import { useCallback, useRef, useState } from "react";

export default function useLargeur<T extends HTMLElement = HTMLDivElement>() {
  const [largeur, setLargeur] = useState(0);
  const observateur = useRef<ResizeObserver | null>(null);

  // Ref « callback » : fonctionne aussi quand le bloc apparaît après un chargement.
  const ref = useCallback((el: T | null) => {
    observateur.current?.disconnect();
    observateur.current = null;
    if (!el) return;
    setLargeur(el.getBoundingClientRect().width);
    observateur.current = new ResizeObserver(([entree]) => setLargeur(entree.contentRect.width));
    observateur.current.observe(el);
  }, []);

  return { ref, largeur };
}
