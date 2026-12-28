"""Outils communs des essais : appels HTTP, attentes, programmes lancés et réseau de test."""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PC, SERVEUR, RELAIS = "http://127.0.0.1:47306", "http://127.0.0.1:48000", "http://127.0.0.1:48001"
MOT_DE_PASSE = "MotDePasse2026"


def appel(methode, url, corps=None, jeton=None, formulaire=False):
    entetes = {"Authorization": f"Bearer {jeton}"} if jeton else {}
    donnees_envoi = None
    if formulaire:
        entetes["Content-Type"] = "multipart/form-data; boundary=lim"
        donnees_envoi = "".join(
            f'--lim\r\nContent-Disposition: form-data; name="{c}"\r\n\r\n{v}\r\n' for c, v in corps.items()).encode() + b"--lim--\r\n"
    elif corps is not None:
        entetes["Content-Type"] = "application/json"
        donnees_envoi = json.dumps(corps).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(url, donnees_envoi, entetes, method=methode), timeout=90) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


def verifier(titre, obtenu, attendu):
    print(("OK    " if obtenu == attendu else "ÉCHEC ") + titre, flush=True)
    if obtenu != attendu:
        raise SystemExit(f"  obtenu : {obtenu!r}\n  attendu : {attendu!r}")


def attendre(titre, condition, secondes=90):
    fin = time.time() + secondes
    while time.time() < fin:
        try:
            if condition():
                print("OK    " + titre, flush=True)
                return
        except OSError:
            pass
        time.sleep(1)
    raise SystemExit(f"ÉCHEC {titre} : rien après {secondes} s")


def connexion(base, email, mot_de_passe=MOT_DE_PASSE):
    statut, r = appel("POST", f"{base}/auth/login", {"email": email, "password": mot_de_passe})
    return statut, r, (r or {}).get("access_token")


def article(base, jeton, nom):
    statut, r = appel("POST", f"{base}/produits", {"nom": nom, "prix": "100", "prix_achat": "50", "quantite": "10", "unite": "pièce"},
                      jeton, formulaire=True)
    verifier(f"article « {nom} » créé", statut, 201)
    return r["produit_id"]


def articles(base, jeton):
    return {p["nom"]: p["quantite"] for p in appel("GET", f"{base}/produits", jeton=jeton)[1]}


def vendre(base, jeton, produit, quantite):
    """Vente au comptoir payée en espèces ; retourne son identifiant."""
    statut, r = appel("POST", f"{base}/admin_or_manager/livraisons", {
        "produits": [{"produit_id": produit, "quantite": quantite, "prix": 100}], "statut_paiement": "payé", "methode_paiement": "cash",
        "montant_paye": quantite * 100, "paiements": [{"methode": "cash", "montant": quantite * 100}]}, jeton)
    verifier(f"vente de {quantite}", statut, 201)
    return r["livraison_id"]


class Banc:
    """Lance l'application et le serveur de test, et les arrête à la fin."""

    def __init__(self, appli, backend, distant=SERVEUR):
        self.appli, self.backend = (str(Path(p).resolve()) for p in (appli, backend))
        self.donnees = Path(tempfile.mkdtemp())
        self.env = {**os.environ, "XDG_DATA_HOME": str(self.donnees), "LUMISTOK_REMOTE": distant}
        self.programmes = []

    def __enter__(self):
        return self

    def __exit__(self, *_):
        for p in self.programmes:
            p.terminate()

    def lancer(self, *commande):
        self.programmes.append(subprocess.Popen(commande, env=self.env))
        return self.programmes[-1]

    def lancer_appli(self):
        return self.lancer(self.appli)

    def lancer_serveur(self):
        serveur = self.lancer(sys.executable, str(Path(__file__).with_name("serveur.py")), self.backend)
        attendre("serveur en ligne", lambda: appel("GET", f"{SERVEUR}/sync/health")[0] == 200)
        return serveur


class Relais:
    """Réseau entre l'application et le serveur : coupé, lent, ou coupé juste avant la réponse."""

    def __init__(self):
        self.coupe = False         # aucune requête ne passe
        self.perdre = 0            # nombre de réponses à /sync/push perdues (la requête, elle, arrive)
        self.refuser = 0           # nombre de /sync/push refusés (403) sans atteindre le serveur
        self.lenteur = 0           # secondes d'attente avant la réponse à /sync/push
        self.envoi = threading.Event()  # un /sync/push a été traité par le serveur
        relais = self

        class Passage(BaseHTTPRequestHandler):
            def _passer(self):
                corps = self.rfile.read(int(self.headers.get("Content-Length") or 0)) or None
                if relais.coupe:
                    self.close_connection = True
                    return
                if self.path.startswith("/sync/push") and not relais.perdre and relais.refuser:
                    relais.refuser -= 1
                    self.send_response(403)
                    self.send_header("Content-Length", "2")
                    self.end_headers()
                    self.wfile.write(b"{}")
                    return
                entetes = {k: v for k, v in self.headers.items() if k.lower() not in ("host", "connection", "accept-encoding")}
                try:
                    with urllib.request.urlopen(urllib.request.Request(SERVEUR + self.path, corps, entetes, method=self.command), timeout=90) as r:
                        statut, reponse, genre = r.status, r.read(), r.headers.get("Content-Type")
                except urllib.error.HTTPError as e:
                    statut, reponse, genre = e.code, e.read(), e.headers.get("Content-Type")
                except OSError:
                    self.close_connection = True
                    return
                if self.path.startswith("/sync/push"):
                    relais.envoi.set()
                    time.sleep(relais.lenteur)
                    if relais.perdre:
                        relais.perdre -= 1
                        self.close_connection = True
                        return
                self.send_response(statut)
                self.send_header("Content-Type", genre or "application/json")
                self.send_header("Content-Length", str(len(reponse)))
                self.end_headers()
                self.wfile.write(reponse)

            do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = _passer

            def log_message(self, *_):
                pass

        self.serveur = ThreadingHTTPServer(("127.0.0.1", 48001), Passage)
        threading.Thread(target=self.serveur.serve_forever, daemon=True).start()
