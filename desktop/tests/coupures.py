"""Essais de synchronisation difficiles : coupures, ventes pendant l'envoi, caissier, mots de passe.

    python desktop/tests/coupures.py <binaire lumistok-desktop> <dépôt backend> [essai…]
"""
import json
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request

from outils import (MOT_DE_PASSE, PC, RELAIS, SERVEUR, Banc, Relais, appel, article, articles, attendre, connexion, vendre,
                    verifier)

ADMIN, MANAGER, GERANT, CAISSIER = (f"{role}@boutique.test" for role in ("admin", "manager", "gerant", "caissier"))


class Boutique:
    """Ordinateur relié à un magasin en ligne qui vend du riz (10 en stock)."""

    def __init__(self, banc):
        self.banc, self.relais = banc, Relais()
        banc.lancer_serveur()
        self.en_ligne = connexion(SERVEUR, ADMIN)[2]
        self.riz = article(SERVEUR, self.en_ligne, "Riz")
        self.appli = banc.lancer_appli()
        attendre("application démarrée", lambda: appel("GET", f"{PC}/local/etat")[0] == 200)
        statut, _, self.pc = connexion(PC, ADMIN)
        verifier("ordinateur relié", (statut, articles(PC, self.pc)), (200, {"Riz": 10}))
        time.sleep(3)  # fin du premier cycle

    def synchroniser(self):
        """Une connexion en ligne lance la synchronisation sans attendre 30 s."""
        self.pc = connexion(PC, ADMIN)[2] or self.pc

    def stocks(self):
        return articles(PC, self.pc).get("Riz"), articles(SERVEUR, self.en_ligne).get("Riz")

    def base_locale(self, requete):
        with sqlite3.connect(self.banc.donnees / "lumistok" / "lumistok.db", timeout=30) as connexion:
            return connexion.execute(requete).fetchall()

    def accord(self, stock):
        attendre(f"stock de {stock} des deux côtés", lambda: self.stocks() == (stock, stock), 45)
        time.sleep(2)
        self.synchroniser()
        time.sleep(3)
        verifier("stock stable après une autre synchronisation", self.stocks(), (stock, stock))


def reponse_perdue(b):
    """La connexion tombe après l'envoi, avant la réponse : la vente ne compte qu'une fois."""
    b.relais.perdre = 1
    vendre(PC, b.pc, b.riz, 3)
    b.synchroniser()
    b.accord(7)


def reponse_perdue_puis_refus(b):
    """La réponse se perd, puis le serveur refuse un moment ce compte : la vente ne compte toujours qu'une fois."""
    b.relais.perdre, b.relais.refuser = 1, 2
    vendre(PC, b.pc, b.riz, 3)
    for _ in range(4):
        b.synchroniser()
        time.sleep(2)
    verifier("refus reçus", b.relais.refuser, 0)
    b.accord(7)


def vente_pendant_envoi(b):
    """Une seconde vente pendant l'envoi de la première : chacune compte une fois."""
    b.relais.lenteur = 4
    b.relais.envoi.clear()
    vendre(PC, b.pc, b.riz, 3)
    b.synchroniser()
    b.relais.envoi.wait(40)
    vendre(PC, b.pc, b.riz, 1)
    time.sleep(4)
    b.relais.lenteur = 0
    b.accord(6)


def deux_cotes(b):
    """Ventes des deux côtés pendant la coupure, et prix changé en ligne."""
    def prix(base, jeton):
        return {p["nom"]: p["prix"] for p in appel("GET", f"{base}/produits", jeton=jeton)[1]}["Riz"]

    b.relais.coupe = True
    time.sleep(11)
    vendre(SERVEUR, b.en_ligne, b.riz, 2)
    statut, _ = appel("PUT", f"{SERVEUR}/produits/{b.riz}", {"prix": "120"}, b.en_ligne, formulaire=True)
    verifier("prix changé en ligne", (statut, prix(SERVEUR, b.en_ligne)), (200, 120))
    time.sleep(1)
    vendre(PC, b.pc, b.riz, 3)  # plus récente que le prix : elle ne doit pas ramener l'ancien
    b.relais.coupe = False
    attendre("réseau revenu", lambda: connexion(PC, ADMIN)[0] == 200)
    b.accord(5)
    verifier("prix changé en ligne gardé des deux côtés", (prix(PC, b.pc), prix(SERVEUR, b.en_ligne)), (120, 120))


def horloge(b):
    """L'heure de l'ordinateur était en avance puis a été corrigée : la vente part quand même."""
    b.appli.terminate()
    b.appli.wait()
    etat = b.banc.donnees / "lumistok" / "sync.json"
    contenu = json.loads(etat.read_text())
    contenu["last_push"] = "2031-01-01T00:00:00.000000"
    etat.write_text(json.dumps(contenu))
    b.banc.lancer_appli()
    attendre("application relancée", lambda: connexion(PC, ADMIN)[0] == 200)
    b.synchroniser()
    vendre(PC, b.pc, b.riz, 4)
    b.synchroniser()
    b.accord(6)


