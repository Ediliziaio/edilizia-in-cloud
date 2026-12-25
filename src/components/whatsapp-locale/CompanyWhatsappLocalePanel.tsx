import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import {
  CheckCircle2,
  HardHat,
  Headset,
  Loader2,
  Megaphone,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  Smartphone,
  Unplug,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContenutoNumero } from "@/components/ui/riquadro-numero";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  companyWaInvoke,
  type CompanyWaSession,
  type ScopoNumeroLocale,
  useCompanyWhatsappLocale,
} from "@/hooks/useCompanyWhatsappLocale";

// Stato del numero: parola + colore (verde connesso, ambra da fare, rosso guasto).
const STATI: Record<string, { label: string; tono: "ok" | "attesa" | "errore" }> = {
  creating: { label: "Preparazione del collegamento", tono: "attesa" },
  connecting: { label: "In attesa di scansione", tono: "attesa" },
  connected: { label: "Connesso", tono: "ok" },
  disconnected: { label: "Disconnesso: ricollega il telefono", tono: "errore" },
  banned: { label: "Account bloccato dal provider", tono: "errore" },
  error: { label: "Collegamento da verificare", tono: "errore" },
  revoked: { label: "Sessione revocata", tono: "errore" },
};
const TONI = {
  ok: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  attesa: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300",
  errore: "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-300",
};
const PUNTINI = { ok: "bg-emerald-500", attesa: "bg-amber-500", errore: "bg-red-500" };

// Scopo del numero (07/12/2026): gli stessi gruppi della pagina WhatsApp Meta.
const SCOPI_NUMERO: Record<
  ScopoNumeroLocale,
  { titolo: string; spiegazione: string; vuoto: string; icona: typeof Megaphone }
> = {
  marketing: {
    titolo: "Commerciale / Marketing",
    spiegazione: "Contatti, campagne, richiami e risposte gestite dall'ufficio commerciale.",
    vuoto: "Collega il numero dell'ufficio commerciale per scrivere ai contatti e programmare invii.",
    icona: Megaphone,
  },
  operativo: {
    titolo: "Operativo / Cantieri",
    spiegazione: "Foto, bolle e vocali dal cantiere per Silvio.",
    vuoto: "Collega il numero a cui scrivono operai e ufficio: Silvio legge bolle e foto e risponde alle domande.",
    icona: HardHat,
  },
  assistenza: {
    titolo: "Assistenza",
    spiegazione: "Richieste di assistenza dei clienti dopo i lavori.",
    vuoto: "Collega il numero a cui i clienti scrivono per l'assistenza dopo i lavori.",
    icona: Headset,
  },
};
const ORDINE_SCOPI: ScopoNumeroLocale[] = ["marketing", "operativo", "assistenza"];

function StatoNumero({ state }: { state: string }) {
  const stato = STATI[state] ?? { label: "Stato da verificare", tono: "attesa" as const };
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", TONI[stato.tono])}>
      <span className={cn("h-1.5 w-1.5 rounded-full", PUNTINI[stato.tono])} aria-hidden />
      {stato.label}
    </span>
  );
}

