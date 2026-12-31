import { useMetricheGuide } from "@/components/guide/statisticheGuide";
import { CercaPrimaDellaChat, PassoGuida } from "@/components/guide/Guide";
/**
 * SupportChannelDialog — Hub di assistenza per l'azienda.
 *
 * v2 (2026-05-10): aggiunto AI Assistant come canale primario.
 *
 * Flow:
 *   "channels" (default) — 4 canali: Silvio AI (hero) + Chat team + Email + Richiamata
 *   "ai_chat"            — chat conversazionale con Silvio Assistente Supporto
 *   "escalate_form"      — form con selezione facoltativa dei messaggi
 *   "ticket_preview"     — verifica del contenuto prima della conferma
 *   "callback"           — form richiesta richiamata (legacy invariato)
 *   "ticket_success"     — conferma ticket aperto + CTA per aprire chat supporto
 *
 * Architettura AI:
 *   POST /functions/v1/support-ai-chat
 *     action="chat"     → AI risponde + suggest_escalation flag
 *     action="escalate" → crea support_message formattato come "🎫 Ticket #ABCD"
 *
 * Il ticket arriva nella chat di supporto esistente.
 */
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  MessageSquare,
  Mail,
  PhoneCall,
  Sparkles,
  ArrowLeft,
  Send,
  CheckCircle2,
  Loader2,
  Ticket,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EMAIL_ASSISTENZA } from "@/lib/impostazioni/contattiEdiliziaInCloud";
