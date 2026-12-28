// Scans sur l'écran « Nouvel Article » : le code va dans le champ code-barre, entier, et nulle part ailleurs.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "antd";
import axios from "axios";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import "../../../../i18n";
import { LecteurCodeBarreProvider } from "../../../../Modules/CodeBarre/LecteurCodeBarre";
import { pause, scanner } from "../../../../Modules/CodeBarre/lecteurSimule";
import SaisieNumeros from "../../../../Modules/NumerosSerie/SaisieNumeros";
import AddProduct from "./addproduct";

let racine: Root;
const post = vi.spyOn(axios, "post");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia ??= ((media: string) => ({
    media, matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});

const afficher = async (page: React.ReactNode) => {
  document.body.innerHTML = '<div id="root"></div>';
  racine = createRoot(document.getElementById("root")!);
  await act(async () => {
    racine.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <App><MemoryRouter><LecteurCodeBarreProvider>{page}</LecteurCodeBarreProvider></MemoryRouter></App>
      </QueryClientProvider>,
    );
  });
  await pause(50);
};

const ouvrir = (barcode_mode: boolean) => {
  vi.spyOn(axios, "get").mockImplementation(async (url) => ({
    data: String(url).endsWith("/users/me") ? { barcode_mode } : String(url).includes("suggestions") ? { images: [] } : [],
  }));
  return afficher(<AddProduct />);
};
const valeur = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)?.value;
const viser = (id: string) => act(async () => document.querySelector<HTMLInputElement>(`#${id}`)!.focus());

beforeEach(() => {
  sessionStorage.clear();
  post.mockReset();
});
afterEach(() => act(async () => racine.unmount()));

describe("option « Lecteur de code-barre » désactivée", () => {
  it("affiche le champ code-barre et le remplit, sans toucher au nom", async () => {
    await ouvrir(false);
    expect(valeur("code_barre")).toBeUndefined();
    await viser("productName");
    await scanner("6001087003142");
    expect(valeur("code_barre")).toBe("6001087003142");
    expect(valeur("productName")).toBe("");
  });
});

describe("option « Lecteur de code-barre » activée", () => {
  it.each([
    ["sans curseur", null, {}],
    ["dans le nom", "productName", {}],
    ["dans la description", "description", {}],
    ["dans le prix", "price", {}],
    ["dans le champ code-barre", "code_barre", {}],
    ["clavier AZERTY, dans le nom", "productName", { clavier: "azerty" as const }],
    ["clavier AZERTY, dans le champ code-barre", "code_barre", { clavier: "azerty" as const }],
    ["premier caractère en retard", "productName", { retards: { 1: 130 } }],
    ["lecteur lent", "productName", { ecart: 55 }],
    ["fin par Tab", "productName", { fin: ["Tab"] }],
    ["sans touche de fin", "productName", { fin: [] }],
    ["double Entrée", "productName", { fin: ["Enter", "Enter"] }],
  ])("scan %s", async (_cas, champ, reglage) => {
    await ouvrir(true);
    if (champ) await viser(champ);
    await scanner("0012345678905", reglage);
    expect(valeur("code_barre")).toBe("0012345678905");
    for (const autre of ["productName", "description", "price"]) expect(valeur(autre)).toBe("");
    // Le scan n'envoie pas le formulaire.
    expect(document.body.textContent).not.toContain("Article non enregistré");
    expect(post).not.toHaveBeenCalled();
  });

  it("un nouveau scan remplace le code au lieu de s'y ajouter", async () => {
    await ouvrir(true);
    await viser("code_barre");
    await scanner("6001087003142");
    await scanner("6001087003142");
    expect(valeur("code_barre")).toBe("6001087003142");
    await scanner("0012345678905");
    expect(valeur("code_barre")).toBe("0012345678905");
  });

  it("lit un code avec des lettres sur un clavier AZERTY", async () => {
    await ouvrir(true);
    await viser("code_barre");
    await scanner("ABC-1234", { clavier: "azerty" });
    expect(valeur("code_barre")).toBe("ABC-1234");
  });
});

describe("numéros de série", () => {
  it.each([["avec Entrée", ["Enter"]], ["sans touche de fin", []]])("chaque scan fait un numéro, %s", async (_cas, fin) => {
    const recu = vi.fn();
    await afficher(<SaisieNumeros onChange={recu} />);
    await act(async () => document.querySelector("input")!.focus());
    await scanner("SN001234", { fin });
    expect(recu).toHaveBeenLastCalledWith(["SN001234"]);
  });
});
