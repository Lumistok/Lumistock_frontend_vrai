// Traduction des textes de la facturation. Les textes de l'application passent
// par un post-traitement qui remplace « CFA » par la monnaie du magasin (euro…) :
// ici les montants sont toujours en USD et en FCFA, on le désactive.
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

export type Bt = (cle: string, options?: Record<string, unknown>) => string;

export const useBt = (): Bt => {
  const { t } = useTranslation();
  return useCallback(
    (cle, options) => t(cle, { ...options, applyPostProcessor: false } as never) as unknown as string,
    [t],
  );
};
