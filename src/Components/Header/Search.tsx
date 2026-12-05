// Recherche globale de l'en-tête : articles, clients, ventes (numéro, facture,
// client), fournisseurs, et les pages du menu. Chacun ne trouve que ce qu'il voit
// déjà dans ses écrans (le serveur limite au magasin, à la boutique ou à la caisse).
// Clavier : Ctrl+K (ou /) pour chercher, ↑ ↓ pour choisir, Entrée pour ouvrir, Échap pour fermer.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  Boxes, Factory, LayoutGrid, Loader2, ReceiptText, Search, Users, X,
} from "lucide-react";
import { api } from "../../api/client";
import { espace } from "../../espaceRole";
import { cheminsVente, estCaissier } from "../admin/livaision/venteRole";

interface Article { id: string; nom: string; categorie?: string | null; stock: number; unite?: string | null; prix: number; code_barre?: string | null }
interface Client { id: string; nom: string; telephone?: string | null; quartier?: string | null; ville?: string | null; dette: number; solde: number }
interface Vente { id: string; numero: string; facture: string; client: string; montant: number; reste: number; statut_paiement?: string; date?: string }
interface Fournisseur { id: string; nom: string; telephone?: string | null; ville?: string | null }
interface Resultats {
  articles: Article[]; clients: Client[]; ventes: Vente[]; fournisseurs: Fournisseur[];
  totaux: Partial<Record<"articles" | "clients" | "ventes" | "fournisseurs", number>>;
}
interface Ligne { cle: string; groupe: string; titre: string; detail: string; droite?: string; ton?: "rouge" | "vert"; aller: string }

const argent = (n: number) => `${Math.round(n || 0).toLocaleString("fr-FR")} F`;
const sansAccents = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Pages du menu accessibles au rôle connecté (raccourcis de navigation). */
const pagesDuRole = (): { titre: string; aller: string }[] => {
  if (estCaissier()) {
    return [
      { titre: "Nouvelle vente", aller: "/caisse/ventes/nouvelle" },
      { titre: "Mes ventes", aller: "/caisse/ventes" },
      { titre: "Ma caisse", aller: "/caisse/session" },
      { titre: "Mes statistiques", aller: "/caisse/statistiques" },
      { titre: "Paramètres", aller: "/caisse/parametres" },
    ];
  }
  const e = espace();
  const liste = [
    { titre: "Accueil", aller: e.accueil },
    { titre: "Tableau de bord", aller: e.tableau },
    { titre: "Nouvelle vente", aller: e.nouvelleVente },
    { titre: e.gerant ? "Mes ventes" : "Ventes", aller: e.ventes },
    { titre: "Articles", aller: e.articles },
    { titre: "Clients", aller: e.clients },
    { titre: "Nouveau client", aller: e.nouveauClient },
    { titre: "Rapports", aller: e.rapports },
    { titre: "Assistant IA", aller: e.ia },
    { titre: "Paramètres", aller: e.parametres },
  ];
  if (e.gerant) liste.push({ titre: "Caissiers", aller: "/dashboard/caissiers" });
  if (!e.gerant) {
    const B = "/admin/dashboard";
    liste.push(
      { titre: "Caisses", aller: `${B}/caisses` },
      { titre: "Approvisionnements", aller: `${B}/produits_approvisionnements?onglet=approvisionnements` },
      { titre: "Catégories", aller: `${B}/produits_approvisionnements/categories` },
      { titre: "Fournisseurs", aller: `${B}/produits_approvisionnements/fournisseurs` },
      { titre: "Codes-barres", aller: `${B}/produits_approvisionnements/codes-barres` },
      { titre: "Messages clients", aller: `${B}/messages` },
      { titre: "Comptabilité", aller: `${B}/finance` },
      { titre: "Dépenses", aller: `${B}/charges` },
      { titre: "Équipe", aller: `${B}/users` },
    );
  }
  return liste;
};

const GROUPES: Record<string, { titre: string; icone: ReactNode }> = {
  pages: { titre: "Pages", icone: <LayoutGrid size={14} /> },
  articles: { titre: "Articles", icone: <Boxes size={14} /> },
  clients: { titre: "Clients", icone: <Users size={14} /> },
  ventes: { titre: "Ventes", icone: <ReceiptText size={14} /> },
  fournisseurs: { titre: "Fournisseurs", icone: <Factory size={14} /> },
};

