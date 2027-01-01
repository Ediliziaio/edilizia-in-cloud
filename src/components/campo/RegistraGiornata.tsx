/**
 * «Racconta la giornata»: UN bottone (24/11/2026, richiesta del founder). Si tocca e si parla, si ritocca e l'AI
 * compila il rapportino: descrizione, ore, chi c'era, materiali. Prima erano tre passi (registra, «Trascrivi
 * audio», «Inserisci nel rapportino») dentro un riquadro a parte.
 *
 * Mentre registra il bottone pulsa con la voce (livello del microfono), il tempo scorre e a 3 minuti si ferma da
 * solo. Sotto i 3 secondi non parte niente. L’originale è conservato prima della trascrizione;
 * al riavvio o dopo un errore il recupero è esplicito, senza chiamate AI automatiche.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createStore, del, get, set } from "idb-keyval";
import { Loader2, Mic, Square, Sparkles, WifiOff } from "lucide-react";
import { useRapportinoVocale, type RapportinoVocaleDraft } from "@/hooks/campo/useRapportinoVocale";
import { useAuth } from "@/contexts/AuthContext";
import { VoceEvidenze } from "@/components/campo/VoceEvidenze";
import { chiaveVoceInAttesa, voceDelContesto, type VoceInAttesa } from "@/lib/campo/voceInAttesa";
import { useNetworkStatus } from "@/hooks/campo/useNetworkStatus";
import { CAMPO_AUDIO_MAX_SECONDI, CAMPO_AUDIO_MIN_SECONDI } from "@/lib/campo/dettaTesto";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Stato = "pronto" | "permesso" | "registra" | "compila";

/** Senza rete la registrazione resta sul telefono e si compila appena torna il segnale (24/11/2026). */
const archivioVoce = () => createStore("campo-voce-in-attesa", "registrazioni");

function formatoAudio(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const c of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"]) {
    if (typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(c)) return c;
  }
  return "";
}

const tempo = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

interface Props {
  orderId: string;
  workDay: string;
  disabilitato?: boolean;
  onCompilato: (draft: RapportinoVocaleDraft) => void;
  /** Cosa conviene dire, secondo il rapportino di questa azienda (chi c'era, ore, materiali…). */
  suggerimento?: string;
}

