/**
 * WhatsApp Locale — pannello superadmin.
 *
 * Configura il gateway OpenWA self-hosted (canale WhatsApp NON-ufficiale, solo
 * piattaforma) e collega fino a 10 numeri reali via QR. Ogni numero ha dei tag
 * (per instradare i contatti) e un tetto giornaliero (anti-spam).
 *
 * Separato al 100% dal canale Meta ufficiale: opera su openwa_numbers /
 * openwa_messages via edge function openwa-gateway. Nessun impatto su
 * ai_whatsapp_numbers, whatsapp-send, ecc.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
 } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  Activity, BookOpen, Check, ExternalLink, KeyRound, Link2, MoreHorizontal, Pencil, QrCode, RefreshCw, Send, Server, Settings2, ShieldCheck, Smartphone, Trash2, X,
} from "lucide-react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Avviso, Dato, RigaScheda, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { CompanyWhatsappLocaleMonitor } from "@/components/admin/whatsapp-locale/MonitorAziende";
import RulesManager from "./RulesManager";

const MAX_NUMBERS = 10;

// URL del webhook da incollare nel gateway OpenWA (informativo).
const WEBHOOK_URL = `${(import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "")}/functions/v1/openwa-webhook`;

interface OpenWaNumberRow {
  id: string;
  session_id: string;
  numero: string | null;
  display_name: string | null;
  stato: string;
  tags: string[];
  daily_cap: number;
  // Mancava dal select: il campo "Cap/sett." mostrava sempre 40 e ogni
  // salvataggio (anche dei soli tag) sovrascriveva il valore vero in DB.
  weekly_cap: number | null;
  errori_consecutivi?: number | null;
  ultimo_errore?: string | null;
  daily_sent: number;
  daily_sent_date: string | null;
  last_seen_at: string | null;
  connected_since: string | null;
  warmup_base: number | null;
  warmup_step: number | null;
  min_gap_seconds: number | null;
}

/** Cap effettivo di oggi con warm-up (replica client di effectiveCapOpenWa). */
function effectiveCapToday(n: OpenWaNumberRow): number {
  const cap = Math.max(0, n.daily_cap);
  if (n.warmup_base == null || n.warmup_step == null) return cap;
  if (!n.connected_since) return Math.min(cap, Math.max(0, n.warmup_base));
  const a = Date.parse(`${n.connected_since}T00:00:00Z`);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
  const b = Date.parse(`${today}T00:00:00Z`);
  const days = Number.isNaN(a) || Number.isNaN(b) ? 0 : Math.max(0, Math.floor((b - a) / 86_400_000));
  return Math.max(0, Math.min(cap, n.warmup_base + days * n.warmup_step));
}

/** Estrae il messaggio d'errore dal body della edge function (FunctionsHttpError). */
async function readInvokeError(error: unknown): Promise<string> {
  try {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const body = await ctx.json();
      if (body?.error) return body.error;
    }
  } catch { /* ignore */ }
  return (error as Error)?.message ?? "Errore imprevisto";
}

async function invokeGateway(action: string, payload: Record<string, unknown> = {}) {
  const { data, error } = await supabase.functions.invoke("openwa-gateway", {
    body: { action, ...payload },
  });
  if (error) throw new Error(await readInvokeError(error));
  return data as Record<string, unknown>;
}

const STATO: Record<string, { nome: string; classe?: string }> = {
  connected: { nome: "Connesso" },
  connecting: { nome: "In attesa QR", classe: "text-orange-700 dark:text-orange-400" },
  banned: { nome: "Bloccato", classe: "font-medium text-destructive" },
};
const SCOLLEGATO = { nome: "Disconnesso", classe: "text-orange-700 dark:text-orange-400" };

/** "3 min fa", "ieri", … — quanto è vecchio l'ultimo segno di vita del numero. */
function tempoFa(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return null;
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "adesso";
  if (min < 60) return `${min} min fa`;
  const ore = Math.floor(min / 60);
  if (ore < 24) return `${ore} or${ore === 1 ? "a" : "e"} fa`;
  const giorni = Math.floor(ore / 24);
  return giorni === 1 ? "ieri" : `${giorni} giorni fa`;
}