const SearchComponent = () => {
  const navigate = useNavigate();
  const champ = useRef<HTMLInputElement>(null);
  const boite = useRef<HTMLDivElement>(null);
  const [saisie, setSaisie] = useState("");
  const [ouvert, setOuvert] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState(false);
  const [res, setRes] = useState<Resultats | null>(null);
  const [actif, setActif] = useState(0);

  // Ctrl+K ou « / » : aller à la recherche depuis n'importe quel écran.
  useEffect(() => {
    const raccourci = (e: KeyboardEvent) => {
      const cible = e.target as HTMLElement;
      const dansUnChamp = ["INPUT", "TEXTAREA", "SELECT"].includes(cible?.tagName) || cible?.isContentEditable;
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !dansUnChamp)) {
        e.preventDefault();
        champ.current?.focus();
        setOuvert(true);
      }
    };
    window.addEventListener("keydown", raccourci);
    return () => window.removeEventListener("keydown", raccourci);
  }, []);

  // Fermer en cliquant ailleurs.
  useEffect(() => {
    const dehors = (e: MouseEvent) => {
      if (boite.current && !boite.current.contains(e.target as Node)) setOuvert(false);
    };
    document.addEventListener("mousedown", dehors);
    return () => document.removeEventListener("mousedown", dehors);
  }, []);

  // Interroger le serveur 250 ms après la dernière frappe.
  useEffect(() => {
    const q = saisie.trim();
    if (q.length < 2) {
      setRes(null);
      setChargement(false);
      return;
    }
    setChargement(true);
    setErreur(false);
    const controle = new AbortController();
    const minuterie = window.setTimeout(async () => {
      try {
        const { data } = await api.get<Resultats>("/recherche", { params: { q }, signal: controle.signal });
        setRes(data);
        setActif(0);
      } catch {
        if (!controle.signal.aborted) setErreur(true);
      } finally {
        if (!controle.signal.aborted) setChargement(false);
      }
    }, 250);
    return () => {
      controle.abort();
      window.clearTimeout(minuterie);
    };
  }, [saisie]);

  const lignes = useMemo<Ligne[]>(() => {
    const q = sansAccents(saisie.trim());
    if (q.length < 2) return [];
    const caissier = estCaissier();
    const e = caissier ? null : espace();
    const ventes = cheminsVente();
    const l: Ligne[] = [];
    pagesDuRole()
      .filter((p) => sansAccents(p.titre).includes(q))
      .slice(0, 4)
      .forEach((p) => l.push({ cle: `p-${p.aller}`, groupe: "pages", titre: p.titre, detail: "Ouvrir la page", aller: p.aller }));
    if (!res) return l;
    res.articles.forEach((a) => l.push({
      cle: `a-${a.id}`, groupe: "articles", titre: a.nom,
      detail: [a.categorie, a.code_barre].filter(Boolean).join(" · ") || "Article",
      droite: a.stock > 0 ? `${a.stock.toLocaleString("fr-FR")} en stock · ${argent(a.prix)}` : "Rupture",
      ton: a.stock > 0 ? undefined : "rouge",
      aller: caissier ? "/caisse/ventes/nouvelle" : e!.articleDetail(a.id),
    }));
    res.clients.forEach((c) => l.push({
      cle: `c-${c.id}`, groupe: "clients", titre: c.nom,
      detail: [c.telephone, c.quartier || c.ville].filter(Boolean).join(" · ") || "Client",
      droite: c.dette > 0 ? `Doit ${argent(c.dette)}` : c.solde > 0 ? `Avance ${argent(c.solde)}` : "À jour",
      ton: c.dette > 0 ? "rouge" : c.solde > 0 ? "vert" : undefined,
      aller: `${e!.clients}?client=${c.id}`,
    }));
    res.ventes.forEach((v) => l.push({
      cle: `v-${v.id}`, groupe: "ventes", titre: `${v.numero} · ${v.client}`,
      detail: `${v.facture}${v.date ? " · " + new Date(v.date).toLocaleDateString("fr-FR") : ""}`,
      droite: v.reste > 0 ? `${argent(v.montant)} · reste ${argent(v.reste)}` : `${argent(v.montant)} · payée`,
      ton: v.reste > 0 ? "rouge" : "vert",
      aller: `${ventes.liste}?vente=${v.id}`,
    }));
    res.fournisseurs.forEach((f) => l.push({
      cle: `f-${f.id}`, groupe: "fournisseurs", titre: f.nom,
      detail: [f.telephone, f.ville].filter(Boolean).join(" · ") || "Fournisseur",
      aller: "/admin/dashboard/produits_approvisionnements/fournisseurs",
    }));
    return l;
  }, [res, saisie]);

  const ouvrir = (ligne?: Ligne) => {
    if (!ligne) return;
    setOuvert(false);
    setSaisie("");
    champ.current?.blur();
    navigate(ligne.aller);
  };

  const clavier = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActif((i) => Math.min(i + 1, lignes.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActif((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); ouvrir(lignes[actif]); }
    else if (e.key === "Escape") { setOuvert(false); champ.current?.blur(); }
  };

  const montrer = ouvert && saisie.trim().length >= 2;
  let index = -1;

  return (
    <div ref={boite} className="relative w-full min-w-0 max-w-[800px] flex-1">
      <div className={`flex items-center gap-2 rounded-lg border bg-gray-100 px-3 py-2 transition sm:px-4 ${ouvert ? "border-purple-300 bg-white ring-2 ring-purple-100" : "border-white"}`}>
        <Search className="h-5 w-5 shrink-0 text-gray-400" />
        <input
          ref={champ}
          type="text"
          value={saisie}
          onChange={(e) => { setSaisie(e.target.value); setOuvert(true); }}
          onFocus={() => setOuvert(true)}
          onKeyDown={clavier}
          placeholder="Rechercher..."
          aria-label="Rechercher un article, un client, une vente"
          role="combobox"
          aria-expanded={montrer}
          className="w-full min-w-0 border-none bg-transparent text-sm outline-none"
        />
        {chargement && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-purple-700" />}
        {saisie && !chargement && (
          <button type="button" onClick={() => { setSaisie(""); champ.current?.focus(); }} title="Effacer" className="shrink-0 text-gray-400 hover:text-gray-700">
            <X className="h-4 w-4" />
          </button>
        )}
        {!saisie && (
          <kbd className="hidden shrink-0 rounded border border-gray-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-gray-500 md:inline">Ctrl K</kbd>
        )}
      </div>

      {montrer && (
        <div role="listbox" className="absolute left-0 right-0 top-full z-50 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border border-purple-100 bg-white p-2 shadow-2xl sm:min-w-[440px]">
          {erreur && <p className="px-3 py-4 text-sm text-red-600">La recherche n'a pas abouti. Réessayez.</p>}
          {!erreur && !chargement && lignes.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-slate-500">Aucun résultat pour « {saisie.trim()} ».</p>
          )}
          {Object.keys(GROUPES).map((g) => {
            const du = lignes.filter((l) => l.groupe === g);
            if (!du.length) return null;
            const total = g === "pages" ? du.length : (res?.totaux as Record<string, number> | undefined)?.[g] ?? du.length;
            return (
              <div key={g} className="mb-1">
                <p className="flex items-center gap-1.5 px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-purple-900/70">
                  {GROUPES[g].icone} {GROUPES[g].titre}
                  {total > du.length && <span className="font-medium normal-case tracking-normal text-slate-400">· {du.length} sur {total}</span>}
                </p>
                {du.map((l) => {
                  index += 1;
                  const i = index;
                  return (
                    <button
                      key={l.cle}
                      type="button"
                      role="option"
                      aria-selected={i === actif}
                      onMouseEnter={() => setActif(i)}
                      onClick={() => ouvrir(l)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left ${i === actif ? "bg-purple-50" : "hover:bg-slate-50"}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-slate-900">{l.titre}</span>
                        <span className="block truncate text-xs text-slate-500">{l.detail}</span>
                      </span>
                      {l.droite && (
                        <span className={`shrink-0 text-xs font-semibold ${l.ton === "rouge" ? "text-red-600" : l.ton === "vert" ? "text-emerald-700" : "text-slate-600"}`}>
                          {l.droite}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {lignes.length > 0 && (
            <p className="border-t border-slate-100 px-3 pt-2 text-[11px] text-slate-400">↑ ↓ pour choisir · Entrée pour ouvrir · Échap pour fermer</p>
          )}
        </div>
      )}
    </div>
  );
};

export default SearchComponent;
