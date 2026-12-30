import { ComandoLocale } from "./ComandoLocale";
import { normalizzaMetadatiMessaggio } from "@/lib/chat/normalizzaMetadatiMessaggio";
/**
 * SilvioChatSheet — Chat embedded con Silvio dentro un Sheet laterale.
 *
 * Riusa il channel "silvio-ai" della company, lo crea se non esiste, e fa
 * round-trip via edge function `silvio-chat`. Stesso pattern di /azienda/chat
 * ma compatto e accessibile da OVUNQUE via SilvioFAB.
 *
 * Sprint AI Uploads (2026-05-05):
 *   - Upload PDF/immagini (paperclip): salvati in bucket silvio-uploads,
 *     passati a silvio-chat che li manda al modello multimodal.
 *   - Registrazione audio inline (microfono): MediaRecorder API + invio a
 *     silvio-transcribe-audio → testo trascritto inserito automaticamente
 *     nel draft. L'utente può confermare prima di inviare.
 *   - Render messaggi con allegati (anteprima immagine inline, link PDF,
 *     player audio).
 */
import { riduciFoto } from "@/lib/commesse/riduciFoto";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSilvioPageContext } from "@/hooks/useSilvioPageContext";
import { useSilvioContextLabel } from "@/hooks/useSilvioContextLabel";
import { useSilvioChatScroll } from "@/hooks/useSilvioChatScroll";
import { shouldSendSilvioOnEnter } from "@/lib/silvio/composerKeyboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import {
  Send,
  Loader2,
  Brain,
  Users,
  ExternalLink,
  Sparkles,
  Paperclip,
  Mic,
  Camera,
  Square,
  FileText,
  X,
  AudioLines,
  FileSpreadsheet,
  FileType,
  File as FileIcon,
  Plus,
  Smile,
  // 🆕 Quick actions
  Wallet,
  HardHat,
  Search,
  TrendingUp,
  Maximize2,
  MoreVertical,
  Trash2,
  ArrowDown,
  History,
} from "lucide-react";
import { SilvioAvatar } from "@/components/silvio/SilvioAvatar";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EmojiPicker } from "@/components/chat/EmojiPicker";
import { AIModelSelector } from "@/components/ai/AIModelSelector";
import { AIRunFooter } from "@/components/ai/AIRunFooter";
import { useAIModelSelector } from "@/lib/ai/use-ai-model-selector";
import {
  channelMessagesQueryKey,
  readChannelMessagesItems,
  upsertChannelMessage,
  type ChannelMessagesCache,
} from "@/lib/chat/channelMessagesCache";
import { useAutoSizeTextarea } from "@/hooks/useAutoSizeTextarea";
import { supabase } from "@/integrations/supabase/client";
import { invokeSilvioWithRecovery } from "@/lib/silvio/replyDelivery";
import { segnalaBloccoSilvio } from "@/lib/creditoEsaurito";
import { useAuth } from "@/contexts/AuthContext";
import { type ChatMarkdownSource } from "@/components/ui/ChatMarkdown";
import { SilvioAnswer } from "./SilvioAnswer";
import { SilvioRequestStatus, type SilvioRequestPhase } from "./SilvioRequestStatus";
import { SilvioContextBar } from "./SilvioContextBar";
import { SilvioActionsBar } from "./SilvioActionsBar";
import { SilvioEsempi } from "./SilvioEsempi";
import { SilvioErroreInvio, type ErroreInvioSilvio } from "./SilvioErroreInvio";
import { useAreaVisibile } from "@/hooks/useAreaVisibile";
import { sottoLarghezza } from "@/hooks/useSottoLarghezza";
import { erroreConCodice, erroreDefinitivo, humanizeSilvioError } from "@/lib/silvio/erroreLeggibile";
import { cn } from "@/lib/utils";
import { AiMessageMetaTop, AiMessageMetaBottom, type AiMeta } from "@/components/silvio/AiMessageMeta";

const SILVIO_SENDER_ID_AZIENDA = "00000000-0000-0000-0000-000000000002";
const SILVIO_SENDER_ID_ADMIN = "00000000-0000-0000-0000-000000000003";

/**
 * Configurazione backend per modalità chat.
 * "azienda" → Silvio aziendale (context impresa edile, persone CFO/PM/HR)
 * "admin"   → Silvio Superadmin (context piattaforma, agenti cross-tenant)
 */
export type SilvioChatMode = "azienda" | "admin";

interface SilvioModeConfig {
  senderId: string;
  rpcEnsureChannel: string;
  edgeFunction: string;
  realtimePrefix: string;
  headerTitle: string;
  headerBadge: string;
  contextHintLabel: string;
}

const MODE_CONFIG: Record<SilvioChatMode, SilvioModeConfig> = {
  azienda: {
    senderId: SILVIO_SENDER_ID_AZIENDA,
    rpcEnsureChannel: "ensure_user_silvio_channel",
    edgeFunction: "silvio-chat",
    realtimePrefix: "silvio-chat-rt",
    headerTitle: "Silvio",
    headerBadge: "AI",
    contextHintLabel: "Area Azienda",
  },
  admin: {
    senderId: SILVIO_SENDER_ID_ADMIN,
    rpcEnsureChannel: "ensure_user_silvio_admin_channel",
    edgeFunction: "silvio-admin-chat",
    realtimePrefix: "silvio-admin-chat-rt",
    headerTitle: "Silvio Superadmin",
    headerBadge: "Superadmin",
    contextHintLabel: "Area Superadmin",
  },
};

// Back-compat alias (riferimenti esistenti nel file)
const SILVIO_SENDER_ID = SILVIO_SENDER_ID_AZIENDA;
const MAX_ATTACHMENTS = 5;

// Skill shortcuts riusabili (pattern slash command)
// Definizioni in src/lib/silvio-skills.ts (shared con InternalChat)
import { SILVIO_SKILLS as SILVIO_SKILLS_SHARED } from "@/lib/silvio-skills";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore, testoGrezzoErrore } from "@/lib/messaggioErrore";

// Local alias per back-compat (codice sotto usa SILVIO_SKILLS)
const SILVIO_SKILLS = SILVIO_SKILLS_SHARED;

const MAX_FILE_MB = 10; // limite ragionevole per chat

type AttachmentKind = "image" | "pdf" | "audio" | "text-doc" | "office-doc" | "other";

/** Estensioni file di testo che possiamo decodificare lato server come UTF-8 */
const TEXT_EXTENSIONS = [
  ".txt", ".csv", ".tsv", ".md", ".markdown", ".json", ".jsonl", ".log",
  ".xml", ".yaml", ".yml", ".html", ".htm", ".rtf", ".ini", ".conf", ".sql",
];
/** Estensioni Office gestite via mammoth/xlsx in edge function */
const OFFICE_EXTENSIONS = [".docx", ".xlsx", ".xls"];

interface PendingAttachment {
  id: string;
  file: File;
  kind: AttachmentKind;
  /** Path nel bucket dopo upload (riempito da uploadAttachment) */
  storagePath?: string;
  /** Flag stato upload */
  uploading: boolean;
  uploadError?: string;
  /** Anteprima locale (URL.createObjectURL) per le immagini */
  previewUrl?: string;
}

interface SilvioMessage {
  id: string;
  channel_id: string;
  sender_id: string;
  content: string;
  message_type: string;
  created_at: string;
  /** true mentre silvio-chat sta ancora scrivendo (arriva a lotti via UPDATE). */
  streaming?: boolean | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
  // Sessione 1 — metadata AI
  rag_sources?: ChatMarkdownSource[] | null;
  rag_min_similarity?: number | null;
  ai_confidence?: "high" | "medium" | "low" | null;
  ai_requires_human_review?: boolean | null;
  followup_suggestions?: string[] | null;
  council_data?: AiMeta["council_data"] | null;
  // AI Test Lab — run metadata (modello, costo, latenza)
  last_model_id?: string | null;
  last_provider?: string | null;
  last_cost_usd?: number | null;
  last_latency_ms?: number | null;
  last_input_tokens?: number | null;
  last_output_tokens?: number | null;
  last_generation_id?: string | null;
  /** Modello richiesto dall'utente nel selettore. Se ≠ last_model_id → fallback. */
  requested_model_id?: string | null;
}


interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefillDraft?: string;
  /**
   * Modalità chat: switcha tutti i punti di interazione col backend +
   * branding header. Default "azienda" (back-compat).
   *   • "azienda" → silvio-chat + ensure_user_silvio_channel + Silvio
   *   • "admin"   → silvio-admin-chat + ensure_user_silvio_admin_channel +
   *                 Silvio Superadmin (per gestione platform, agenti
   *                 cross-tenant, ecc.)
   */
  mode?: SilvioChatMode;
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function detectKind(file: File): AttachmentKind {
  // Image: incluso HEIC/TIFF/SVG riconosciuti dal MIME
  if (file.type.startsWith("image/")) return "image";
  // PDF
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) return "pdf";
  // Audio
  if (file.type.startsWith("audio/")) return "audio";
  const lowerName = file.name.toLowerCase();
  // Office
  if (
    OFFICE_EXTENSIONS.some((ext) => lowerName.endsWith(ext)) ||
    file.type.includes("wordprocessingml") ||
    file.type.includes("spreadsheetml") ||
    file.type === "application/msword" ||
    file.type === "application/vnd.ms-excel"
  ) {
    return "office-doc";
  }
  // Plain text varianti
  if (
    file.type.startsWith("text/") ||
    file.type === "application/json" ||
    file.type === "application/xml" ||
    file.type === "application/yaml" ||
    TEXT_EXTENSIONS.some((ext) => lowerName.endsWith(ext))
  ) {
    return "text-doc";
  }
  return "other";
}

