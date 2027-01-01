import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import { useState, useRef, useEffect, useLayoutEffect, type ReactNode } from "react";
import { riduciFoto } from "@/lib/commesse/riduciFoto";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { useToast } from "@/hooks/use-toast";
import { Send, Loader2, User, Paperclip, X, FileText, Image as ImageIcon, MessageSquare, Sparkles, BookOpen } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { formatDateTime } from "@/lib/formatters";
import type { TicketMessage } from "@/types/tickets";
import { useIsMobile } from "@/hooks/use-mobile";
import { LinkAllegatoTicket } from "./LinkAllegatoTicket";
import { TICKET_ATTACHMENTS_BUCKET } from "@/lib/tickets/allegato";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ACCEPTED_TYPES = "image/*,.pdf,.doc,.docx,.xls,.xlsx";

interface TicketChatProps {
  ticketId: string;
  messages: TicketMessage[];
  olderMessages?: {
    load: () => Promise<unknown>;
    loading: boolean;
    refreshing: boolean;
    error: boolean;
  };
  customerId?: string;
  disabled?: boolean;
  disabledMessage?: string;
  invalidateKeys?: ReadonlyArray<readonly string[]>;
  height?: string;
}

/** Pulsante-icona della toolbar del composer (allega / bozza AI / KB). */
function ToolbarIconButton({
  icon,
  tooltip,
  onClick,
  disabled,
  loading,
  className,
}: {
  icon: ReactNode;
  tooltip: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={`tap-compact flex-shrink-0 h-auto max-sm:h-8 max-sm:w-8 ${className ?? ""}`}
            onClick={onClick}
            disabled={disabled}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function TicketChat({
  ticketId,
  messages,
  olderMessages,
  customerId: _customerId,
  disabled = false,
  disabledMessage,
  invalidateKeys = [],
  height = "calc(100vh - 400px)",
}: TicketChatProps) {
  const t = useT();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const messageListRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const previousLastMessage = useRef<string | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isMobile = useIsMobile();
  const [newMessage, setNewMessage] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [aiDrafting, setAiDrafting] = useState(false);
  const [kbLoading, setKbLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragCounter = useRef(0);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current++;
    if (e.dataTransfer.types.includes("Files")) setIsDragging(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current--;
    if (dragCounter.current === 0) setIsDragging(false);
  };
  const handleDragOver = (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); };
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounter.current = 0;
    const originale = e.dataTransfer.files?.[0];
    if (!originale) return;
    const { file } = await riduciFoto(originale);
    if (file.size > MAX_FILE_SIZE) {
      toast({ title: t("File troppo grande"), description: t("La dimensione massima consentita è 10MB."), variant: "destructive" });
      return;
    }
    setSelectedFile(file);
  };

  const lastMessageId = messages.at(-1)?.id;
  useLayoutEffect(() => {
    const list = messageListRef.current;
    if (!list) return;
    // Il browser mantiene l'ancoraggio sul messaggio visibile mentre si apre lo storico.
    if (previousLastMessage.current !== lastMessageId && followLatest.current) list.scrollTop = list.scrollHeight;
    previousLastMessage.current = lastMessageId;
  }, [lastMessageId]);

  useEffect(() => {
    const channel = supabase
      .channel(`ticket-messages-${ticketId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "ticket_messages",
          filter: `ticket_id=eq.${ticketId}`,
        },
        () => {
          invalidateKeys.forEach((key) =>
            queryClient.invalidateQueries({ queryKey: key })
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [ticketId, queryClient, invalidateKeys]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const originale = e.target.files?.[0];
    if (!originale) return;
    // Le foto del telefono si alleggeriscono prima di controllare il peso.
    const { file } = await riduciFoto(originale);
    if (file.size > MAX_FILE_SIZE) {
      toast({
        title: t("File troppo grande"),
        description: t("La dimensione massima consentita è 10MB."),
        variant: "destructive",
      });
      return;
    }
    setSelectedFile(file);
    // Reset input so same file can be re-selected
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const uploadFile = async (file: File): Promise<string | null> => {
    if (file.size > MAX_FILE_SIZE) {
      throw new Error(t("La dimensione massima consentita è 10MB."));
    }
    const path = `${ticketId}/${crypto.randomUUID()}-${file.name}`;
    const { error } = await supabase.storage
      .from(TICKET_ATTACHMENTS_BUCKET)
      .upload(path, file, { contentType: file.type });
    if (error) throw error;

    return path;
  };

  const sendMessageMutation = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error(t("Sessione non valida. Ricarica la pagina e riprova."));
      setUploading(true);
      let attachmentUrl: string | null = null;

      if (selectedFile) {
        attachmentUrl = await uploadFile(selectedFile);
      }

      const insertData: {
        ticket_id: string;
        sender_id: string;
        message: string;
        attachment_url?: string;
      } = {
        ticket_id: ticketId,
        sender_id: user.id,
        message: newMessage.trim() || (selectedFile ? `📎 ${selectedFile.name}` : ""),
      };

      if (attachmentUrl) {
        insertData.attachment_url = attachmentUrl;
      }

      const { error } = await supabase
        .from("ticket_messages")
        .insert(insertData);
      if (error) throw error;
    },
    onSuccess: () => {
      followLatest.current = true;
      setNewMessage("");
      setSelectedFile(null);
      setUploading(false);
      invalidateKeys.forEach((key) =>
        queryClient.invalidateQueries({ queryKey: key })
      );
    },
    onError: (err: Error) => {
      setUploading(false);
      toast({
        title: t("Errore"),
        description: err.message || t("Impossibile inviare il messaggio. Riprova."),
        variant: "destructive",
      });
    },
  });

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() && !selectedFile) return;
    sendMessageMutation.mutate();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if ((newMessage.trim() || selectedFile) && !sendMessageMutation.isPending) {
        sendMessageMutation.mutate();
      }
    }
  };

  // Bozza risposta AI: usa support-ai-chat per suggerire la prossima risposta
  // dell'operatore a partire dalla conversazione del ticket.
  const handleAiDraft = async () => {
    if (aiDrafting || messages.length === 0) return;
    setAiDrafting(true);
    try {
      const conversation = messages.map((m) => ({
        role: m.sender_id === user?.id ? "assistant" : "user",
        content: m.message,
      }));
      const { data, error } = await supabase.functions.invoke("support-ai-chat", {
        body: { action: "chat", conversation },
      });
      if (error) throw error;
      const draft = (data?.reply ?? "").trim();
      if (!draft) {
        toast({
          title: t("Nessuna bozza"),
          description: t("L'AI non ha prodotto una risposta. Riprova."),
          variant: "destructive",
        });
        return;
      }
      setNewMessage(draft);
      toast({ title: t("Bozza generata"), description: t("Rivedi e modifica prima di inviare.") });
    } catch (err) {
      toast({
        title: t("Errore AI"),
        description: err instanceof Error ? err.message : t("Impossibile generare la bozza."),
        variant: "destructive",
      });
    } finally {
      setAiDrafting(false);
    }
  };

  // Knowledge Base: cerca nella KB (silvio-kb-search) l'articolo più pertinente
  // alla domanda del cliente e lo inserisce nella risposta.
  const handleKbLookup = async () => {
    if (kbLoading) return;
    let lastCustomer: TicketMessage | undefined;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].sender_id !== user?.id) {
        lastCustomer = messages[i];
        break;
      }
    }
    const query = (newMessage.trim() || lastCustomer?.message || "").trim();
    if (query.length < 3) {
      toast({
        title: t("Niente da cercare"),
        description: t("Scrivi una domanda o attendi un messaggio del cliente."),
        variant: "destructive",
      });
      return;
    }
    setKbLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("silvio-kb-search", {
        body: { query, top_k: 3 },
      });
      if (error) throw error;
      const results = (data?.results ?? []) as Array<{ title?: string; content?: string }>;
      if (!results.length) {
        toast({ title: t("Nessun articolo trovato"), description: t("La Knowledge Base non ha risposte pertinenti.") });
        return;
      }
      const top = results[0];
      const snippet = `📚 ${top.title ?? "Articolo KB"}\n\n${(top.content ?? "").trim()}`;
      setNewMessage((prev) => (prev.trim() ? `${prev}\n\n${snippet}` : snippet));
      toast({
        title: t("Articolo KB inserito"),
        description:
          results.length > 1
            ? t("{n} articoli trovati: inserito il più pertinente.", { n: results.length })
            : t("Inserito nella risposta."),
      });
    } catch (err) {
      toast({
        title: t("Errore KB"),
        description: err instanceof Error ? err.message : t("Ricerca KB non riuscita."),
        variant: "destructive",
      });
    } finally {
      setKbLoading(false);
    }
  };


  return (
    <Card
      className="flex flex-col relative"
      style={{ height, minHeight: height === "auto" ? undefined : "300px" }}
      onDragEnter={disabled ? undefined : handleDragEnter}
      onDragLeave={disabled ? undefined : handleDragLeave}
      onDragOver={disabled ? undefined : handleDragOver}
      onDrop={disabled ? undefined : handleDrop}
    >
      {isDragging && (
        <div className="area-caricamento-sopra pointer-events-none absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-primary bg-background/90 backdrop-blur-sm">
          <FogliCaricamento />
          <p className="text-sm font-medium text-primary">{t("Rilascia per allegare")}</p>
        </div>
      )}
      <CardHeader className="border-b flex-shrink-0 p-4 max-sm:px-3 max-sm:py-2.5">
        <CardTitle className="text-lg max-sm:text-sm">{t("Conversazione")}</CardTitle>
      </CardHeader>
      <CardContent
        ref={messageListRef}
        className="flex-1 overflow-y-auto p-4 space-y-4"
        onScroll={({ currentTarget }) => {
          followLatest.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 80;
        }}
      >
        {olderMessages && (
          <div className="flex flex-col items-center gap-1 [overflow-anchor:none]">
            <Button size="sm" variant="outline" disabled={olderMessages.refreshing}
                    onClick={() => void olderMessages.load()}>
              {olderMessages.loading ? t("Caricamento…") : olderMessages.error ? t("Riprova a caricare") : t("Carica messaggi precedenti")}
            </Button>
            {olderMessages.error && <p role="alert" className="text-xs text-destructive">{t("Impossibile caricare i messaggi precedenti.")}</p>}
          </div>
        )}
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center text-center py-5 max-sm:py-1">
            <MessageSquare className="h-8 w-8 text-muted-foreground/40 mb-2 max-sm:hidden" />
            <p className="text-sm font-medium text-muted-foreground max-sm:text-xs max-sm:font-normal">{t("Nessun messaggio")}</p>
            <p className="text-xs text-muted-foreground/70 mt-1 max-sm:hidden">{t("Scrivi il primo messaggio per iniziare la conversazione.")}</p>
          </div>
        )}
        {messages.map((msg) => {
          const isSelf = msg.sender_id === user?.id;
          const senderName = msg.sender
            ? `${msg.sender.first_name} ${msg.sender.last_name}`
            : "Utente";

          return (
            <div
              key={msg.id}
              className={`flex ${isSelf ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-lg p-3 ${
                  isSelf
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted"
                }`}
              >
                {!isSelf && (
                  <div className="flex items-center gap-1 mb-1">
                    <User className="h-3 w-3" />
                    <span className="text-xs font-medium">{senderName}</span>
                  </div>
                )}
                <p className="text-sm whitespace-pre-wrap">{msg.message}</p>
                {msg.attachment_url && (
                  <LinkAllegatoTicket ticketId={ticketId} riferimento={msg.attachment_url} inChat
                    className={`mt-2 px-3 py-2 ${isSelf ? "bg-primary-foreground/10 hover:bg-primary-foreground/20" : "bg-muted-foreground/10 hover:bg-muted-foreground/20"}`} />
                )}
                <p
                  className={`text-xs mt-1 ${
                    isSelf
                      ? "text-primary-foreground/70"
                      : "text-muted-foreground"
                  }`}
                >
                  {formatDateTime(msg.created_at)}
                </p>
              </div>
            </div>
          );
        })}
      </CardContent>

      {disabled ? (
        disabledMessage && (
          <div className="border-t p-4 text-center text-sm text-muted-foreground">
            {disabledMessage}
          </div>
        )
      ) : (
        <div className="border-t p-4 flex-shrink-0 max-sm:p-2">
          {selectedFile && (
            <div className="flex items-center gap-2 mb-2 px-3 py-2 bg-muted rounded-md text-sm">
              {selectedFile.type.startsWith("image/") ? (
                <ImageIcon className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              ) : (
                <FileText className="h-4 w-4 text-muted-foreground flex-shrink-0" />
              )}
              <span className="truncate flex-1">{selectedFile.name}</span>
              <span className="text-xs text-muted-foreground flex-shrink-0">
                {(selectedFile.size / 1024 / 1024).toFixed(1)}MB
              </span>
              <Button aria-label={t("Rimuovi")}
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 flex-shrink-0"
                onClick={() => setSelectedFile(null)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
          {/* Mobile: una barra sola, arrotondata: graffetta, bozza AI, testo che
              prende tutto lo spazio, invio. Prima tre icone da 44px lasciavano
              al testo 100px e il segnaposto andava su tre righe. */}
          <form onSubmit={handleSend} className="flex gap-2 max-sm:items-center max-sm:gap-0.5 max-sm:rounded-3xl max-sm:border max-sm:bg-background max-sm:py-1 max-sm:pl-1 max-sm:pr-1">
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_TYPES}
              className="hidden"
              onChange={handleFileSelect}
            />
            <ToolbarIconButton
              icon={<Paperclip className="h-4 w-4" />}
              tooltip={t("Allega file (max 10MB)")}
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            />
            <ToolbarIconButton
              icon={<Sparkles className="h-4 w-4" />}
              loading={aiDrafting}
              tooltip={
                messages.length === 0
                  ? t("Bozza AI disponibile dopo il primo messaggio")
                  : t("Genera bozza risposta con AI")
              }
              onClick={handleAiDraft}
              disabled={aiDrafting || uploading || messages.length === 0}
              className="text-violet-600 hover:text-violet-700 dark:text-violet-400"
            />
            {!isMobile && (
              <ToolbarIconButton
                icon={<BookOpen className="h-4 w-4" />}
                loading={kbLoading}
                tooltip={t("Cerca in Knowledge Base e inserisci")}
                onClick={handleKbLookup}
                disabled={kbLoading || uploading}
                className="text-sky-600 hover:text-sky-700 dark:text-sky-400"
              />
            )}
            <TestoCheCresce
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={isMobile ? t("Scrivi un messaggio") : t("Scrivi un messaggio... (Enter per inviare, Shift+Enter per a capo)")}
              minRighe={isMobile ? 1 : 2} maxAltezza={200}
              maxLength={2000}
              className="max-sm:min-h-[36px] max-sm:border-0 max-sm:px-2 max-sm:py-2 max-sm:shadow-none max-sm:focus-visible:ring-0 max-sm:focus-visible:ring-offset-0"
            />
            <Button
              type="submit"
              size="icon"
              aria-label={t("Invia messaggio")}
              disabled={(!newMessage.trim() && !selectedFile) || sendMessageMutation.isPending || uploading}
              className="tap-compact flex-shrink-0 h-auto max-sm:h-9 max-sm:w-9 max-sm:rounded-full"
            >
              {sendMessageMutation.isPending || uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </form>
        </div>
      )}
    </Card>
  );
}
