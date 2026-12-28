"""Données fictives de l'essai : deux magasins, une équipe, quelques articles et ventes.
Le mot de passe est tiré au hasard à chaque essai (variable ESSAI_MDP)."""
import json, os, sys, threading, time
sys.path.insert(0, os.environ["SERVEUR"])
os.chdir(os.environ["SERVEUR"])
import requests
from app import create_app
from extensions import db
from models.magasin_model import MagasinModel
from models.user_model import UserModel
from waitress import serve

P = os.environ["ESSAI_MDP"]
app = create_app()
with app.app_context():
    MagasinModel.create_magasin(
        dict(denomination="Boutique Essai", pays="Cameroun", ville="Douala", quartier="Akwa", email="boutique@test.local",
             activité="Commerce", telephone="+237690000000", country_code="CM", devise="XAF"),
        dict(nombre_manager=3, nombre_livreur=3, nombre_caissier=3), dict(name="Admin", first_name="Essai", email="admin@test.local"))
    admin = UserModel.find_by_email("admin@test.local")
    mid = str(admin["magasin_id"])
    UserModel.set_password(str(admin["_id"]), P)
    gerant = str(UserModel.create_gerant("Gerant", "Essai", "gerant@test.local", P, mid, "Kiosque Essai"))
    UserModel.create_caissier("Caissier", "Essai", "caissier@test.local", P, mid)
    db.tables.users.update_many({}, {"$set": {"is_active": True}})

threading.Thread(target=lambda: serve(app, host="127.0.0.1", port=3006, threads=16), daemon=True).start()
time.sleep(3)
B = "http://127.0.0.1:3006"


def jeton(u):
    r = requests.post(B + "/auth/login", json={"email": f"{u}@test.local", "password": P})
    return {"Authorization": "Bearer " + r.json()["access_token"]}


A, C = jeton("admin"), jeton("caissier")


def ok(m, chemin, h=A, **k):
    r = requests.request(m, B + chemin, headers=h, **k)
    if r.status_code not in (200, 201):
        sys.exit(f"{m} {chemin} {r.status_code} {r.text[:300]}")
    return r.json()


def article(nom, prix, achat, q):
    return ok("POST", "/produits", files={"x": ("", "")},
              data=dict(nom=nom, prix=prix, prix_achat=achat, quantite=q, unite="pièce"))["produit_id"]


ok("POST", "/categorie/create", json={"nom": "Epicerie"})
riz, savon = article("Riz parfumé 25 kg", 15000, 12000, 100), article("Savon", 500, 300, 50)
for i in range(4):
    article(f"Lot unique {i}", 100, 50, 2)
ok("POST", "/clients/create", data={"nom": "Client Un", "telephone": "+237690000011", "ville": "Douala", "quartier": "Akwa"})
with app.app_context():
    client = str(db.tables.clients.find_one({"nom": "Client Un"})["_id"])


def vente(produit, q, prix, paye, statut):
    return ok("POST", "/admin_or_manager/livraisons", json=dict(
        produits=[dict(produit_id=produit, quantite=q, prix=prix)], statut_paiement=statut, montant_paye=paye, client_id=client,
        paiements=[{"methode": "cash", "montant": paye}] if paye else []))["livraison_id"]


vente(riz, 3, 15000, 45000, "payé")
vente(savon, 4, 500, 0, "non payé")
ok("POST", "/fournisseurs", json={"nom": "Fourni SA", "pays": "CM", "telephone": "+237690000022"})
ok("POST", "/charges/", json={"nom": "Loyer", "montant": 5000, "categorie": "loyer", "statut": "payee", "mode_paiement": "cash"})
ok("POST", "/approvisionnements", json={"livreur_id": gerant, "produits": [{"produit_id": riz, "quantite": 20}]})
ok("POST", "/caisse/session/ouvrir", C, json={"fond_initial": 5000})
ok("POST", "/caisse/ventes", C, json={"produits": [{"produit_id": riz, "quantite": 1}], "statut_paiement": "payé",
                                      "paiements": [{"methode": "cash", "montant": 15000}]})
print("données prêtes", flush=True)
open(os.environ["PRET"], "w").write("ok")
while True:
    time.sleep(60)