/** Remount del registratore al cambio proprietario/azienda/cantiere/giorno: nessun audio o risultato tardivo passa al contesto nuovo. */
export function RegistraGiornata(props: Props) {
  const { user, effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? "", userId = user?.id ?? "";
  return <RegistratoreGiornata key={chiaveVoceInAttesa({ companyId, userId, orderId: props.orderId, workDay: props.workDay })}
    {...props} companyId={companyId} userId={userId} />;
}

function RegistratoreGiornata({ orderId, workDay, companyId, userId, disabilitato, onCompilato, suggerimento }: Props & { companyId: string; userId: string }) {
  const t = useT();
  const online = useNetworkStatus();
  const { processAudio, error, draft } = useRapportinoVocale({ orderId, workDay });
  const [stato, setStato] = useState<Stato>("pronto");
  const [secondi, setSecondi] = useState(0);
  const [livello, setLivello] = useState(0);
  const [avviso, setAvviso] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const flusso = useRef<MediaStream | null>(null);
  const pezzi = useRef<Blob[]>([]);
  const inizio = useRef(0);
  const timer = useRef<number | null>(null);
  const anima = useRef<number | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const annullato = useRef(false);
  const contesto = useMemo(() => ({ companyId, userId, orderId, workDay }), [companyId, userId, orderId, workDay]);
  const chiave = chiaveVoceInAttesa(contesto);
  const sessioneValida = !!companyId && !!userId;
  const [archivioPronto, setArchivioPronto] = useState(false);
  const [erroreArchivio, setErroreArchivio] = useState(false);
  const [letturaArchivio, setLetturaArchivio] = useState(0);
  const [inAttesa, setInAttesa] = useState<VoceInAttesa | null>(null);

  const spegni = useCallback(() => {
    if (timer.current) window.clearInterval(timer.current);
    if (anima.current) cancelAnimationFrame(anima.current);
    timer.current = null; anima.current = null;
    flusso.current?.getTracks().forEach(tr => tr.stop());
    flusso.current = null;
    void audioCtx.current?.close().catch((): undefined => undefined);
    audioCtx.current = null;
    setLivello(0);
  }, []);

  useEffect(() => {
    annullato.current = false;
    return () => {
      annullato.current = true;
      const r = rec.current;
      if (r && r.state !== "inactive") { r.ondataavailable = null; r.onstop = null; try { r.stop(); } catch { /* si ferma comunque */ } }
      spegni();
    };
  }, [spegni]);

  // L'originale può essere stato salvato online prima di un upload/parse fallito.
  useEffect(() => {
    let vivo = true;
    if (sessioneValida) void get<VoceInAttesa>(chiave, archivioVoce()).then(v => {
      if (!vivo) return;
      if (voceDelContesto(v, contesto)) setInAttesa(v);
      setArchivioPronto(true);
    }).catch(() => { if (vivo) setErroreArchivio(true); });
    return () => { vivo = false; };
  }, [chiave, contesto, sessioneValida, letturaArchivio]);

  const compila = useCallback(async (v: VoceInAttesa) => {
    if (!online || disabilitato || !sessioneValida || !voceDelContesto(v, contesto) || annullato.current) return;
    setStato("compila");
    const durevole = v.operationId ? v : { ...v, operationId: crypto.randomUUID() };
    // An operation ID in memory is not proof that its blob was saved. Every
    // explicit resume must establish durability again before any paid parse.
    setInAttesa(durevole);
    try { await set(chiave, durevole, archivioVoce()); }
    catch { setStato("pronto"); setAvviso(t("Non riesco a salvare l’identità della registrazione: nessun consumo avviato.")); return; }
    if (annullato.current) return;
    setAvviso(null);
    const draft = await processAudio(durevole.blob, Math.min(v.durata, CAMPO_AUDIO_MAX_SECONDI), durevole.tipo, orderId, workDay, durevole.operationId);
    if (annullato.current) return;
    setStato("pronto");
    if (draft) {
      setInAttesa(null);
      void del(chiave, archivioVoce()).catch((): undefined => undefined);
      onCompilato(draft);
    }
  }, [processAudio, orderId, workDay, chiave, onCompilato, online, disabilitato, sessioneValida, contesto, t]);

  // Riprendere o tornare online non avvia AI/invii: la trascrizione salvata si riprende su comando.

  const ferma = useCallback(() => {
    const r = rec.current;
    if (r && r.state !== "inactive") r.stop();
  }, []);

  const avvia = async () => {
    setAvviso(null);
    if (!sessioneValida || !archivioPronto || inAttesa || disabilitato) return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setAvviso(t("Questo telefono non registra l'audio dal browser. Scrivi la giornata.")); return;
    }
    setStato("permesso");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (annullato.current) { stream.getTracks().forEach(tr => tr.stop()); return; }
      flusso.current = stream;
      const mime = formatoAudio();
      const r = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64_000 } : undefined);
      rec.current = r;
      pezzi.current = [];
      r.ondataavailable = e => { if (e.data.size) pezzi.current.push(e.data); };
      r.onstop = async () => {
        const durata = Math.round((Date.now() - inizio.current) / 1000);
        spegni();
        const tipo = r.mimeType || mime || "audio/webm";
        const blob = new Blob(pezzi.current, { type: tipo });
        if (annullato.current) return;
        if (durata < CAMPO_AUDIO_MIN_SECONDI) { setStato("pronto"); setAvviso(t("Troppo corto: racconta la giornata per qualche secondo in più.")); return; }
        const voce: VoceInAttesa = { ...contesto, versione: 2, operationId: crypto.randomUUID(), blob, durata: Math.min(durata, CAMPO_AUDIO_MAX_SECONDI), tipo: tipo.split(";")[0] };
        // Persisti anche online: se upload o parsing falliscono, l'originale non scompare.
        setInAttesa(voce);
        try { await set(chiave, voce, archivioVoce()); }
        catch { setStato("pronto"); setAvviso(t("Non riesco a salvare l’audio sul telefono. Resta disponibile finché questa pagina è aperta.")); return; }
        if (annullato.current) return;
        setStato("pronto");
        if (navigator.onLine) await compila(voce);
      };
      // Il livello della voce muove il bottone: si vede che sta ascoltando.
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          const ctx = new Ctx();
          audioCtx.current = ctx;
          const analizza = ctx.createAnalyser();
          analizza.fftSize = 256;
          ctx.createMediaStreamSource(stream).connect(analizza);
          const dati = new Uint8Array(analizza.frequencyBinCount);
          const giro = () => {
            analizza.getByteTimeDomainData(dati);
            let somma = 0;
            for (const v of dati) somma += Math.abs(v - 128);
            setLivello(Math.min(1, somma / dati.length / 24));
            anima.current = requestAnimationFrame(giro);
          };
          giro();
        }
      } catch { /* senza onda il bottone pulsa lo stesso */ }
      inizio.current = Date.now();
      setSecondi(0);
      r.start(1000);
      setStato("registra");
      timer.current = window.setInterval(() => {
        const s = Math.round((Date.now() - inizio.current) / 1000);
        setSecondi(s);
        if (s >= CAMPO_AUDIO_MAX_SECONDI) ferma();
      }, 250);
    } catch {
      spegni();
      setStato("pronto");
      setAvviso(t("Il microfono non è disponibile: consenti il microfono al browser, poi riprova."));
    }
  };

  const registra = stato === "registra";
  const compilando = stato === "compila";
  const compatto = stato === "pronto" && online && !inAttesa && !erroreArchivio && !avviso && !error;
  const scala = 1 + livello * 0.35;

  return (
    <section aria-label={t("Racconta la giornata")} className={cn("flex flex-col items-center gap-2 rounded-2xl border border-primary/20 bg-primary/10 px-3 py-4 text-center",
      compatto && "grid grid-cols-[3rem_minmax(0,1fr)] gap-y-0 py-2 text-left")}>
      <div className={cn("relative flex size-28 items-center justify-center", compatto && "row-span-2 size-12")}>
        {registra && <>
          <span aria-hidden="true" className="absolute inset-0 rounded-full bg-red-500/20 motion-safe:animate-ping" />
          <span aria-hidden="true" className="absolute inset-2 rounded-full bg-red-500/25 transition-transform duration-75" style={{ transform: `scale(${scala})` }} />
        </>}
        {compilando && <span aria-hidden="true" className="absolute inset-0 rounded-full border-4 border-primary/30 border-t-primary motion-safe:animate-spin" />}
        <button type="button" onClick={registra ? ferma : () => void avvia()}
          disabled={disabilitato || !sessioneValida || !archivioPronto || !!inAttesa || compilando || stato === "permesso"}
          aria-label={registra ? t("Ferma e compila il rapportino") : t("Racconta la giornata a voce")}
          className={cn("relative flex size-20 items-center justify-center rounded-full text-white shadow-lg transition-colors disabled:opacity-60",
            compatto && "size-12",
            registra ? "bg-red-600" : "bg-primary motion-safe:hover:scale-105")}>
          {compilando ? <Sparkles className="size-8" aria-hidden="true" />
            : stato === "permesso" ? <Loader2 className="size-8 motion-safe:animate-spin" aria-hidden="true" />
            : registra ? <Square className="size-7 fill-current" aria-hidden="true" />
            : <Mic className="size-6" aria-hidden="true" />}
        </button>
      </div>
      <p role="status" className="text-[15px] font-bold">
        {registra ? t("Ti ascolto… {tempo}", { tempo: tempo(secondi) })
          : compilando ? t("Sto compilando il rapportino…")
          : t("Racconta la giornata")}
      </p>
      <p className="text-sm text-muted-foreground">
        {registra ? t("Tocca di nuovo quando hai finito.")
          : compilando ? t("Ci vuole qualche secondo.")
          : suggerimento ?? t("Tocca e parla: cosa avete fatto, chi c'era, quante ore, i materiali. Compilo io.")}
      </p>
      {erroreArchivio && <div role="alert" className="w-full rounded-xl border border-destructive/20 p-3 text-sm text-destructive">
        <p>{t("Non riesco a controllare le registrazioni salvate. Riprova prima di registrare, per non sovrascrivere un audio da recuperare.")}</p>
        <button type="button" className="mt-2 min-h-11 font-semibold underline" onClick={() => { setArchivioPronto(false); setErroreArchivio(false); setLetturaArchivio(n => n + 1); }}>{t("Riprova accesso all’archivio")}</button>
      </div>}
      {inAttesa && !compilando ? (
        <div className="w-full max-w-sm rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-left dark:border-amber-800 dark:bg-amber-950/25">
          <p role="status" className="flex items-center gap-2 text-sm font-semibold">
            <Mic className="size-4 shrink-0" aria-hidden="true" />
            {t("Registrazione da trascrivere")} <span className="ml-auto tabular-nums">{tempo(inAttesa.durata)}</span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{online ? t("Tocca Riprendi per preparare la proposta. Tornare online non avvia la trascrizione da solo.") : t("L’audio resta sul telefono. Torna online e riprendi quando vuoi.")}</p>
          <button type="button" disabled={!online || disabilitato} onClick={() => void compila(inAttesa)} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">
            <Sparkles className="size-4" aria-hidden="true" />{t("Riprendi trascrizione")}
          </button>
        </div>
      ) : !online && !registra && <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-700"><WifiOff className="size-3.5" aria-hidden="true" />{t("Senza rete puoi registrare lo stesso: riprendi la trascrizione quando torni online.")}</p>}
      {draft && <VoceEvidenze dati={draft.dati_estratti} statoAvviso={draft.safety_alert_status} />}
      {(avviso || (error && !registra && !compilando)) && <p role="alert" className="rounded-xl bg-destructive/5 px-3 py-2 text-[13px] text-destructive">{avviso ?? t(error!)}</p>}
    </section>
  );
}