import { Input } from "@/components/ui/input";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChatMarkdown } from "@/components/ui/ChatMarkdown";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** In assistenza i link operativi restano circoscritti alle pagine del gestionale. */
function safeSupportMarkdown(content: string): string {
  return content.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (whole, label: string, href: string) => {
    if (/^\/azienda(?:\/|$|[?#])/.test(href)) return whole;
    return label;
  });
}

interface SupportChannelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Apre la chat con il team di supporto (SupportChatSheet) */
  onOpenChat: () => void;
  onRequested?: () => void;
}

type DialogMode = "channels" | "ai_chat" | "escalate_form" | "ticket_preview" | "callback" | "ticket_success";

interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

type Priority = "bassa" | "normale" | "alta" | "urgente";

interface TicketPreview {
  action: "escalate";
  company_id: string;
  titolo: string;
  descrizione: string;
  priorita: Priority;
  conversation: Array<AiMessage & { included: true }>;
}

const PRIORITY_LABELS: Record<Priority, { label: string; emoji: string; description: string }> = {
  bassa: { label: "Bassa", emoji: "🟢", description: "Domanda generale, nessuna urgenza" },
  normale: { label: "Normale", emoji: "🟡", description: "Richiesta ordinaria" },
  alta: { label: "Alta", emoji: "🟠", description: "Mi blocca alcune attività" },
  urgente: { label: "Urgente", emoji: "🔴", description: "Sistema bloccato, perdita dati" },
};

export function SupportChannelDialog({ open, onOpenChange, onOpenChat, onRequested }: SupportChannelDialogProps) {
  const metriche = useMetricheGuide();
  const { user, effectiveCompany, profile } = useAuth();
  const t = useT();
  const [mode, setMode] = useState<DialogMode>("channels");

  // AI chat state
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [aiInput, setAiInput] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [showEscalateButton, setShowEscalateButton] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Escalate form state
  const [ticketTitolo, setTicketTitolo] = useState("");
  const [ticketDescrizione, setTicketDescrizione] = useState("");
  const [ticketPriorita, setTicketPriorita] = useState<Priority>("normale");
  const [selected, setSelected] = useState<number[]>([]);
  const [preview, setPreview] = useState<TicketPreview | null>(null);
  const chatSession = useRef(0);
  const sending = useRef(false);
  const [escalating, setEscalating] = useState(false);
  const [createdTicketId, setCreatedTicketId] = useState<string | null>(null);

  // Callback form state (legacy)
  const [phone, setPhone] = useState("");
  const [preferredTime, setPreferredTime] = useState("");
  const [callbackSending, setCallbackSending] = useState(false);

  // Auto-scroll AI chat
  useEffect(() => {
    if (mode === "ai_chat") {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, mode]);

  const resetChat = () => {
    chatSession.current += 1;
    setMessages([]);
    setAiInput("");
    setAiLoading(false);
    setShowEscalateButton(false);
    setTicketTitolo("");
    setTicketDescrizione("");
    setTicketPriorita("normale");
    setSelected([]);
    setPreview(null);
    setCreatedTicketId(null);
  };

  const handleOpenChange = (v: boolean) => {
    if (sending.current) return;
    if (!v) {
      setMode("channels");
      resetChat();
      setPhone("");
      setPreferredTime("");
      setCallbackSending(false);
    }
    onOpenChange(v);
  };

  // ─── AI CHAT ──────────────────────────────────────────────────────────────
  const sendAiMessage = async () => {
    const trimmed = aiInput.trim();
    if (!trimmed || aiLoading) return;

    const session = chatSession.current;
    const newUserMsg: AiMessage = { role: "user", content: trimmed };
    const newConversation = [...messages, newUserMsg];
    setMessages(newConversation);
    setAiInput("");
    setAiLoading(true);

    try {
      const { data, error } = await supabase.functions.invoke("support-ai-chat", {
        body: { action: "chat", conversation: newConversation },
      });

      if (session !== chatSession.current) return;
      if (error) throw error;

      const aiReply: AiMessage = {
        role: "assistant",
        content: data?.reply ?? "Mi dispiace, non sono riuscito a rispondere. Riprova o apri un ticket diretto.",
      };
      setMessages((prev) => [...prev, aiReply]);

      // Mai ricopiare il testo della chat nei campi obbligatori del ticket.
      if (data?.suggest_escalation) {
        setShowEscalateButton(true);
        if (Object.hasOwn(PRIORITY_LABELS, data.suggested_priority)) setTicketPriorita(data.suggested_priority);
      }

    } catch {
      if (session !== chatSession.current) return;
      const errorMsg: AiMessage = {
        role: "assistant",
        content:
          "Mi dispiace, ho un problema tecnico. Vuoi aprire un ticket diretto al supporto?",
      };
      setMessages((prev) => [...prev, errorMsg]);
      setShowEscalateButton(true);
    } finally {
      if (session === chatSession.current) setAiLoading(false);
    }
  };

  const startAiChat = () => {
    resetChat();
    setMode("ai_chat");
    // Welcome message dell'AI
    setMessages([
      {
        role: "assistant",
        content:
          "Ciao 👋 Sono **Silvio Assistente Supporto**. Dimmi che problema stai avendo o cosa vuoi capire — proverò a risolvere subito. Se non basta, apriamo insieme un ticket al team.",
      },
    ]);
  };

  // ─── ESCALATE TICKET ──────────────────────────────────────────────────────
  const previewTicket = () => {
    if (!effectiveCompany?.id || !ticketTitolo.trim() || !ticketDescrizione.trim()) return;
    setPreview({
      action: "escalate",
      company_id: effectiveCompany.id,
      titolo: ticketTitolo.trim(),
      descrizione: ticketDescrizione.trim(),
      priorita: ticketPriorita,
      conversation: messages.flatMap(({ role, content }, index) =>
        selected.includes(index) ? [{ role, content, included: true as const }] : []),
    });
    setMode("ticket_preview");
  };

  const submitEscalation = async () => {
    if (!preview || sending.current) return;
    if (preview.company_id !== effectiveCompany?.id || profile?.company_id !== preview.company_id || profile.id !== user?.id) {
      toast.error(t("Controlla l’azienda selezionata e i permessi, poi riprova."), {
        action: { label: t("Apri chat supporto"), onClick: handleChatTeam },
      });
      return;
    }
    sending.current = true;
    setEscalating(true);
    try {
      const { data, error } = await supabase.functions.invoke("support-ai-chat", { body: preview });
      if (error) throw error;
      if (!data?.ticket_id) throw new Error("Missing ticket ID");
      resetChat();
      setCreatedTicketId(data.ticket_id);
      metriche?.registra("ticket");
      onRequested?.();
      setMode("ticket_success");
      toast.success(t("Ticket #{id} aperto al supporto", { id: data?.ticket_id ?? "" }));
    } catch {
      metriche?.registra("erroreTicket");
      toast.error(t("Errore nell'apertura del ticket. Riprova o usa la chat diretta."));
    } finally {
      sending.current = false;
      setEscalating(false);
    }
  };

  // ─── CALLBACK (legacy invariato) ──────────────────────────────────────────
  const handleEmail = () => {
    const subject = encodeURIComponent(`Richiesta assistenza - ${effectiveCompany?.name || ""}`);
    window.open(`mailto:${EMAIL_ASSISTENZA}?subject=${subject}`, "_blank");
    handleOpenChange(false);
  };

  const handleCallback = async () => {
    if (!phone.trim() || !user || !effectiveCompany) return;
    setCallbackSending(true);
    const message = `[RICHIAMATA] Telefono: ${phone.trim()}${preferredTime ? ` | Orario preferito: ${preferredTime}` : ""}`;
    const { error } = await supabase.from("support_messages").insert({
      company_id: effectiveCompany.id,
      sender_id: user.id,
      sender_role: "company",
      message,
    });
    if (error) {
      setCallbackSending(false);
      toast.error(t("Errore nell'invio del messaggio"));
      return;
    }
    metriche?.registra("richiamata");
    toast.success(t("Richiesta di richiamata inviata!"));
    setCallbackSending(false);
    handleOpenChange(false);
  };

  const handleChatTeam = () => {
    metriche?.registra("chat");
    handleOpenChange(false);
    onOpenChat();
  };

  // ─── RENDER ───────────────────────────────────────────────────────────────
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(
          "sm:max-w-md max-h-[90dvh] overflow-y-auto",
          mode === "ai_chat" && "sm:max-w-2xl lg:max-w-3xl max-h-[90dvh]",
          (mode === "escalate_form" || mode === "ticket_preview") && "sm:max-w-lg",
        )}
      >
        {mode === "channels" && <PassoGuida testi={{
          team: "Scegli Chat con il team per scrivere al supporto di Edilizia in Cloud.",
          telefono: "Seleziona Richiamata per indicare come contattarti.",
          ticket: "Apri Silvio Assistente AI. Evita password e dati riservati. Puoi scegliere quali messaggi condividere con il team.",
        }} />}
        {mode === "callback" && <PassoGuida testi={{ telefono: "Inserisci il numero e, se vuoi, l’orario. Premi Invia richiesta e attendi la conferma di invio." }} />}
        {mode === "ai_chat" && <PassoGuida testi={{ ticket: showEscalateButton
          ? "Se ti serve ancora aiuto, premi Apri ticket al supporto."
          : "Descrivi il problema. Se Silvio non propone il ticket, torna indietro e scegli Chat con il team."
        }} />}
        {mode === "escalate_form" && <PassoGuida testi={{ ticket: "Compila titolo e descrizione. Se vuoi, seleziona i messaggi da allegare e apri Anteprima." }} />}
        {mode === "ticket_preview" && <PassoGuida testi={{ ticket: "Controlla i dati e i messaggi scelti. Puoi modificarli o confermare con Apri ticket." }} />}
        {mode === "ticket_success" && <PassoGuida testi={{ ticket: "Conserva il numero del ticket. Puoi seguire la risposta in chat." }} />}
        {/* ─── MODE: channels ──────────────────────────────────────────── */}
        {mode === "channels" && (
          <>
            <DialogHeader>
              <DialogTitle>{t("Come possiamo aiutarti?")}</DialogTitle>
              <DialogDescription>
                {t("Scegli come ricevere assistenza per Edilizia in Cloud.")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <CercaPrimaDellaChat chiudi={() => handleOpenChange(false)} />
              {/* HERO: Silvio AI Assistant — featured */}
              <button
                type="button"
                onClick={startAiChat}
                className="w-full text-left rounded-xl border-2 border-primary/40 bg-primary/10 p-5 hover:border-primary hover:shadow-md transition-all relative overflow-hidden group"
              >
                <Badge className="absolute top-3 right-3 bg-primary text-primary-foreground text-[10px]">
                  {t("CONSIGLIATO")}
                </Badge>
                <div className="flex items-start gap-4">
                  <div className="p-3 rounded-xl bg-primary/15 group-hover:bg-primary/25 transition-colors">
                    <Sparkles className="h-6 w-6 text-primary" />
                  </div>
                  <div className="flex-1">
                    <p className="font-semibold text-base">{t("Silvio Assistente AI")}</p>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      {t("Descrivi il problema. Se Silvio propone un ticket, puoi controllarlo prima di inviarlo.")}
                    </p>
                    <div className="flex items-center gap-1.5 mt-2 text-xs text-primary font-medium">
                      <span>{t("Chatta ora")}</span>
                      <span className="group-hover:translate-x-0.5 transition-transform">→</span>
                    </div>
                  </div>
                </div>
              </button>

              {/* Altri canali — più piccoli, in colonna */}
              <p className="text-xs uppercase tracking-wide text-muted-foreground font-medium pt-2 px-1">
                {t("Oppure contattaci direttamente")}
              </p>

              <div className="grid gap-2">
                <button
                  type="button"
                  onClick={handleChatTeam}
                  className="flex items-center gap-3 rounded-lg border bg-card p-3 hover:bg-accent/50 transition-colors text-left"
                >
                  <div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900/30">
                    <MessageSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{t("Chat con il team")}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {t("Scrivi al team di Edilizia in Cloud")}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleEmail}
                  className="flex items-center gap-3 rounded-lg border bg-card p-3 hover:bg-accent/50 transition-colors text-left"
                >
                  <div className="p-2 rounded-lg bg-amber-100 dark:bg-amber-900/30">
                    <Mail className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{t("Email")}</p>
                    <p className="text-xs text-muted-foreground truncate">{EMAIL_ASSISTENZA}</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMode("callback")}
                  className="flex items-center gap-3 rounded-lg border bg-card p-3 hover:bg-accent/50 transition-colors text-left"
                >
                  <div className="p-2 rounded-lg bg-emerald-100 dark:bg-emerald-900/30">
                    <PhoneCall className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{t("Richiamata")}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {t("Indica il numero e l’orario che preferisci")}
                    </p>
                  </div>
                </button>
              </div>
            </div>
          </>
        )}

        {/* ─── MODE: ai_chat ──────────────────────────────────────────── */}
        {mode === "ai_chat" && (
          <>
            <DialogHeader>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  aria-label={t("Torna ai canali di assistenza")}
                  onClick={() => setMode("channels")}
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <div className="flex-1">
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <Sparkles className="h-4 w-4 text-primary" />
                    {t("Silvio Assistente AI")}
                  </DialogTitle>
                  <DialogDescription className="text-xs">
                    {t("Domanda libera. Se serve, escaliamo al team.")}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="flex flex-col h-[min(65dvh,640px)] min-h-0">
              <ScrollArea className="flex-1 pr-3 -mx-1 px-1">
                <div className="space-y-3 py-2">
                  {messages.map((m, i) => (
                    <div
                      key={i}
                      className={cn(
                        "flex gap-2",
                        m.role === "user" ? "justify-end" : "justify-start",
                      )}
                    >
                      {m.role === "assistant" && (
                        <div className="shrink-0 h-7 w-7 rounded-full bg-primary/15 flex items-center justify-center mt-0.5">
                          <Sparkles className="h-3.5 w-3.5 text-primary" />
                        </div>
                      )}
                      <div
                        className={cn(
                          "rounded-2xl px-3 py-2 text-sm max-w-[85%] whitespace-pre-wrap",
                          m.role === "user"
                            ? "bg-primary text-primary-foreground rounded-br-sm"
                            : "bg-muted rounded-bl-sm",
                        )}
                      >
                        {m.role === "assistant" ? <ChatMarkdown content={safeSupportMarkdown(m.content)} /> : m.content}
                      </div>
                    </div>
                  ))}
                  {aiLoading && (
                    <div className="flex gap-2">
                      <div className="shrink-0 h-7 w-7 rounded-full bg-primary/15 flex items-center justify-center mt-0.5">
                        <Sparkles className="h-3.5 w-3.5 text-primary animate-pulse" />
                      </div>
                      <div className="rounded-2xl rounded-bl-sm px-3 py-2 bg-muted">
                        <div className="flex gap-1">
                          <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40 animate-bounce" />
                          <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40 animate-bounce [animation-delay:0.15s]" />
                          <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40 animate-bounce [animation-delay:0.3s]" />
                        </div>
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </ScrollArea>

              {/* Input */}
              <div className="space-y-2 pt-3 border-t mt-2">
                {showEscalateButton && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full gap-2 border-amber-300 dark:border-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                    disabled={aiLoading}
                    onClick={() => setMode("escalate_form")}
                  >
                    <Ticket className="h-3.5 w-3.5" />
                    {t("Apri ticket al supporto")}
                  </Button>
                )}
                <div className="flex gap-2">
                  <Input
                    value={aiInput}
                    onChange={(e) => setAiInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        sendAiMessage();
                      }
                    }}
                    placeholder={t("Scrivi a Silvio...")}
                    disabled={aiLoading}
                  />
                  <Button
                    aria-label={t("Invia a Silvio")}
                    onClick={sendAiMessage}
                    disabled={!aiInput.trim() || aiLoading}
                    size="icon"
                    className="shrink-0"
                  >
                    {aiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}

        {/* ─── MODE: escalate_form ────────────────────────────────────── */}
        {mode === "escalate_form" && (
          <>
            <DialogHeader>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  aria-label={t("Torna a Silvio")}
                  onClick={() => setMode("ai_chat")}
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <div>
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <Ticket className="h-4 w-4 text-amber-600" />
                    {t("Apri ticket al supporto")}
                  </DialogTitle>
                  <DialogDescription className="text-xs">
                    {t("Scrivi una sintesi per il team. Prima di inviare potrai controllare il ticket.")}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="ticket-titolo" className="text-sm font-medium">
                  {t("Titolo *")}
                </Label>
                <Input
                  id="ticket-titolo"
                  value={ticketTitolo}
                  onChange={(e) => setTicketTitolo(e.target.value)}
                  placeholder={t("es. Errore caricamento fattura SDI")}
                  maxLength={120}
                />
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium">{t("Priorità")}</Label>
                <RadioGroup value={ticketPriorita} onValueChange={(v) => setTicketPriorita(v as Priority)}>
                  <div className="grid gap-1.5">
                    {(Object.entries(PRIORITY_LABELS) as Array<[Priority, typeof PRIORITY_LABELS[Priority]]>).map(
                      ([key, info]) => (
                        <label
                          key={key}
                          htmlFor={`prio-${key}`}
                          className={cn(
                            "flex items-center gap-3 rounded-md border p-2.5 cursor-pointer hover:bg-accent/50 transition-colors",
                            ticketPriorita === key && "border-primary bg-primary/5",
                          )}
                        >
                          <RadioGroupItem id={`prio-${key}`} value={key} />
                          <span className="text-base">{info.emoji}</span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium">{t(info.label)}</p>
                            <p className="text-xs text-muted-foreground">{t(info.description)}</p>
                          </div>
                        </label>
                      ),
                    )}
                  </div>
                </RadioGroup>
              </div>

              <div className="space-y-2">
                <Label htmlFor="ticket-descr" className="text-sm font-medium">
                  {t("Descrizione *")}
                </Label>
                <TestoCheCresce
                  id="ticket-descr"
                  value={ticketDescrizione}
                  onChange={(e) => setTicketDescrizione(e.target.value)}
                  placeholder={t("Spiega il problema con dettagli (modulo, schermata, errore visto...)")}
                  minRighe={4} maxAltezza={320}
                  maxLength={2000}
                />
                <p className="text-xs text-muted-foreground">
                  {t("{n}/2000 caratteri", { n: ticketDescrizione.length })}
                </p>
              </div>

              <fieldset className="space-y-2 rounded-lg border p-3">
                <legend className="px-1 text-sm font-medium">{t("Messaggi da allegare (facoltativi)")}</legend>
                <p className="text-xs text-muted-foreground">
                  {t("Condividerai solo i messaggi selezionati. Controlla anche le risposte che citano le tue domande.")}
                </p>
                <div className="max-h-52 divide-y overflow-y-auto">
                  {messages.map((message, index) => (
                    <label key={index} className="flex cursor-pointer items-start gap-2 py-2 text-sm">
                      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-primary"
                        checked={selected.includes(index)}
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          setSelected(prev => checked ? [...prev, index] : prev.filter(i => i !== index));
                        }}
                      />
                      <span className="min-w-0">
                        <strong className="block text-xs">{message.role === "user" ? t("Tu") : t("Silvio")}</strong>
                        <span className="whitespace-pre-wrap break-words">{message.content}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span aria-live="polite">{t("Messaggi selezionati ({n})", { n: selected.length })}</span>
                  {selected.length > 0 && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setSelected([])}>
                      {t("Escludi tutti")}
                    </Button>
                  )}
                </div>
              </fieldset>
              <div className="flex gap-2 pt-2">
                <Button variant="outline" className="flex-1" onClick={() => setMode("ai_chat")}>
                  {t("Torna alla chat")}
                </Button>
                <Button className="flex-1" onClick={previewTicket}
                  disabled={!effectiveCompany?.id || !ticketTitolo.trim() || !ticketDescrizione.trim()}>
                  {t("Anteprima")}
                </Button>
              </div>
            </div>
          </>
        )}

        {mode === "ticket_preview" && preview && (
          <>
            <DialogHeader>
              <DialogTitle>{t("Anteprima del ticket")}</DialogTitle>
              <DialogDescription>
                {t("Il team di Edilizia in Cloud vedrà il tuo nome, l’azienda e i dati seguenti.")}
              </DialogDescription>
            </DialogHeader>
            <div className="min-w-0 space-y-3 break-words text-sm">
              <dl className="space-y-2">
                <div><dt className="font-medium">{t("Azienda")}</dt><dd>{effectiveCompany?.name}</dd></div>
                <div><dt className="font-medium">{t("Titolo")}</dt><dd>{preview.titolo}</dd></div>
                <div><dt className="font-medium">{t("Priorità")}</dt><dd>{t(PRIORITY_LABELS[preview.priorita].label)}</dd></div>
                <div><dt className="font-medium">{t("Descrizione")}</dt><dd className="whitespace-pre-wrap">{preview.descrizione}</dd></div>
              </dl>
              <div className="rounded-lg border p-3">
                {preview.conversation.length === 0 ? t("Nessun messaggio della chat allegato.") : (
                  <>
                    <h3 className="font-medium">{t("Messaggi allegati ({n})", { n: preview.conversation.length })}</h3>
                    <ul className="divide-y">
                      {preview.conversation.map((message, index) => (
                        <li key={index} className="py-2">
                          <strong className="block text-xs">{message.role === "user" ? t("Tu") : t("Silvio")}</strong>
                          <p className="whitespace-pre-wrap">{message.content}</p>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" disabled={escalating} onClick={() => {
                setPreview(null);
                setMode("escalate_form");
              }}>
                {t("Modifica")}
              </Button>
              <Button className="flex-1 gap-2" onClick={submitEscalation} disabled={escalating}>
                {escalating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ticket className="h-4 w-4" />}
                {escalating ? t("Apertura...") : t("Apri ticket")}
              </Button>
            </div>
          </>
        )}

        {/* ─── MODE: callback (legacy) ────────────────────────────────── */}
        {mode === "callback" && (
          <>
            <DialogHeader>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  aria-label={t("Torna ai canali di assistenza")}
                  onClick={() => setMode("channels")}
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <div>
                  <DialogTitle className="text-base">{t("Richiedi richiamata")}</DialogTitle>
                  <DialogDescription className="text-xs">
                    {t("Ti contattiamo noi all'orario indicato")}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-4">
              <div className="space-y-2">
                <Label className="text-sm font-medium">{t("Numero di telefono *")}</Label>
                <Input
                  placeholder="+39 333 1234567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-sm font-medium">{t("Orario preferito")}</Label>
                <Input
                  placeholder={t("es. 10:00 - 12:00")}
                  value={preferredTime}
                  onChange={(e) => setPreferredTime(e.target.value)}
                />
              </div>
              <div className="flex gap-2 pt-2">
                <Button variant="outline" className="flex-1" onClick={() => setMode("channels")}>
                  {t("Indietro")}
                </Button>
                <Button
                  className="flex-1"
                  onClick={handleCallback}
                  disabled={!phone.trim() || callbackSending}
                >
                  {callbackSending ? t("Invio...") : t("Invia richiesta")}
                </Button>
              </div>
            </div>
          </>
        )}

        {/* ─── MODE: ticket_success ───────────────────────────────────── */}
        {mode === "ticket_success" && (
          <>
            <DialogHeader>
              <DialogTitle className="sr-only">{t("Ticket aperto")}</DialogTitle>
              <DialogDescription className="sr-only">{t("Conferma apertura ticket al supporto")}</DialogDescription>
            </DialogHeader>

            <div className="flex flex-col items-center text-center py-4 space-y-4">
              <div className="h-14 w-14 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <p className="text-lg font-semibold">{t("Ticket aperto!")}</p>
                {createdTicketId && (
                  <p className="text-sm text-muted-foreground mt-1">
                    {t("Numero:")} <span className="font-mono font-medium">#{createdTicketId}</span>
                  </p>
                )}
              </div>
              <div className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground border w-full">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-left">
                    {t("Il team ha ricevuto il ticket. Segui la risposta nella chat di supporto.")}
                  </div>
                </div>
              </div>
              <div className="flex gap-2 w-full pt-2">
                <Button variant="outline" className="flex-1" onClick={() => handleOpenChange(false)}>
                  {t("Chiudi")}
                </Button>
                <Button className="flex-1 gap-2" onClick={handleChatTeam}>
                  <MessageSquare className="h-4 w-4" />
                  {t("Apri chat supporto")}
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default SupportChannelDialog;
