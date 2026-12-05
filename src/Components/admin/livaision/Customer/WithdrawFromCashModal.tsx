// Retrait d'argent du compte d'un client, en deux étapes :
// 1. montant, moyen de paiement et motif (facultatif) → un code à 4 chiffres est
//    envoyé par email aux administrateurs du magasin ;
// 2. l'administrateur donne le code s'il approuve → le retrait est effectué.
import React, { useEffect, useState } from "react";
import { App, Button, Input, InputNumber, Modal, Select } from "antd";
import { Banknote, CheckCircle, KeyRound, Mail, ShieldCheck, Wallet } from "lucide-react";
import { getUrlServer } from "../../../../configServer";
import { symboleDevise, montantDevise } from "../../../../devise";

interface Client {
  _id?: string;
  client_id?: string;
  nom: string;
  montant_en_caisse?: number;
}

interface WithdrawFromCashModalProps {
  isOpen: boolean;
  onClose: () => void;
  client: Client | null;
  onSuccess: () => void;
}

const MODES = [
  { value: "cash", label: "Espèces" },
  { value: "om", label: "Orange Money" },
  { value: "momo", label: "MTN Mobile Money" },
  { value: "bancaire", label: "Virement / banque" },
];

const fmt = (n: number) => montantDevise(n || 0);

