/**
 * InternalChat — la chat tra colleghi: ufficio (/azienda/chat), cantiere (/campo/chat) e superadmin (/admin/chat).
 *
 * Qui stanno la scelta della conversazione, le notifiche e i collegamenti con Silvio. Il resto è in
 * `components/chat/interna/`: elenco, messaggi, scrittura, informazioni, nuova conversazione.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AIModelSelector } from "@/components/ai/AIModelSelector";
import { AzioneNegataAvviso } from "@/components/authorization/AzioneNegataAvviso";
import { Conversazione } from "@/components/chat/interna/Conversazione";
import { ElencoConversazioni, type RigaConversazione } from "@/components/chat/interna/ElencoConversazioni";
import { NuovaConversazione, type ModoNuova } from "@/components/chat/interna/NuovaConversazione";
import {
  SILVIO_ADMIN_SENDER_ID, SILVIO_SENDER_ID, altraPersona, genereConversazione, profileName,
  type Channel, type ChannelMember, type CommessaCollegata, type Message, type Profile,
} from "@/components/chat/interna/tipi";
import { useChatInterna } from "@/components/chat/interna/useChatInterna";
import { useInvioMessaggi } from "@/components/chat/interna/useInvioMessaggi";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/contexts/AuthContext";
import { useAreaVisibile } from "@/hooks/useAreaVisibile";
import { usePermissions } from "@/hooks/usePermissions";
import { sottoLarghezza, useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { chatTeamAuthorization, silvioInternoAuthorization } from "@/lib/authorization/chatSilvioAccess";
import { useAIModelSelector } from "@/lib/ai/use-ai-model-selector";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { chiaveBozza, leggiBozza } from "@/lib/chat/bozzeChat";
import { channelMessagesQueryKey, upsertChannelMessage, type ChannelMessagesCache } from "@/lib/chat/channelMessagesCache";
import { nomeCanaleLeggibile } from "@/lib/chat/nomeCanale";
import { righeAvvisiLettura } from "@/lib/documenti/avvisiLettura";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { isAllowedSilvioUpload, normalizeDmUserIds } from "@/lib/internalChat";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { invokeSilvioWithRecovery } from "@/lib/silvio/replyDelivery";
import { SILVIO_SKILLS, SILVIO_SKILL_CATEGORY_LABELS } from "@/lib/silvio-skills";
import { cn } from "@/lib/utils";

interface FunctionErrorWithContext {
  message?: string;
  context?: unknown;
}

interface FunctionErrorBody {
  error?: string;
  message?: string;
}

interface FatturaOcrExtracted {
  numero_fattura?: string | null;
  data_fattura?: string | null;
  cedente?: {
    ragione_sociale?: string | null;
    piva?: string | null;
  } | null;
  imponibile_totale?: number | string | null;
  iva_totale?: number | string | null;
  totale_documento?: number | string | null;
  confidence?: number | string | null;
}

interface FatturaOcrResponse {
  extracted?: FatturaOcrExtracted | null;
  /** Cosa non torna nella lettura (totali, P.IVA, date, fattura già registrata): vedi avvisiLettura.ts. */
  controlli?: unknown;
}

interface InternalChatProps {
  /** Azienda da usare al posto di quella dell'utente: il superadmin passa quella della piattaforma. */
  companyIdOverride?: string;
  /** Dentro ChatHub: riempie il contenitore invece di darsi un'altezza. */
  embedded?: boolean;
  areaCampo?: boolean;
}

/** «Chat del team · Consultare» negata: la chat non si apre, da nessun ingresso. */
export default function InternalChat(props: InternalChatProps = {}) {
  const t = useT();
  const { consulta } = chatTeamAuthorization(usePermissions());
  if (!consulta) return <AzioneNegataAvviso titolo={t("Chat del team non disponibile")} />;
  return <InternalChatContenuto {...props} />;
}

