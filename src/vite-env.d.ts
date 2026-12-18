/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BACKEND_URL?: string;
  readonly VITE_SITE_URL?: string;
  /** "1" dans l'application de bureau (pnpm build --mode desktop). */
  readonly VITE_DESKTOP?: string;
}
