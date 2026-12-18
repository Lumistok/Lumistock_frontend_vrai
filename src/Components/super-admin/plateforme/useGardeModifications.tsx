// Garde « modifications non enregistrées » pour une page de formulaire.
// L'application utilise un routeur sans mode « données » (useBlocker y est
// indisponible) : on protège donc (1) la fermeture ou le rechargement de
// l'onglet (beforeunload) et (2) tout clic sur un lien interne (menu latéral,
// liens de la page), qui ouvre alors une confirmation avant de quitter.
import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ConfigProvider, Modal } from "antd";
import { useTranslation } from "react-i18next";

export function useGardeModifications(modifie: boolean): ReactNode {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [cible, setCible] = useState<string | null>(null);

  useEffect(() => {
    if (!modifie) return;
    const avantFermeture = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const surClic = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const lien = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!lien || (lien.target && lien.target !== "_self")) return;
      const href = lien.getAttribute("href") || "";
      if (!href.startsWith("/") || href.startsWith("//") || href.split(/[?#]/)[0] === pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setCible(href);
    };
    window.addEventListener("beforeunload", avantFermeture);
    document.addEventListener("click", surClic, true);
    return () => {
      window.removeEventListener("beforeunload", avantFermeture);
      document.removeEventListener("click", surClic, true);
    };
  }, [modifie, pathname]);

  return (
    <ConfigProvider theme={{ token: { colorPrimary: "#3b0764", borderRadius: 10 } }}>
      <Modal
        open={cible !== null}
        centered
        title={t("plateforme.garde.titre")}
        okText={t("plateforme.garde.quitter")}
        cancelText={t("plateforme.garde.rester")}
        okButtonProps={{ danger: true }}
        onCancel={() => setCible(null)}
        onOk={() => {
          const vers = cible;
          setCible(null);
          if (vers) navigate(vers);
        }}
      >
        <p className="py-2 text-slate-600">{t("plateforme.garde.texte")}</p>
      </Modal>
    </ConfigProvider>
  );
}
