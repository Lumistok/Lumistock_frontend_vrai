// Complément de paiement d'une vente : le mode choisi part au serveur, espèces par défaut.
import axios from "axios";
import { App } from "antd";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../../../../i18n";
import OrdersTable from "./OrdersTable";
import type { Order } from "./types";

vi.mock("../../../../hooks/useCompteConnecte", () => ({ default: () => ({ peut: () => true }) }));

const vente = {
  id: "aaaaaaaabbbbbbbbcccccccc", clientName: "Awa", montant_total: 1000, montant_paye: 400, montant_restant: 600,
  produits: [], retour: 0, status: "livrée", client: { nom: "Awa" },
} as unknown as Order;

let racine: Root;
const attendre = (ms = 350) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const cliquer = async (choix: string, texte: RegExp) => {
  const cible = [...document.querySelectorAll<HTMLElement>(choix)].filter((e) => texte.test(e.getAttribute("aria-label") || e.textContent || ""));
  expect(cible.length, String(texte)).toBeGreaterThan(0);
  act(() => cible[cible.length - 1].click());
  await attendre();
};

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia ??= ((q: string) => ({ matches: true, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })) as never;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  localStorage.setItem("access_token", "jeton-de-test");
  racine = createRoot(document.body.appendChild(document.createElement("div")));
});
vi.setConfig({ testTimeout: 60000 });
afterEach(() => { act(() => racine.unmount()); document.body.innerHTML = ""; vi.restoreAllMocks(); });

const payer = async (mode?: RegExp) => {
  const envoi = vi.spyOn(axios, "post").mockResolvedValue({ data: { livraison: {} } });
  const rien = vi.fn();
  act(() => racine.render(
    <MemoryRouter><App>
      <OrdersTable orders={[vente]} activeMenu={null} onMenuToggle={rien} onDelete={rien} onShowDetails={rien}
        onCompletePayment={async () => {}} onReturnSuccess={rien} onOrderUpdated={rien} vue="tableau" />
    </App></MemoryRouter>,
  ));
  await attendre();
  const action = document.querySelector<HTMLElement>("button[aria-label=Action]")!;
  act(() => { action.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); action.click(); });
  await attendre(500);
  await cliquer(".ant-dropdown-menu-item", /Finaliser/);
  if (mode) await cliquer(".ant-modal-wrap button", mode);
  await cliquer(".ant-modal-wrap button", /^Continuer/);
  await cliquer(".ant-modal-wrap button", /^Oui, confirmer/);
  return envoi.mock.calls[0];
};

it("envoie espèces par défaut", async () => {
  const [adresse, corps] = await payer();
  expect(adresse).toContain(`ajouter-paiement/${vente.id}`);
  expect(corps).toEqual({ montant: 600, methode: "cash" });
});

it("envoie le mode choisi", async () => {
  expect((await payer(/^Orange Money$/))[1]).toEqual({ montant: 600, methode: "om" });
});
