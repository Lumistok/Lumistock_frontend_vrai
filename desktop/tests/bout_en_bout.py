"""Essai de l'application de bureau réelle : compte local hors ligne, liaison, synchronisation.

    python desktop/tests/bout_en_bout.py <binaire lumistok-desktop> <dépôt backend>

L'application parle à un serveur de test (serveur.py), jamais à api.lumistok.com.
"""
import subprocess
import sys

from outils import MOT_DE_PASSE, PC, SERVEUR, Banc, appel, article, articles, attendre, connexion, verifier

with Banc(*sys.argv[1:3]) as banc:
    appli = banc.lancer_appli()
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
    verifier("compte en ligne sans internet", connexion(PC, "admin@boutique.test", MOT_DE_PASSE)[1].get("erreur"), "liaison_hors_ligne")

    serveur = banc.lancer_serveur()
    en_ligne = connexion(SERVEUR, "admin@boutique.test", MOT_DE_PASSE)[2]
    article(SERVEUR, en_ligne, "Riz")
    attendre("internet détecté", lambda: connexion(PC, "manager@boutique.test", MOT_DE_PASSE)[1].get("erreur") == "liaison_admin", 40)
    verifier("toujours le compte local", appel("GET", f"{PC}/local/etat")[1]["non_relie"], True)

    statut, r, jeton = connexion(PC, "admin@boutique.test", MOT_DE_PASSE)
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
    banc.lancer_appli()
    attendre("application relancée hors ligne", lambda: appel("GET", f"{PC}/local/etat")[0] == 200)
    attendre("compte en ligne utilisable hors ligne", lambda: connexion(PC, "admin@boutique.test", MOT_DE_PASSE)[0] == 200, 30)
    print("Tout est bon.")
