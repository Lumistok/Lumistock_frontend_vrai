"""Essai de l'application de bureau réelle : compte local hors ligne, liaison, synchronisation.

    python desktop/tests/bout_en_bout.py <binaire lumistok-desktop> <dépôt backend>

L'application parle à un serveur de test (serveur.py), jamais à api.lumistok.com.
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

APPLI, BACKEND = (str(Path(p).resolve()) for p in sys.argv[1:3])
PC, SERVEUR = "http://127.0.0.1:47306", "http://127.0.0.1:48000"
donnees = tempfile.mkdtemp()
env = {**os.environ, "XDG_DATA_HOME": donnees, "LUMISTOK_REMOTE": SERVEUR}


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


def connexion(base, email, mot_de_passe):
    statut, r = appel("POST", f"{base}/auth/login", {"email": email, "password": mot_de_passe})
    return statut, r, (r or {}).get("access_token")


def article(base, jeton, nom):
    statut, r = appel("POST", f"{base}/produits", {"nom": nom, "prix": "100", "prix_achat": "50", "quantite": "10", "unite": "pièce"},
                      jeton, formulaire=True)
    verifier(f"article « {nom} » créé", statut, 201)
    return r["produit_id"]


def articles(base, jeton):
    return {p["nom"]: p["quantite"] for p in appel("GET", f"{base}/produits", jeton=jeton)[1]}


programmes = []


def lancer(*commande):
    programmes.append(subprocess.Popen(commande, env=env))
    return programmes[-1]


try:
    appli = lancer(APPLI)
    attendre("application démarrée sans internet", lambda: appel("GET", f"{PC}/local/compte")[0] == 200)
    compte = appel("GET", f"{PC}/local/compte")[1]
    verifier("compte local prêt et affiché", (compte["non_relie"], bool(compte.get("mot_de_passe"))), (True, True))

    statut, _, jeton = connexion(PC, compte["email"], compte["mot_de_passe"])
    verifier("connexion locale", statut, 200)
    jus = article(PC, jeton, "Jus")
    statut, r = appel("POST", f"{PC}/admin_or_manager/livraisons", {
        "produits": [{"produit_id": jus, "quantite": 3, "prix": 100}], "statut_paiement": "payé", "methode_paiement": "cash",
        "montant_paye": 300, "paiements": [{"methode": "cash", "montant": 300}]}, jeton)
    verifier("vente hors ligne", statut, 201)
    vente = r["livraison_id"]
    verifier("fonction en ligne refusée", appel("GET", f"{PC}/messagerie/conversations", jeton=jeton)[1].get("erreur"), "non_relie")
    statut, _ = appel("POST", f"{PC}/auth/change_password", {
        "old_password": compte["mot_de_passe"], "new_password": "Nouveau-2026", "confirm_password": "Nouveau-2026"}, jeton)
    verifier("mot de passe changé sans internet", statut, 200)
    verifier("mot de passe de départ plus affiché", "mot_de_passe" in appel("GET", f"{PC}/local/compte")[1], False)
    verifier("compte en ligne sans internet", connexion(PC, "admin@boutique.test", "MotDePasse2026")[1].get("erreur"), "liaison_hors_ligne")

    serveur = lancer(sys.executable, str(Path(__file__).with_name("serveur.py")), BACKEND)
    attendre("serveur en ligne", lambda: appel("GET", f"{SERVEUR}/sync/health")[0] == 200)
    en_ligne = connexion(SERVEUR, "admin@boutique.test", "MotDePasse2026")[2]
    article(SERVEUR, en_ligne, "Riz")
    attendre("internet détecté", lambda: connexion(PC, "manager@boutique.test", "MotDePasse2026")[1].get("erreur") == "liaison_admin", 40)
    verifier("toujours le compte local", appel("GET", f"{PC}/local/etat")[1]["non_relie"], True)

    statut, r, jeton = connexion(PC, "admin@boutique.test", "MotDePasse2026")
    verifier("ordinateur relié", (statut, appel("GET", f"{PC}/local/etat")[1]), (200, {"non_relie": False}))
    verifier("les deux stocks sur l'ordinateur", articles(PC, jeton), {"Riz": 10, "Jus": 7})
    attendre("les deux stocks en ligne", lambda: articles(SERVEUR, en_ligne) == {"Riz": 10, "Jus": 7})
    attendre("la vente en ligne", lambda: appel("GET", f"{SERVEUR}/caisse/tickets/{vente}", jeton=en_ligne)[0] == 200)

    article(PC, jeton, "Sel")
    attendre("nouvel article synchronisé", lambda: "Sel" in articles(SERVEUR, en_ligne))
    article(SERVEUR, en_ligne, "Huile")
    attendre("article en ligne reçu", lambda: "Huile" in articles(PC, jeton))

    serveur.terminate()
    serveur.wait()
    appli.terminate()
    appli.wait()
    attendre("application fermée", lambda: subprocess.run(["pgrep", "-f", "desktop_entry.py"], capture_output=True).returncode != 0, 30)
    lancer(APPLI)
    attendre("application relancée hors ligne", lambda: appel("GET", f"{PC}/local/etat")[0] == 200)
    attendre("compte en ligne utilisable hors ligne", lambda: connexion(PC, "admin@boutique.test", "MotDePasse2026")[0] == 200, 30)
    print("Tout est bon.")
finally:
    for p in programmes:
        p.terminate()
