// Cloche de l'en-tête : notifications du magasin (demandes d'abandon du reste,
// ristournes à valider…) et assistant vocal (résumé de la veille, question au micro).
// Les notifications sont réservées à l'administrateur et au manager ; le gérant
// n'a que l'assistant vocal.
import { Bell, Check, CheckCheck, Loader2, Mic, Play, Square, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { api } from "../../../api/client";
import { espace } from "../../../espaceRole";

interface NotificationMagasin {
  id: string;
  title: string;
  message: string;
  type: "info" | "warning" | "success" | "error" | string;
  lien?: string | null;
  created_at: string;
}

type EtatVocal = "repos" | "resume" | "enregistrement" | "question" | "lecture";

const DUREE_MAX_ENREGISTREMENT = 60; // secondes
const ROLES_NOTIFICATIONS = ["admin", "manager"];

const cleNotifications = () => ["notifications", localStorage.getItem("email")] as const;

/** Lien utilisable dans l'application (les anciennes notifications pointaient vers /livraisons/…). */
const lienInterne = (lien?: string | null): string | null => {
  if (!lien) return null;
  const ancien = lien.match(/^\/livraisons\/([a-f0-9]{24})$/i);
  if (ancien) return espace().venteDetail(ancien[1]);
  return lien.startsWith("/") ? lien : null;
};

/** Message d'erreur du serveur, y compris quand la réponse attendue était un fichier audio. */
const messageServeur = async (err: unknown, defaut: string): Promise<string> => {
  if (!axios.isAxiosError(err)) return err instanceof Error && err.message ? err.message : defaut;
  if (!err.response) return "Pas de réponse du serveur. Vérifiez votre connexion.";
  const data = err.response.data;
  try {
    const json = data instanceof Blob ? JSON.parse(await data.text()) : data;
    if (json && typeof json.error === "string") return json.error;
  } catch {
    /* réponse non JSON */
  }
  return defaut;
};

const PASTILLE: Record<string, string> = {
  warning: "bg-amber-500",
  error: "bg-red-600",
  success: "bg-emerald-600",
};

const Notification = () => {
  const navigate = useNavigate();
  const { i18n } = useTranslation();
  const queryClient = useQueryClient();
  const recoitNotifications = ROLES_NOTIFICATIONS.includes(localStorage.getItem("role") || "");

  const [ouvert, setOuvert] = useState(false);
  const [etat, setEtat] = useState<EtatVocal>("repos");
  const [lectureDe, setLectureDe] = useState<"resume" | "question" | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [secondes, setSecondes] = useState(0);

  const panneauRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlAudioRef = useRef<string | null>(null);
  const enregistreurRef = useRef<MediaRecorder | null>(null);
  const fluxRef = useRef<MediaStream | null>(null);
  const morceauxRef = useRef<Blob[]>([]);
  const debutRef = useRef(0);
  const minuterieRef = useRef<number | null>(null);
  const annuleRef = useRef(false);

  /* ------------------------------------------------------------ notifications */
  const CLE = cleNotifications();
  const notifications = useQuery({
    queryKey: CLE,
    queryFn: async () => (await api.get<NotificationMagasin[]>("/notifications")).data,
    enabled: recoitNotifications,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const liste = notifications.data ?? [];
  const nombre = liste.length;

  const retirerDeLaListe = (ids: string[] | "toutes") =>
    queryClient.setQueryData<NotificationMagasin[]>(CLE, (prec) =>
      ids === "toutes" ? [] : (prec ?? []).filter((n) => !ids.includes(n.id)),
    );

  const marquerLue = useMutation({
    mutationFn: (id: string) => api.patch(`/notifications/${id}/vu`),
    onMutate: (id) => retirerDeLaListe([id]),
    onSettled: () => queryClient.invalidateQueries({ queryKey: CLE }),
  });
  const toutMarquerLu = useMutation({
    mutationFn: () => api.patch("/notifications/tout-vu"),
    onMutate: () => retirerDeLaListe("toutes"),
    onSettled: () => queryClient.invalidateQueries({ queryKey: CLE }),
  });

  const ouvrirNotification = (n: NotificationMagasin) => {
    marquerLue.mutate(n.id);
    const lien = lienInterne(n.lien);
    if (lien) {
      setOuvert(false);
      navigate(lien);
    }
  };

  const depuis = (iso: string) => {
    const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    const rtf = new Intl.RelativeTimeFormat(i18n.language || "fr", { numeric: "auto" });
    if (minutes < 1) return rtf.format(0, "minute");
    if (minutes < 60) return rtf.format(-minutes, "minute");
    if (minutes < 60 * 24) return rtf.format(-Math.round(minutes / 60), "hour");
    return rtf.format(-Math.round(minutes / 1440), "day");
  };

  /* ------------------------------------------------------------ audio */
  const arreterLecture = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (urlAudioRef.current) {
      URL.revokeObjectURL(urlAudioRef.current);
      urlAudioRef.current = null;
    }
    setLectureDe(null);
    setEtat((e) => (e === "lecture" ? "repos" : e));
  }, []);

  const lire = async (blob: Blob, source: "resume" | "question") => {
    arreterLecture();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audioRef.current = audio;
    urlAudioRef.current = url;
    audio.onended = arreterLecture;
    audio.onerror = () => {
      arreterLecture();
      setErreur("Le message vocal n'a pas pu être lu.");
    };
    setLectureDe(source);
    setEtat("lecture");
    try {
      await audio.play();
    } catch {
      // Lecture bloquée par le navigateur (rare : elle suit un clic).
      arreterLecture();
      setErreur("Le navigateur a bloqué la lecture. Cliquez à nouveau.");
    }
  };

  const ecouterResume = async () => {
    setErreur(null);
    arreterLecture();
    setEtat("resume");
    try {
      const { data } = await api.get<Blob>("/notifications/audio-summary", { responseType: "blob" });
      await lire(data, "resume");
    } catch (err) {
      setErreur(await messageServeur(err, "Le résumé vocal n'a pas pu être préparé. Réessayez."));
      setEtat("repos");
    }
  };

  /* ------------------------------------------------------------ micro */
  const libererMicro = useCallback(() => {
    if (minuterieRef.current) {
      window.clearInterval(minuterieRef.current);
      minuterieRef.current = null;
    }
    fluxRef.current?.getTracks().forEach((piste) => piste.stop());
    fluxRef.current = null;
  }, []);

  const envoyerQuestion = async (audio: Blob) => {
    setEtat("question");
    try {
      const formulaire = new FormData();
      formulaire.append("audio", audio, "question.webm");
      const { data } = await api.post<Blob>("/notifications/ask-voice-audio", formulaire, { responseType: "blob" });
      await lire(data, "question");
    } catch (err) {
      setErreur(await messageServeur(err, "La question n'a pas pu être traitée. Réessayez."));
      setEtat("repos");
    }
  };

  const arreterEnregistrement = useCallback(() => {
    const enregistreur = enregistreurRef.current;
    if (enregistreur && enregistreur.state !== "inactive") enregistreur.stop();
  }, []);

  const demarrerEnregistrement = async () => {
    setErreur(null);
    arreterLecture();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setErreur("Le micro n'est disponible que sur une adresse sécurisée (https) ou en local.");
      return;
    }
    try {
      const flux = await navigator.mediaDevices.getUserMedia({ audio: true });
      fluxRef.current = flux;
      const enregistreur = new MediaRecorder(flux);
      enregistreurRef.current = enregistreur;
      morceauxRef.current = [];
      annuleRef.current = false;
      enregistreur.ondataavailable = (e) => {
        if (e.data.size > 0) morceauxRef.current.push(e.data);
      };
      enregistreur.onstop = () => {
        libererMicro();
        enregistreurRef.current = null;
        if (annuleRef.current) return;
        const duree = (Date.now() - debutRef.current) / 1000;
        const audio = new Blob(morceauxRef.current, { type: enregistreur.mimeType || "audio/webm" });
        if (duree < 1 || audio.size === 0) {
          setErreur("Enregistrement trop court : maintenez la parole au moins une seconde.");
          setEtat("repos");
          return;
        }
        envoyerQuestion(audio);
      };
      debutRef.current = Date.now();
      setSecondes(0);
      minuterieRef.current = window.setInterval(() => {
        const ecoulees = Math.floor((Date.now() - debutRef.current) / 1000);
        setSecondes(ecoulees);
        if (ecoulees >= DUREE_MAX_ENREGISTREMENT) arreterEnregistrement();
      }, 250);
      enregistreur.start();
      setEtat("enregistrement");
    } catch (err) {
      libererMicro();
      const refus = err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError");
      setErreur(refus ? "Accès au micro refusé. Autorisez-le dans le navigateur, puis réessayez." : "Aucun micro disponible.");
      setEtat("repos");
    }
  };

  // Rien ne continue après le départ de la page : micro coupé, lecture arrêtée.
  useEffect(
    () => () => {
      annuleRef.current = true;
      arreterEnregistrement();
      libererMicro();
      arreterLecture();
    },
    [arreterEnregistrement, libererMicro, arreterLecture],
  );

  /* ------------------------------------------------------------ panneau */
  useEffect(() => {
    if (!ouvert) return;
    const clicDehors = (e: MouseEvent) => {
      if (panneauRef.current && !panneauRef.current.contains(e.target as Node)) setOuvert(false);
    };
    const echap = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOuvert(false);
    };
    document.addEventListener("mousedown", clicDehors);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("mousedown", clicDehors);
      document.removeEventListener("keydown", echap);
    };
  }, [ouvert]);

  const occupe = etat === "resume" || etat === "question";
  const libelleCloche = nombre > 0 ? `Notifications : ${nombre} non lue${nombre > 1 ? "s" : ""}` : "Notifications et assistant vocal";

  return (
    <div className="relative" ref={panneauRef}>
      <button
        type="button"
        onClick={() => setOuvert((o) => !o)}
        aria-label={libelleCloche}
        aria-expanded={ouvert}
        aria-haspopup="dialog"
        className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
          ouvert ? "bg-purple-50 text-purple-950" : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
        }`}
      >
        <Bell size={21} />
        {nombre > 0 && (
          <span className="absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white">
            {nombre > 9 ? "9+" : nombre}
          </span>
        )}
        {/* Lecture ou enregistrement en cours alors que le panneau est fermé. */}
        {!ouvert && nombre === 0 && (etat === "lecture" || etat === "enregistrement") && (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-purple-700 ring-2 ring-white" />
        )}
      </button>

      {ouvert && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[380px]"
        >
          {recoitNotifications && (
            <section>
              <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-sm font-bold text-slate-900">Notifications</h3>
                  {nombre > 0 && <span className="text-xs font-semibold text-slate-500">{nombre} non lue{nombre > 1 ? "s" : ""}</span>}
                </div>
                {nombre > 0 && (
                  <button
                    type="button"
                    onClick={() => toutMarquerLu.mutate()}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-purple-900 hover:bg-purple-50"
                  >
                    <CheckCheck size={14} /> Tout marquer comme lu
                  </button>
                )}
              </header>

              <div className="max-h-[min(50vh,340px)] overflow-y-auto">
                {notifications.isPending ? (
                  <div className="space-y-3 p-4">
                    {[80, 65].map((l) => (
                      <div key={l} className="space-y-1.5">
                        <div className="h-3 animate-pulse rounded bg-slate-100" style={{ width: `${l}%` }} />
                        <div className="h-3 w-full animate-pulse rounded bg-slate-100" />
                      </div>
                    ))}
                  </div>
                ) : notifications.isError ? (
                  <div className="flex items-center justify-between gap-3 px-4 py-5 text-sm text-slate-600">
                    Notifications indisponibles.
                    <button type="button" onClick={() => notifications.refetch()} className="font-semibold text-purple-900 hover:underline">
                      Réessayer
                    </button>
                  </div>
                ) : nombre === 0 ? (
                  <p className="px-4 py-6 text-center text-sm text-slate-500">Aucune nouvelle notification.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {liste.map((n) => (
                      <li key={n.id} className="group relative flex gap-3 px-4 py-3 hover:bg-slate-50">
                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${PASTILLE[n.type] ?? "bg-purple-800"}`} aria-hidden />
                        <button type="button" onClick={() => ouvrirNotification(n)} className="min-w-0 flex-1 text-left">
                          <span className="block text-sm font-semibold text-slate-900">{n.title}</span>
                          <span className="mt-0.5 line-clamp-3 block text-[13px] leading-snug text-slate-600">{n.message}</span>
                          <span className="mt-1 block text-[11px] text-slate-400">
                            {depuis(n.created_at)}
                            {lienInterne(n.lien) && <span className="font-semibold text-purple-900"> · Ouvrir</span>}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => marquerLue.mutate(n.id)}
                          aria-label="Marquer comme lue"
                          title="Marquer comme lue"
                          className="h-7 w-7 shrink-0 self-start rounded-lg text-slate-400 hover:bg-white hover:text-slate-900"
                        >
                          <Check size={15} className="mx-auto" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          <section className={recoitNotifications ? "border-t border-slate-100 bg-slate-50/70" : ""}>
            <header className="flex items-center justify-between px-4 pb-1 pt-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Assistant vocal</h3>
              {!recoitNotifications && (
                <button type="button" onClick={() => setOuvert(false)} aria-label="Fermer" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                  <X size={16} />
                </button>
              )}
            </header>
            <div className="grid grid-cols-2 gap-2 px-4 pb-3 pt-2">
              {/* Résumé de la journée d'hier */}
              {etat === "lecture" && lectureDe === "resume" ? (
                <button type="button" onClick={arreterLecture}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-purple-950 px-3 text-sm font-semibold text-white hover:bg-purple-900">
                  <Square size={13} className="fill-current" /> Arrêter
                </button>
              ) : (
                <button type="button" onClick={ecouterResume} disabled={occupe || etat === "enregistrement"}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-purple-950 px-3 text-sm font-semibold text-white hover:bg-purple-900 disabled:opacity-50">
                  {etat === "resume" ? <Loader2 size={15} className="animate-spin" /> : <Play size={14} className="fill-current" />}
                  {etat === "resume" ? "Préparation…" : "Résumé d'hier"}
                </button>
              )}

              {/* Question au micro */}
              {etat === "enregistrement" ? (
                <button type="button" onClick={arreterEnregistrement}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 text-sm font-semibold text-red-700 hover:bg-red-100">
                  <Square size={13} className="fill-current" /> Envoyer · {secondes}s
                </button>
              ) : etat === "lecture" && lectureDe === "question" ? (
                <button type="button" onClick={arreterLecture}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50">
                  <Square size={13} className="fill-current" /> Arrêter
                </button>
              ) : (
                <button type="button" onClick={demarrerEnregistrement} disabled={occupe}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
                  {etat === "question" ? <Loader2 size={15} className="animate-spin" /> : <Mic size={15} />}
                  {etat === "question" ? "Réponse…" : "Poser une question"}
                </button>
              )}
            </div>
            <p className="px-4 pb-3 text-xs leading-snug text-slate-500" aria-live="polite">
              {erreur ? (
                <span className="font-medium text-red-700">{erreur}</span>
              ) : etat === "enregistrement" ? (
                `Parlez, puis appuyez sur « Envoyer » (arrêt automatique à ${DUREE_MAX_ENREGISTREMENT} s).`
              ) : etat === "lecture" ? (
                "Lecture en cours."
              ) : (
                "Ventes, encaissements, dettes clients et ruptures, lus à voix haute."
              )}
            </p>
          </section>
        </div>
      )}
    </div>
  );
};

export default Notification;
