"""« api.lumistok.com » de test : un magasin en ligne avec un article, sur le port 48000."""
import sys
from datetime import datetime

sys.path.insert(0, sys.argv[1])  # dossier du dépôt backend

from waitress import serve  # noqa: E402

from app import create_app  # noqa: E402
from extensions import db  # noqa: E402
from models.user_model import UserModel  # noqa: E402
from tests.test_config import TestConfig  # noqa: E402

app = create_app(TestConfig)
with app.app_context():
    db.create_all()
    maintenant = datetime.utcnow()
    magasin = db.tables.magasin.insert_one(
        {"denomination": "En ligne", "is_active": True, "created_at": maintenant}).inserted_id
    for role in ("admin", "manager", "gerant", "caissier"):
        qui = db.tables.users.insert_one(
            {"name": role, "first_name": "Test", "email": f"{role}@boutique.test", "role": role, "magasin_id": magasin,
             "is_active": True, "created_at": maintenant}).inserted_id
        UserModel.set_password(qui, "MotDePasse2026")
serve(app, host="127.0.0.1", port=48000, threads=1)