export default function WhatsappLocalePanel() {
  const queryClient = useQueryClient();

  // ── Config gateway ─────────────────────────────────────────────────────────
  const settingsQuery = useQuery({
    queryKey: ["openwa", "settings"],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("manage-super-admins", {
        body: { action: "get-settings" },
      });
      if (error) throw new Error(await readInvokeError(error));
      return (data as { settings: Record<string, { value: string; masked?: string }> }).settings ?? {};
    },
  });

  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [quietStart, setQuietStart] = useState("8");
  const [quietEnd, setQuietEnd] = useState("21");
  const configInit = useRef(false);

  useEffect(() => {
    if (settingsQuery.data && !configInit.current) {
      setBaseUrl(settingsQuery.data.openwa_base_url?.value ?? "");
      setQuietStart(settingsQuery.data.openwa_quiet_start?.value ?? "8");
      setQuietEnd(settingsQuery.data.openwa_quiet_end?.value ?? "21");
      configInit.current = true;
    }
  }, [settingsQuery.data]);

  const apiKeyMasked = settingsQuery.data?.openwa_api_key?.value ?? "";
  const webhookMasked = settingsQuery.data?.openwa_webhook_secret?.value ?? "";

  const saveConfig = useMutation({
    mutationFn: async () => {
      const settings: Record<string, string> = {};
      if (baseUrl.trim()) settings.openwa_base_url = baseUrl.trim();
      if (apiKey.trim()) settings.openwa_api_key = apiKey.trim();
      if (webhookSecret.trim()) settings.openwa_webhook_secret = webhookSecret.trim();
      if (quietStart.trim()) settings.openwa_quiet_start = quietStart.trim();
      if (quietEnd.trim()) settings.openwa_quiet_end = quietEnd.trim();
      const { error } = await supabase.functions.invoke("manage-super-admins", {
        body: { action: "update-settings", settings },
      });
      if (error) throw new Error(await readInvokeError(error));
    },
    onSuccess: () => {
      toast.success("Configurazione gateway salvata");
      setApiKey("");
      setWebhookSecret("");
      queryClient.invalidateQueries({ queryKey: ["openwa", "settings"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const testPing = useMutation({
    mutationFn: async () => invokeGateway("ping"),
    onSuccess: (data) => toast.success(`Gateway raggiungibile · ${(data.sessions as number | null) ?? 0} sessioni attive`),
    onError: (e: Error) => toast.error(e.message),
  });


  // ── Numeri collegati ───────────────────────────────────────────────────────
  const numbersQuery = useQuery({
    queryKey: ["openwa", "numbers"],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("openwa_numbers")
        .select("id, session_id, numero, display_name, stato, tags, daily_cap, weekly_cap, daily_sent, daily_sent_date, last_seen_at, connected_since, warmup_base, warmup_step, min_gap_seconds, errori_consecutivi, ultimo_errore")
        .is("deleted_at", null)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as OpenWaNumberRow[];
    },
  });

  // useMemo perché un effetto qui sotto ci dipende: senza, `numbers` sarebbe un
  // array nuovo a ogni render e l'effetto girerebbe in continuazione.
  const numbers = useMemo(() => numbersQuery.data ?? [], [numbersQuery.data]);

  // Lo stato di un numero si aggiornava SOLO mentre il dialog del QR restava
  // aperto: chi scansionava e chiudeva la finestra restava "In attesa QR" per
  // sempre, col telefono collegato davvero e il numero inutilizzabile (niente
  // "Prova", escluso dalle campagne).
  //
  // Ricontrollare UNA volta all'apertura non bastava: il 10/09/2026 "Flo 2"
  // risultava collegato sul telefono e sul gateway (status ready) ma qui
  // restava "In attesa QR", perché era diventato pronto DOPO il controllo di
  // apertura e nessuno chiedeva più niente. Ora si richiede ogni 10 secondi
  // finché tutti i numeri non risultano connessi, per non più di 5 minuti —
  // il tempo di una scansione, non un battito perpetuo.
  const chiaviDaControllare = useMemo(
    () => numbers.filter((n) => n.stato !== "connected" && n.session_id)
      .map((n) => n.session_id).sort().join(","),
    [numbers],
  );
  useEffect(() => {
    if (settingsQuery.isLoading || !chiaviDaControllare) return;
    const sessioni = chiaviDaControllare.split(",");
    let annullato = false;
    let giriRimasti = 30;           // 30 × 10 s = 5 minuti
    let inCorso = false;

    const giro = async () => {
      if (annullato || inCorso) return;
      inCorso = true;
      try {
        for (const sid of sessioni) {
          // Se il gateway non risponde il numero resta com'è: lo dice già la
          // riga di stato sotto il nome, non serve un altro avviso a schermo.
          try { await invokeGateway("session_status", { session_id: sid }); } catch { /* niente */ }
        }
        if (!annullato) {
          queryClient.invalidateQueries({ queryKey: ["openwa", "numbers"] });
          // Il contatore "N sessioni sul server" veniva letto una volta e
          // restava lì: dopo aver collegato un numero diceva ancora zero.
          queryClient.invalidateQueries({ queryKey: ["owa-stato-gateway"] });
        }
      } finally {
        inCorso = false;
      }
    };

    void giro();
    const t = setInterval(() => {
      if (giriRimasti-- <= 0) { clearInterval(t); return; }
      void giro();
    }, 10_000);
    return () => { annullato = true; clearInterval(t); };
  }, [chiaviDaControllare, settingsQuery.isLoading, queryClient]);
  const gatewayConfigured = Boolean((baseUrl || "").trim()) && Boolean(apiKeyMasked || apiKey.trim());

  // NB: sta QUI, sotto gatewayConfigured, perché lo legge: dichiararlo più
  // in alto lo rende inaccessibile durante il render e la pagina esplode.
  // Stato del gateway verificato all'apertura: prima bisognava premere "Testa
  // connessione" e leggere un avviso che spariva, quindi riaprendo la pagina non
  // si sapeva più se il server rispondeva. Ora si vede a colpo d'occhio.
  const statoGateway = useQuery({
    queryKey: ["owa-stato-gateway"],
    enabled: gatewayConfigured,
    staleTime: 15_000,
    retry: false,
    queryFn: async () => {
      const inizio = Date.now();
      const data = await invokeGateway("ping");
      return { sessioni: (data.sessions as number | null) ?? 0, ms: Date.now() - inizio };
    },
  });

  // ── Dialog "Collega numero" (QR) ───────────────────────────────────────────
  const [connectOpen, setConnectOpen] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [qr, setQr] = useState("");
  // Il ciclo di polling deve sapere se un QR c'è già senza rinascere a ogni
  // cambio di `qr` (si rimetterebbe in piedi l'intervallo da capo).
  const qrRef = useRef("");
  useEffect(() => { qrRef.current = qr; }, [qr]);
  const [polling, setPolling] = useState(false);
  // Lo stesso dialog serve anche a RICOLLEGARE un numero già in lista: cambia
  // solo il testo e il fatto che la sessione esiste già.
  const [relink, setRelink] = useState<{ id: string; nome: string; sessionId: string } | null>(null);
  const [relinkLoading, setRelinkLoading] = useState(false);
  // Alternativa al QR: codice a 8 cifre da digitare sul telefono.
  const [pairingPhone, setPairingPhone] = useState("");
  const [pairingCode, setPairingCode] = useState("");
  const [pairingLoading, setPairingLoading] = useState(false);
  const confirm = useConfirm();

  const startConnect = useMutation({
    mutationFn: async () => invokeGateway("create_session", { display_name: displayName.trim() }),
    onSuccess: async (data) => {
      const number = (data.number ?? {}) as { session_id?: string };
      const sid = number.session_id ?? "";
      setSessionId(sid);
      queryClient.invalidateQueries({ queryKey: ["openwa", "numbers"] });
      setPolling(true);
      try {
        const qrData = await invokeGateway("get_qr", { session_id: sid });
        setQr(String(qrData.qr ?? ""));
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Poll dello stato finché il numero non risulta connesso.
  useEffect(() => {
    if (!connectOpen || !sessionId || !polling) return;
    let cancelled = false;
    let ticks = 0;
    const tick = async () => {
      ticks++;
      // Ogni ~21s ri-scarica il QR: OpenWA lo rigenera e quello mostrato scade.
      // Finché un QR non c'è ancora (il motore sta caricando WhatsApp Web) si
      // chiede a ogni giro: è l'attesa che l'utente sta guardando.
      if (!qrRef.current || ticks % 7 === 0) {
        try {
          const q = await invokeGateway("get_qr", { session_id: sessionId });
          if (!cancelled) setQr(String(q.qr ?? ""));
        } catch { /* riprova dopo */ }
      }
      try {
        const res = await invokeGateway("session_status", { session_id: sessionId });
        if (cancelled) return;
        if (res.stato === "connected") {
          setPolling(false);
          setConnectOpen(false);
          toast.success(relink ? `${relink.nome}: ricollegato` : "Numero collegato con successo");
          queryClient.invalidateQueries({ queryKey: ["openwa", "numbers"] });
        }
      } catch { /* ritenta al prossimo tick */ }
    };
    const id = setInterval(tick, 3000);
    return () => { cancelled = true; clearInterval(id); };
  }, [connectOpen, sessionId, polling, queryClient, relink]);

  function openConnectDialog() {
    setDisplayName("");
    setSessionId("");
    setQr("");
    setRelink(null);
    setPairingPhone("");
    setPairingCode("");
    setPolling(false);
    setConnectOpen(true);
  }

  // Ricollega: la riga resta (tag, limiti, riscaldamento compresi), si riavvia
  // la sessione sul gateway e si mostra un QR nuovo. Se il gateway aveva perso
  // la sessione, l'edge ne crea una nuova e ci ridà il session_id aggiornato.
  // Riavvio ripetibile: se il gateway non risponde al primo colpo il dialog
  // deve poter riprovare. Prima l'unico bottone rimasto era "Genera QR", che
  // chiama create_session e su un nome già esistente risponde 409 in eterno.
  async function avviaRicollegamento(numeroId: string, sid: string) {
    setRelinkLoading(true);
    try {
      // Mandiamo ANCHE l'id della riga: è l'unica chiave stabile del numero.
      // L'id di sessione è proprio quello che il gateway perde nei riavvii.
      const r = await invokeGateway("restart_session", { numero_id: numeroId, session_id: sid });
      const nuovoSid = String(r.session_id ?? sid);
      setSessionId(nuovoSid);
      if (r.ricreata) toast.message("Sessione ricreata sul gateway: inquadra il nuovo QR.");
      // La sessione è ripartita: da qui in poi niente può più buttarla via.
      // Il QR arriva quando il motore ha finito di caricare — qualche secondo —
      // e se non c'è ancora (o la chiamata non riesce) ci pensa il polling, che
      // lo richiede ogni 3 secondi. Prima un QR non pronto faceva chiudere
      // tutto con un errore rosso mentre il numero si stava ricollegando.
      setPolling(true);
      try {
        const qrData = await invokeGateway("get_qr", { session_id: nuovoSid });
        setQr(String(qrData.qr ?? ""));
      } catch { /* il polling riprova */ }
      queryClient.invalidateQueries({ queryKey: ["openwa", "numbers"] });
    } catch (e) {
      // Torniamo allo stato "nessun QR" così il footer mostra "Riprova".
      setSessionId("");
      setQr("");
      setPolling(false);
      toast.error((e as Error).message);
    } finally {
      setRelinkLoading(false);
    }
  }

  async function openRelinkDialog(n: OpenWaNumberRow) {
    setDisplayName(n.display_name ?? "");
    setSessionId(n.session_id);
    setQr("");
    setPairingPhone(n.numero ?? "");
    setPairingCode("");
    setRelink({ id: n.id, nome: n.display_name || n.numero || n.session_id, sessionId: n.session_id });
    setConnectOpen(true);
    await avviaRicollegamento(n.id, n.session_id);
  }

  async function chiediPairingCode() {
    const phone = pairingPhone.replace(/[^\d]/g, "");
    if (phone.length < 8) { toast.error("Scrivi il numero del telefono da collegare, con prefisso (es. +39…)"); return; }
    setPairingLoading(true);
    try {
      const r = await invokeGateway("get_pairing_code", { session_id: sessionId, phone });
      setPairingCode(String(r.pairing_code ?? ""));
      if (!r.pairing_code) toast.error("Il gateway non ha restituito un codice: riprova col QR.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPairingLoading(false);
    }
  }

  const disconnectNumber = useMutation({
    mutationFn: async (sid: string) => invokeGateway("delete_session", { session_id: sid }),
    onSuccess: () => {
      toast.success("Numero scollegato");
      queryClient.invalidateQueries({ queryKey: ["openwa", "numbers"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Collega numero", breve: "Collega", onClick: openConnectDialog, disabled: !gatewayConfigured || numbers.length >= MAX_NUMBERS }} />
      <OpenWaDashboard numbers={numbers} />
      {settingsQuery.isSuccess && !webhookMasked && (
        <Avviso>
          Configura il <strong>Webhook secret</strong>: senza, i messaggi in arrivo vengono rifiutati
          per sicurezza (nessuna firma da verificare).
        </Avviso>
      )}

      <Riquadro
        titolo="Numeri collegati"
        icona={Smartphone}
        nota={`${numbers.length} su ${MAX_NUMBERS}`}
        tabella
        inAttesa={numbersQuery.isLoading}
        errore={numbersQuery.isError && "I numeri non sono stati letti. Ricarica la pagina."}
        piede={numbers.some((n) => effectiveCapToday(n) < n.daily_cap) && "Un numero nuovo parte con pochi messaggi: il tetto cresce da solo ogni giorno, è così che si evita il blocco."}
      >
        {/* "Non configurato" e "non sono riuscito a leggere la configurazione"
            sono due cose diverse: la prima chiede di compilare i campi, la
            seconda no — la config c'è, è la lettura che è fallita. Dirlo
            male manda a riscrivere una API key che era già a posto. */}
        {settingsQuery.isError ? (
          <p className="px-3 py-2 text-sm text-destructive">
            Non riesco a leggere la configurazione del gateway
            {settingsQuery.error instanceof Error ? `: ${settingsQuery.error.message}` : ""}. Ricarica la pagina.
          </p>
        ) : !gatewayConfigured && !settingsQuery.isLoading ? (
          <p className="px-3 py-2 text-sm text-orange-700 dark:text-orange-400">Configura e salva il gateway, qui sotto, prima di collegare i numeri.</p>
        ) : null}
        {numbers.length === 0 ? (
          <p className="px-3 py-3 text-sm text-muted-foreground">Nessun numero collegato. Configura il gateway, poi premi «Collega numero» e inquadra il QR con il telefono di quel numero.</p>
        ) : (
          <Table className="md:max-lg:[&_td]:!px-2 md:max-lg:[&_th]:!px-2">
            <TableHeader className="max-md:sr-only">
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Telefono</TableHead>
                <TableHead>Stato</TableHead>
                <TableHead className="text-right">Inviati oggi</TableHead>
                <TableHead className="text-right">Tetto a regime</TableHead>
                <TableHead>Ultimo segno di vita</TableHead>
                <TableHead className="md:max-xl:hidden">Collegato dal</TableHead>
                <TableHead>Invii falliti</TableHead>
                <TableHead><span className="sr-only">Azioni</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {numbers.map((n) => (
                <NumberRow
                  key={n.id}
                  number={n}
                  onSaved={() => queryClient.invalidateQueries({ queryKey: ["openwa", "numbers"] })}
                  onRelink={() => { void openRelinkDialog(n); }}
                  onDisconnect={async () => {
                    const ok = await confirm({
                      title: `Scollegare ${n.display_name || n.numero || n.session_id}?`,
                      description: "La sessione WhatsApp viene chiusa e il numero sparisce dalla lista con i suoi tag, limiti e riscaldamento. Se il telefono ha solo perso il collegamento, usa \"Ricollega\" invece.",
                      confirmLabel: "Scollega",
                    });
                    if (ok) disconnectNumber.mutate(n.session_id);
                  }}
                  disconnecting={disconnectNumber.isPending}
                />
              ))}
            </TableBody>
          </Table>
        )}
      </Riquadro>

      <RulesManager numbers={numbers} />

      <Riquadro
        titolo="Gateway OpenWA"
        icona={Server}
        nota={settingsQuery.isError ? "configurazione non letta" : !gatewayConfigured ? "da configurare"
          : statoGateway.isLoading ? "controllo…"
          : statoGateway.isError ? <span className="font-medium text-destructive">non raggiungibile</span>
          : <>connesso · {statoGateway.data?.sessioni ?? 0} session{(statoGateway.data?.sessioni ?? 0) === 1 ? "e" : "i"} sul server{statoGateway.data?.ms != null ? ` · risposta in ${statoGateway.data.ms} ms` : ""}</>}
        destra={
          <Button
            variant="outline" size="sm" className={BOTTONE_SECONDARIO}
            onClick={() => { testPing.mutate(); void statoGateway.refetch(); }}
            disabled={testPing.isPending || !gatewayConfigured}
          >
            <RefreshCw aria-hidden="true" /> {testPing.isPending ? "Controllo…" : "Ricontrolla"}
          </Button>
        }
        inAttesa={settingsQuery.isLoading}
      >
        <div className="space-y-3">
          {gatewayConfigured && statoGateway.isError && (
            <p role="alert" className="text-xs text-destructive">
              {(statoGateway.error as Error)?.message?.slice(0, 120) ||
                "Controlla che il server sia acceso e che URL e API key siano quelli giusti."}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Server self-hosted (VPS) che gestisce le sessioni WhatsApp. Inserisci l'URL pubblico e la
            API key del gateway. Il webhook secret firma i messaggi in arrivo.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 [&_input]:h-8 [&_input]:text-[13px] [&_label]:text-xs">
            <div className="space-y-1">
              <Label htmlFor="owa-base">URL gateway</Label>
              <Input id="owa-base" placeholder="https://openwa.miodominio.com" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="owa-key">API key</Label>
              <Input id="owa-key" type="password" placeholder={apiKeyMasked || "Inserisci la API key"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
              {apiKeyMasked && !apiKey && <p className="break-all text-xs text-muted-foreground">Salvata: {apiKeyMasked}</p>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="owa-secret">Webhook secret</Label>
              <Input id="owa-secret" type="password" placeholder={webhookMasked || "Segreto per firmare i webhook"} value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} />
              {webhookMasked && !webhookSecret && <p className="break-all text-xs text-muted-foreground">Salvato: {webhookMasked}</p>}
            </div>
            <div className="space-y-1" title="Anti-ban: fuori da questa fascia oraria gli invii automatici (automazioni) vengono rifiutati. Gli invii manuali non sono bloccati.">
              <Label htmlFor="owa-quiet-start">Invii automatici dalle ore … alle ore</Label>
              <div className="flex items-center gap-2">
                <Input id="owa-quiet-start" type="number" min={0} max={23} className="w-20" value={quietStart} onChange={(e) => setQuietStart(e.target.value)} />
                <span className="text-xs text-muted-foreground">–</span>
                <Input id="owa-quiet-end" aria-label="Invii automatici fino alle ore" type="number" min={1} max={24} className="w-20" value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} />
              </div>
              <p className="text-xs text-muted-foreground">Fuori da questa fascia gli invii automatici vengono rifiutati, contro il blocco. Quelli manuali no.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => saveConfig.mutate()} disabled={saveConfig.isPending}>
              <ShieldCheck aria-hidden="true" /> {saveConfig.isPending ? "Salvataggio…" : "Salva configurazione"}
            </Button>
            {/* Il webhook lo registra EiC da sola quando colleghi un numero: qui
                l'indirizzo serve solo se lo devi configurare a mano sul gateway. */}
            <p className="min-w-0 flex-1 basis-60 text-xs text-muted-foreground">
              Il webhook viene registrato in automatico su ogni numero che colleghi.
              Se ti serve impostarlo a mano sul gateway, l'indirizzo è <code className="break-all">{WEBHOOK_URL}</code>
            </p>
          </div>
        </div>
      </Riquadro>

      <SetupGuide configured={gatewayConfigured} />

      <CompanyWhatsappLocaleMonitor />

      {/* Dialog QR */}
      <Dialog open={connectOpen} onOpenChange={(o) => { if (!o) { setPolling(false); } setConnectOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{relink ? `Ricollega ${relink.nome}` : "Collega un numero WhatsApp"}</DialogTitle>
            <DialogDescription>
              {relink
                ? "Sul telefono: WhatsApp → Dispositivi collegati → Collega un dispositivo, poi inquadra il QR. Tag, limiti e riscaldamento restano quelli di prima."
                : "Dai un nome al numero, genera il QR e scansionalo da WhatsApp → Dispositivi collegati."}
            </DialogDescription>
          </DialogHeader>

          {!sessionId ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="owa-name">Nome numero</Label>
                <Input
                  id="owa-name"
                  placeholder="Es. Marketing Lombardia"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 py-2">
              {qr ? (
                qr.startsWith("data:") ? (
                  <img src={qr} alt="QR code WhatsApp" className="h-56 w-56" />
                ) : (
                  <div className="max-w-full overflow-x-auto rounded border bg-muted p-3 text-center text-xs">
                    <p className="mb-2 text-muted-foreground">Codice pairing:</p>
                    <code className="break-all">{qr}</code>
                  </div>
                )
              ) : (
                <Skeleton className="h-56 w-56" />
              )}
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <RefreshCw className="h-4 w-4 animate-spin" />
                {relinkLoading
                  ? "Riavvio della sessione sul gateway…"
                  : qr
                    ? "In attesa della scansione… il QR si rinnova da solo."
                    : "Il QR si sta preparando: il telefono virtuale sta caricando WhatsApp, ci vogliono pochi secondi."}
              </p>

              {/* Il QR a volte non si lascia inquadrare (schermo piccolo, fotocamera
                  che non mette a fuoco): il codice a 8 cifre è la via di riserva. */}
              <div className="w-full rounded-md border p-3 space-y-2">
                <p className="text-xs font-medium flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5" /> Non riesci a inquadrare? Usa il codice
                </p>
                <div className="flex gap-2">
                  <Input
                    placeholder="+39 333 1234567"
                    value={pairingPhone}
                    onChange={(e) => setPairingPhone(e.target.value)}
                    className="h-8 text-sm"
                  />
                  <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" onClick={() => { void chiediPairingCode(); }} disabled={pairingLoading || !sessionId}>
                    {pairingLoading ? "…" : "Ottieni codice"}
                  </Button>
                </div>
                {pairingCode && (
                  <p className="text-sm">
                    Sul telefono scegli <em>Collega con numero di telefono</em> e digita{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 text-base font-semibold tracking-widest">{pairingCode}</code>
                  </p>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            {!sessionId ? (
              relink ? (
                <Button onClick={() => { void avviaRicollegamento(relink.id, relink.sessionId); }} disabled={relinkLoading}>
                  <RefreshCw className={`mr-2 h-4 w-4 ${relinkLoading ? "animate-spin" : ""}`} />
                  {relinkLoading ? "Riavvio…" : "Riprova a ricollegare"}
                </Button>
              ) : (
                <Button onClick={() => startConnect.mutate()} disabled={startConnect.isPending || !displayName.trim()}>
                  <Link2 className="mr-2 h-4 w-4" />
                  {startConnect.isPending ? "Generazione…" : "Genera QR"}
                </Button>
              )
            ) : (
              <Button variant="outline" onClick={() => { setPolling(false); setConnectOpen(false); }}>
                Chiudi
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ── Riga singolo numero: tag + cap editabili ─────────────────────────────────
function NumberRow({
  number, onSaved, onRelink, onDisconnect, disconnecting,
}: {
  number: OpenWaNumberRow;
  onSaved: () => void;
  onRelink: () => void;
  onDisconnect: () => void;
  disconnecting: boolean;
}) {
  // Rinomina in riga: il nome del telefono (pushName) arrivava come default e
  // finora non si poteva cambiare — due numeri diversi entrambi "Giusy".
  const [rinomina, setRinomina] = useState(false);
  const [nuovoNome, setNuovoNome] = useState(number.display_name ?? "");
  const [salvandoNome, setSalvandoNome] = useState(false);
  async function salvaNome() {
    const nome = nuovoNome.trim();
    if (!nome || nome === (number.display_name ?? "")) { setRinomina(false); return; }
    setSalvandoNome(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from("openwa_numbers").update({ display_name: nome }).eq("id", number.id);
    setSalvandoNome(false);
    if (error) { toast.error("Nome non salvato"); return; }
    setRinomina(false);
    toast.success("Nome aggiornato");
    onSaved();
  }
  const [tagsText, setTagsText] = useState((number.tags ?? []).join(", "));
  const [cap, setCap] = useState(String(number.daily_cap ?? 10));
  const [weeklyCap, setWeeklyCap] = useState(String(number.weekly_cap ?? 40));
  const [minGap, setMinGap] = useState(String(number.min_gap_seconds ?? 45));
  const [saving, setSaving] = useState(false);
  // Impostazioni chiuse per default: con dieci numeri, tre campi aperti per
  // ciascuno rendono la pagina un chilometro di moduli.
  const [impostazioniAperte, setImpostazioniAperte] = useState(false);
  // Prova di invio: dopo aver collegato un numero l'unico modo di sapere se
  // funziona davvero era aspettare la prima campagna.
  const [provaAperta, setProvaAperta] = useState(false);
  const [provaA, setProvaA] = useState("");
  const [provaTesto, setProvaTesto] = useState("Messaggio di prova da Edilizia in Cloud.");
  const [inviando, setInviando] = useState(false);

  async function inviaProva() {
    const destinatario = provaA.replace(/[^\d+]/g, "");
    if (destinatario.replace(/\D/g, "").length < 8) {
      toast.error("Scrivi il numero del destinatario con il prefisso, es. +39 333 1234567");
      return;
    }
    setInviando(true);
    try {
      const { data, error } = await supabase.functions.invoke("openwa-gateway", {
        body: { action: "send_text", to: destinatario, text: provaTesto, number_id: number.id },
      });
      if (error) throw new Error(await edgeErrorMessage(error, "Invio non riuscito"));
      if ((data as { error?: string })?.error) throw new Error(String((data as { error?: string }).error));
      toast.success("Messaggio inviato: controlla il telefono del destinatario");
      setProvaAperta(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Invio non riuscito");
    } finally {
      setInviando(false);
    }
  }

  const dirty = useMemo(() => {
    const parsed = tagsText.split(",").map((t) => t.trim()).filter(Boolean);
    const same =
      parsed.join("|") === (number.tags ?? []).join("|") &&
      Number(cap) === number.daily_cap &&
      Number(weeklyCap) === (number.weekly_cap ?? 40) &&
      Number(minGap) === (number.min_gap_seconds ?? 45);
    return !same;
  }, [tagsText, cap, weeklyCap, minGap, number.tags, number.daily_cap, number.weekly_cap, number.min_gap_seconds]);

  async function save() {
    if (saving) return;
    setSaving(true);
    const tags = tagsText.split(",").map((t) => t.trim()).filter(Boolean);
    const capNum = Math.max(0, Number(cap) || 0);
    const weeklyNum = Math.max(0, Number(weeklyCap) || 0);
    const gapNum = Math.max(0, Number(minGap) || 0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from("openwa_numbers")
      .update({ tags, daily_cap: capNum, weekly_cap: weeklyNum, min_gap_seconds: gapNum })
      .eq("id", number.id);
    setSaving(false);
    if (error) { toast.error("Salvataggio non riuscito"); return; }
    toast.success("Numero aggiornato");
    onSaved();
  }

  // Il contatore vale solo se e' di OGGI: un numero che ieri ha inviato 30
  // mostrava "Oggi 30 su 10".
  const oggiRoma = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
  const sentToday = number.daily_sent_date === oggiRoma ? (number.daily_sent ?? 0) : 0;
  const effCap = effectiveCapToday(number);
  const warming = effCap < number.daily_cap;
  const nome = number.display_name || number.numero || number.session_id;
  const stato = STATO[number.stato] ?? SCOLLEGATO;
  const falliti = number.errori_consecutivi ?? 0;
  const dal = number.connected_since && new Date(`${number.connected_since}T00:00:00`).toLocaleDateString("it-IT");

  return (
    <>
      <RigaScheda>
        <TableCell className="max-w-72 font-medium max-md:col-span-2">
          {rinomina ? (
            <span className="flex items-center gap-1">
              <Input
                autoFocus
                value={nuovoNome}
                onChange={(e) => setNuovoNome(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void salvaNome(); if (e.key === "Escape") setRinomina(false); }}
                className="h-8 w-48 text-[13px]"
                aria-label="Nome del numero"
                maxLength={60}
              />
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { void salvaNome(); }} disabled={salvandoNome} title="Salva nome" aria-label="Salva nome">
                <Check className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setRinomina(false); setNuovoNome(number.display_name ?? ""); }} title="Annulla" aria-label="Annulla">
                <X className="h-4 w-4" />
              </Button>
            </span>
          ) : <span className="block truncate" title={nome}>{nome}</span>}
        </TableCell>
        <Dato nome="Telefono" className="tabular-nums max-sm:col-span-2">{number.numero || "—"}</Dato>
        <Dato nome="Stato" className={stato.classe} title={number.stato === "banned" ? "WhatsApp ha bloccato questo numero: non usarlo per le campagne." : undefined}>{stato.nome}</Dato>
        <Dato nome="Inviati oggi" className="text-right tabular-nums">{sentToday} su {effCap}</Dato>
        <Dato nome="Tetto a regime" className={cn("text-right tabular-nums", warming && "max-md:col-span-2")} title={warming ? `Numero nuovo: oggi può mandarne ${effCap}. Il limite sale da solo ogni giorno fino a ${number.daily_cap}, così WhatsApp non lo blocca.` : undefined}>
          {number.daily_cap}{warming && <span className="text-xs text-muted-foreground md:max-xl:hidden"> in riscaldamento</span>}
        </Dato>
        <Dato nome="Ultimo segno di vita" className={cn("max-md:col-span-2", !tempoFa(number.last_seen_at) && "max-md:hidden")} title={dal ? `Collegato dal ${dal}` : undefined}>{tempoFa(number.last_seen_at) ?? "—"}</Dato>
        <Dato nome="Collegato dal" className={cn("tabular-nums max-md:col-span-2 md:max-xl:hidden", !dal && "max-md:hidden")}>{dal ?? "—"}</Dato>
        <Dato nome="Invii falliti" className={cn("max-w-56 truncate max-md:col-span-2", falliti > 0 ? "text-orange-700 dark:text-orange-400" : "max-md:hidden")} title={number.ultimo_errore ?? undefined}>
          {falliti > 0 ? `${falliti} di fila${number.ultimo_errore ? ` — ${number.ultimo_errore}` : ""}` : "—"}
        </Dato>
        <TableCell className="md:w-px max-md:col-span-2">
          <div className="flex items-center justify-end gap-1.5 max-md:justify-start">
            {number.stato === "connected" ? (
              <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setProvaAperta(true)} title="Invia un messaggio di prova da questo numero">
                <Send aria-hidden="true" /> <span className="md:max-xl:sr-only">Prova</span>
              </Button>
            ) : (
              // Non connesso: il QR è l'unica cosa che serve, quindi sta in vista.
              <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={onRelink} title="Mostra un nuovo QR e ricollega il telefono">
                <QrCode aria-hidden="true" /> <span className="md:max-xl:sr-only">{number.stato === "connecting" ? "Mostra QR" : "Ricollega"}</span>
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Azioni su ${nome}`}><MoreHorizontal className="h-4 w-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setImpostazioniAperte((v) => !v)}><Settings2 className="mr-2 h-4 w-4" /> Tag, limiti e pausa</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { setNuovoNome(number.display_name ?? ""); setRinomina(true); }}><Pencil className="mr-2 h-4 w-4" /> Rinomina</DropdownMenuItem>
                {number.stato === "connected" && <DropdownMenuItem onSelect={onRelink}><QrCode className="mr-2 h-4 w-4" /> Ricollega con nuovo QR</DropdownMenuItem>}
                <DropdownMenuItem onSelect={onDisconnect} disabled={disconnecting} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" /> Scollega numero</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </TableCell>
      </RigaScheda>
      {impostazioniAperte && (
        <TableRow className="hover:bg-transparent max-md:block">
          <TableCell colSpan={9} className="whitespace-normal bg-muted/20 max-md:block">
            <div className="flex flex-wrap items-end gap-3 py-1 [&_input]:h-8 [&_input]:bg-background [&_input]:text-[13px] [&_label]:text-xs">
              <div className="min-w-0 flex-1 basis-60 space-y-1">
                <Label>Tag (separati da virgola)</Label>
                <Input placeholder="es. lombardia, lead-freddi" value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Massimo al giorno</Label>
                <Input type="number" min={0} className="w-24" value={cap} onChange={(e) => setCap(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>A settimana</Label>
                <Input type="number" min={0} className="w-24" value={weeklyCap} onChange={(e) => setWeeklyCap(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Pausa (secondi)</Label>
                <Input type="number" min={0} className="w-24" value={minGap} onChange={(e) => setMinGap(e.target.value)} />
              </div>
              <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={save} disabled={!dirty || saving}>{saving ? "Salvo…" : "Salva"}</Button>
              <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setImpostazioniAperte(false)}>Chiudi</Button>
            </div>
            {number.stato === "connected" && (
              <p className="pt-1 text-xs text-muted-foreground">
                Il telefono non riceve più? «Ricollega con nuovo QR», nel menu della riga, ricollega questo stesso numero senza perdere tag, limiti e riscaldamento.
              </p>
            )}
          </TableCell>
        </TableRow>
      )}

      <Dialog open={provaAperta} onOpenChange={setProvaAperta}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Invio di prova da {number.display_name || number.numero}</DialogTitle>
            <DialogDescription>
              Manda un messaggio a un numero che conosci — il tuo, per esempio — per
              vedere se questo numero funziona davvero.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Numero destinatario</Label>
              <Input
                placeholder="+39 333 1234567"
                value={provaA}
                onChange={(e) => setProvaA(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Testo</Label>
              <Input value={provaTesto} onChange={(e) => setProvaTesto(e.target.value)} />
            </div>
            <p className="text-[11px] text-muted-foreground">
              La prova conta nel tetto giornaliero di questo numero e ignora la fascia oraria.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setProvaAperta(false)}>Annulla</Button>
            <Button onClick={inviaProva} disabled={inviando}>
              {inviando ? "Invio…" : "Invia"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ── Dashboard: stato pool + statistiche messaggi ─────────────────────────────
function OpenWaDashboard({ numbers }: { numbers: OpenWaNumberRow[] }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
  const connessi = numbers.filter((n) => n.stato === "connected").length;
  const capResidua = numbers.reduce((s, n) => {
    if (n.stato !== "connected") return s;
    const eff = effectiveCapToday(n);
    const sent = n.daily_sent_date === today ? (n.daily_sent ?? 0) : 0;
    return s + Math.max(0, eff - sent);
  }, 0);

  const statsQuery = useQuery({
    queryKey: ["openwa", "stats"],
    queryFn: async () => {
      const now = new Date();
      const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      const weekStart = new Date(now.getTime() - 7 * 86_400_000).toISOString();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tbl = () => (supabase as any).from("openwa_messages").select("*", { count: "exact", head: true });
      const [sentToday, recvToday, sent7, recv7, failed7] = await Promise.all([
        tbl().eq("direction", "outbound").gte("created_at", dayStart),
        tbl().eq("direction", "inbound").gte("created_at", dayStart),
        tbl().eq("direction", "outbound").gte("created_at", weekStart),
        tbl().eq("direction", "inbound").gte("created_at", weekStart),
        tbl().eq("direction", "outbound").eq("status", "failed").gte("created_at", weekStart),
      ]);
      return {
        sentToday: sentToday.count ?? 0,
        recvToday: recvToday.count ?? 0,
        sent7: sent7.count ?? 0,
        recv7: recv7.count ?? 0,
        failed7: failed7.count ?? 0,
      };
    },
    staleTime: 30_000,
  });

  const s = statsQuery.data;
  const replyRate = s && s.sent7 > 0 ? Math.round((s.recv7 / s.sent7) * 100) : 0;

  return (
    <NumeriPagina
      titolo="Panoramica"
      icona={Activity}
      errore={statsQuery.isError}
      numeri={[
        { nome: "Numeri connessi", valore: `${connessi} su ${numbers.length}`, tono: connessi === 0 ? "attenzione" : undefined, spiega: numbers.length === 0 ? "I contatori restano a zero finché non colleghi un numero" : undefined },
        { nome: "Invii rimasti oggi", valore: capResidua },
        { nome: "Inviati oggi", valore: s ? s.sentToday : "—" },
        { nome: "Risposte oggi", valore: s ? s.recvToday : "—" },
        { nome: "Risposte in 7 giorni", valore: `${replyRate}%`, spiega: s ? `${s.recv7} su ${s.sent7}` : undefined },
        { nome: "Falliti in 7 giorni", valore: s ? s.failed7 : "—", tono: s && s.failed7 > 0 ? "critico" : undefined },
      ]}
    />
  );
}

// ── Guida "Come funziona" (non-tecnica) ──────────────────────────────────────
function SetupGuide({ configured }: { configured: boolean }) {
  return (
    <Card>
        <details open={!configured} className="px-3 py-2.5">
          <summary className="flex cursor-pointer select-none items-center gap-1.5 text-sm font-semibold">
            <BookOpen className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> Come funziona · guida al collegamento
          </summary>
          <div className="mt-3 space-y-2 text-[13px] text-muted-foreground">
            <p>
              WhatsApp Locale <strong>non</strong> usa le API ufficiali di Meta. Un piccolo programma (il
              “gateway” OpenWA) gira su un tuo server e si collega a WhatsApp come quando usi WhatsApp Web sul computer.
            </p>
            <p>Ti serve un <strong>server sempre acceso</strong> (un VPS, da circa 5 €/mese) su cui installare quel programma.</p>
            <ol className="ml-4 list-decimal space-y-2">
              <li>
                Attiva un <strong>VPS</strong> con Ubuntu (Hetzner, Contabo, DigitalOcean…).
                Ogni numero collegato occupa 30-80 MB: con <strong>4 GB</strong> stai comodo
                fino a venticinque numeri, e il volume di messaggi non incide.
              </li>
              <li>
                Fai puntare un <strong>sottodominio</strong> all'IP del server (record A).
                Se usi Cloudflare tieni la nuvoletta <strong>grigia</strong> (“DNS only”):
                con il proxy acceso il certificato HTTPS non si genera.
              </li>
              <li>
                Installa <strong>Docker</strong> e avvia <strong>OpenWA</strong> con un reverse
                proxy che faccia da solo l'HTTPS (Caddy). Nel repository di EiC trovi la
                configurazione pronta in <code>deploy/whatsapp-gateway/</code>.
              </li>
              <li>
                Recupera la <strong>API key</strong>: OpenWA la genera al primo avvio e la salva
                in <code>data/.api-key</code> —
                <code>docker exec openwa cat /app/data/.api-key</code>. Se preferisci sceglierla
                tu, va passata nella variabile <strong>API_MASTER_KEY</strong> (con altri nomi
                viene ignorata e ogni chiamata risponde 401).
              </li>
              <li>Torna qui, in «Gateway OpenWA» incolla <strong>URL gateway</strong> e <strong>API key</strong>, poi <strong>Salva configurazione</strong>.</li>
              <li>Controlla che accanto a «Gateway OpenWA» ci sia scritto <strong>connesso</strong>.</li>
              <li>Premi <strong>Collega numero</strong>, apri WhatsApp sul telefono → Impostazioni → Dispositivi collegati → Collega un dispositivo, e inquadra il <strong>QR</strong>.</li>
              <li>Ripeti per gli altri numeri. Ognuno ha i suoi tag, tetti e orari.</li>
            </ol>
            <p>
              Progetto del gateway:{" "}
              <a className="text-primary underline" href="https://github.com/rmyndharis/OpenWA" target="_blank" rel="noopener noreferrer">
                github.com/rmyndharis/OpenWA <ExternalLink className="inline h-3 w-3" />
              </a>
            </p>
            <p className="text-xs">
              Consiglio anti-blocco: parti con pochi messaggi al giorno per numero e aumenta gradualmente — il sistema lo fa già da sé col “warm-up”.
            </p>
          </div>
        </details>
    </Card>
  );
}
