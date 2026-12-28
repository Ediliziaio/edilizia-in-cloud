import { CercaPrimaDellaChat, PassoGuida } from "@/components/guide/Guide";
import { ThreadDesk } from "@/components/admin/support/ThreadDesk";
import { supportTicketDetails } from "@/components/admin/support/supportInbox";
import { SupportMessageBody } from "@/components/SupportMeeting";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Send } from "lucide-react";
import { format } from "date-fns";

import { toast } from "sonner";
import { logger } from "@/utils/logger";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface SupportMessage {
  id: string;
  company_id: string;
  sender_id: string;
  sender_role: string;
  message: string;
  created_at: string;
}

interface SupportChatSheetProps {
  initialId?: string;
  onRequested?: () => void;
  onRead?: (date: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SupportChatSheet({ initialId, open, onOpenChange, onRead, onRequested }: SupportChatSheetProps) {
  const t = useT();
  const { user, effectiveCompany } = useAuth();
  const [threads, setThreads] = useState(!!initialId);
  const inFlight = useRef(false);
  const [newMessage, setNewMessage] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const companyId = effectiveCompany?.id;

  const chat = useInfiniteQuery({
    queryKey: ["company-support-chat", companyId, user?.id],
    enabled: open && !threads && !!companyId && !!user,
    initialPageParam: null as Pick<SupportMessage, "created_at" | "id"> | null,
    queryFn: async ({ pageParam, signal }) => {
      let q = supabase.from("support_messages")
        .select("id,company_id,sender_id,sender_role,message,created_at")
        .eq("company_id", companyId!)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
      if (pageParam) q = q.or(`created_at.lt.${pageParam.created_at},and(created_at.eq.${pageParam.created_at},id.lt.${pageParam.id})`);
      const { data, error } = await q.abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as SupportMessage[];
    },
    getNextPageParam: page => page.length === 50 ? page.at(-1) : undefined,
  });
  const messages = chat.data?.pages.flat().reverse() ?? [];
  const latest = messages.at(-1);
  const { refetch } = chat;
  useEffect(() => {
    if (!open || threads || !companyId) return;
    const channel = supabase.channel("support-messages-" + companyId)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages",
        filter: `company_id=eq.${companyId}` }, ({ new: row }) => {
        if (row.company_id === companyId && row.sender_id !== user?.id) void refetch();
      }).subscribe(status => { if (status === "SUBSCRIBED") void refetch(); });
    return () => { void supabase.removeChannel(channel); };
  }, [open, threads, companyId, user?.id, refetch]);
  useEffect(() => {
    if (!open || !latest || !bottomRef.current) return;
    const target = bottomRef.current;
    target.scrollIntoView({ block: "nearest" });
    let visible = false;
    const read = () => {
      if (visible && document.visibilityState === "visible") onRead?.(latest.created_at);
    };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; read(); });
    observer.observe(target);
    document.addEventListener("visibilitychange", read);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", read); };
  }, [open, latest, onRead, threads]);

  const handleSend = async () => {
    if (inFlight.current || !newMessage.trim() || !user || !companyId) return;

    inFlight.current = true;
    setSending(true);
    try {
      const { error } = await supabase.from("support_messages").insert({
        company_id: companyId,
        sender_id: user.id,
        sender_role: "company",
        message: newMessage.trim(),
      });
      if (error) {
        logger.error("Error sending message:", error);
        toast.error(t("Errore nell'invio del messaggio"));
        return;
      }
      onRequested?.();
      setNewMessage(current => current === newMessage ? "" : current);
      void refetch();
    } catch (err) {
      logger.error("Error sending message:", err);
      toast.error(t("Errore nell'invio del messaggio"));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col p-0 sm:max-w-md">
        <SheetHeader className="px-6 pt-6 pb-4 border-b">
          <SheetTitle>{t("Assistenza")}</SheetTitle>
          <SheetDescription>{t("Chat con il supporto")}</SheetDescription>
        </SheetHeader>
        <div className="px-3 pt-3"><CercaPrimaDellaChat chiudi={() => onOpenChange(false)} /></div>
        <PassoGuida testi={{ team: threads
          ? "Seleziona Chat generale per scrivere al team. Per seguire una richiesta già aperta, selezionala qui."
          : "Scrivi il problema e premi Invia. Verifica che il messaggio compaia nella chat." }} />

        <div className="flex flex-wrap gap-1 px-3" role="group" aria-label="Conversazioni">
          <Button size="sm" variant={!threads ? "default" : "outline"} aria-pressed={!threads} onClick={() => setThreads(false)}>Chat generale</Button>
          <Button size="sm" variant={threads ? "default" : "outline"} aria-pressed={threads} onClick={() => setThreads(true)}>Richieste</Button>
        </div>
        {threads && companyId ? <ThreadDesk initialId={initialId} companyId={companyId} key={companyId + user?.id} onRequested={onRequested} /> : <>
        {chat.isLoading ? (
          <div className="flex-1 p-6 space-y-4">
            <Skeleton className="h-12 w-3/4" />
            <Skeleton className="h-12 w-1/2 ml-auto" />
            <Skeleton className="h-12 w-2/3" />
          </div>
        ) : (
          <ScrollArea className="min-h-0 flex-1">
            <div className="p-4 space-y-3">
              {chat.isError ? <Button variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
                : chat.hasNextPage && <Button variant="outline" disabled={chat.isFetching} onClick={() => void chat.fetchNextPage()}>{t("Mostra altre")}</Button>}
              {messages.length === 0 && !chat.isError ? (
                <p className="text-center text-muted-foreground text-sm py-8">
                  {t("Scrivi un messaggio per iniziare la conversazione")}
                </p>
              ) : (
                messages.map((msg) => {
                  const isCompany = msg.sender_role === "company";
                  const ticket = isCompany ? supportTicketDetails(msg.message) : null;
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isCompany ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                          isCompany
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-foreground"
                        }`}
                      >
                        {ticket ? <>
                          <strong>{ticket.code} · {ticket.title}</strong>
                          <SupportMessageBody text={ticket.description} />
                          {ticket.transcript && <details className="mt-2 text-xs"><summary className="cursor-pointer">Silvio AI</summary><p className="whitespace-pre-wrap">{ticket.transcript}</p></details>}
                        </> : <SupportMessageBody text={msg.message} />}
                        <p
                          className={`text-xs mt-1 ${
                            isCompany ? "text-primary-foreground/70" : "text-muted-foreground"
                          }`}
                        >
                          {format(new Date(msg.created_at), "dd MMM · HH:mm", { locale: dateFnsCampo() })}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div className="h-px" ref={bottomRef} />
            </div>
          </ScrollArea>
        )}

        <div className="border-t p-4 flex gap-2">
          <TestoCheCresce
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("Scrivi un messaggio...")}
            className="min-h-[44px]"
            minRighe={1} maxAltezza={200}
          />
          <Button
            aria-label={t("Invia")} size="icon"
            onClick={handleSend}
            disabled={!newMessage.trim() || sending}
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
        </>}
      </SheetContent>
    </Sheet>
  );
}

export default SupportChatSheet;
