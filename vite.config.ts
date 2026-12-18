import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Application de bureau (Tauri) : `pnpm build --mode desktop` lit .env.desktop
  // et sort dans dist-desktop/. Les assets restent en chemins absolus (base "/") :
  // Tauri sert dist-desktop/ à la racine et renvoie index.html pour les routes
  // inconnues, donc BrowserRouter fonctionne comme sur le web.
  const bureau = mode === 'desktop'
  return {
    plugins: [
      tailwindcss(),
      react()
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: bureau ? { outDir: 'dist-desktop' } : undefined,
    server: bureau
      ? { host: '127.0.0.1', port: 1420, strictPort: true } // devUrl de `tauri dev`
      : {
          host: true,   // 👈 IMPORTANT
          port: 5173
        },
  }
})
