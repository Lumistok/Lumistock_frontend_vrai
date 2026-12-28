import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import './antdReact19';
import App from './App.tsx';
import './i18n';
import { installerTraductionInterface } from './traduction/interface';
import { installerIntercepteurSession } from './Modules/Authentification/services/session';
import { declarerClientRequetes } from './Modules/Authentification/services/donneesCompte';
import { statutErreur } from './api/client';
import { demarrerBureau } from './Modules/Bureau/synchro';

// Renouvelle automatiquement le token sur une réponse 401 (axios et fetch).
installerIntercepteurSession();

// Application de bureau : synchronisation, compte local, liens externes.
demarrerBureau();

// Traduit à l'affichage les textes d'interface écrits en français dans le code.
installerTraductionInterface();

// Application de bureau : le backend est sur l'ordinateur (127.0.0.1), il répond aussi
// sans connexion. Le mode par défaut (« online ») met les requêtes en pause dès que
// Windows signale la perte du réseau : la liste des articles s'affichait alors vide.
const modeReseau = import.meta.env.VITE_DESKTOP ? 'always' : 'online';

// Création du client React Query
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: modeReseau,
      refetchOnReconnect: true,
      // Une requête refusée (401 session finie, 403 droit, 404) ne se répare
      // pas en réessayant : seules les erreurs réseau ou serveur sont relancées.
      retry: (echecs, erreur) => {
        const statut = statutErreur(erreur);
        return !(statut >= 400 && statut < 500) && echecs < 2;
      },
    },
    mutations: { networkMode: modeReseau },
  },
});

// Vidé à la déconnexion et au changement de compte.
declarerClientRequetes(queryClient);

// Point d'entrée de l'application
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>
);