def caissier(b):
    """Le caissier ouvre une session : les ventes de l'ordinateur continuent de partir."""
    statut, r, jeton = connexion(PC, CAISSIER)
    verifier("caissier connecté", (statut, r.get("role")), (200, "caissier"))
    statut, _ = appel("POST", f"{PC}/caisse/session/ouvrir", {"fond_initial": 0}, jeton)
    verifier("caisse ouverte", statut in (200, 201), True)
    statut, r = appel("POST", f"{PC}/caisse/ventes", {
        "produits": [{"produit_id": b.riz, "quantite": 2, "prix": 100}], "statut_paiement": "payé",
        "paiements": [{"methode": "cash", "montant": 200}]}, jeton)
    verifier("vente du caissier", statut, 201)
    connexion(PC, CAISSIER)
    attendre("vente du caissier en ligne", lambda: articles(SERVEUR, b.en_ligne)["Riz"] == 8, 45)
    verifier("abonnement fermé au caissier", appel("GET", f"{PC}/billing/subscription", jeton=jeton)[0] in (401, 403), True)
    b.relais.coupe = True
    time.sleep(11)
    verifier("caissier reconnecté sans internet", connexion(PC, CAISSIER)[0], 200)
    verifier("compte jamais connecté ici refusé sans internet", connexion(PC, MANAGER)[0], 401)


def periode_cloturee(b):
    """Vente faite sans internet dans une période clôturée entre-temps : elle attend, puis part."""
    b.relais.coupe = True
    time.sleep(11)
    vente = vendre(PC, b.pc, b.riz, 3)
    b.base_locale(f"UPDATE livraisons SET created_at = datetime(created_at, '-3 days'), date_livraison = NULL WHERE _id = '{vente}'")
    hier = time.strftime("%Y-%m-%d", time.localtime(time.time() - 86400))
    statut, _ = appel("PUT", f"{SERVEUR}/compta/verrouillage", {"date": hier}, b.en_ligne)
    verifier("période clôturée en ligne", statut, 200)
    b.relais.coupe = False
    attendre("vente refusée et gardée", lambda: ("livraisons", vente, "periode_cloturee") in b.base_locale(
        'SELECT "table", id, raison FROM _sync_refus'), 45)
    verifier("vente toujours sur l'ordinateur", b.base_locale(f"SELECT COUNT(*) FROM livraisons WHERE _id = '{vente}'"), [(1,)])
    statut, _ = appel("PUT", f"{SERVEUR}/compta/verrouillage", {"date": None}, b.en_ligne)
    verifier("période rouverte", statut, 200)
    verifier("un manager se connecte", connexion(PC, MANAGER)[0], 200)
    attendre("vente envoyée", lambda: appel("GET", f"{SERVEUR}/livraisons/{vente}", jeton=b.en_ligne)[0] == 200, 45)
    attendre("plus aucun refus", lambda: b.base_locale("SELECT COUNT(*) FROM _sync_refus") == [(0,)], 15)


def gerant(b):
    """Le gérant synchronise sans recevoir les dépenses du magasin ; l'administrateur les reçoit ensuite."""
    verifier("gérant connecté", connexion(PC, GERANT)[0], 200)
    statut, _ = appel("POST", f"{SERVEUR}/charges/", {"nom": "Loyer", "montant": 50000, "categorie": "loyer"}, b.en_ligne)
    verifier("dépense créée en ligne", statut, 201)
    article(SERVEUR, b.en_ligne, "Sucre")
    connexion(PC, GERANT)
    attendre("article reçu", lambda: b.base_locale("SELECT COUNT(*) FROM produits WHERE nom = 'Sucre'") == [(1,)], 45)
    verifier("dépense non reçue", b.base_locale("SELECT COUNT(*) FROM charges"), [(0,)])
    b.synchroniser()
    attendre("dépense reçue par l'administrateur", lambda: b.base_locale("SELECT COUNT(*) FROM charges") == [(1,)], 45)


def mot_de_passe_en_ligne(b):
    """Mot de passe changé sur un autre appareil : le nouveau marche tout de suite ici."""
    # Un échec de connexion modifie la fiche locale ; elle doit quand même suivre le serveur.
    b.relais.coupe = True
    time.sleep(11)
    verifier("mauvais mot de passe refusé", connexion(PC, ADMIN, "Autre-2026")[0], 401)
    b.relais.coupe = False
    statut, _ = appel("POST", f"{SERVEUR}/auth/change_password", {
        "old_password": MOT_DE_PASSE, "new_password": "Nouveau-2026", "confirm_password": "Nouveau-2026"}, b.en_ligne)
    verifier("mot de passe changé en ligne", statut, 200)
    time.sleep(6)
    verifier("nouveau mot de passe accepté", connexion(PC, ADMIN, "Nouveau-2026")[0], 200)
    b.relais.coupe = True
    time.sleep(11)
    verifier("ancien mot de passe refusé hors ligne", connexion(PC, ADMIN)[0], 401)
    verifier("nouveau mot de passe accepté hors ligne", connexion(PC, ADMIN, "Nouveau-2026")[0], 200)


