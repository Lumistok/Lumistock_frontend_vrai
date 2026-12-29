import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".", testMatch: "*.essai.ts", workers: 2, outputDir: "../essai-sortie/resultats", reporter: "list",
  use: { baseURL: "http://127.0.0.1:5173", browserName: "chromium", deviceScaleFactor: 2, timezoneId: "Africa/Lagos", locale: "fr-FR" },
  webServer: { command: "pnpm exec vite --host 127.0.0.1 --port 5173", url: "http://127.0.0.1:5173/essai.html", timeout: 120000, cwd: ".." },
});
