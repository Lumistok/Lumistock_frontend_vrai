// Sans src/antdReact19.ts, message.error(…) et Modal.confirm(…) n'affichent rien avec
// React 19 : une vente refusée par le serveur restait sans explication.
import "../antdReact19";
import { message, Modal } from "antd";
import { afterEach, expect, it, vi } from "vitest";

afterEach(async () => {
  message.destroy();
  Modal.destroyAll();
  await new Promise((fin) => setTimeout(fin, 100)); // antd démonte ses fenêtres au tour suivant
});

it("affiche les messages statiques d'antd", async () => {
  message.error("Stock insuffisant pour « Riz »");
  await vi.waitFor(() => expect(document.body.textContent).toContain("Stock insuffisant pour « Riz »"));
});

it("ouvre les confirmations statiques d'antd", async () => {
  Modal.confirm({ title: "Relier cet ordinateur ?" });
  await vi.waitFor(() => expect(document.body.textContent).toContain("Relier cet ordinateur ?"));
});

it("main.tsx charge le réglage", async () => {
  const { readFileSync } = await import("node:fs");
  expect(readFileSync("src/main.tsx", "utf8")).toContain("./antdReact19");
});
