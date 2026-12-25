/**
 * AdsBotChatPanel — il consulente della Pubblicità.
 *
 * Patterns:
 *   • Si apre da «Chiedi un consiglio» nella testata: la bolla copriva i pulsanti delle campagne (25/12/2026)
 *   • Espande in card 380x560px con chat history scrollable + textarea
 *   • Quick suggestions cliccabili
 *   • Action buttons (apri wizard / apri settings)
 *   • Context-aware: riceve campaign_id + wizard_step da AdsManagerBeta
 */
import { useState, useRef, useEffect, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bot,
  Send,
  Trash2,
  X,
  Loader2,
  MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useAdsBot, type AdsBotContext } from "@/hooks/useAdsBot";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  companyId: string | undefined;
  context?: AdsBotContext;
  aperto: boolean;
  onAperto: (aperto: boolean) => void;
}

export function AdsBotChatPanel({ companyId, context, aperto: isOpen, onAperto: setIsOpen }: Props) {
  const t = useT();
  const navigate = useNavigate();
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { messages, isLoading, sendMessage, clear } = useAdsBot(companyId);

  // Autoscroll a fondo conversazione
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen]);

  // Focus textarea quando si apre
  useEffect(() => {
    if (isOpen && textareaRef.current) {
      setTimeout(() => textareaRef.current?.focus(), 100);
    }
  }, [isOpen]);

  const handleSend = () => {
    if (!input.trim() || isLoading) return;
    void sendMessage(input, context);
    setInput("");
  };

  const handleKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleAction = (action: { type: string; url?: string }) => {
    if (action.url) {
      if (action.url.startsWith("http")) {
        window.open(action.url, "_blank", "noopener");
      } else {
        navigate(action.url);
      }
      return;
    }
    if (action.type === "open_wizard") {
      navigate("/azienda/marketing/pubblicita?mode=guidata");
      setIsOpen(false);
    } else if (action.type === "open_settings") {
      navigate("/azienda/marketing/pubblicita?tab=impostazioni");
      setIsOpen(false);
    }
  };

  if (!companyId) return null;

  return (
    <>
      {/* PANEL */}
      {isOpen && (
        <Card className="fixed bottom-5 right-5 z-40 flex h-[560px] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden shadow-lg">
          {/* Header */}
          <div className="flex items-center justify-between border-b px-3 py-2.5">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold leading-tight">{t("Consulente pubblicità")}</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("Pulisci conversazione")}
                className="h-8 w-8"
                onClick={() => {
                  if (confirm(t("Vuoi davvero cancellare tutta la conversazione?"))) clear();
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("Chiudi")}
                className="h-8 w-8"
                onClick={() => setIsOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Messages */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto bg-muted/30 p-3"
          >
            {messages.length === 0 ? (
              <div className="flex h-full items-center justify-center text-center">
                <div>
                  <MessageSquare className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">{t("Chiedi quello che vuoi sulla pubblicità")}</p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {messages.map((m) => (
                  <MessageBubble
                    key={m.id}
                    message={m}
                    onSuggestionClick={(s) => {
                      setInput(s);
                      textareaRef.current?.focus();
                    }}
                    onActionClick={handleAction}
                  />
                ))}
                {isLoading && (
                  <div className="flex items-center gap-2 rounded-2xl bg-card px-3 py-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {t("Sto pensando…")}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Input */}
          <div className="border-t p-2">
            <div className="flex items-end gap-2">
              <Textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKey}
                placeholder={t("Chiedi consigli, spiegazioni, errori...")}
                rows={1}
                disabled={isLoading}
                className="min-h-[40px] resize-none text-sm"
              />
              <Button
                onClick={handleSend}
                disabled={!input.trim() || isLoading}
                size="icon"
                aria-label={t("Invia")}
                className="shrink-0"
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("Invio per mandare, Maiuscole+Invio per andare a capo")}
            </p>
          </div>
        </Card>
      )}
    </>
  );
}

function MessageBubble({
  message,
  onSuggestionClick,
  onActionClick,
}: {
  message: ReturnType<typeof useAdsBot>["messages"][number];
  onSuggestionClick: (text: string) => void;
  onActionClick: (action: { type: string; url?: string }) => void;
}) {
  const isUser = message.role === "user";
  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] space-y-2",
          isUser ? "items-end" : "items-start",
        )}
      >
        <div
          className={cn(
            "rounded-2xl px-3 py-2 text-sm leading-relaxed",
            isUser
              ? "rounded-tr-sm bg-orange-500 text-white"
              : "rounded-tl-sm border bg-card",
          )}
        >
          <p className="whitespace-pre-wrap">{message.content}</p>
        </div>

        {/* Suggested follow-ups */}
        {!isUser && message.suggestions && message.suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {message.suggestions.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onSuggestionClick(s)}
                className="rounded-full border px-2.5 py-1 text-left text-xs hover:bg-muted"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {/* Action buttons */}
        {!isUser && message.actions && message.actions.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {message.actions.map((a, i) => (
              <Button
                key={i}
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => onActionClick(a)}
              >
                {a.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
