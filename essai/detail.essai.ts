import { expect, Page, test } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
const S = "essai-sortie/photos";
const ouvrir = async (page: Page, v: string, cas: string, l: number, h: number, langue = "fr") => {
  await page.setViewportSize({ width: l, height: h });
  await page.route("**:3006/**", (r) => {
    const u = r.request().url(), entetes = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: entetes });
    const json = /permissions/.test(u) ? { permissions: [] } : /users\/me/.test(u) ? { _id: "1", role: "admin", name: "Essai", first_name: "Admin" }
      : /magasin/.test(u) ? { magasin: { _id: "1", denomination: "Boutique Essai", ville: "Douala", telephone: "+237690000000" } } : {};
    return r.fulfill({ json, headers: entetes });
  });
  await page.addInitScript((g) => { localStorage.setItem("access_token", "essai"); localStorage.setItem("role", "admin"); localStorage.setItem("app-language", g); }, langue);
  await page.goto(`/essai.html?v=${v}&cas=${cas}`);
  await page.locator(".ant-drawer-body").waitFor();
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(900);
};
const photo = async (page: Page, nom: string) => { mkdirSync(S, { recursive: true }); return page.screenshot({ path: `${S}/${nom}.jpg`, type: "jpeg", quality: 72 }); };
const hauteur = (page: Page) => page.evaluate(() => { const b = document.querySelector(".ant-drawer-body")!, t = document.querySelector(".ant-drawer-header")!; return Math.ceil(b.scrollHeight + t.clientHeight + 2); });
/** Ce qui dépasse, ce qui se chevauche. */
const defauts = (page: Page) => page.evaluate(() => {
  const L = document.documentElement.clientWidth, res: string[] = [], d = document.querySelector<HTMLElement>(".ant-drawer-content")!;
  for (const e of [d, d.querySelector<HTMLElement>(".ant-drawer-body")!]) if (e.scrollWidth > e.clientWidth + 1) res.push(`défile ${e.className} ${e.scrollWidth}/${e.clientWidth}`);
  for (const e of d.querySelectorAll<HTMLElement>("*")) {
    const r = e.getBoundingClientRect(); if (!r.width) continue;
    if (r.right > L + 1 || r.left < -1) res.push(`dépasse ${e.tagName} ${(e.textContent || "").slice(0, 30)} ${Math.round(r.left)}-${Math.round(r.right)}`);
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).display !== "inline" && !e.closest(".ant-badge,svg") && !(e.scrollWidth - e.clientWidth === 10 && e.querySelector(".lucide-x"))) res.push(`contenu coupé ${e.tagName}.${String(e.className).slice(0, 40)} ${(e.textContent || "").slice(0, 30)} ${e.scrollWidth}/${e.clientWidth}`);
  }
  const b = [...d.querySelectorAll<HTMLElement>(".ant-drawer-header button, .ant-drawer-header .ant-tag")].map((e) => [e.textContent || "×", e.getBoundingClientRect()] as const);
  b.forEach(([n, r], i) => b.slice(i + 1).forEach(([m, q]) => { if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2) res.push(`chevauche ${n} / ${m}`); }));
  return [...new Set(res)].slice(0, 25);
});
for (const l of [360, 412]) test(`avant ${l}`, async ({ page }) => {
  await ouvrir(page, "avant", "simple", l, 780); console.log("AVANT", l, JSON.stringify(await defauts(page))); await photo(page, `avant-${l}`);
});
for (const l of [320, 360, 375, 412, 767]) for (const cas of ["simple", "long"]) for (const g of l === 360 || l === 320 ? ["fr", "ar", "en", "de"] : ["fr"])
  test(`après ${l} ${cas} ${g}`, async ({ page }) => {
    await ouvrir(page, "apres", cas, l, 780, g);
    const nom = `apres-${l}-${cas}-${g}`;
    if (g === "fr" && cas === "simple") await photo(page, nom);
    const d = await defauts(page); console.log("BOUTONS", nom, JSON.stringify(await page.locator(".ant-drawer-header button, .ant-drawer-header .ant-tag").evaluateAll((n) => n.map((e) => { const r = e.getBoundingClientRect(); return [e.textContent, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }))));
    if ((l === 360 || l === 412) || (l === 320 && g === "fr")) { await page.setViewportSize({ width: l, height: await hauteur(page) }); await page.waitForTimeout(400); await photo(page, `entier-${nom}`); }
    expect(d).toEqual([]);
  });
for (const l of [768, 820, 1024, 1366]) for (const cas of ["simple", "long"]) test(`inchangé ${l} ${cas}`, async ({ browser }) => {
  const im: Buffer[] = [];
  for (const v of ["avant", "apres"]) { const p = await browser.newPage(); await ouvrir(p, v, cas, l, 1000); im.push(await p.screenshot()); if (v === "apres" && cas === "simple" && (l === 820 || l === 1366)) await photo(p, `apres-${l}`); await p.close(); }
  expect(im[0].equals(im[1])).toBe(true);
});
for (const cas of ["simple", "long"]) test(`téléchargement, ticket, menu A4 et fermeture ${cas}`, async ({ browser }) => {
  const pdf: string[] = [], tickets: string[] = [];
  for (const [v, l] of [["avant", 1366], ["apres", 1366], ["apres", 360]] as const) {
    const p = await browser.newPage(); await ouvrir(p, v, cas, l, 780);
    const [f] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: /Télécharger$/ }).first().click()]);
    pdf.push(readFileSync((await f.path())!, "latin1").replace(/\/CreationDate \([^)]*\)/g, "").replace(/\/ID \[[^\]]*\]/g, "") + f.suggestedFilename());
    await p.waitForTimeout(500);
    const appel = p.waitForRequest((r) => /tickets/.test(r.url()));
    await p.getByRole("button", { name: /Imprimer le ticket/ }).click(); const a = await appel; tickets.push(a.method() + a.url());
    await p.waitForTimeout(800);
    await p.locator(".ant-drawer-header .ant-dropdown-trigger").click(); await expect(p.getByText("Imprimer la facture A4")).toBeVisible();
    if (l === 360) { await p.waitForTimeout(400); await photo(p, "menu-a4-360"); }
    await p.locator(".ant-drawer-header .lucide-truck").click(); await p.waitForTimeout(400);
    // Ordinateur, « Retour partiel » : la croix est déjà recouverte avant la correction.
    if (cas === "long" && l !== 360) { await p.close(); continue; }
    await p.locator(".ant-drawer-header button").nth(l === 360 ? 0 : 3).click(); await p.waitForTimeout(500);
    expect(await p.evaluate(() => document.body.dataset.ferme)).toBe("oui"); await p.close();
  }
  expect(pdf[0].length).toBeGreaterThan(5000); expect(pdf[1] === pdf[0]).toBe(true); expect(pdf[2] === pdf[0]).toBe(true);
  expect(new Set(tickets).size).toBe(1);
});
