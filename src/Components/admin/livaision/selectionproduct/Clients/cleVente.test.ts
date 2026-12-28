import { beforeEach, describe, expect, it, vi } from "vitest";
import { useProductStore } from "./api/useProductStore";
import { cleVente, envoyerVente, oublierCleVente } from "./cleVente";

const refus = (status: number, data: object) => ({ response: { status, data } });
const remplirPanier = (n: number) =>
  useProductStore.setState({ selectedProducts: Array.from({ length: n }, (_, i) => ({ id: String(i) })) as never });

describe("clé du panier", () => {
  beforeEach(() => {
    remplirPanier(0);
    oublierCleVente();
  });

  it("reste la même quand la réponse se perd, jusqu'à la vente enregistrée", async () => {
    remplirPanier(1);
    const poster = vi.fn().mockRejectedValueOnce(new Error("Network Error")).mockResolvedValueOnce({ status: 201 });
    await expect(envoyerVente({ a: 1 }, poster)).rejects.toThrow("Network Error");
    await envoyerVente({ a: 1 }, poster);
    const [premiere, seconde] = poster.mock.calls.map(([corps]) => corps.cle_vente);
    expect(premiere).toMatch(/^[0-9a-f]{32}$/);
    expect(seconde).toBe(premiere);
  });

  it("change quand le panier est vidé, pas quand un article est retiré", () => {
    remplirPanier(2);
    const cle = cleVente();
    remplirPanier(1);
    expect(cleVente()).toBe(cle);
    remplirPanier(0);
    expect(cleVente()).not.toBe(cle);
  });

  it("change après un panier déjà enregistré avec un autre contenu", async () => {
    const cle = cleVente();
    const erreur = refus(409, { error: "…", deja_enregistree: true });
    await expect(envoyerVente({}, () => Promise.reject(erreur))).rejects.toBe(erreur);
    expect(cleVente()).not.toBe(cle);
  });

  it("reste la même après un refus ordinaire, comme un stock insuffisant", async () => {
    const cle = cleVente();
    await expect(envoyerVente({}, () => Promise.reject(refus(409, { error: "Stock insuffisant" })))).rejects.toBeDefined();
    expect(cleVente()).toBe(cle);
  });

  it("repart sans clé avec une API qui ne la connaît pas", async () => {
    const poster = vi.fn()
      .mockRejectedValueOnce(refus(400, { error: { cle_vente: ["Unknown field."] } }))
      .mockResolvedValueOnce({ status: 201 });
    await envoyerVente({ a: 1 }, poster);
    expect(poster.mock.calls[1][0]).toEqual({ a: 1 });
  });
});