const appel = async (chemin: string, corps: object) => {
  const token = localStorage.getItem("access_token") || localStorage.getItem("token");
  const r = await fetch(`${getUrlServer()}${chemin}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || data.message || `Erreur HTTP ${r.status}`);
  return data;
};

const WithdrawFromCashModal: React.FC<WithdrawFromCashModalProps> = ({ isOpen, onClose, client, onSuccess }) => {
  const { message } = App.useApp();
  const [etape, setEtape] = useState<"demande" | "code" | "fait">("demande");
  const [montant, setMontant] = useState<number | null>(null);
  const [mode, setMode] = useState("cash");
  const [motif, setMotif] = useState("");
  const [code, setCode] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [envoyeA, setEnvoyeA] = useState<string[]>([]);
  const [expire, setExpire] = useState<number | null>(null);
  const [restant, setRestant] = useState(0);
  const [resultat, setResultat] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const solde = Number(client?.montant_en_caisse) || 0;
  const clientId = client?.client_id || client?._id;

  // Compte à rebours de validité du code (10 minutes).
  useEffect(() => {
    if (!expire) return;
    const tic = () => setRestant(Math.max(0, Math.round((expire - Date.now()) / 1000)));
    tic();
    const id = window.setInterval(tic, 1000);
    return () => window.clearInterval(id);
  }, [expire]);

  const fermer = () => {
    setEtape("demande"); setMontant(null); setMode("cash"); setMotif(""); setCode("");
    setEnvoyeA([]); setExpire(null); setResultat(null); setErreur(null);
    onClose();
  };

  const demanderCode = async () => {
    setErreur(null);
    if (!clientId || !montant || montant <= 0) { setErreur("Indiquez le montant à retirer."); return; }
    if (montant > solde) { setErreur(`Le client n'a que ${fmt(solde)} sur son compte.`); return; }
    setEnvoi(true);
    try {
      const r = await appel(`/clients/${clientId}/retirer-caisse/code`, { montant, mode_paiement: mode, motif: motif.trim() || undefined });
      setEnvoyeA(r.envoye_a || []);
      setExpire(r.expire_le ? new Date(r.expire_le).getTime() : Date.now() + 600_000);
      setCode("");
      setEtape("code");
      message.success("Code envoyé à l'administrateur.");
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Le code n'a pas pu être envoyé.");
    } finally {
      setEnvoi(false);
    }
  };

  const valider = async () => {
    setErreur(null);
    if (!/^\d{4}$/.test(code)) { setErreur("Saisissez les 4 chiffres du code."); return; }
    setEnvoi(true);
    try {
      const r = await appel(`/clients/${clientId}/retirer-caisse`, { code });
      setResultat(r.message || "Retrait effectué.");
      setEtape("fait");
      message.success(r.message || "Retrait effectué.");
      onSuccess();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Le retrait a échoué.");
      setCode("");
    } finally {
      setEnvoi(false);
    }
  };

  const minutes = `${Math.floor(restant / 60)}:${String(restant % 60).padStart(2, "0")}`;
  const bouton = { style: { backgroundColor: "#3b0764", borderColor: "#3b0764" } };

  return (
    <Modal
      open={isOpen}
      onCancel={envoi ? undefined : fermer}
      closable={!envoi}
      centered
      width={500}
      destroyOnHidden
      title={etape !== "fait" && (
        <span className="flex items-center gap-2 text-lg font-bold text-purple-950">
          <Banknote size={22} /> Retirer de l'argent du compte
        </span>
      )}
      footer={
        etape === "fait" ? (
          <Button type="primary" size="large" block onClick={fermer} {...bouton}>Fermer</Button>
        ) : etape === "demande" ? (
          <div className="flex justify-end gap-2">
            <Button size="large" onClick={fermer} disabled={envoi}>Annuler</Button>
            <Button type="primary" size="large" loading={envoi} onClick={demanderCode} icon={<Mail size={16} />} {...bouton}>
              Envoyer le code à l'administrateur
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap justify-between gap-2">
            <Button size="large" onClick={() => { setEtape("demande"); setErreur(null); }} disabled={envoi}>Modifier la demande</Button>
            <Button type="primary" size="large" loading={envoi} onClick={valider} disabled={restant === 0}
              icon={<ShieldCheck size={16} />} {...bouton}>
              Valider le retrait
            </Button>
          </div>
        )
      }
    >
      {etape === "fait" ? (
        <div className="flex flex-col items-center py-6 text-center">
          <span className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-emerald-50"><CheckCircle size={46} className="text-emerald-600" /></span>
          <p className="text-xl font-bold text-purple-950">Retrait effectué</p>
          <p className="mt-1 text-slate-600">{resultat}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4 py-2">
          {/* Client et solde */}
          <div className="flex items-center justify-between rounded-2xl border border-purple-100 bg-purple-50/50 p-4">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-purple-400">Client</p>
              <p className="truncate text-lg font-bold text-purple-950">{client?.nom}</p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-bold uppercase tracking-wider text-purple-400">Sur son compte</p>
              <p className="text-xl font-black text-purple-900">{fmt(solde)}</p>
            </div>
          </div>

          {etape === "demande" ? (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="flex items-center gap-2 text-sm font-semibold text-purple-900"><Wallet size={16} /> Montant à retirer <span className="text-red-500">*</span></span>
                <InputNumber<number> size="large" className="!w-full" min={1} max={solde || undefined} value={montant} autoFocus
                  onChange={(v) => setMontant(v)} addonAfter={symboleDevise()}
                  formatter={(v) => `${v ?? ""}`.replace(/\B(?=(\d{3})+(?!\d))/g, " ")}
                  parser={(v) => Number((v ?? "").replace(/\s/g, "")) as number} />
                {solde > 0 && (
                  <button type="button" onClick={() => setMontant(solde)} className="self-start text-xs font-semibold text-purple-800 hover:underline">
                    Tout retirer ({fmt(solde)})
                  </button>
                )}
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-purple-900">Moyen de paiement</span>
                <Select size="large" value={mode} onChange={setMode} options={MODES} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-purple-900">Motif <span className="font-normal text-slate-400">(facultatif)</span></span>
                <Input.TextArea value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={300} showCount
                  autoSize={{ minRows: 2, maxRows: 4 }} placeholder="Ex. Le client récupère son avance" />
              </label>
              <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
                <KeyRound size={15} className="mt-0.5 shrink-0" />
                Par sécurité, un code à 4 chiffres est envoyé par email à l'administrateur du magasin. Le retrait n'a lieu
                qu'avec ce code.
              </p>
            </>
          ) : (
            <>
              <div className="rounded-2xl bg-slate-50 p-4 text-sm ring-1 ring-slate-100">
                <div className="flex justify-between"><span className="text-slate-500">Montant</span><span className="font-bold text-slate-900">{fmt(montant || 0)}</span></div>
                <div className="mt-1 flex justify-between"><span className="text-slate-500">Moyen</span><span className="font-semibold">{MODES.find((m) => m.value === mode)?.label}</span></div>
                {motif.trim() && <div className="mt-1 flex justify-between gap-3"><span className="text-slate-500">Motif</span><span className="text-right">{motif.trim()}</span></div>}
              </div>
              <div className="rounded-2xl border border-purple-100 p-4 text-center">
                <p className="text-sm text-slate-600">
                  Code envoyé à {envoyeA.length ? envoyeA.join(", ") : "l'administrateur"}. Demandez-lui les 4 chiffres.
                </p>
                <div className="mt-4 flex justify-center">
                  <Input.OTP length={4} size="large" value={code} onChange={setCode} disabled={restant === 0 || envoi}
                    formatter={(v) => v.replace(/\D/g, "")} />
                </div>
                <p className={`mt-3 text-xs ${restant === 0 ? "font-semibold text-red-600" : "text-slate-500"}`}>
                  {restant === 0 ? "Code expiré : modifiez la demande pour en recevoir un nouveau." : `Valable encore ${minutes}`}
                </p>
                <button type="button" onClick={demanderCode} disabled={envoi}
                  className="mt-2 text-xs font-semibold text-purple-800 hover:underline disabled:opacity-50">
                  Renvoyer un nouveau code
                </button>
              </div>
            </>
          )}

          {erreur && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erreur}</div>}
        </div>
      )}
    </Modal>
  );
};

export default WithdrawFromCashModal;
