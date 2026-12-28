import { defineConfig } from "@playwright/test";

const ecran = (name: string, width: number, height: number, locale = "fr") => ({
  name, use: { viewport: { width, height }, isMobile: width < 600, hasTouch: width < 600 }, metadata: { locale },
});
export default defineConfig({
  testDir: ".", testMatch: "*.essai.ts", workers: 2, retries: 0, timeout: 240_000, fullyParallel: true,
  outputDir: "../essai-sortie/resultats",
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:5173", browserName: "chromium", screenshot: "only-on-failure", actionTimeout: 12_000 },
  projects: [ecran("ordinateur", 1366, 800), ecran("telephone", 375, 812), ecran("tablette", 820, 1100), ecran("telephone-arabe", 375, 812, "ar"), ecran("ordinateur-arabe", 1366, 800, "ar")],
});