function InternalChatContenuto({ companyIdOverride, embedded, areaCampo = false }: InternalChatProps = {}) {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const { role, profile: currentUserProfile, isImpersonating } = useAuth();
  const isCompanyAdmin = role === "company_admin" || role === "super_admin";
  // Permessi per azione (20290914320000): il database rifiuta comunque; qui il messaggio chiaro.
  const permessiChat = usePermissions();
  const azioniChat = chatTeamAuthorization(permessiChat);
  const azioniSilvio = silvioInternoAuthorization(permessiChat);
  const {
    channels, members, profiles, companyId, userId,
    queryClient, unreadCounts, elencoPronto, markChannelRead, refetchUnread, lastMessages, myMemberships, internalProfileIds,
    isLoading: chatLoading, isError: chatDataError, refetchChatData,
  } = useChatInterna(companyIdOverride);

  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  /** Sul telefono: si guarda la conversazione, non l'elenco. */
  const [showMobile, setShowMobile] = useState(false);
  /** La conversazione l'ha scelta o toccata la persona. Quella aperta dal programma non conta come letta finché non la tocca. */
  const [toccata, setToccata] = useState(false);
  const [nuova, setNuova] = useState<ModoNuova | null>(null);
  // AI Test Lab — selettore modello (visibile solo Demo Azienda + utente demo)
  const aiSelector = useAIModelSelector("silvio_chat", "text");
  const [silvioSkillsOpen, setSilvioSkillsOpen] = useState(false);
  const [aiTyping, setAiTyping] = useState(false);
  const [silvioError, setSilvioError] = useState<string | null>(null);
  const [lastSilvioPrompt, setLastSilvioPrompt] = useState<string | null>(null);
  const [silvioUploading, setSilvioUploading] = useState(false);
  const [messageToDelete, setMessageToDelete] = useState<Message | null>(null);
  const [slowChatLoad, setSlowChatLoad] = useState(false);
  const telefono = useSottoLarghezza(768);

  const selectedChannel = channels.find((c) => c.id === selectedChannelId);
  const isSilvioChannel = selectedChannel?.name.toLowerCase() === "silvio-ai";
  // Silvio del superadmin: funzione e mittente diversi
  const isSilvioAdminChannel = selectedChannel?.name.toLowerCase() === "silvio-admin";
  const posta = useInvioMessaggi(companyId, userId, profiles);
  // Negato: il database lo rifiuta e il testo resta fra i messaggi non inviati; qui si dice il perché.
  const inviaMessaggio: typeof posta.invia = (...dati) => {
    if (!azioniChat.scrive) toast.error(t("Non ti è consentito scrivere nella chat."));
    posta.invia(...dati);
  };

  const profileMap = useMemo(() => {
    const m = new Map<string, Profile>(profiles.map((p) => [p.id, p]));
    if (userId && currentUserProfile?.id === userId) m.set(userId, { ...m.get(userId), ...currentUserProfile });
    m.set(SILVIO_SENDER_ID, { id: SILVIO_SENDER_ID, first_name: "Silvio", last_name: "AI", email: "silvio@ediliziacloud.internal" });
    m.set(SILVIO_ADMIN_SENDER_ID, { id: SILVIO_ADMIN_SENDER_ID, first_name: "Silvio", last_name: "AI", email: "silvio-admin@ediliziacloud.internal" });
    return m;
  }, [profiles, currentUserProfile, userId]);

  useEffect(() => {
    if (!chatLoading) { setSlowChatLoad(false); return; }
    const timeout = window.setTimeout(() => setSlowChatLoad(true), 3500);
    return () => window.clearTimeout(timeout);
  }, [chatLoading]);

  const handleSelectChannel = useCallback((channelId: string) => {
    setSelectedChannelId(channelId);
    setSilvioError(null);
    setShowMobile(true);
    setToccata(true);
  }, []);

  // ─── Notifiche del browser ───
  // La sottoscrizione resta una per tutta la pagina: conversazione e nomi si leggono dai ref.
  const selectedChannelIdRef = useRef(selectedChannelId);
  const profileMapRef = useRef(profileMap);
  useEffect(() => { selectedChannelIdRef.current = selectedChannelId; }, [selectedChannelId]);
  useEffect(() => { profileMapRef.current = profileMap; }, [profileMap]);

  // Sul telefono la conversazione è a schermo intero: questa classe nasconde testata e barra in basso (position:fixed dentro
  // il layout d'ufficio è inaffidabile su iOS). Nel cantiere la conversazione sta allo stesso livello delle finestre (z-50):
  // più in alto coprirebbe il pannello informazioni, le foto e le conferme.
  const convMobile = showMobile && !!selectedChannelId;
  useEffect(() => {
    const cls = "chat-mobile-conv-open";
    document.body.classList.toggle(cls, convMobile);
    return () => document.body.classList.remove(cls);
  }, [convMobile]);
  const area = useAreaVisibile(telefono && convMobile);

  useEffect(() => {
    if (!companyId || !userId) return;
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const sub = supabase
      .channel(`chat-notify-${companyId}-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "internal_chat_messages",
          filter: `company_id=eq.${companyId}`,
        },
        (payload) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const msg = payload.new as any;
          if (!msg || msg.sender_id === userId) return;
          // Skip se sto leggendo questo canale ed il tab è in focus
          const channelOpen = msg.channel_id === selectedChannelIdRef.current;
          const tabFocused = !document.hidden;
          if (channelOpen && tabFocused) return;
          // Notifica solo se utente ha dato permesso
          if (Notification.permission !== "granted") return;
          // v8.6.75 (LOOP-CHAT-ADMIN #2) — BUG FIX: Profile non ha `full_name`,
          // ha first_name + last_name. Prima la notifica cadeva sempre sul
          // fallback `email` perché `?.full_name` era sempre undefined.
          // Ora usa profileName() che concatena correttamente.
          const senderProfile = profileMapRef.current.get(msg.sender_id);
          const senderName = senderProfile ? profileName(senderProfile) : t("Nuovo messaggio");
          // v8.6.75 (LOOP-CHAT-ADMIN Round 2 / MORE-4) — Rimosso `msg.text`
          // dal fallback: la colonna non esiste sul tipo Message né sulla
          // tabella internal_chat_messages (campo è `content`). Lo lasciava
          // come dead-code che induceva in errore eventuali refactor futuri.
          const body = (msg.content ?? "").slice(0, 140) || t("Hai ricevuto un messaggio");
          try {
            const notificationOptions: NotificationOptions & { renotify: boolean } = {
              body,
              icon: "/favicon.ico",
              tag: `chat-${msg.channel_id}`,
              renotify: true,
              silent: false,
            };
            const n = new Notification(senderName, notificationOptions);
            n.onclick = () => {
              window.focus();
              if (msg.channel_id) handleSelectChannel(msg.channel_id);
              n.close();
            };
          } catch {
            // Silent fail se Notification non disponibile (iOS Safari < 16.4)
          }
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(sub); };
  }, [companyId, userId, handleSelectChannel, t]);

  // Il permesso si chiede dopo 8 secondi: prima non si capisce a cosa serva e chi rifiuta non lo rivede più.
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "default") return;
    const timer = window.setTimeout(() => {
      void Notification.requestPermission().catch(() => { /* silent */ });
    }, 8000);
    return () => window.clearTimeout(timer);
  }, []);

  // ─── Silvio ───
  const sendToSilvio = useCallback(async (messageText: string): Promise<boolean> => {
    if (!selectedChannelId || !companyId || !userId || !messageText.trim()) return false;
    if (!channels.some((channel) => channel.id === selectedChannelId)) {
      toast.error(t("Non hai accesso a questa conversazione."));
      return false;
    }
    if (!azioniSilvio.conversa) {
      toast.error(t("Non ti è consentito conversare con Silvio."));
      return false;
    }
    setSilvioError(null);
    setLastSilvioPrompt(messageText.trim());
    // 1) Inserisci subito il messaggio dell'utente nel canale (UX feedback istantaneo)
    const requestMessageId = crypto.randomUUID();
    const { error: insertErr } = await supabase.from("internal_chat_messages").insert({
      id: requestMessageId,
      channel_id: selectedChannelId, sender_id: userId, company_id: companyId,
      content: messageText.trim(), message_type: "text",
    });
    if (insertErr) {
      toast.error(t("Errore invio: {errore}", { errore: insertErr.message || insertErr.details || insertErr.hint || t("errore sconosciuto") }));
      return false;
    }
    queryClient.invalidateQueries({ queryKey: ["internal-chat-messages", selectedChannelId] });
    queryClient.invalidateQueries({ queryKey: ["internal-chat-sidebar-state"] });
    await supabase.from("internal_chat_channels").update({ updated_at: new Date().toISOString() }).eq("id", selectedChannelId);
    setAiTyping(true);
    try {
      // Routing edge function: canale silvio-admin → silvio-admin-chat (cross-tenant
      // tools per super_admin), altrimenti silvio-chat (assistente cliente).
      const edgeFn = isSilvioAdminChannel ? "silvio-admin-chat" : "silvio-chat";
      const res = await invokeSilvioWithRecovery({
        functionName: edgeFn,
        requestMessageId,
        senderId: isSilvioAdminChannel ? SILVIO_ADMIN_SENDER_ID : SILVIO_SENDER_ID,
        onRecovering: () => toast.info(t("Recupero la risposta di Silvio. Non serve reinviare la domanda.")),
        onMessage: (message) => queryClient.setQueryData<ChannelMessagesCache<Message>>(
          channelMessagesQueryKey(selectedChannelId), (prev) => upsertChannelMessage(prev, message as Message)),
        body: {
          channel_id: selectedChannelId,
          message: messageText.trim(),
          // AI Test Lab — passa il modello selezionato SOLO se demo (server gating).
          ...(aiSelector.showSelector ? { model: aiSelector.selectedModel } : {}),
        },
      });
      if (res.error) {
        let errBody: FunctionErrorBody | null = null;
        const ctx = (res.error as FunctionErrorWithContext).context;
        try {
          if (ctx instanceof Response) errBody = (await ctx.json()) as FunctionErrorBody;
        } catch {
          errBody = null;
        }
        throw new Error(errBody?.error ?? errBody?.message ?? res.error.message ?? t("Errore Silvio"));
      }
      // AI Test Lab — toast warning se aiRouter ha fatto fallback automatico.
      // Funziona anche senza migration AI_TEST_LAB-2 (legge da response, non DB).
      if (aiSelector.showSelector && aiSelector.selectedModel) {
        const data = res.data as {
          model_used?: string;
          failed_attempts?: Array<{ model: string; error: string }>;
        } | null;
        const usato = data?.model_used;
        if (usato && usato !== aiSelector.selectedModel) {
          const richiestoLabel = aiSelector.selectedModel.split('/').pop() ?? aiSelector.selectedModel;
          const usatoLabel = usato.split('/').pop() ?? usato;
          const failedAttempt = data?.failed_attempts?.find(
            (a) => a.model === aiSelector.selectedModel,
          );
          const reason = failedAttempt?.error
            ? ` — ${failedAttempt.error.slice(0, 100)}`
            : '';
          toast.warning(
            `⚠️ Fallback automatico: ${richiestoLabel} non disponibile, risposta da ${usatoLabel}${reason}`,
            { duration: 9000 },
          );
        }
      }
      queryClient.invalidateQueries({ queryKey: ["internal-chat-messages", selectedChannelId] });
      queryClient.invalidateQueries({ queryKey: ["internal-chat-sidebar-state"] });
      refetchUnread();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t("Errore comunicazione");
      setSilvioError(message);
      toast.error(`Silvio: ${message}`);
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["internal-chat-messages", selectedChannelId] });
      setAiTyping(false);
    }
    // La domanda è salvata: anche se la risposta manca, non va riscritta.
    return true;
  }, [selectedChannelId, companyId, userId, channels, queryClient, refetchUnread, isSilvioAdminChannel, aiSelector.showSelector, aiSelector.selectedModel, t, azioniSilvio.conversa]);

  // Domanda preparata in un'altra pagina: parte da sola appena la chat di Silvio è aperta.
  useEffect(() => {
    if ((!isSilvioChannel && !isSilvioAdminChannel) || !selectedChannelId) return;
    let prefill = "";
    try { prefill = sessionStorage.getItem("silvio_prefill_message") ?? ""; } catch { /* ignore */ }
    if (prefill && prefill.length > 5) {
      try { sessionStorage.removeItem("silvio_prefill_message"); } catch { /* ignore */ }
      setTimeout(() => sendToSilvio(prefill), 500);
    }
  }, [isSilvioChannel, isSilvioAdminChannel, selectedChannelId, sendToSilvio]);

  const uploadAndAskSilvio = useCallback(async (file: File) => {
    if (!isSilvioChannel || !companyId || !userId) {
      toast.error(t("Disponibile solo nella chat Silvio"));
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast.error(t("File troppo grande (max 20 MB)"));
      return;
    }
    if (!isAllowedSilvioUpload(file)) {
      toast.error(t("Silvio accetta solo immagini JPG/PNG/GIF/WebP o PDF."));
      return;
    }
    setSilvioUploading(true);
    try {
      // 1) Upload to silvio-uploads bucket
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "bin";
      const path = `${userId}/silvio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: upErr } = await supabase.storage.from("silvio-uploads").upload(path, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type,
      });
      if (upErr) throw upErr;

      // 2) Detect if it's a fattura (PDF or specific filename hint)
      const isPdf = file.type === "application/pdf" || ext === "pdf";
      const looksFattura = /fattur|invoice|ricevuta/i.test(file.name);

      if (isPdf || looksFattura) {
        // Branch: OCR fattura with confirmation
        const { data, error } = await supabase.functions.invoke("ai-fattura-ricevuta-ocr", {
          body: { storage_path: path, bucket: "silvio-uploads", auto_create: false },
        });
        if (error) throw new Error(await edgeErrorMessage(error, "Lettura della fattura non riuscita"));
        const ext = (data as FatturaOcrResponse | null)?.extracted ?? {};
        const righeAvvisi = righeAvvisiLettura((data as FatturaOcrResponse | null)?.controlli);
        const bloccoAvvisi = righeAvvisi.length
          ? `\n**Da controllare prima di salvare**\n${righeAvvisi.map((r) => `- ${r}`).join("\n")}\n`
          : "";
        const summary = `📄 **Fattura OCR completato**

- **Numero**: ${ext.numero_fattura ?? "—"}
- **Data**: ${ext.data_fattura ?? "—"}
- **Cedente**: ${ext.cedente?.ragione_sociale ?? "—"} (P.IVA ${ext.cedente?.piva ?? "—"})
- **Imponibile**: € ${Number(ext.imponibile_totale ?? 0).toLocaleString("it-IT", {minimumFractionDigits: 2})}
- **IVA**: € ${Number(ext.iva_totale ?? 0).toLocaleString("it-IT", {minimumFractionDigits: 2})}
- **Totale**: € ${Number(ext.totale_documento ?? 0).toLocaleString("it-IT", {minimumFractionDigits: 2})}
- Confidence: ${ext.confidence ?? "—"}
${bloccoAvvisi}
Vuoi che la salvi nelle fatture ricevute? Rispondi "salva fattura" e procedo.`;
        // Post user message + OCR result
        await supabase.from("internal_chat_messages").insert({
          channel_id: selectedChannelId, sender_id: userId, company_id: companyId,
          content: `📎 Caricata fattura: ${file.name}`,
          message_type: "text",
        });
        await supabase.from("internal_chat_messages").insert({
          channel_id: selectedChannelId, sender_id: SILVIO_SENDER_ID, company_id: companyId,
          content: summary, message_type: "text",
        });
        queryClient.invalidateQueries({ queryKey: ["internal-chat-messages", selectedChannelId] });
      } else {
        // Branch: ask Silvio with the image
        const { data: urlData } = await supabase.storage.from("silvio-uploads").createSignedUrl(path, 600);
        const signedUrl = urlData?.signedUrl;
        const userPrompt = `Ho caricato un'immagine. Analizzala con il tool analyze_image (storage_path: ${path}). Dimmi cosa vedi: per cantieri analizza sicurezza+avanzamento, per documenti estrai dati.`;
        await supabase.from("internal_chat_messages").insert({
          channel_id: selectedChannelId, sender_id: userId, company_id: companyId,
          content: `📎 Allegato: ${file.name}\n${signedUrl ? `[Anteprima](${signedUrl})` : ""}`,
          message_type: "text",
        });
        await sendToSilvio(userPrompt);
      }
    } catch (e) {
      toast.error(t("Upload fallito: {errore}", { errore: messaggioErrore(e) }));
    } finally {
      setSilvioUploading(false);
    }
  }, [isSilvioChannel, companyId, userId, selectedChannelId, queryClient, sendToSilvio, t]);

  // ─── Conversazioni nuove e persone ───
  const aggiornaConversazioni = useCallback(() => {
    for (const chiave of ["internal-chat-channels", "internal-chat-members", "internal-chat-my-memberships", "internal-chat-sidebar-state"]) {
      void queryClient.invalidateQueries({ queryKey: [chiave] });
    }
  }, [queryClient]);

  const createGroup = async ({ nome, descrizione, scelti }: { nome: string; descrizione: string; scelti: string[] }) => {
    if (!companyId || !userId) return;
    if (!azioniChat.avvia) { toast.error(t("Non ti è consentito avviare conversazioni nella chat.")); return; }
    const { data: ch, error } = await supabase.from("internal_chat_channels").insert({
      company_id: companyId, name: nome.trim(), description: descrizione.trim() || null, type: "group", created_by: userId,
    }).select().single();
    if (error) { toast.error(error.message); return; }
    const altri = Array.from(new Set(scelti.filter((id) => id !== userId && internalProfileIds.has(id))));
    const { error: mErr } = await supabase.from("internal_chat_members").insert(
      [userId, ...altri].map((uid) => ({ channel_id: ch.id, user_id: uid, company_id: companyId, role: uid === userId ? "admin" : "member" })),
    );
    if (mErr) {
      await supabase.from("internal_chat_channels").delete().eq("id", ch.id);
      toast.error(mErr.message);
      return;
    }
    aggiornaConversazioni();
    setNuova(null);
    handleSelectChannel(ch.id);
    toast.success(t("Gruppo creato!"));
  };

  const addMembers = async (canale: string, scelti: string[]) => {
    if (!companyId) return;
    const validi = scelti.filter((id) => internalProfileIds.has(id));
    const { error } = await supabase.from("internal_chat_members").insert(
      validi.map((uid) => ({ channel_id: canale, user_id: uid, company_id: companyId, role: "member" })),
    );
    if (error) { toast.error(error.message); return; }
    aggiornaConversazioni();
    setNuova(null);
    toast.success(validi.length === 1 ? t("Persona aggiunta") : t("{n} persone aggiunte", { n: validi.length }));
  };

  const createDm = useCallback(async (targetUserId: string) => {
    if (!companyId || !userId) return;
    if (!internalProfileIds.has(targetUserId)) {
      toast.error(t("Puoi avviare chat solo con persone interne all'azienda."));
      return;
    }
    const dmUserIds = normalizeDmUserIds(userId, targetUserId);
    // Check if DM already exists
    const existing = channels.find((ch) =>
      ch.is_dm && ch.dm_user_ids &&
      normalizeDmUserIds(ch.dm_user_ids[0] ?? "", ch.dm_user_ids[1] ?? "").join("|") === dmUserIds.join("|")
    );
    if (existing) {
      handleSelectChannel(existing.id);
      setNuova(null);
      return;
    }
    const { data: existingRows } = await supabase
      .from("internal_chat_channels")
      .select("*")
      .eq("company_id", companyId)
      .eq("is_dm", true)
      .contains("dm_user_ids", dmUserIds)
      .limit(1);
    const existingFromDb = ((existingRows ?? []) as Channel[])[0];
    if (existingFromDb) {
      queryClient.invalidateQueries({ queryKey: ["internal-chat-channels"] });
      queryClient.invalidateQueries({ queryKey: ["internal-chat-members"] });
      queryClient.invalidateQueries({ queryKey: ["internal-chat-my-memberships"] });
      handleSelectChannel(existingFromDb.id);
      setNuova(null);
      return;
    }
    if (!azioniChat.avvia) { toast.error(t("Non ti è consentito avviare conversazioni nella chat.")); return; }
    const target = profileMap.get(targetUserId);
    const me = profileMap.get(userId);
    const dmName = `${me?.first_name ?? ""} & ${target?.first_name ?? ""}`;
    const { data: ch, error } = await supabase.from("internal_chat_channels").insert({
      company_id: companyId, name: dmName, type: "dm", created_by: userId,
      is_dm: true, dm_user_ids: dmUserIds,
    }).select().single();
    if (error) { toast.error(error.message); return; }
    const { error: membersError } = await supabase.from("internal_chat_members").insert([
      { channel_id: ch.id, user_id: userId, company_id: companyId, role: "member" },
      { channel_id: ch.id, user_id: targetUserId, company_id: companyId, role: "member" },
    ]);
    if (membersError) {
      await supabase.from("internal_chat_channels").delete().eq("id", ch.id);
      toast.error(membersError.message);
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["internal-chat-channels"] });
    queryClient.invalidateQueries({ queryKey: ["internal-chat-members"] });
    queryClient.invalidateQueries({ queryKey: ["internal-chat-my-memberships"] });
    queryClient.invalidateQueries({ queryKey: ["internal-chat-sidebar-state"] });
    handleSelectChannel(ch.id);
    setNuova(null);
  }, [companyId, userId, channels, profileMap, queryClient, handleSelectChannel, internalProfileIds, t, azioniChat.avvia]);

  const apriComunicazioni = () => {
    const existing = channels.find((c) => !c.is_dm && c.name.toLowerCase().includes("comunicazion"));
    if (existing) { setNuova(null); handleSelectChannel(existing.id); return; }
    setNuova({
      tipo: "gruppo", nome: "📢 Comunicazioni", descrizione: "Annunci ufficiali dell'azienda a tutto il team",
      scelti: Array.from(internalProfileIds).filter((id) => id !== userId),
    });
  };

  // ─── Azioni sui messaggi ───
  const togglePin = useCallback(async (m: Message) => {
    const { error } = await supabase.from("internal_chat_messages").update({ is_pinned: !m.is_pinned }).eq("id", m.id);
    if (error) { toast.error(error.message); return; }
    void queryClient.invalidateQueries({ queryKey: ["internal-chat-messages", m.channel_id] });
  }, [queryClient]);

  const toggleReaction = useCallback(async (m: Message, emoji: string) => {
    if (!userId) return;
    const reactions = { ...(m.reactions ?? {}) };
    const users = reactions[emoji] ?? [];
    if (users.includes(userId)) {
      reactions[emoji] = users.filter((u) => u !== userId);
      if (reactions[emoji].length === 0) delete reactions[emoji];
    } else {
      reactions[emoji] = [...users, userId];
    }
    const { error } = await supabase.from("internal_chat_messages").update({ reactions }).eq("id", m.id);
    if (error) { toast.error(error.message); return; }
    void queryClient.invalidateQueries({ queryKey: ["internal-chat-messages", m.channel_id] });
  }, [userId, queryClient]);
  const azioni = useMemo(() => ({ onFissa: togglePin, onReazione: toggleReaction, onElimina: setMessageToDelete }), [togglePin, toggleReaction]);

  const deleteMessageMutation = useMutation({
    mutationFn: async (message: Message) => {
      if (!userId || message.sender_id !== userId) {
        throw new Error(t("Puoi eliminare solo i messaggi inviati da te."));
      }
      const { error } = await supabase
        .from("internal_chat_messages")
        .delete()
        .eq("id", message.id)
        .eq("sender_id", userId);
      if (error) throw error;
    },
    onSuccess: (_esito, eliminato) => {
      const deletedChannelId = eliminato.channel_id;
      // Subito anche dalle pagine più vecchie, che l'aggiornamento non rilegge.
      queryClient.setQueryData<ChannelMessagesCache<Message>>(channelMessagesQueryKey(deletedChannelId), (prima) =>
        prima && { ...prima, items: prima.items.filter((m) => m.id !== eliminato.id) });
      setMessageToDelete(null);
      queryClient.invalidateQueries({ queryKey: ["internal-chat-messages", deletedChannelId] });
      queryClient.invalidateQueries({ queryKey: ["internal-chat-sidebar-state"] });
      queryClient.invalidateQueries({ queryKey: ["internal-chat-channels"] });
      refetchUnread();
      toast.success(t("Messaggio eliminato"));
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const membershipByChannel = useMemo(() => new Map<string, ChannelMember>(myMemberships.map((m) => [m.channel_id, m])), [myMemberships]);

  const toggleChannelPin = useCallback(async (channelId: string) => {
    const current = membershipByChannel.get(channelId);
    if (!userId || !current) return;
    const { error } = await supabase.from("internal_chat_members").update({ is_pinned: !current.is_pinned })
      .eq("channel_id", channelId).eq("user_id", userId);
    if (error) { toast.error(t("Errore pin: {errore}", { errore: error.message })); return; }
    void queryClient.invalidateQueries({ queryKey: ["internal-chat-my-memberships"] });
  }, [userId, membershipByChannel, queryClient, t]);

  // ─── Elenco ───
  const orderIds = useMemo(() => Array.from(new Set(channels.flatMap((c) => (c.order_id ? [c.order_id] : [])))).sort(), [channels]);
  const { data: commesse } = useQuery({
    queryKey: ["internal-chat-commesse", companyId, orderIds],
    enabled: orderIds.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // Chi non vede la commessa non riceve la riga: resta il nome della chat, senza il collegamento.
      const { data, error } = await supabase.from("orders").select("id, order_code, description, client_name").in("id", orderIds);
      if (error) throw error;
      return new Map<string, CommessaCollegata>((data ?? []).map((o) => [o.id, o]));
    },
  });

  const { miei: inUscita } = posta;
  const righe = useMemo<RigaConversazione[]>(() => channels.map((c) => {
    const genere = genereConversazione(c);
    const persona = genere === "persona" ? altraPersona(c, userId, profileMap) : undefined;
    const commessa = c.order_id ? commesse?.get(c.order_id) : undefined;
    const bozza = c.id === selectedChannelId ? null : leggiBozza(chiaveBozza(companyId, userId, c.id));
    return {
      canale: c, genere, persona,
      titolo: genere === "silvio" ? "Silvio AI" : genere === "persona" ? t(profileName(persona)) : commessa?.description?.trim() || nomeCanaleLeggibile(c.name, t),
      cercaAnche: [c.name, commessa?.order_code, commessa?.client_name, persona?.email].filter(Boolean).join(" "),
      nonLetti: unreadCounts[c.id] ?? 0,
      fissata: !!membershipByChannel.get(c.id)?.is_pinned,
      ultimo: lastMessages[c.id],
      bozza: bozza?.testo.trim() || bozza?.file[0]?.name || "",
      daRiprovare: inUscita.some((m) => m.canale === c.id && m.stato === "fallito"),
    };
  }).sort((a, b) => Number(b.fissata) - Number(a.fissata)
    || (b.ultimo?.created_at ?? "").localeCompare(a.ultimo?.created_at ?? "")
    || a.titolo.localeCompare(b.titolo)),
  [channels, userId, profileMap, commesse, selectedChannelId, companyId, t, unreadCounts, membershipByChannel, lastMessages, inUscita]);

  // ─── Quale conversazione aprire ───
  // ?channel=<id o nome> si segue una volta per ogni collegamento: prima restava valido e riportava lì chi ne sceglieva un'altra.
  const seguito = useRef<string | null>(null);
  const prima = righe[0]?.canale.id;
  useEffect(() => {
    if (channels.length === 0) return;
    const cercato = new URLSearchParams(location.search).get("channel");
    if (cercato && seguito.current !== location.key) {
      const found = channels.find((c) => c.id === cercato || c.name === cercato);
      if (found) { seguito.current = location.key; handleSelectChannel(found.id); return; }
    }
    if (selectedChannelId) return;
    let prefill = "";
    try { prefill = sessionStorage.getItem("silvio_prefill_message") ?? ""; } catch { /* ignore */ }
    const silvioCh = prefill ? channels.find((c) => c.name === "silvio-ai" && c.is_dm) : undefined;
    if (silvioCh) { handleSelectChannel(silvioCh.id); return; }
    // Al computer si apre la prima dell'elenco; larghezza non ancora nota = computer.
    if (prima && !chatLoading && elencoPronto && !sottoLarghezza(768)) { setSelectedChannelId(prima); setToccata(false); }
  }, [location.search, location.key, channels, selectedChannelId, handleSelectChannel, prima, chatLoading, elencoPronto]);

  const riga = righe.find((r) => r.canale.id === selectedChannelId);
  const channelMembers = useMemo(() => members.filter((m) => m.channel_id === selectedChannelId), [members, selectedChannelId]);
  const inUscitaQui = useMemo(() => inUscita.filter((m) => m.canale === selectedChannelId), [inUscita, selectedChannelId]);
  const mia = selectedChannelId ? membershipByChannel.get(selectedChannelId) : undefined;
  // Le stesse condizioni del database (internal_chat_can_manage_members): chi ha creato il gruppo o ne è amministratore.
  const gestisce = !!selectedChannel && !selectedChannel.is_dm && riga?.genere === "gruppo"
    && (selectedChannel.created_by === userId || ["admin", "owner"].includes(mia?.role ?? ""));
  const commessa = selectedChannel?.order_id ? commesse?.get(selectedChannel.order_id) : undefined;
  const conSilvio = riga?.genere === "silvio";
  const tocca = () => { if (!toccata) setToccata(true); };

  const renderSkills = (scrivi: (testo: string) => void) => (
                <Popover open={silvioSkillsOpen} onOpenChange={setSilvioSkillsOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 rounded-full text-orange-600 hover:text-orange-700 hover:bg-orange-100 shrink-0"
                      title={t("Skill di Silvio (azioni rapide)")}
                      aria-label={t("Apri skill rapide di Silvio")}
                    >
                      <Plus className="h-6 w-6" strokeWidth={2.4} />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    side="top"
                    align="start"
                    sideOffset={8}
                    className="w-[340px] sm:w-[380px] p-0 border-orange-100 shadow-2xl rounded-2xl overflow-hidden flex flex-col"
                    style={{ maxHeight: "min(70vh, 540px)" }}
                  >
                    <div className="bg-gradient-to-br from-orange-500 to-eic-amber px-3 py-2 text-white shrink-0">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4" fill="currentColor" />
                        <p className="text-xs font-semibold">{t("Skill rapide di Silvio")}</p>
                      </div>
                      <p className="text-[10px] opacity-90 leading-tight">{t("Click su una skill → riempie il messaggio")}</p>
                    </div>
                    <div className="overflow-y-auto p-2 space-y-3 flex-1">
                      {(["data", "doc", "operations", "advisor"] as const).map((cat) => {
                        const items = SILVIO_SKILLS.filter((s) => s.category === cat);
                        if (items.length === 0) return null;
                        return (
                          <div key={cat}>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 px-1.5 mb-1">
                              {t(SILVIO_SKILL_CATEGORY_LABELS[cat])}
                            </p>
                            <div className="space-y-0.5">
                              {items.map((skill) => (
                                <button
                                  key={skill.id}
                                  type="button"
                                  onClick={() => {
                                    scrivi(skill.template);
                                    setSilvioSkillsOpen(false);
                                  }}
                                  className="w-full flex items-start gap-2 px-2 py-1.5 rounded-md text-left hover:bg-orange-50 transition-colors group"
                                >
                                  <span className="text-base shrink-0 mt-0.5">{skill.emoji}</span>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-[12px] font-semibold text-slate-800 group-hover:text-orange-700 leading-tight">
                                      {t(skill.label)}
                                    </p>
                                    <p className="text-[10px] text-slate-500 leading-tight truncate">{t(skill.hint)}</p>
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
  );

  const avvisiSilvio = <>
    {silvioError && (
      <div role="alert" className="flex flex-col gap-2 border-t border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex min-w-0 items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t("Silvio non ha completato la risposta:")} <span className="font-medium">{silvioError}</span></span></p>
        <div className="flex shrink-0 gap-2">
          {lastSilvioPrompt && <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void sendToSilvio(lastSilvioPrompt)} disabled={aiTyping}>{t("Riprova")}</Button>}
          <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setSilvioError(null)}>{t("Chiudi")}</Button>
        </div>
      </div>
    )}
    {/* AI Test Lab: solo Silvio e solo demo, non da telefono. */}
    {isSilvioChannel && aiSelector.showSelector && aiSelector.availableModels.length > 0 && (
      <div className="flex items-center gap-2 border-t px-3 py-1.5 max-md:hidden">
        <span className="text-xs font-semibold text-orange-700">AI Test Lab:</span>
        <AIModelSelector models={aiSelector.availableModels} selectedModel={aiSelector.selectedModel} onSelect={aiSelector.setSelectedModel} loading={aiSelector.loading} onRefresh={aiSelector.refresh} showCost />
      </div>
    )}
  </>;

  return (
    <div
      style={area ? { height: area.altezza, ...(embedded ? { position: "relative", top: area.inizio } : { top: area.inizio, bottom: "auto" }) } : undefined}
      className={cn(
        "flex overflow-hidden bg-card",
        embedded
          ? "h-full rounded-none sm:rounded-xl sm:border"
          : "-mx-3 h-[calc(100vh-7.5rem)] border-y supports-[height:100dvh]:h-[calc(100dvh-7.5rem)] sm:mx-0 sm:rounded-xl sm:border md:h-[calc(100vh-120px)]",
        convMobile && embedded && "max-md:rounded-none max-md:border-0 max-md:pt-[env(safe-area-inset-top)]",
        convMobile && !embedded && "max-md:fixed max-md:inset-0 max-md:z-50 max-md:mx-0 max-md:!h-auto max-md:rounded-none max-md:border-0 max-md:pt-[env(safe-area-inset-top)]",
      )}>
      <div className={cn("w-full min-w-0 flex-col md:flex md:w-[320px] md:shrink-0 lg:w-[336px] md:border-r", convMobile ? "hidden" : "flex")}>
        <ElencoConversazioni righe={righe} profili={profileMap} colleghi={profiles} io={userId} attiva={telefono && !convMobile ? null : selectedChannelId}
          caricamento={chatLoading || !elencoPronto} lento={slowChatLoad} errore={chatDataError} soloConsultazione={!!isImpersonating && role === "super_admin"}
          onApri={handleSelectChannel} onApriPersona={createDm} onFissa={toggleChannelPin} onNuova={() => setNuova({ tipo: "persona" })} onRiprova={refetchChatData} />
      </div>

      <div className={cn("min-w-0 flex-1 md:flex", convMobile ? "flex" : "hidden")} onPointerDown={tocca} onKeyDown={tocca} onWheel={tocca}>
        {selectedChannelId && !riga ? (
          // Appena creata: arriva con la prossima lettura dell'elenco.
          <div className="m-auto flex flex-col items-center gap-3">
            <Loader2 role="status" aria-label={t("Caricamento…")} className="h-6 w-6 animate-spin text-muted-foreground" />
            <Button type="button" variant="outline" size="sm" className="md:hidden" onClick={() => setShowMobile(false)}>{t("Indietro")}</Button>
          </div>
        ) : !selectedChannel || !riga ? (
          <div className="m-auto max-w-sm p-6 text-center">
            <p className="text-base font-semibold">{t("Scegli una conversazione")}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t("Oppure scrivi a un collega o crea un gruppo.")}</p>
          </div>
        ) : (
          <Conversazione
            key={selectedChannel.id}
            canale={selectedChannel} genere={riga.genere} titolo={riga.titolo} persona={riga.persona} membri={channelMembers} profili={profileMap}
            companyId={companyId} io={userId} visibile={!telefono || showMobile} toccata={toccata} nonLetti={riga.nonLetti} ultimaLettura={mia ? mia.last_read_at : undefined}
            onLetto={markChannelRead} onNuovoMessaggio={refetchUnread} onIndietro={() => setShowMobile(false)}
            inUscita={inUscitaQui} onInvia={inviaMessaggio} puoCercare={azioniChat.cerca} onRiprovaInvio={posta.riprova} onEliminaInvio={posta.elimina}
            commessa={commessa} percorsoCommessa={commessa ? (areaCampo ? `/campo/cantieri/${commessa.id}` : `/azienda/ordini/${commessa.id}`) : null}
            fissata={riga.fissata} onFissa={() => void toggleChannelPin(selectedChannel.id)}
            onAggiungi={gestisce ? () => setNuova({ tipo: "aggiungi", canale: selectedChannel.id, titolo: riga.titolo, gia: channelMembers.map((m) => m.user_id) }) : undefined}
            onScriviA={createDm} areaCampo={areaCampo} puoSegnareTutti={role === "super_admin" && companyId === PLATFORM_ADMIN_COMPANY_ID} azioni={azioni}
            silvio={conSilvio ? {
              onChiedi: sendToSilvio, pensa: aiTyping, mostraCosti: aiSelector.showSelector,
              scrittura: { onFile: isSilvioChannel && azioniSilvio.conversa ? uploadAndAskSilvio : undefined, caricamento: silvioUploading },
              primaDelCampo: isSilvioChannel ? renderSkills : undefined,
              testata: (
                <Button variant="ghost" size="sm" className="h-9 shrink-0 gap-1.5 text-orange-700" onClick={() => navigate("/azienda/silvio-ai")} aria-label={t("Apri Silvio AI")} title={t("Apri Silvio AI — conversazioni complete, documenti, attività")}>
                  <Sparkles className="h-4 w-4" /> <span className="hidden sm:inline">{t("Apri Silvio AI")}</span>
                </Button>
              ),
              avvisi: avvisiSilvio,
            } : undefined}
          />
        )}
      </div>

      <NuovaConversazione modo={nuova} onModo={setNuova} persone={profiles} io={userId} onPersona={createDm} onGruppo={createGroup} onAggiungi={addMembers}
        onComunicazioni={isCompanyAdmin ? apriComunicazioni : undefined} />

      <AlertDialog open={!!messageToDelete} onOpenChange={(open) => !open && setMessageToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare il messaggio?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Il messaggio verrà rimosso dalla conversazione. L'operazione è consentita solo per i messaggi inviati da te.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMessageMutation.isPending}>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              disabled={!messageToDelete || deleteMessageMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (messageToDelete) deleteMessageMutation.mutate(messageToDelete);
              }}
            >
              {deleteMessageMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4 mr-2" />
              )}
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