function quando(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const minuti = Math.round((Date.now() - t) / 60_000);
  if (minuti < 1) return "adesso";
  if (minuti < 60) return `${minuti} min fa`;
  return new Date(t).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function NumeroLocale({
  companyId,
  session,
  canManage,
  pairing,
  primo,
  setPairingId,
  onChanged,
  onChat, onApriRegia,
}: {
  companyId: string;
  session: CompanyWaSession;
  canManage: boolean;
  pairing: boolean;
  /** Il passo in evidenza della scheda: un solo bottone pieno per pagina. */
  primo: boolean;
  /** setter stabile del genitore: non fa ripartire il giro del QR a ogni render. */
  setPairingId: (id: string | null) => void;
  onChanged: () => Promise<unknown>;
  onChat?: (line:string) => void;
  onApriRegia?: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [qr, setQr] = useState(""),
    [phone, setPhone] = useState(""),
    [provaAperta, setProvaAperta] = useState(false);
  const requestId = useRef<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!pairing || !canManage) return;
    let cancelled = false, running = false;
    const poll = async () => {
      if (running) return;
      running = true;
      try {
        const s = await companyWaInvoke<{ state: string }>("refresh", companyId, {
          session_id: session.id,
        });
        if (cancelled) return;
        await onChanged();
        if (cancelled) return;
        if (s.state === "connected") {
          setPairingId(null);
          setQr("");
          return;
        }
        const r = await companyWaInvoke<{ qr?: string }>("qr", companyId, {
          session_id: session.id,
        });
        if (r.qr && !cancelled) {
          // Only local QR encoding or a raster data URL; never fetch provider URLs.
          const src = /^data:image\/(png|jpeg|webp);base64,/i.test(r.qr)
            ? r.qr
            : await QRCode.toDataURL(r.qr, { width: 256, margin: 2 });
          if (!cancelled) setQr(src);
        } else if (!cancelled) {
          // A QR that is no longer available must not remain scannable on screen.
          setQr("");
        }
      } catch {
        if (!cancelled) setQr("");
      } finally {
        running = false;
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pairing, session.id, canManage, companyId, onChanged, setPairingId]);
  const act = async (action: string, params: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      await companyWaInvoke(action, companyId, { session_id: session.id, ...params });
      if (!mounted.current) return;
      if (action === "connect") setPairingId(session.id);
      if (action === "disconnect") {
        setPairingId(null);
        setQr("");
      }
      if (action === "send_text") {
        requestId.current = null;
        toast.success("Messaggio di prova inviato");
      }
      await onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  const collegato = session.state === "connected";
  const scopo = session.purpose ?? "marketing";
  const ultimoSegnale = quando(session.last_seen_at ?? session.last_connected_at);
  return (
    <div className="flex min-w-0 flex-col gap-3 border-t pt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-lg font-semibold tabular-nums">
            {session.phone ? `+${session.phone}` : "Numero da collegare"}
          </p>
          {session.profile_name && (
            <p className="truncate text-sm text-muted-foreground">{session.profile_name}</p>
          )}
        </div>
        <StatoNumero state={session.state} />
      </div>

      {collegato && scopo === "operativo" && (
        <div className="flex items-start gap-2 rounded-lg bg-emerald-50/70 p-3 text-sm text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>
            Silvio risponde da questo numero. Chi è registrato in azienda può mandare foto di bolle,
            scontrini, vocali e domande.
          </p>
        </div>
      )}
      {session.last_error && <p className="text-sm text-destructive">{session.last_error}</p>}

      {(ultimoSegnale || session.last_connected_at) && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {ultimoSegnale && (
            <>
              <dt className="text-muted-foreground">Ultimo segnale</dt>
              <dd>{ultimoSegnale}</dd>
            </>
          )}
          {session.last_connected_at && (
            <>
              <dt className="text-muted-foreground">Collegato il</dt>
              <dd>{new Date(session.last_connected_at).toLocaleString("it-IT")}</dd>
            </>
          )}
        </dl>
      )}

      {pairing && canManage && (
        <div className="grid gap-4 rounded-lg bg-muted/40 p-4 justify-items-center">
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>Apri WhatsApp sul telefono del numero da collegare.</li>
            <li>Su Android apri ⋮, su iPhone Impostazioni. Tocca Dispositivi collegati e seleziona Collega un dispositivo.</li>
            <li>Scansiona il QR Code.</li>
          </ol>
          <div className="flex h-[200px] w-[200px] items-center justify-center rounded-lg bg-white">
            {qr
              ? <img src={qr} width={200} height={200} alt="QR Code per collegare il numero WhatsApp" />
              : (
                <p role="status" className="flex flex-col items-center gap-2 px-3 text-center text-xs text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                  Attendo il QR dal servizio. Si aggiorna automaticamente.
                </p>
              )}
          </div>
        </div>
      )}

      {collegato && onChat && <Button size="sm" variant={primo ? "default" : "outline"} onClick={()=>onChat(session.id)}>Apri conversazioni</Button>}
      {canManage && (
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t pt-4">
          {!collegato && (
            <Button size="sm" variant={primo ? "default" : "outline"} disabled={busy} onClick={() => void act("connect")}>
              <QrCode className="mr-1.5 h-4 w-4" aria-hidden />
              Ricollega / rigenera QR
            </Button>
          )}
          {collegato && scopo === "operativo" && onApriRegia && (
            <Button size="sm" variant="outline" onClick={onApriRegia}>Apri la regia</Button>
          )}
          {collegato && (
            <Button size="sm" variant="outline" onClick={() => setProvaAperta((v) => !v)}>
              <Send className="mr-1.5 h-4 w-4" aria-hidden />
              Messaggio di prova
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void act("refresh")}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden />
            Verifica stato
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-red-700 hover:text-red-700 dark:text-red-400 dark:hover:text-red-400"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Scollegare questo numero? Lo storico dei messaggi sarà conservato.")) {
                void act("disconnect");
              }
            }}
          >
            <Unplug className="mr-1.5 h-4 w-4" aria-hidden />
            Scollega
          </Button>
        </div>
      )}

      {canManage && collegato && provaAperta && (
        <div className="space-y-2">
          <Label htmlFor={`wa-test-${session.id}`}>
            Numero a cui mandare la prova, con prefisso internazionale
          </Label>
          <div className="flex gap-2">
            <Input
              id={`wa-test-${session.id}`}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                requestId.current = null;
              }}
              placeholder="+39…"
            />
            <Button
              disabled={busy || !phone.trim()}
              onClick={() => {
                requestId.current ??= crypto.randomUUID();
                void act("send_text", {
                  to: phone,
                  text: "Messaggio di prova da Edilizia in Cloud",
                  request_id: requestId.current,
                });
              }}
            >
              Invia prova
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function PostoLibero({
  scopo,
  primo,
  pieno,
  usati,
  massimo,
  busy,
  onCollega,
}: {
  scopo: ScopoNumeroLocale;
  primo: boolean;
  pieno: boolean;
  usati: number;
  massimo: number;
  busy: boolean;
  onCollega: () => void;
}) {
  const s = SCOPI_NUMERO[scopo];
  return (
    <div className="flex flex-col items-start gap-4 border-t pt-4">
      <p className="text-sm text-muted-foreground">{s.vuoto}</p>
      {pieno
        ? (
          <p className="text-xs text-muted-foreground">
            Hai già collegato {usati} {usati === 1 ? "numero" : "numeri"} su {massimo}. Scollegane uno per usare questo posto.
          </p>
        )
        : (
          <Button size="sm" variant={primo ? "default" : "outline"} disabled={busy} onClick={onCollega} aria-label={`Collega nuovo numero ${s.titolo}`}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            Collega numero
          </Button>
        )}
    </div>
  );
}