/** Etichetta human-readable per ogni kind (mostra in tooltip/UI) */
function kindLabel(kind: AttachmentKind, t: ReturnType<typeof useT>): string {
  switch (kind) {
    case "image": return t("Immagine");
    case "pdf": return "PDF";
    case "audio": return t("Audio");
    case "text-doc": return t("Documento testo");
    case "office-doc": return t("Documento Office");
    default: return t("File");
  }
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// ─── Component ────────────────────────────────────────────────────────────

export function SilvioChatSheet({ open, onOpenChange, prefillDraft, mode = "azienda" }: Props) {
  const tr = useT();
  const modeCfg = MODE_CONFIG[mode];
  const silvioSenderId = modeCfg.senderId;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Un link nella risposta o una voce del menu apre un'altra pagina: la finestra non deve coprirla.
  const paginaAperta = useRef(pathname);
  useEffect(() => {
    if (paginaAperta.current === pathname) return;
    paginaAperta.current = pathname;
    if (open) onOpenChange(false);
  }, [pathname, open, onOpenChange]);
  const areaVisibile = useAreaVisibile(open);
  // Context pagina corrente: passato a silvio-chat come HINT (non filtro).
  // Vedi useSilvioPageContext per le route mappate.
  const pageContext = useSilvioPageContext();
  const [ignoredContextPath, setIgnoredContextPath] = useState<string | null>(null);
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const userId = user?.id;
  // Solo per questa finestra, senza salvare identificativi o testi sul dispositivo.
  const scopeContesto = JSON.stringify([mode, companyId, userId]);
  const [pausa, setPausa] = useState<string | null>(null);
  const sospeso = pausa === scopeContesto;
  useEffect(() => {
    if (!pausa) return;
    const timer = window.setTimeout(() => setPausa(null), 3600000);
    return () => window.clearTimeout(timer);
  }, [pausa]);
  const activePageContext = sospeso || pageContext?.route_path === ignoredContextPath ? null : pageContext;
  const contextLabel = useSilvioContextLabel(activePageContext, companyId, userId, open);
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  // v8.6.75 — Input dedicato per la camera: stesso onChange ma con
  // `capture="environment"` per aprire direttamente la fotocamera retro
  // su mobile (su desktop apre comunque il file picker, accept="image/*").
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [draft, setDraft] = useState("");
  // Textarea auto-grow stile WhatsApp: 1 → 5 righe, poi scroll interno
  const draftTextareaRef = useAutoSizeTextarea(draft, { maxRows: 8 });
  const appliedPrefillRef = useRef<string | null>(null);
  // AI Test Lab — selettore modello (visibile solo per Demo Azienda + utente demo)
  const aiSelector = useAIModelSelector('silvio_chat', 'text');
  const [sending, setSending] = useState(false);
  // Stato effettivo della richiesta, senza inventare attività in base al tempo.
  const [requestPhase, setRequestPhase] = useState<SilvioRequestPhase>("sending");
  // Interrompe l'attesa/trasporto client. Non cancella il lavoro server:
  // un'eventuale risposta tardiva viene recuperata nella stessa chat.
  const sendAbortRef = useRef<AbortController | null>(null);
  const sendRunRef = useRef({ saved: false });
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [toolSteps, setToolSteps] = useState<{ id: string; label: string }[]>([]);
  const [erroreInvio, setErroreInvio] = useState<ErroreInvioSilvio | null>(null);
  const [skillPickerOpen, setSkillPickerOpen] = useState(false);

  useEffect(() => {
    if (!open || !prefillDraft) return;
    const [, ...messageParts] = prefillDraft.split("::");
    const clean = (messageParts.length > 0 ? messageParts.join("::") : prefillDraft).trim();
    if (!clean || appliedPrefillRef.current === prefillDraft) return;
    appliedPrefillRef.current = prefillDraft;
    setDraft((prev) => (prev.trim() ? `${prev.trim()}\n${clean}` : clean));
    requestAnimationFrame(() => draftTextareaRef.current?.focus());
  }, [draftTextareaRef, open, prefillDraft]);


  // Recording state
  const [recording, setRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  // Element 2: blob registrato in attesa di conferma (play/transcribe/discard)
  const [pendingAudio, setPendingAudio] = useState<{ blob: Blob; url: string; durationSec: number } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Mirror del recordingMs in ref per leggerlo dentro callback (onstop)
  const recordingMsRef = useRef<number>(0);

  // v8.6.74 — Hold-to-talk pattern (WhatsApp-style):
  //   tap rapido sul mic     → modalità classica: registra → preview → conferma
  //   premi e tieni (>250ms) → modalità rapida: registra → rilascia per riascoltare
  const [holdRecording, setHoldRecording] = useState(false);
  const ignoreClick = useRef(false);
  const micRequest = useRef(0);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdActiveRef = useRef<boolean>(false);

  // PERF/LEAK FIX: cleanup unmount con deps=[] cattura attachments/pendingAudio
  // del primo render (sempre vuoti) -> i blob URL non venivano mai revocati.
  // Pattern: latest-ref aggiornato ad ogni render, cleanup legge il ref.
  const attachmentsLatestRef = useRef(attachments);
  const pendingAudioLatestRef = useRef(pendingAudio);
  useEffect(() => { attachmentsLatestRef.current = attachments; }, [attachments]);
  useEffect(() => { pendingAudioLatestRef.current = pendingAudio; }, [pendingAudio]);

  useEffect(() => {
    return () => {
      sendRunRef.current = { saved: false };
      sendAbortRef.current?.abort();
      attachmentsLatestRef.current.forEach((a) => {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      });
      const audio = pendingAudioLatestRef.current;
      if (audio) URL.revokeObjectURL(audio.url);
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // ── 1. Trova/crea il channel Silvio personale via RPC idempotente ──────
  const { data: channelId, isLoading: loadingChannel } = useQuery({
    queryKey: ["silvio-channel", mode, companyId, userId],
    queryFn: async (): Promise<string | null> => {
      if (!companyId || !userId) return null;
      // RPC restituisce uuid del channel — cast tipizzato senza `any`.
      const { data, error } = await supabase.rpc(
        modeCfg.rpcEnsureChannel as never,
      );
      if (error) {
        toast.error(tr("Non riesco ad aprire la chat Silvio"), {
          description: error.message,
        });
        return null;
      }
      return data ? String(data) : null;
    },
    enabled: !!companyId && !!userId && open,
    staleTime: 60_000,
  });

  // Opening the panel only reads history. A briefing is a draft, never an automatic send.

  // ── 2. Carica gli ULTIMI N messaggi (Element 4 Sprint AI Uploads:
  //       Supabase Realtime invece di polling — risparmio batteria mobile
  //       e latency immediata). FIX BUG: prima `order ASC limit 30` caricava
  //       i 30 più VECCHI; ora DESC + reverse client-side per latest-N
  //       (stesso pattern di InternalChat.tsx) e cache compatibile. ────────
  const MESSAGES_PAGE_SIZE = 30;
  // FIX 2026-06 (crash "liveMessages.map is not a function"): la cache è
  // CONDIVISA con InternalChat (stesso queryKey) che scrive { items, hasOlder }.
  // Qui prima scrivevamo/leggevamo un array nudo → shape collision → crash
  // aprendo la sheet dopo Chat Team sullo stesso canale. Ora shape canonica
  // ovunque (vedi src/lib/chat/channelMessagesCache.ts) + lettura tollerante.
  const { data: liveData } = useQuery({
    queryKey: channelMessagesQueryKey(channelId),
    queryFn: async (): Promise<ChannelMessagesCache<SilvioMessage>> => {
      if (!channelId) return { items: [], hasOlder: false };
      const { data, error } = await supabase
        .from("internal_chat_messages")
        .select("*")
        .eq("channel_id", channelId)
        .order("created_at", { ascending: false })
        .limit(MESSAGES_PAGE_SIZE + 1); // +1 per calcolare hasOlder senza count
      if (error) throw error;
      const rows = (data ?? []).map(normalizzaMetadatiMessaggio);
      // Reverse client-side: ordine ASC per render UI (più vecchio in alto).
      return {
        items: rows.slice(0, MESSAGES_PAGE_SIZE).reverse(),
        hasOlder: rows.length > MESSAGES_PAGE_SIZE,
      };
    },
    enabled: !!channelId && open,
    // Realtime principale; fallback per risposte tardive dopo Stop/disconnessione.
    staleTime: 0,
    refetchInterval: sending ? false : 15_000,
    // La cache resta visibile alla riapertura mentre si verifica lo storico.
    gcTime: 60 * 60 * 1000,
  });
  const liveMessages = useMemo(
    () => readChannelMessagesItems<SilvioMessage>(liveData),
    [liveData],
  );
  const latestLive = liveMessages[liveMessages.length - 1];
  const { scrollRef, contentRef, onScroll, scrollToBottom, showScrollDown, hasNewReply } = useSilvioChatScroll({
    open, channelId, hasMessages: liveMessages.length > 0,
    latestMessage: `${latestLive?.id ?? ""}:${latestLive?.content ?? ""}`,
  });

  // ── 2.a Paginazione backward — "Carica messaggi più vecchi" ──────────
  // Quando l'utente vuole vedere conversazioni storiche oltre i 30 caricati,
  // clicca il pulsante in cima e carichiamo 30 messaggi PRIMA del più vecchio
  // già visibile. Stato locale (non shared cache) per non interferire con
  // InternalChat che usa lo stesso queryKey.
  const [olderMessages, setOlderMessages] = useState<SilvioMessage[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);

  // Una nuova apertura invalida anche le richieste dello stesso canale.
  const scope = JSON.stringify([companyId, userId, channelId, open]);
  const [historyScope, setHistoryScope] = useState(scope);
  const generation = useRef(0);
  const fetching = useRef(false);
  if (historyScope !== scope) {
    setHistoryScope(scope);
    setTranscribing(false);
    setOlderMessages([]);
    setHasMoreOlder(true);
    setLoadingOlder(false);
    setRecording(false);
    setRecordingMs(0);
  }
  useLayoutEffect(() => () => {
    generation.current++;
    fetching.current = false;
    micRequest.current++;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdActiveRef.current = false;
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      recorder.onstop = null;
      recorder.onerror = null;
      recorder.ondataavailable = null;
      recorder.stream.getTracks().forEach(track => track.stop());
      mediaRecorderRef.current = null;
    }
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
  }, [scope]);

  // Combina: messaggi storici (paginati) + live (cache condivisa con realtime).
  // Dedup safety: se realtime invalidate carica un messaggio che era in
  // olderMessages, lo skippiamo dalla lista storica via Set di ID.
  const messages = useMemo(() => {
    const liveIds = new Set(liveMessages.map((m) => m.id));
    return [...olderMessages.filter((m) => !liveIds.has(m.id)), ...liveMessages];
  }, [olderMessages, liveMessages]);

  const loadOlderMessages = useCallback(async () => {
    if (!channelId || loadingOlder || !hasMoreOlder) return;
    const oldestLoaded = messages[0];
    if (!oldestLoaded) return;
    if (fetching.current) return;
    fetching.current = true;
    const run = generation.current;
    setLoadingOlder(true);
    // Preserva la scroll position: dopo il prepend, il browser sposterebbe
    // il viewport. Manteniamo l'utente sulla stessa "ancora" visiva.
    const scrollEl = scrollRef.current;
    const beforeAnchorTop = scrollEl?.scrollTop ?? 0;
    const beforeAnchorHeight = scrollEl?.scrollHeight ?? 0;
    try {
      const { data, error } = await supabase
        .from("internal_chat_messages")
        .select("*")
        .eq("channel_id", channelId)
        .lt("created_at", oldestLoaded.created_at)
        .order("created_at", { ascending: false })
        .limit(MESSAGES_PAGE_SIZE);
      if (run !== generation.current) return;
      if (error) throw error;
      const fetched = ((data ?? []).map(normalizzaMetadatiMessaggio)).slice().reverse();
      if (fetched.length === 0) {
        setHasMoreOlder(false);
      } else {
        if (fetched.length < MESSAGES_PAGE_SIZE) setHasMoreOlder(false);
        setOlderMessages((prev) => [...fetched, ...prev]);
        // Restore scroll: dopo il rendering del prepend, riposiziona così
        // l'utente resta sull'elemento che stava guardando.
        requestAnimationFrame(() => {
          if (run !== generation.current || !scrollEl) return;
          const delta = scrollEl.scrollHeight - beforeAnchorHeight;
          scrollEl.scrollTop = beforeAnchorTop + delta;
        });
      }
    } catch (err) {
      if (run !== generation.current) return;
      toast.error(tr("Errore nel caricare messaggi più vecchi"));
      console.error("[silvio] loadOlder error", err);
    } finally {
      if (run === generation.current) {
        fetching.current = false;
        setLoadingOlder(false);
      }
    }
  }, [channelId, loadingOlder, hasMoreOlder, messages, scrollRef, tr]);

  // ── 2.b Realtime subscription per nuovi messaggi (Sprint AI Uploads #4)
  // PERF FIX: prima ogni INSERT/UPDATE triggerava invalidateQueries → refetch
  // di 30 messaggi via select("*"). Durante lo streaming Silvio (UPDATE
  // token-per-token, ~30 update/messaggio) significava ~900 query Supabase
  // wasteful per una sola risposta AI. Ora applichiamo il payload Postgres
  // changes direttamente alla cache React Query (`setQueryData`).
  useEffect(() => {
    if (!channelId || !open) return;
    const queryKey = channelMessagesQueryKey(channelId);
    const channel = supabase
      .channel(`${modeCfg.realtimePrefix}-${channelId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "internal_chat_messages",
          filter: `channel_id=eq.${channelId}`,
        },
        (payload) => {
          const newMsg = payload.new as SilvioMessage | undefined;
          if (!newMsg?.id) {
            qc.invalidateQueries({ queryKey });
            return;
          }
          // upsert shape-canonica { items, hasOlder } — dedup incluso
          qc.setQueryData<ChannelMessagesCache<SilvioMessage>>(
            queryKey,
            (prev) => upsertChannelMessage(prev, newMsg),
          );
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "internal_chat_messages",
          filter: `channel_id=eq.${channelId}`,
        },
        (payload) => {
          // Streaming Silvio (vedi Element 3): UPDATE arriva ad ogni token.
          // Patch in-place via setQueryData → no refetch, no flicker.
          const updMsg = payload.new as SilvioMessage | undefined;
          if (!updMsg?.id) {
            qc.invalidateQueries({ queryKey });
            return;
          }
          // upsert shape-canonica: replace se esiste, append altrimenti
          qc.setQueryData<ChannelMessagesCache<SilvioMessage>>(
            queryKey,
            (prev) => upsertChannelMessage(prev, updMsg),
          );
        },
      )
      // Cosa sta leggendo Silvio adesso, scritto dal server mentre lavora (come nella pagina).
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "silvio_tool_steps", filter: `channel_id=eq.${channelId}` },
        (payload) => {
          const passo = payload.new as { id?: string; label?: string } | undefined;
          if (!passo?.id || !passo.label) return;
          const { id, label } = passo;
          setToolSteps((prev) => (prev.some((x) => x.id === id) ? prev : [...prev, { id, label }]));
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void qc.invalidateQueries({ queryKey });
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [channelId, open, qc, modeCfg.realtimePrefix]);


  // ── 4. Upload attachment to storage ────────────────────────────────────
  const uploadAttachment = async (att: PendingAttachment): Promise<PendingAttachment> => {
    if (!companyId || !userId) throw new Error("Setup non pronto");
    const ts = Date.now();
    // Path: <companyId>/<userId>/<timestamp>-<sanitized-name>
    const safeName = att.file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    const path = `${companyId}/${userId}/${ts}-${safeName}`;
    const { error } = await supabase.storage
      .from("silvio-uploads")
      .upload(path, att.file, {
        contentType: att.file.type || "application/octet-stream",
        upsert: false,
      });
    if (error) throw new Error(`Upload fallito: ${error.message}`);
    return { ...att, storagePath: path, uploading: false };
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // reset per permettere stesso file
    if (files.length === 0) return;
    if (attachments.length + files.length > MAX_ATTACHMENTS) {
      toast.error(tr("Massimo {n} allegati per messaggio", { n: MAX_ATTACHMENTS }));
      return;
    }
    for (const originale of files) {
      // Le foto del telefono si alleggeriscono prima di controllare il peso.
      const { file } = await riduciFoto(originale);
      if (file.size > MAX_FILE_MB * 1024 * 1024) {
        toast.error(tr("\"{nome}\" supera {mb}MB. Salta.", { nome: file.name, mb: MAX_FILE_MB }));
        continue;
      }
      const kind = detectKind(file);
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const previewUrl = kind === "image" ? URL.createObjectURL(file) : undefined;
      const pending: PendingAttachment = {
        id,
        file,
        kind,
        uploading: true,
        previewUrl,
      };
      setAttachments((prev) => [...prev, pending]);
      // Upload async
      uploadAttachment(pending)
        .then((completed) => {
          setAttachments((prev) =>
            prev.map((p) => (p.id === id ? completed : p)),
          );
        })
        .catch((err: unknown) => {
          const msg = messaggioErrore(err);
          toast.error(msg);
          setAttachments((prev) =>
            prev.map((p) =>
              p.id === id ? { ...p, uploading: false, uploadError: msg } : p,
            ),
          );
        });
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  // ── 5. Audio recording (MediaRecorder) ─────────────────────────────────
  // FIX 16 (A7): pick best MIME — Safari (desktop+iOS) preferisce mp4/aac.
  // Senza questa lista Safari fa silently-fail con audio vuoto.
  const pickBestAudioMime = (): string | undefined => {
    if (typeof MediaRecorder === "undefined") return undefined;
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4;codecs=mp4a.40.2",
      "audio/mp4",
      "audio/aac",
      "audio/ogg;codecs=opus",
      "audio/ogg",
    ];
    for (const c of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(c)) return c;
      } catch { /* continue */ }
    }
    return undefined;
  };
  const extFromMime = (mime: string): string => {
    if (mime.includes("webm")) return "webm";
    if (mime.includes("mp4") || mime.includes("aac")) return "m4a";
    if (mime.includes("ogg")) return "ogg";
    return "audio";
  };

  const startRecording = async (hold = false) => {
    if (recording || transcribing) return;
    if (typeof MediaRecorder === "undefined") {
      toast.error(tr("Il tuo browser non supporta la registrazione audio. Aggiorna il browser o usa Chrome/Safari recente."));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error(tr("Microfono non disponibile (richiede HTTPS o browser moderno)."));
      return;
    }
    const request = ++micRequest.current;
    let acquired: MediaStream | undefined;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      acquired = stream;
      if (request !== micRequest.current || (hold && !holdActiveRef.current)) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      setHoldRecording(hold);
      const mimeType = pickBestAudioMime();
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
	      } catch {
	        // Safari pre-15 può rifiutare anche mp4: ultimo tentativo senza opts
	        recorder = new MediaRecorder(stream);
	      }
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
	      recorder.onerror = () => {
	        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        toast.error(tr("Errore registrazione audio. Riprova o usa l'upload file."));
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const elapsedSec = Math.floor(recordingMsRef.current / 1000);
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        setRecordingMs(0);
        recordingMsRef.current = 0;
        const blobMime = recorder.mimeType || mimeType || "audio/webm";
        const audioBlob = new Blob(audioChunksRef.current, { type: blobMime });
        if (audioBlob.size === 0) {
          toast.warning(tr("Nessun audio registrato — controlla il microfono e riprova."));
          return;
        }
        const url = URL.createObjectURL(audioBlob);
        setPendingAudio({ blob: audioBlob, url, durationSec: elapsedSec });
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordingMs(0);
      recordingMsRef.current = 0;
      // Hard cap a 5 min (300s). Sopra quella durata la trascrizione
      // è lenta + costosa + spesso significa che l'utente si è
      // dimenticato il mic acceso. Auto-stop con toast.
      const MAX_AUDIO_MS = 5 * 60 * 1000;
      recordTimerRef.current = setInterval(() => {
        setRecordingMs((ms) => {
          const next = ms + 100;
          recordingMsRef.current = next;
          if (next >= MAX_AUDIO_MS) {
            // Stop programmatico tramite il recorder. Triggera onstop
            // che pulisce il timer e setRecording(false).
            const r = mediaRecorderRef.current;
            if (r && r.state !== "inactive") r.stop();
            toast.info(tr("Registrazione fermata automaticamente (max 5 minuti)."), {
              description: tr("Per audio più lunghi caricali come file."),
            });
          }
          return next;
        });
      }, 100);
    } catch (err) {
      acquired?.getTracks().forEach(track => track.stop());
      if (request !== micRequest.current) return;
      const msg = testoGrezzoErrore(err);
      // Errori noti: NotAllowedError (permesso negato), NotFoundError (no mic), NotReadableError (mic occupato)
      if (msg.includes("NotAllowedError") || msg.includes("Permission")) {
        toast.error(tr("Permesso microfono negato. Abilita l'accesso nelle impostazioni del browser."));
      } else if (msg.includes("NotFoundError") || msg.includes("DevicesNotFound")) {
        toast.error(tr("Nessun microfono rilevato. Collega un microfono e riprova."));
      } else if (msg.includes("NotReadableError")) {
        toast.error(tr("Microfono occupato da un'altra app. Chiudila e riprova."));
      } else {
        toast.error(tr("Microfono non disponibile: {errore}", { errore: String(msg ?? "") }));
      }
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
    setRecording(false);
  };

  const transcribeAudio = async (blob: Blob) => {
    const run = generation.current;
    setTranscribing(true);
    try {
      const form = new FormData();
      // FIX 16 (A7): estensione coerente con il MIME effettivo del blob
      const ext = extFromMime(blob.type || "audio/webm");
      form.append("audio", blob, `silvio-audio-${Date.now()}.${ext}`);
      const { data, error } = await supabase.functions.invoke(
        "silvio-transcribe-audio",
        { body: form },
      );
      if (run !== generation.current) return;
      if (error) throw new Error(error.message);
      const text = (data as { text?: string } | null)?.text ?? "";
      if (!text.trim()) {
        toast.warning(tr("Trascrizione vuota — riprova parlando più chiaramente"));
        return;
      }
      // Append al draft esistente (se utente stava già scrivendo)
      setDraft((prev) => (prev ? `${prev} ${text}` : text));
      toast.success(tr("Audio trascritto. Controlla e invia."));
    } catch (err) {
      if (run !== generation.current) return;
      const msg = messaggioErrore(err);
      toast.error(tr("Trascrizione fallita: {errore}", { errore: String(msg ?? "") }));
    } finally {
      if (run === generation.current) setTranscribing(false);
    }
  };

  // Element 2: confermare la trascrizione del blob in attesa
  const confirmTranscribe = async () => {
    if (!pendingAudio) return;
    const { blob, url } = pendingAudio;
    URL.revokeObjectURL(url);
    setPendingAudio(null);
    await transcribeAudio(blob);
  };

  const handleMicHoldStart = () => {
    ignoreClick.current = false;
    if (recording || sending || loadingChannel || transcribing) return;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      holdActiveRef.current = true;
      ignoreClick.current = true;
      if ("vibrate" in navigator) {
        try { navigator.vibrate(15); } catch { /* dispositivo senza vibrazione */ }
      }
      void startRecording(true);
    }, 250);
  };

  const handleMicHoldEnd = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
    if (!holdActiveRef.current) return;
    holdActiveRef.current = false;
    micRequest.current++;
    stopRecording();
  };

  const handleMicClick = (event: React.MouseEvent) => {
    if (ignoreClick.current && event.detail !== 0) return;
    if (recording) stopRecording();
    else void startRecording();
  };


  const discardPendingAudio = () => {
    if (!pendingAudio) return;
    URL.revokeObjectURL(pendingAudio.url);
    setPendingAudio(null);
    toast.info(tr("Registrazione scartata"));
  };

  const reRecord = () => {
    discardPendingAudio();
    void startRecording();
  };

  // ── 6. Send message ─────────────────────────────────────────────────────
  const sendMutation = useMutation({
    meta: { avvisoProprio: true },
    mutationFn: async () => {
      if (!channelId || !companyId || !userId) throw new Error("Setup non pronto");
      const ac = new AbortController();
      sendAbortRef.current = ac;
      const run = sendRunRef.current;
      const trimmed = draft.trim();
      const readyAttachments = attachments.filter((a) => a.storagePath && !a.uploadError);
      if (!trimmed && readyAttachments.length === 0) return;
      // Se ci sono allegati ancora in upload, blocca
      if (attachments.some((a) => a.uploading)) {
        throw new Error("Allegati ancora in upload, attendi");
      }

      // UX: clear draft + attachments SUBITO dopo lo snapshot, prima del round-trip
      // verso silvio-chat (3-10s). Senza questo il textarea resta popolato durante
      // tutta l'attesa e l'utente non capisce se l'invio è andato. In caso di
      // errore, onError ripristina il draft. Le variabili `trimmed` e
      // `readyAttachments` sopra catturano i valori da inviare via closure,
      // quindi il clear della UI non impatta il payload.
      setDraft("");
      setAttachments((prev) => {
        prev.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
        return [];
      });

      // Build content per la riga di chat (visibile all'utente)
      let displayContent = trimmed;
      if (!trimmed && readyAttachments.length > 0) {
        const labels = readyAttachments.map((a) => `📎 ${a.file.name}`).join(" · ");
        displayContent = labels;
      }

      // Insert user message — il primo allegato finisce in attachment_url/_name
      // (back-compat con UI esistente). Gli altri vivono nel payload silvio-chat.
      const firstAtt = readyAttachments[0];
      let firstAttPublicUrl: string | null = null;
      if (firstAtt?.storagePath) {
        const { data: signed } = await supabase.storage
          .from("silvio-uploads")
          .createSignedUrl(firstAtt.storagePath, 60 * 60 * 24 * 7); // 7 giorni
        firstAttPublicUrl = signed?.signedUrl ?? null;
      }

      const messageType =
        readyAttachments.length === 0
          ? "text"
          : firstAtt?.kind === "image"
            ? "image"
            : firstAtt?.kind === "audio"
              ? "audio"
              : firstAtt?.kind === "pdf" ||
                  firstAtt?.kind === "text-doc" ||
                  firstAtt?.kind === "office-doc" ||
                  firstAtt?.kind === "other"
                ? "file"
                : "text";

      const requestMessageId = crypto.randomUUID();
      const { error: insertErr } = await supabase.from("internal_chat_messages").insert({
        id: requestMessageId,
        channel_id: channelId,
        sender_id: userId,
        company_id: companyId,
        content: displayContent,
        message_type: messageType,
        attachment_url: firstAttPublicUrl,
        attachment_name: firstAtt?.file.name ?? null,
      });
      if (insertErr) throw new Error(`Invio: ${insertErr.message}`);
      run.saved = true;
      qc.invalidateQueries({ queryKey: ["internal-chat-messages", channelId] });

      if (ac.signal.aborted) throw new DOMException("Attesa interrotta", "AbortError");
      if (run === sendRunRef.current) setRequestPhase("waiting");
      // Invoke Silvio with full attachments list
      const res = await invokeSilvioWithRecovery({
        functionName: modeCfg.edgeFunction,
        requestMessageId,
        senderId: modeCfg.senderId,
        onRecovering: () => { if (run === sendRunRef.current) setRequestPhase("recovering"); },
        onMessage: (message) => qc.setQueryData<ChannelMessagesCache<SilvioMessage>>(
          channelMessagesQueryKey(channelId), (prev) => upsertChannelMessage(prev, message)),
        body: {
          channel_id: channelId,
          message: trimmed || "",
          attachments: readyAttachments.map((a) => ({
            storage_path: a.storagePath!,
            mime_type: a.file.type || "application/octet-stream",
            file_name: a.file.name,
            kind: a.kind,
          })),
          // Page-aware context: Silvio sa cosa l'utente stava guardando quando
          // ha aperto la chat. Usato come HINT nel system prompt — Silvio
          // sceglie se applicarlo (domande vaghe) o ignorarlo (domande
          // esplicite su altra entità).
          ...(activePageContext ? { current_context: activePageContext } : {}),
          // AI Test Lab — passa il modello selezionato SOLO se demo
          // (server-side è comunque gated, double safety).
          ...(aiSelector.showSelector ? { model: aiSelector.selectedModel } : {}),
        },
        signal: ac.signal,
      });
      if (res.error) throw new Error(`Silvio: ${erroreConCodice(res.error)}`);
      // Credito finito: la frase con il link e' gia' in chat (la scrive il
      // server); qui si apre anche la finestra di ricarica.
      // Lo stesso per la carta mancante o l'abbonamento sospeso (11/11/2026).
      segnalaBloccoSilvio(res.data);
      // AI Test Lab — toast warning se aiRouter ha fatto fallback automatico.
      if (aiSelector.showSelector && aiSelector.selectedModel) {
        const data = res.data as {
          model_used?: string;
          failed_attempts?: Array<{ model: string; error: string }>;
        } | null;
        const usato = data?.model_used;
        if (usato && usato !== aiSelector.selectedModel) {
          const richiestoLabel = aiSelector.selectedModel.split('/').pop() ?? aiSelector.selectedModel;
          const usatoLabel = usato.split('/').pop() ?? usato;
          // Estrai la causa reale del fallimento (se disponibile)
          const failedAttempt = data?.failed_attempts?.find(
            (a) => a.model === aiSelector.selectedModel,
          );
          const reason = failedAttempt?.error
            ? ` — ${failedAttempt.error.slice(0, 100)}`
            : '';
          toast.warning(
            tr("⚠️ Fallback: {richiesto} non disponibile, risposta da {usato}{motivo}", { richiesto: richiestoLabel, usato: usatoLabel, motivo: reason }),
            { duration: 9000 },
          );
        }
      }
      qc.invalidateQueries({ queryKey: ["internal-chat-messages", channelId] });
    },
    onSuccess: () => {
      // Draft + attachments già clearati ottimisticamente in mutationFn — qui no-op.
    },
    onError: (e: Error, _vars, context) => {
      if (!context || context.run !== sendRunRef.current) return;
      // AbortError silenzioso: è una cancellazione utente, NON un fail.
      // Il toast.info("Invio annullato") è già stato emesso dal click handler.
      const isAbort = e.name === "AbortError" || /aborted|abort/i.test(e.message);
      // L'avviso resta nella conversazione: un messaggio che sparisce da solo non dice cosa fare.
      if (!isAbort) {
        setErroreInvio({ messaggio: humanizeSilvioError(e.message, tr), definitivo: erroreDefinitivo(e.message), testo: context.draft, salvata: context.run.saved });
      }
      // Ripristina solo se la domanda non è stata salvata, evitando di
      // invitare a reinviare un messaggio che Silvio potrebbe già elaborare.
      const restored = (context as { draft?: string } | undefined)?.draft;
      if (restored && !context.run.saved) setDraft((cur) => cur || restored);
    },
    onMutate: () => {
      setRequestPhase("sending");
      setToolSteps([]);
      setErroreInvio(null);
      const run = { saved: false };
      sendRunRef.current = run;
      // Snapshot pre-clear per ripristino in onError. Le attachments NON si
      // ripristinano (sono file utente già caricati, ricaricarli sarebbe peggio).
      return { draft, channelId, run };
    },
    onSettled: (_data, _error, _variables, context) => {
      void qc.invalidateQueries({ queryKey: channelMessagesQueryKey(context?.channelId) });
      if (context?.run === sendRunRef.current) {
        sendAbortRef.current = null;
        setSending(false);
      }
    },
  });

  const handleSend = () => {
    const hasContent = draft.trim() || attachments.some((a) => a.storagePath);
    if (!hasContent || sending) return;
    if (navigator.onLine === false) {
      toast.error(tr("Sei offline. La bozza resta qui. Controllala e inviala al ritorno della rete."));
      return;
    }
    scrollToBottom();
    setSending(true);
    sendMutation.mutate();
  };

  /** Una domanda già pronta entra nel campo, da rileggere: non parte da sola. */
  const proponiDomanda = (testo: string) => {
    setDraft(testo);
    requestAnimationFrame(() => draftTextareaRef.current?.focus());
  };

  const recordingSeconds = useMemo(() => Math.floor(recordingMs / 1000), [recordingMs]);
  const recordingLabel = useMemo(() => {
    const s = Math.floor(recordingMs / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }, [recordingMs]);

  // ── 7. Render single message ──
  // Vedi MessageBubble in fondo al file.

  // ── 8. Render ───────────────────────────────────────────────────────────
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        onOpenAutoFocus={(e) => {
          // A computer si scrive subito; sul telefono la tastiera non si apre da sola.
          e.preventDefault();
          const campo = draftTextareaRef.current;
          if (campo && !campo.disabled && !sottoLarghezza(1024)) campo.focus();
          else (e.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
        className="w-full sm:max-w-xl p-0 flex flex-col gap-0 overflow-hidden bg-slate-50 outline-none dark:bg-background"
        style={areaVisibile ? { height: areaVisibile.altezza, top: areaVisibile.inizio, bottom: "auto" } : undefined}
        closeButtonClassName="top-3 max-sm:top-[calc(env(safe-area-inset-top)+0.625rem)] h-7 w-7 flex items-center justify-center"
      >
        {/* Header migliorato 2026-05-10 con menu kebab + quick actions */}
        <SheetHeader className="shrink-0 border-b border-slate-200 bg-white px-3 py-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] sm:px-4">
          <SheetTitle className="flex items-center gap-2 pe-8 text-base">
            <SilvioAvatar size={32} className="shrink-0 rounded-full" />
            <div className="flex-1 text-left min-w-0">
              <p className="text-sm font-semibold text-slate-800 truncate flex items-center gap-1.5">
                {tr("Chat con {nome}", { nome: modeCfg.headerTitle })}
                {mode === "admin" && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-700">
                    {modeCfg.headerBadge}
                  </span>
                )}
              </p>
              <SheetDescription className="text-[11px] text-slate-500 font-normal truncate">
                {messages.length > 0
                    ? tr("La tua conversazione di lavoro")
                    : mode === "admin"
                      ? tr("Gestione piattaforma + agenti cross-tenant")
                      : tr("Analizza testi, foto, PDF, bolle e vocali")}
              </SheetDescription>
            </div>
            {/* Sul telefono restano le conversazioni e il menu; «Espandi» è una voce del menu. */}
            {mode === "azienda" && (
              <Button
                variant="ghost"
                size="icon"
                className="tap-compact h-8 w-8 shrink-0"
                title={tr("Tutte le conversazioni")}
                aria-label={tr("Tutte le conversazioni")}
                onClick={() => { onOpenChange(false); navigate("/azienda/silvio-ai"); }}
              >
                <History className="h-4 w-4" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="hidden h-8 w-8 shrink-0 sm:inline-flex"
              title={tr("Espandi in pagina dedicata")}
              aria-label={tr("Espandi in pagina dedicata")}
              onClick={() => {
                onOpenChange(false);
                navigate(mode === "admin" ? "/admin/chat" : "/azienda/chat");
              }}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="tap-compact h-8 w-8 shrink-0"
                  title={tr("Altre opzioni")}
                  aria-label={tr("Altre opzioni")}
                >
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem className="sm:hidden" onClick={() => { onOpenChange(false); navigate(mode === "admin" ? "/admin/chat" : "/azienda/chat"); }}>
                  <Maximize2 className="mr-2 h-3.5 w-3.5 text-slate-500" />
                  {tr("Espandi in pagina dedicata")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/azienda/azioni-proposte")}>
                  <Sparkles className="h-3.5 w-3.5 mr-2 text-slate-500" />
                  {tr("Azioni proposte AI")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/azienda/ai-memoria")}>
                  <Brain className="h-3.5 w-3.5 mr-2 text-slate-500" />
                  {tr("Memoria AI")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/azienda/email-triage")}>
                  <FileText className="h-3.5 w-3.5 mr-2 text-slate-500" />
                  {tr("Email triage")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setPausa(sospeso ? null : scopeContesto)}>
                  {sospeso ? tr("Riattiva i riferimenti alle pagine") : tr("Sospendi i riferimenti alle pagine per un’ora")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/azienda/assistente-ai")}>
                  <Users className="h-3.5 w-3.5 mr-2 text-slate-500" />
                  {tr("Le 18 personas AI")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    if (confirm(tr("Pulire la cronologia visibile? I messaggi rimangono in DB."))) {
                      // shape canonica condivisa con InternalChat (mai array nudo)
                      qc.setQueryData(channelMessagesQueryKey(channelId), { items: [], hasOlder: false });
                    }
                  }}
                  className="text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5 mr-2" />
                  {tr("Pulisci visualizzazione")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SheetTitle>
        </SheetHeader>
        {pageContext && <SilvioContextBar context={pageContext} enabled={!!activePageContext}
          entityLabel={contextLabel} companyName={effectiveCompany?.name}
          onToggle={() => {
            if (sospeso) setPausa(null);
            setIgnoredContextPath(activePageContext ? pageContext.route_path : null);
          }} />}

        {/* Messages area */}
        <div ref={scrollRef} onScroll={onScroll} className="flex-1 min-h-0 overflow-y-auto px-3 py-3 bg-slate-50">
          <div ref={contentRef} className="space-y-3">
          {loadingChannel ? (
            <div className="flex items-center justify-center h-32 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              <span className="text-xs">{tr("Connetto a Silvio…")}</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="px-1 py-3 sm:py-5">
              <p className="text-base font-semibold text-slate-900">{tr("Ciao! Sono Silvio.")}</p>
              <p className="mb-3 mt-0.5 text-[13px] leading-5 text-slate-600">
                {tr("Scegli un esempio e completalo, oppure scrivi, detta o allega un documento.")}
              </p>
              <SilvioEsempi mode={mode} context={activePageContext} onScegli={proponiDomanda} />
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {/* Pulsante per caricare conversazioni storiche oltre i 30 messaggi
                  iniziali. Mostrato solo se non sappiamo già che siamo arrivati
                  al primo messaggio del canale (hasMoreOlder=false dopo che una
                  fetch ha restituito 0 risultati). */}
              {hasMoreOlder && messages.length >= MESSAGES_PAGE_SIZE && (
                <div className="flex justify-center pb-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={loadOlderMessages}
                    disabled={loadingOlder}
                    className="text-xs text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                  >
                    {loadingOlder ? (
                      <>
                        <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                        {tr("Caricamento…")}
                      </>
                    ) : (
                      <>{tr("↑ Carica messaggi più vecchi")}</>
                    )}
                  </Button>
                </div>
              )}
              {messages.map((m) => (
                <MessageBubble
                  key={m.id}
                  message={m}
                  isMe={m.sender_id === userId}
                  onAskFollowup={proponiDomanda}
                  silvioSenderId={silvioSenderId}
                  showRunMeta={aiSelector.showSelector}
                />
              ))}
            </AnimatePresence>
          )}
          {/* Mentre la risposta arriva in streaming la bolla e' gia' in chat:
              i tre puntini sopra sarebbero un doppione. */}
          {sending && !liveMessages.some((m) => m.streaming) && (
            <SilvioRequestStatus phase={requestPhase} activities={toolSteps} onStop={() => {
              sendRunRef.current = { saved: false };
              sendAbortRef.current?.abort();
              sendAbortRef.current = null;
              sendMutation.reset();
              setSending(false);
              toast.info(tr("Attesa interrotta. La risposta potrebbe comunque arrivare in questa chat."));
            }} />
          )}
          {erroreInvio && !sending && (
            <SilvioErroreInvio errore={erroreInvio} onChiudi={() => setErroreInvio(null)}
              onRiprova={erroreInvio.salvata ? undefined : handleSend}
              onRiscrivi={(testo) => { setErroreInvio(null); proponiDomanda(testo); }} />
          )}
          </div>
        </div>
        {showScrollDown && <div className="flex shrink-0 justify-center border-t bg-white py-1">
          <button type="button" onClick={scrollToBottom}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-orange-700 hover:bg-orange-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500">
            <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
            {hasNewReply ? tr("Nuovi messaggi · vai in fondo") : tr("Torna agli ultimi messaggi")}
          </button>
        </div>}

        {/* Attachments preview */}
        {attachments.length > 0 && (
          <div className="border-t bg-slate-50 px-3 py-2 flex gap-2 overflow-x-auto">
            {attachments.map((a) => (
              <div
                key={a.id}
                className="relative shrink-0 group"
              >
                <div
                  className="h-16 w-16 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden"
                  title={`${kindLabel(a.kind, tr)} · ${a.file.name}`}
                >
                  {a.previewUrl ? (
                    <img loading="lazy" src={a.previewUrl} alt={a.file.name} className="h-full w-full object-cover" />
                  ) : a.kind === "pdf" ? (
                    <FileText className="h-6 w-6 text-red-500" />
                  ) : a.kind === "audio" ? (
                    <AudioLines className="h-6 w-6 text-blue-500" />
                  ) : a.kind === "office-doc" ? (
                    a.file.name.toLowerCase().match(/\.(xlsx|xls)$/) ? (
                      <FileSpreadsheet className="h-6 w-6 text-emerald-600" />
                    ) : (
                      <FileType className="h-6 w-6 text-blue-700" />
                    )
                  ) : a.kind === "text-doc" ? (
                    <FileText className="h-6 w-6 text-slate-500" />
                  ) : (
                    <FileIcon className="h-6 w-6 text-slate-400" />
                  )}
                </div>
                {a.uploading && (
                  <div className="absolute inset-0 rounded-lg bg-black/50 flex items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-white" />
                  </div>
                )}
                {a.uploadError && (
                  <div className="absolute inset-0 rounded-lg bg-red-500/80 flex items-center justify-center text-white text-[9px] text-center px-1">
                    {tr("Errore")}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => removeAttachment(a.id)}
                  className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-md hover:bg-slate-700"
                  aria-label={tr("Rimuovi {nome}", { nome: String(a.file.name ?? "") })}
                >
                  <X className="h-3 w-3" />
                </button>
                <div className="absolute -bottom-1 left-0 right-0 text-[9px] text-slate-500 truncate text-center px-0.5">
                  {fmtBytes(a.file.size)}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Recording indicator */}
        {recording && (
          <div className="border-t bg-red-50 px-3 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
              <span className="text-xs font-semibold text-red-700">{tr("Registrazione · {durata}", { durata: recordingLabel })}</span>
            </div>
            <Button
              size="sm"
              variant="destructive"
              onClick={stopRecording}
              className="h-7 px-3"
            >
              <Square className="h-3 w-3 mr-1" /> {tr("Stop")}
            </Button>
          </div>
        )}

        {transcribing && (
          <div className="border-t bg-blue-50 px-3 py-2 flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
            <span className="text-xs text-blue-700">{tr("Trascrivo l'audio…")}</span>
          </div>
        )}

        {/* Element 2: pending audio player — riascolta prima di trascrivere */}
        {pendingAudio && !transcribing && (
          <div className="border-t bg-orange-50 px-3 py-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-orange-700 flex items-center gap-1.5">
                <AudioLines className="h-3.5 w-3.5" />
                {tr("Registrato {n}s · riascolta prima di inviare", { n: pendingAudio.durationSec })}
              </span>
              <button
                type="button"
                onClick={discardPendingAudio}
                className="text-[11px] text-slate-500 hover:text-red-600 underline"
              >
                {tr("Scarta")}
              </button>
            </div>
            <audio
              src={pendingAudio.url}
              controls
              className="w-full h-9"
              preload="auto"
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={reRecord}
                className="h-7 px-3 text-xs"
              >
                <Mic className="h-3 w-3 mr-1" /> {tr("Rifai")}
              </Button>
              <Button
                size="sm"
                onClick={confirmTranscribe}
                className="h-7 px-3 text-xs ml-auto"
              >
                <Sparkles className="h-3 w-3 mr-1" /> {tr("Trascrivi")}
              </Button>
            </div>
          </div>
        )}

        {/* Hold-to-talk overlay — appare quando l'utente sta tenendo premuto
            il mic in modalità rapida. Pattern WhatsApp: indicatore rosso con
            timer + suggerimento "rilascia per riascoltare". */}
        {recording && holdRecording && (
          <div className="border-t bg-red-50/90 backdrop-blur px-4 py-2 flex items-center gap-3 text-sm shrink-0">
            <span className="flex items-center justify-center h-7 w-7 rounded-full bg-red-500 shrink-0 animate-pulse">
              <Mic className="h-4 w-4 text-white" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-red-900 leading-tight">{tr("Registrazione · {n}s", { n: Math.floor(recordingMs / 1000) })}</p>
              <p className="text-[11px] text-red-700 leading-tight">
                {tr("Rilascia per riascoltare e scegliere se trascrivere")}
              </p>
            </div>
            <span className="flex h-2 w-2 rounded-full bg-red-500 animate-ping" />
          </div>
        )}

        {/* Input footer */}
        <div className="shrink-0 border-t border-slate-200 bg-white px-3 pt-2 sm:px-4" style={{ paddingBottom: areaVisibile ? "0.5rem" : "calc(0.5rem + env(safe-area-inset-bottom))" }}>
          {mode === "azienda" && <SilvioActionsBar key={`${companyId}:${userId}`} />}
          {/* Scorciatoie sempre visibili, su una riga sola che scorre. */}
          <div className="-mx-3 mb-2 flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label={tr("Strumenti rapidi")}>
            <SilvioQuickAction icon={Sparkles} label={tr("Brief giornata")} onClick={() => proponiDomanda("Cosa conta ora?")} />
            <SilvioQuickAction icon={Wallet} label={tr("Cassa 30gg")} onClick={() => proponiDomanda("Come sta la mia cassa nei prossimi 30 giorni?")} />
            <SilvioQuickAction icon={HardHat} label={tr("Margini cantieri")} onClick={() => proponiDomanda("Quali commesse stanno erodendo margine? Spiega cause e suggerisci azioni.")} />
            <SilvioQuickAction icon={TrendingUp} label={tr("Pipeline")} onClick={() => proponiDomanda("Forecast pipeline trimestre + opportunità a rischio.")} />
            <SilvioQuickAction icon={FileSpreadsheet} label={tr("Computo → Preventivo")} onClick={() => { onOpenChange(false); navigate("/azienda/marketing/preventivi?action=import-computo"); }} />
            <SilvioQuickAction icon={Search} label={tr("Cerca")} onClick={() => {
              onOpenChange(false);
              // La ricerca dell'area azienda ascolta su document, quella dell'admin su window.
              document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }));
            }} />
          </div>
          {/* AI Test Lab — selettore modello (visibile solo Demo Azienda)
              v8.6.72 — Nascosto su mobile: dev/debug tool, su mobile l'input
              deve avere il massimo spazio. Resta da tablet (sm+) in su. */}
          {aiSelector.showSelector && aiSelector.availableModels.length > 0 && (
            <div className="mb-2 hidden sm:flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">{tr("AI Test Lab:")}</span>
              <AIModelSelector
                models={aiSelector.availableModels}
                selectedModel={aiSelector.selectedModel}
                onSelect={aiSelector.setSelectedModel}
                loading={aiSelector.loading}
                onRefresh={aiSelector.refresh}
                showCost
              />
            </div>
          )}
          {mode === "azienda" && open && draft.trim() && !sending && !attachments.length &&
            <ComandoLocale testo={draft} apri={(url, mostra) => { onOpenChange(false); if (url) navigate(url, mostra ? { state: { silvioPassi: Date.now() } } : undefined); }} />}
          <div className="flex gap-2 items-end">
            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf,audio/*,text/*,application/json,application/xml,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.txt,.csv,.md,.json,.docx,.xlsx,.xls,.log,.xml,.yaml,.yml"
              multiple
              onChange={handleFilePick}
              className="hidden"
            />
            {/* Camera input — su mobile apre la fotocamera diretta grazie a
                capture="environment". Su desktop apre il file picker immagini. */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFilePick}
              className="hidden"
            />
            {/* Skill picker — "+" che apre menu di shortcut prompts (slash command style) */}
            <Popover open={skillPickerOpen} onOpenChange={setSkillPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  type="button"
                  disabled={sending || loadingChannel}
                  className="h-11 w-11 sm:h-10 sm:w-10 rounded-2xl sm:rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
                  title={tr("Skill di Silvio (azioni rapide)")}
                >
                  <Plus className="h-5 w-5" strokeWidth={2.5} />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="start"
                sideOffset={8}
                className="w-[340px] sm:w-[380px] p-0 border-slate-200 rounded-xl overflow-hidden flex flex-col"
                style={{ maxHeight: 'min(70vh, 540px)' }}
              >
                <div className="shrink-0 border-b border-slate-200 px-3 py-2">
                  <p className="text-sm font-semibold text-slate-900">{tr("Azioni rapide")}</p>
                  <p className="text-xs text-slate-500">{tr("Allega file, foto o usa una skill di Silvio")}</p>
                </div>
                <div className="overflow-y-auto p-2 space-y-3 flex-1 min-h-0">
                  {/* Quick actions: allega file (mobile-friendly entry, replica
                      la paperclip che su mobile è nascosta per UX WhatsApp) */}
                  <div className="sm:hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setSkillPickerOpen(false);
                        fileInputRef.current?.click();
                      }}
                      disabled={attachments.length >= MAX_ATTACHMENTS}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2.5 rounded-lg text-left hover:bg-slate-50 transition-colors disabled:opacity-50"
                    >
                      <Paperclip className="h-4 w-4 shrink-0 text-orange-600" />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-semibold text-slate-800 leading-tight">{tr("Allega file")}</p>
                        <p className="text-[11px] text-slate-500 leading-tight">{tr("Foto, PDF, bolle, audio, Excel")}</p>
                      </div>
                    </button>
                    <div className="h-px bg-slate-200 my-2" />
                  </div>
                  {(["data", "doc", "operations", "advisor"] as const).map((cat) => {
                    const items = SILVIO_SKILLS.filter((s) => s.category === cat);
                    if (items.length === 0) return null;
                    const catLabel: Record<string, string> = {
                      data: "Dati aziendali",
                      doc: "Documenti",
                      operations: "Operatività",
                      advisor: "Strategia",
                    };
                    return (
                      <div key={cat}>
                        <p className="mb-1 px-1.5 text-xs font-semibold text-slate-500">
                          {tr(catLabel[cat])}
                        </p>
                        <div className="space-y-0.5">
                          {items.map((skill) => (
                            <button
                              key={skill.id}
                              type="button"
                              onClick={() => {
                                setDraft(skill.template);
                                setSkillPickerOpen(false);
                                // focus textarea
                                setTimeout(() => {
                                  const ta = document.querySelector<HTMLTextAreaElement>(
                                    'textarea[placeholder*="Silvio"], textarea[placeholder*="analizzi"]',
                                  );
                                  ta?.focus();
                                }, 50);
                              }}
                              className="w-full flex items-start gap-2 px-2 py-1.5 rounded-md text-left hover:bg-slate-50 transition-colors group"
                            >
                              <div className="flex-1 min-w-0">
                                <p className="text-[13px] font-medium text-slate-800 leading-5">
                                  {skill.label}
                                </p>
                                <p className="truncate text-xs text-slate-500">{skill.hint}</p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
            {/* Paperclip — solo desktop (su mobile sta dentro al "+" skill picker) */}
            <Button
              size="icon"
              variant="ghost"
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={sending || loadingChannel || attachments.length >= MAX_ATTACHMENTS}
              className="hidden sm:inline-flex h-10 w-10 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
              title={tr("Allega file (immagine o PDF)")}
            >
              <Paperclip className="h-4 w-4" />
            </Button>
            {/* Emoji picker — solo desktop (su mobile c'è già la tastiera native) */}
            <EmojiPicker
              accent="orange"
              onPick={(emoji) => setDraft((cur) => cur + emoji)}
              trigger={
                <Button
                  size="icon"
                  variant="ghost"
                  type="button"
                  className="hidden sm:inline-flex h-10 w-10 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
                  title={tr("Inserisci emoji")}
                  aria-label={tr("Inserisci emoji")}
                >
                  <Smile className="h-4 w-4" />
                </Button>
              }
            />
            {/* Input pill — WhatsApp-style: arrotondato pieno, fondo pastello,
                cresce in altezza con il contenuto, nessun bordo visibile a riposo. */}
            <textarea
              ref={draftTextareaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (shouldSendSilvioOnEnter(e)) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={attachments.length > 0 ? tr("Descrivi cosa vuoi che analizzi…") : tr("Scrivi a Silvio…")}
              aria-label={tr("Scrivi a Silvio")}
              rows={1}
              className="min-w-0 flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base leading-6 text-slate-900 min-h-[42px] placeholder:text-slate-500 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 sm:text-sm sm:leading-6"
              disabled={loadingChannel}
            />
            {/* Right-side buttons — pattern WhatsApp:
                  draft vuoto    → 📷 Camera + 🎤 Mic
                  draft con testo → ➤ Send (Camera+Mic spariscono)
                v8.6.75 — Camera + transizione animata WhatsApp-style:
                  fade-out + scale-down sui due bottoni che spariscono,
                  fade-in + scale-up con leggera rotazione su Send che entra.
                  mode="wait" così l'uscita finisce prima dell'ingresso. */}
            <AnimatePresence mode="wait" initial={false}>
              {(draft.trim() || attachments.length > 0) ? (
                <motion.div
                  key="send"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.1 }}
                  className="flex items-center gap-1 sm:gap-2 shrink-0"
                >
                  <Button
                    size="icon"
                    onClick={handleSend}
                    disabled={
                      (!draft.trim() && attachments.length === 0) ||
                      sending ||
                      loadingChannel ||
                      attachments.some((a) => a.uploading)
                    }
                    className="h-11 w-11 sm:h-10 sm:w-10 rounded-full bg-orange-500 hover:bg-orange-600 bg-none shrink-0"
                    aria-label={tr("Invia messaggio")}
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </Button>
                </motion.div>
              ) : (
                <motion.div
                  key="camera-mic"
                  initial={{ scale: 0.7, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.7, opacity: 0 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  className="flex items-center gap-1 sm:gap-2 shrink-0"
                >
                  {/* Camera button — apre la fotocamera (capture="environment") */}
                  <Button
                    size="icon"
                    variant="ghost"
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={sending || loadingChannel || attachments.length >= MAX_ATTACHMENTS}
                    className="h-11 w-11 sm:h-10 sm:w-10 rounded-full text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0 active:scale-95 transition-transform"
                    aria-label={tr("Scatta foto")}
                    title={tr("Scatta foto")}
                  >
                    <Camera className="h-5 w-5 sm:h-4 sm:w-4" />
                  </Button>
                  {/* Mic button — tap classico / hold WhatsApp-style per audio veloce */}
                  <Button
                    size="icon"
                    variant="ghost"
                    type="button"
                    onClick={handleMicClick}
                    onPointerDown={handleMicHoldStart}
                    onPointerUp={handleMicHoldEnd}
                    onPointerLeave={handleMicHoldEnd}
                    onPointerCancel={handleMicHoldEnd}
                    disabled={sending || loadingChannel || transcribing}
                    className={`h-11 w-11 sm:h-10 sm:w-10 rounded-full shrink-0 select-none touch-none transition-transform ${
                      recording
                        ? "bg-red-500 text-white scale-110 ring-4 ring-red-200 animate-pulse"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 active:scale-95"
                    }`}
                    aria-label={recording ? tr("Ferma registrazione") : tr("Tap registra · Tieni premuto per audio veloce")}
                    title={recording ? tr("Ferma registrazione") : tr("Tap = registra · Tieni premuto = audio veloce (rilascia per riascoltare)")}
                  >
                    <Mic className="h-5 w-5 sm:h-4 sm:w-4" />
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          {/* Footer hint — solo desktop; su mobile gli affordance sono già
              evidenti dai bottoni rotondi e dalla tastiera native. */}
          <div className="mt-1.5 hidden items-center justify-between sm:flex">
            <p className="text-xs text-slate-500">
              {tr("Invio per spedire, Maiusc+Invio per andare a capo")}
              {recordingSeconds >= 60 && recordingSeconds < 240 && ` · ${tr("audio max 5 min")}`}
              {recordingSeconds >= 240 && recordingSeconds < 300 && ` · ${tr("stop auto tra {n}s", { n: 300 - recordingSeconds })}`}
            </p>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                navigate("/azienda/chat");
              }}
              className="flex items-center gap-1 text-xs text-blue-700 hover:underline"
            >
              {tr("Apri chat completa")} <ExternalLink className="h-2.5 w-2.5" />
            </button>
          </div>
          {/* Su mobile mostriamo solo eventuali warning attivi (recording timer) */}
          {(recordingSeconds >= 60) && (
            <p className="sm:hidden text-[10px] text-muted-foreground mt-1.5 px-1">
              {recordingSeconds < 240 && tr("audio max 5 min")}
              {recordingSeconds >= 240 && recordingSeconds < 300 && tr("stop auto tra {n}s", { n: 300 - recordingSeconds })}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// 🆕 Quick action chip riutilizzabile in toolbar
function SilvioQuickAction({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Sparkles;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="tap-compact inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5 text-slate-500" />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// MessageBubble — testo disponibile subito, aggiornato dallo streaming reale
// Componente separato per allegati, fonti e azioni del singolo messaggio.
// ─────────────────────────────────────────────────────────────────────────
function MessageBubble({
  message,
  isMe,
  onAskFollowup,
  silvioSenderId = SILVIO_SENDER_ID,
  showRunMeta = false,
}: {
  message: SilvioMessage;
  isMe: boolean;
  onAskFollowup?: (query: string) => void;
  silvioSenderId?: string;
  /**
   * AIRunFooter (⏱ tempo · modello · $costo) è meta dev/debug del Test Lab:
   * visibile SOLO a demo company + super_admin (aiSelector.showSelector).
   * Gli utenti normali NON devono vedere quanto costa la chiamata AI.
   */
  showRunMeta?: boolean;
}) {
  const t = useT();
  const isSilvio = message.sender_id === silvioSenderId;
  const isImage = message.message_type === "image" && message.attachment_url;
  const isAudio = message.message_type === "audio" && message.attachment_url;
  const isFile = message.message_type === "file" && message.attachment_url;
  // Streaming vero (colonna `streaming`): il testo arriva gia' a pezzi dal
  // server; il typewriter finto ripartirebbe da zero a ogni aggiornamento.
  // Il lettore condiviso mostra solo l'answer pubblico, già formattato durante l'arrivo.
  const isLiveStream = isSilvio && message.streaming === true;
  const visibleContent = message.content;
  const isStillTyping = isLiveStream;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={`flex gap-2 ${isMe ? "justify-end" : "justify-start"}`}
    >
      {isSilvio && (
        <SilvioAvatar size={28} className="rounded-full max-sm:hidden" />
      )}
      <div
	        className={cn("min-w-0 rounded-xl px-3 py-2 text-sm break-words", isMe ? "max-w-[84%]" : "max-w-full flex-1 sm:max-w-[92%]",
	          isMe
	            ? "border border-orange-200 bg-orange-50 text-slate-900"
            : "border border-slate-200 bg-white text-slate-800")}
      >
        {/* Anteprima allegato */}
        {isImage && (
          <a href={message.attachment_url!} target="_blank" rel="noopener noreferrer">
            <img
              src={message.attachment_url!}
              alt={message.attachment_name ?? t("immagine")}
              className="max-h-48 rounded-lg mb-1.5 object-cover"
              loading="lazy"
            />
          </a>
        )}
        {isAudio && (
          <audio controls src={message.attachment_url!} className="max-w-full mb-1.5">
            {t("audio")}
          </audio>
        )}
        {isFile && (
          <a
            href={message.attachment_url!}
            target="_blank"
            rel="noopener noreferrer"
            className={`flex items-center gap-2 mb-1.5 px-2 py-1.5 rounded-lg ${
              "border border-slate-200 bg-white hover:bg-slate-50"
            }`}
          >
            <FileText className={`h-4 w-4 text-slate-700`} />
            <span className={`text-xs truncate text-slate-700`}>
              {message.attachment_name ?? "documento.pdf"}
            </span>
          </a>
        )}
        {/* AI metadata top: review banner + low confidence + multi-area badge */}
        {isSilvio && !isStillTyping && (
          <AiMessageMetaTop
            meta={{
              ai_confidence: message.ai_confidence,
              ai_requires_human_review: message.ai_requires_human_review,
              followup_suggestions: message.followup_suggestions,
              council_data: message.council_data,
            }}
          />
        )}
        {visibleContent && (
          isMe
            ? <span className="whitespace-pre-wrap">{visibleContent}</span>
            : <SilvioAnswer content={visibleContent} streaming={isStillTyping} className="text-sm" sources={message.rag_sources ?? undefined} />
        )}
        {!visibleContent && isStillTyping && <SilvioAnswer content="" streaming />}
        {/* AI metadata bottom: council expandable + chip follow-up */}
        {isSilvio && !isStillTyping && (
          <AiMessageMetaBottom
            meta={{
              ai_confidence: message.ai_confidence,
              ai_requires_human_review: message.ai_requires_human_review,
              followup_suggestions: message.followup_suggestions,
              council_data: message.council_data,
            }}
            onAskFollowup={onAskFollowup}
          />
        )}
        {/* AI Test Lab — footer ⏱ tempo · 🟠 modello · $costo (solo demo)
            v8.6.72 — Nascosto su mobile: meta dev/debug, su mobile occupa
            spazio prezioso. Resta su tablet/desktop (sm+).
            Fix 2026-06: gate esplicito showRunMeta (demo/super_admin) — prima
            bastava last_model_id (sempre persistito) e TUTTI gli utenti
            vedevano il costo della chiamata AI in chat. */}
        {showRunMeta && isSilvio && !isStillTyping && message.last_model_id && (
          <div className="hidden sm:block">
            <AIRunFooter meta={{
              model_id: message.last_model_id,
              latency_ms: message.last_latency_ms,
              cost_usd: message.last_cost_usd,
              input_tokens: message.last_input_tokens,
              output_tokens: message.last_output_tokens,
              requested_model_id: message.requested_model_id,
            }} />
          </div>
        )}
      </div>
    </motion.div>
  );
}
