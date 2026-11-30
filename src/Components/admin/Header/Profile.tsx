// Compte connecté dans l'en-tête : initiale, e-mail, rôle et magasin, déconnexion.
import { useEffect, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import { demanderDeconnexion } from '../../../Modules/Authentification/ConfirmationDeconnexion';

const ROLES: Record<string, string> = {
  admin: 'Administrateur',
  manager: 'Manager',
  gerant: 'Gérant',
  caissier: 'Caissier',
  staff: 'Équipe Lumistock',
  deliverer: 'Livreur',
  client: 'Client',
};

const Profile = () => {
  const [ouvert, setOuvert] = useState(false);
  const zoneRef = useRef<HTMLDivElement>(null);
  const email = localStorage.getItem('email') || '';
  const role = localStorage.getItem('role') || '';
  const magasin = localStorage.getItem('denomination_magasin') || '';

  // Le menu se ferme au clic ailleurs ou avec Échap.
  useEffect(() => {
    if (!ouvert) return;
    const clicDehors = (e: MouseEvent) => {
      if (zoneRef.current && !zoneRef.current.contains(e.target as Node)) setOuvert(false);
    };
    const echap = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOuvert(false);
    };
    document.addEventListener('mousedown', clicDehors);
    document.addEventListener('keydown', echap);
    return () => {
      document.removeEventListener('mousedown', clicDehors);
      document.removeEventListener('keydown', echap);
    };
  }, [ouvert]);

  // Demande confirmation, puis révoque la session côté serveur (voir ConfirmationDeconnexion).
  // L'application commence à /login (le site public est un projet séparé).
  const deconnecter = () => {
    setOuvert(false);
    demanderDeconnexion('/login');
  };

  return (
    <div className="relative" ref={zoneRef}>
      <button
        type="button"
        onClick={() => setOuvert((o) => !o)}
        aria-expanded={ouvert}
        aria-haspopup="menu"
        className="flex items-center gap-2 rounded-xl p-1 pr-2 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-300"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-purple-950 text-sm font-bold text-white">
          {(email.charAt(0) || '?').toUpperCase()}
        </span>
        <span className="hidden max-w-[220px] truncate text-sm font-medium text-slate-700 md:inline">{email}</span>
      </button>

      {ouvert && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="truncate text-sm font-semibold text-slate-900">{email}</p>
            {role && (
              <p className="mt-0.5 truncate text-xs text-slate-500">
                {ROLES[role.toLowerCase()] || role}
                {magasin ? ` · ${magasin}` : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={deconnecter}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50"
          >
            <LogOut className="h-4 w-4" />
            Déconnexion
          </button>
        </div>
      )}
    </div>
  );
};

export default Profile;