export default function CompanyWhatsappLocalePanel(
  { companyId, canManage, onChat, onApriRegia, compatto = false }: {
    companyId: string;
    canManage: boolean;
    /** Nel popup di Integrazioni: un elenco di righe invece di tre schede affiancate. */
    compatto?: boolean;
    /** Porta alla scheda Regia della pagina (numero operativo). */
    onChat?: (line:string) => void;
  onApriRegia?: () => void;
  },
) {
  const status = useCompanyWhatsappLocale(companyId);
  const sessions = status.data?.sessions ?? [];
  const massimo = status.data?.max_sessions ?? 1;
  const [pairingId, setPairingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refetch = status.refetch;
  const pieno = sessions.length >= massimo;
  const collegati = sessions.filter((s) => s.state === "connected").length;
  const daRicollegare = sessions.length - collegati;
  // Un solo bottone pieno: prima il numero da ricollegare, poi le conversazioni del primo collegato,
  // altrimenti il primo posto libero.
  const inEvidenza = (sessions.find((s) => s.state !== "connected") ?? sessions[0])?.id ?? ORDINE_SCOPI[0];

  const collegaNuovo = async (purpose: ScopoNumeroLocale) => {
    setBusy(true);
    try {
      const r = await companyWaInvoke<{ session_id?: string }>("connect", companyId, { purpose });
      if (r.session_id) setPairingId(r.session_id);
      await refetch();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const setProvider = async (provider: string) => {
    setBusy(true);
    try {
      await companyWaInvoke("set_provider", companyId, { provider });
      await refetch();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (status.isLoading || !status.data?.enabled) return null;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 md:gap-3">
        <div className="eic-numero">
          <ContenutoNumero icon={Smartphone} valore={collegati} etichetta={collegati === 1 ? "numero collegato" : "numeri collegati"} />
        </div>
        <div className="eic-numero" data-colore="arancio">
          <ContenutoNumero icon={QrCode} valore={Math.max(0, massimo - sessions.length)} etichetta={massimo - sessions.length === 1 ? "posto libero" : "posti liberi"} nota={`su ${massimo}`} />
        </div>
        <div className="eic-numero" data-cifra={daRicollegare > 0 ? "urgente" : undefined}>
          <ContenutoNumero icon={RefreshCw} valore={daRicollegare} etichetta="da ricollegare" />
        </div>
      </div>
      {!sessions.length && !canManage && <p role="status">Nessun numero collegato.</p>}

      <div className={compatto ? "divide-y rounded-lg border" : "grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3"}>
      {ORDINE_SCOPI.map((scopo) => {
        const delGruppo = sessions.filter((s) => (s.purpose ?? "marketing") === scopo);
        // Un solo numero operativo per azienda; negli altri gruppi si aggiunge se c'è posto.
        const mostraPosto = canManage && (scopo !== "operativo" || delGruppo.length === 0) &&
          (delGruppo.length === 0 || !pieno);
        if (!delGruppo.length && !mostraPosto) return null;
        const { titolo, spiegazione, icona: Icona } = SCOPI_NUMERO[scopo];
        const rigaVuota = compatto && delGruppo.length === 0;
        return (
          <section key={scopo} className={cn("min-w-0 space-y-4 p-4", !compatto && "rounded-xl border bg-card")} aria-labelledby={`scopo-${scopo}`}>
            <div className="flex items-start gap-3">
              <Icona className="eic-icona-vuoto !h-[1.125rem] !w-[1.125rem] !p-[0.6rem]" aria-hidden />
              <div className="min-w-0 flex-1">
                <h3 id={`scopo-${scopo}`} className="text-[0.9375rem] font-bold tracking-tight text-[color:var(--blu)]">
                  {titolo}
                </h3>
                <p className="text-sm text-muted-foreground">{spiegazione}</p>
              </div>
              {rigaVuota && !pieno && (
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  disabled={busy}
                  onClick={() => void collegaNuovo(scopo)}
                  aria-label={`Collega nuovo numero ${titolo}`}
                >
                  Collega
                </Button>
              )}
            </div>
            {(!rigaVuota || pieno) && <div className="grid gap-4">
              {delGruppo.map((s) => (
                <NumeroLocale
                  key={s.id}
                  companyId={companyId}
                  session={s}
                  canManage={canManage}
                  pairing={pairingId === s.id}
                  primo={inEvidenza === s.id}
                  setPairingId={setPairingId}
                  onChanged={refetch}
                  onChat={onChat} onApriRegia={onApriRegia}
                />
              ))}
              {mostraPosto && (
                <PostoLibero
                  scopo={scopo}
                  primo={inEvidenza === scopo}
                  pieno={pieno}
                  usati={sessions.length}
                  massimo={massimo}
                  busy={busy}
                  onCollega={() => void collegaNuovo(scopo)}
                />
              )}
            </div>}
          </section>
        );
      })}</div>

      {canManage && (
        <section className={cn("space-y-2 rounded-xl border p-4", !compatto && "bg-card")}>
          <Label htmlFor={`wa-provider-${companyId}`} className="block font-semibold">
            Nuovi messaggi ai contatti: da quale WhatsApp partono
          </Label>
          <select
            id={`wa-provider-${companyId}`}
            className="w-full max-w-md rounded-md border bg-background p-2 text-sm"
            value={status.data.preferred_provider ?? "meta"}
            disabled={busy}
            onChange={(e) => void setProvider(e.target.value)}
          >
            <option value="meta">WhatsApp Business</option>
            <option value="openwa">WhatsApp QR Code</option>
          </select>
          <p className="text-xs text-muted-foreground">
            Puoi cambiarlo per ogni contatto. Se il WhatsApp scelto non funziona il messaggio non parte:
            non usiamo mai l’altro numero al suo posto.
          </p>
        </section>
      )}
    </div>
  );
}
