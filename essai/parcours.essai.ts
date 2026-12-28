import { expect, Page, test, TestInfo } from "@playwright/test";
import { mkdirSync } from "node:fs";

const API = "http://127.0.0.1:3006", MDP = process.env.ESSAI_MDP!, A = "/admin/dashboard";
const langue = (i: TestInfo) => (i.project.metadata as { locale: string }).locale;
const photo = async (page: Page, i: TestInfo, nom: string, entiere = false) => {
  mkdirSync("essai-sortie/photos", { recursive: true });
  await page.screenshot({ path: `essai-sortie/photos/${i.project.name}--${nom}.jpg`, type: "jpeg", quality: 60, fullPage: entiere });
};
const connecter = async (page: Page, i: TestInfo, qui = "admin") => {
  await page.addInitScript((l) => { if (!localStorage.getItem("app-language")) localStorage.setItem("app-language", l); }, langue(i));
  await page.goto("/login");
  await page.locator("input[autocomplete=username]").fill(`${qui}@test.local`);
  await page.locator("input[autocomplete=current-password]").fill(MDP);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.waitForLoadState("networkidle");
};
/** Éléments visibles qui dépassent de l'écran sans défilement prévu, et débordement de la page. */
const debordements = (page: Page) => page.evaluate(() => {
  const L = document.documentElement.clientWidth, res: string[] = [];
  if (document.documentElement.scrollWidth > L + 1) res.push(`PAGE ${document.documentElement.scrollWidth}/${L}`);
  for (const e of document.querySelectorAll<HTMLElement>("body *")) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || (r.right <= L + 2 && r.left >= -2)) continue;
    let p = e.parentElement, cache = getComputedStyle(e).position === "fixed" && (r.left >= L || r.right <= 0);
    while (p && !cache) { const s = getComputedStyle(p); if (/auto|scroll|hidden|clip/.test(s.overflowX)) cache = true; if (s.position === "fixed" && (p.getBoundingClientRect().left >= L || p.getBoundingClientRect().right <= 0)) cache = true; p = p.parentElement; }
    if (cache || getComputedStyle(e).visibility === "hidden") continue;
    if (e.parentElement && (() => { const q = e.parentElement!.getBoundingClientRect(); return q.right > L + 2 || q.left < -2; })()) continue;
    res.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)} [${Math.round(r.left)}→${Math.round(r.right)}] ${(e.textContent || "").trim().slice(0, 40)}`);
  }
  return res.slice(0, 6);
});
const jeton = (page: Page) => page.evaluate(() => localStorage.getItem("access_token"));
const messages = (page: Page) => page.locator(".ant-message-notice, .ant-notification-notice, .Toastify__toast");
const fr = (i: TestInfo) => test.skip(langue(i) !== "fr", "parcours joué en français");

test("vente enregistrée", async ({ page }, i) => {
  fr(i); await connecter(page, i);
  await page.goto(`${A}/deliverys/develive`);
  await page.getByText("Riz parfumé 25 kg").first().click();
  await photo(page, i, "vente-1-choix");
  await page.getByRole("button", { name: /^Continuer/ }).first().click();
  await expect(page.getByRole("button", { name: /^(Valider|Enregistrer) la vente/ }).first()).toBeVisible();
  await photo(page, i, "vente-2-paiement");
  const reponse = page.waitForResponse((r) => /livraisons$/.test(r.url()) && r.request().method() === "POST");
  await page.getByRole("button", { name: /^(Valider|Enregistrer) la vente/ }).first().click();
  expect((await reponse).status()).toBe(201);
  await page.waitForTimeout(800); await photo(page, i, "vente-3-fin");
});

test("vente refusée : le message s'affiche", async ({ page, request }, i) => {
  fr(i); await connecter(page, i);
  const nom = `Lot unique ${{ ordinateur: 0, telephone: 1, tablette: 2 }[i.project.name] ?? 3}`;
  await page.goto(`${A}/deliverys/develive`);
  await page.getByText(nom).first().click();
  await page.getByRole("button", { name: /^Continuer/ }).first().click();
  await expect(page.getByRole("button", { name: /^(Valider|Enregistrer) la vente/ }).first()).toBeVisible();
  const h = { Authorization: `Bearer ${await jeton(page)}` };
  const articles = await (await request.get(`${API}/produits`, { headers: h })).json();
  const pid = articles.find((p: { nom: string }) => p.nom === nom)._id;
  const autre = await request.post(`${API}/admin_or_manager/livraisons`, { headers: h, data: { produits: [{ produit_id: pid, quantite: 2, prix: 100 }], statut_paiement: "payé", montant_paye: 200 } });
  expect(autre.status()).toBe(201);
  await page.getByRole("button", { name: /^(Valider|Enregistrer) la vente/ }).first().click();
  await expect(messages(page).first()).toBeVisible();
  console.log("MESSAGE", i.project.name, await messages(page).allInnerTexts());
  await photo(page, i, "refus");
});

test("complément payé par Orange Money, puis retour", async ({ page, request }, i) => {
  fr(i); await connecter(page, i);
  const h = { Authorization: `Bearer ${await jeton(page)}` };
  const articles = await (await request.get(`${API}/produits`, { headers: h })).json();
  const pid = articles.find((p: { nom: string }) => p.nom === "Savon")._id;
  const nom = `Payeur ${i.project.name}`;
  await request.post(`${API}/clients/create`, { headers: h, multipart: { nom, telephone: `+23769000${{ ordinateur: 1001, telephone: 1002, tablette: 1003 }[i.project.name]}`, ville: "Douala", quartier: "Akwa" } });
  const liste = await (await request.get(`${API}/clients/`, { headers: h })).json();
  const client = (Array.isArray(liste) ? liste : liste.clients || liste.data).find((c: { nom: string }) => c.nom === nom);
  const r = await request.post(`${API}/admin_or_manager/livraisons`, { headers: h, data: { produits: [{ produit_id: pid, quantite: 2, prix: 500 }], statut_paiement: "partiellement payé", montant_paye: 400, client_id: client._id, paiements: [{ methode: "cash", montant: 400 }] } });
  const id = (await r.json()).livraison_id;
  await page.goto(`${A}/deliverys`);
  const ligne = page.locator("tr, .ant-card, article, li, div.rounded-2xl, div.rounded-xl").filter({ hasText: nom }).filter({ has: page.getByRole("button", { name: "Action" }) }).last();
  const ouvrir = async (menu: RegExp) => {
    await ligne.getByRole("button", { name: "Action" }).click();
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item").filter({ hasText: menu }).click();
  };
  await photo(page, i, "ventes-liste");
  await ouvrir(/Finaliser/);
  const fen = page.locator(".ant-modal-wrap:visible");
  await fen.getByRole("button", { name: "Orange Money" }).click();
  await page.waitForTimeout(400); await photo(page, i, "complement-1-mode");
  await fen.getByRole("button", { name: /^Continuer/ }).click();
  await expect(fen.getByRole("button", { name: /^Oui, confirmer/ })).toBeVisible();
  await page.waitForTimeout(700); await photo(page, i, "complement-2-confirmation");
  await fen.getByRole("button", { name: /^Oui, confirmer/ }).click();
  await expect(messages(page).first()).toBeVisible();
  const vente = await (await request.get(`${API}/livraisons/${id}`, { headers: h })).json();
  expect(((vente.livraison || vente).paiements as { methode: string }[]).map((p) => p.methode)).toEqual(["cash", "om"]);
  await page.waitForTimeout(1000);
  await ouvrir(/Retour/);
  await fen.locator("input").first().fill("1");
  await fen.locator("textarea").first().fill("Abîmé");
  await photo(page, i, "retour-1");
  const retour = page.waitForResponse((x) => /livraisons\/retour/.test(x.url()) && x.request().method() === "POST");
  await fen.getByRole("button", { name: /^Enregistrer le retour/ }).click();
  expect((await retour).status()).toBe(201);
  await page.goto(`${A}/deliverys/detaillivrason/${id}`); await page.waitForLoadState("networkidle");
  await expect(page.locator("body")).not.toContainText("Invalid Date");
  await photo(page, i, "retour-2-detail", true);
});

test("fiche des dettes : choix du mode", async ({ page }, i) => {
  await connecter(page, i);
  await page.goto(`${A}/customers`); await page.waitForLoadState("networkidle");
  await page.getByText(/^Dettes Clients$|^ديون العملاء$/).first().click();
  await page.waitForLoadState("networkidle"); await page.waitForTimeout(500);
  await photo(page, i, "dettes-liste");
  await page.locator(".ant-table-row:visible button.ant-btn-primary").first().click();
  await expect(page.locator(".ant-drawer form").first()).toBeVisible();
  await page.locator(".ant-drawer form").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(500); await photo(page, i, "dettes-paiement");
  expect.soft(await debordements(page)).toEqual([]);
});

test("formulaire fournisseur", async ({ page }, i) => {
  await connecter(page, i);
  await page.goto(`${A}/produits_approvisionnements/add_product`); await page.waitForLoadState("networkidle");
  const nouveau = page.getByRole("button", { name: /Nouveau fournisseur|مورد جديد|مورّد جديد/ }).first();
  await page.locator(".ant-select:has(#fournisseur)").click(); await nouveau.click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800); await page.locator("input[type=tel], .ant-input-group input, [class*=telephone] input").first().scrollIntoViewIfNeeded().catch(() => {}); await photo(page, i, "fournisseur-article"); await photo(page, i, "fournisseur-article-entier", true);
  expect.soft(await debordements(page)).toEqual([]);
  await page.goto(`${A}/produits_approvisionnements/fournisseurs`); await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /Nouveau fournisseur|مورد جديد|مورّد جديد/ }).first().click();
  await page.waitForTimeout(600); await photo(page, i, "fournisseur-page");
  expect.soft(await debordements(page)).toEqual([]);
});

const PAGES: Record<string, string[]> = {
  admin: ["accueil", "home", "produits_approvisionnements", "produits_approvisionnements/add_product", "produits_approvisionnements/codes-barres", "produits_approvisionnements/fournisseurs", "produits_approvisionnements/categories", "produits_approvisionnements/productselect", "deliverys", "deliverys/develive", "customers", "customers/addusers", "users", "users/addusersadmin", "parameter", "ia", "reports", "finance", "charges", "caisses", "messages", "support", "facturation/abonnement"].map((p) => `${A}/${p}`),
  gerant: ["accueil", "home", "delivery", "delivery/new-delivery", "products", "clients", "reports", "caissiers", "settings"].map((p) => `/dashboard/${p}`),
  caissier: ["ventes", "ventes/nouvelle", "session", "statistiques", "articles", "parametres"].map((p) => `/caisse/${p}`),
};
for (const qui of Object.keys(PAGES))
  test(`écrans ${qui}`, async ({ page }, i) => {
    const erreurs: string[] = [];
    page.on("pageerror", (e) => erreurs.push(e.message.slice(0, 200)));
    await connecter(page, i, qui);
    for (const p of PAGES[qui]) {
      await page.goto(p); await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(500);
      await photo(page, i, `ecran-${qui}-${p.split("/").slice(2).join("_")}`);
      const d = await debordements(page), t = await page.locator("body").innerText();
      if (d.length) console.log(`DEBORDE ${i.project.name} ${p}\n   ${d.join("\n   ")}`);
      expect.soft(t, p).not.toMatch(/Invalid Date|\bNaN\b|\[object Object\]/);
      expect.soft(new URL(page.url()).pathname, p).toBe(p);
    }
    expect.soft(erreurs).toEqual([]);
  });
