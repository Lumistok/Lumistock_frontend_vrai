// Éléments communs des pages staff « Plateforme » : cadre (thème violet comme les
// autres écrans du superadmin), en-tête de page et carte de section.
import type { ReactNode } from "react";
import { ConfigProvider } from "antd";

export function CadreStaff({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider theme={{ token: { colorPrimary: "#3b0764", borderRadius: 10 } }}>
      <div className="mx-auto flex w-full min-w-0 max-w-[1400px] flex-col gap-4">{children}</div>
    </ConfigProvider>
  );
}

export function EntetePage({ titre, description, actions }: { titre: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="break-words text-2xl font-bold text-purple-950">{titre}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CarteSection({
  titre,
  description,
  children,
  droite,
}: {
  titre: string;
  description?: string;
  children: ReactNode;
  droite?: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-purple-100/70 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900">{titre}</h2>
          {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
        </div>
        {droite}
      </div>
      {children}
    </section>
  );
}

export const boutonPrincipal =
  "!inline-flex !h-10 !items-center !justify-center !gap-2 !rounded-xl !bg-purple-950 !px-4 !text-sm !font-semibold !text-white hover:!bg-purple-900 disabled:!opacity-60";