def mot_de_passe_ici(b):
    """Mot de passe changé depuis l'ordinateur relié : la session et la synchronisation continuent."""
    statut, r = appel("POST", f"{PC}/auth/change_password", {
        "old_password": MOT_DE_PASSE, "new_password": "Nouveau-2026", "confirm_password": "Nouveau-2026"}, b.pc)
    verifier("mot de passe changé", statut, 200)
    b.pc = r["access_token"]
    verifier("session toujours ouverte", appel("GET", f"{PC}/produits", jeton=b.pc)[0], 200)
    vendre(PC, b.pc, b.riz, 1)
    attendre("vente envoyée", lambda: articles(SERVEUR, connexion(SERVEUR, ADMIN, "Nouveau-2026")[2])["Riz"] == 9, 45)


def coupure_de_courant(b):
    """L'ordinateur s'éteint d'un coup : rien n'est perdu et l'application redémarre."""
    b.relais.coupe = True
    vendre(PC, b.pc, b.riz, 3)
    b.appli.kill()
    b.appli.wait()
    b.banc.lancer_appli()
    attendre("application relancée hors ligne", lambda: connexion(PC, ADMIN)[0] == 200, 60)
    time.sleep(5)
    b.synchroniser()
    verifier("vente gardée", articles(PC, b.pc), {"Riz": 7})
    b.relais.coupe = False
    b.accord(7)


def photos(b):
    """Photo ajoutée ici visible en ligne, photo ajoutée en ligne visible ici, même sans internet."""
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 64

    def ajouter(base, jeton):
        corps = b'--lim\r\nContent-Disposition: form-data; name="image"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n' + png + b"\r\n--lim--\r\n"
        requete = urllib.request.Request(f"{base}/produits/{b.riz}", corps, method="PUT", headers={
            "Authorization": f"Bearer {jeton}", "Content-Type": "multipart/form-data; boundary=lim"})
        with urllib.request.urlopen(requete, timeout=30) as r:
            verifier("photo ajoutée", r.status, 200)

    def adresse(base, jeton):
        return next(p for p in appel("GET", f"{base}/produits", jeton=jeton)[1] if p["_id"] == b.riz).get("image_url")

    def lire(url):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return r.read() == png
        except (urllib.error.HTTPError, ValueError, AttributeError):
            return False

    ajouter(PC, b.pc)
    b.synchroniser()
    attendre("photo de l'ordinateur en ligne", lambda: lire(adresse(SERVEUR, b.en_ligne)), 45)
    avant = adresse(PC, b.pc)
    ajouter(SERVEUR, b.en_ligne)
    b.synchroniser()
    attendre("nouvelle photo annoncée", lambda: adresse(PC, b.pc) != avant, 45)
    verifier("photo en ligne visible ici", lire(adresse(PC, b.pc)), True)
    b.relais.coupe = True
    time.sleep(11)
    verifier("photo toujours visible hors ligne", lire(adresse(PC, b.pc)), True)


def service_arrete(b):
    """Le service local s'arrête tout seul : il est relancé, sans rouvrir l'application."""
    subprocess.run(["fuser", "-s", "-k", "-KILL", "47307/tcp"], check=True)
    attendre("service relancé", lambda: appel("GET", f"{PC}/local/etat")[0] == 200, 30)
    vendre(PC, b.pc, b.riz, 3)
    b.synchroniser()
    b.accord(7)


def session_expiree(b):
    """La connexion en ligne n'est plus valable : la vente attend, puis part après une reconnexion."""
    appel("POST", f"{SERVEUR}/auth/logout_all", {}, b.en_ligne)
    vendre(PC, b.pc, b.riz, 3)
    time.sleep(35)
    b.en_ligne = connexion(SERVEUR, ADMIN)[2]
    verifier("vente en attente", b.stocks(), (7, 10))
    verifier("reconnexion", connexion(PC, ADMIN)[0], 200)
    b.synchroniser()
    b.accord(7)


ESSAIS = (photos, service_arrete, session_expiree, reponse_perdue, reponse_perdue_puis_refus, vente_pendant_envoi, deux_cotes, horloge, caissier,
          periode_cloturee, gerant, mot_de_passe_en_ligne, mot_de_passe_ici, coupure_de_courant)

if __name__ == "__main__":
    appli, backend, *choix = sys.argv[1:]
    for essai in [e for e in ESSAIS if not choix or e.__name__ in choix]:
        print(f"\n== {essai.__name__} : {essai.__doc__}", flush=True)
        with Banc(appli, backend, RELAIS) as banc:
            boutique = Boutique(banc)
            essai(boutique)
        boutique.relais.serveur.shutdown()
        boutique.relais.serveur.server_close()
        time.sleep(4)  # ports libérés
    print("Tout est bon.")
