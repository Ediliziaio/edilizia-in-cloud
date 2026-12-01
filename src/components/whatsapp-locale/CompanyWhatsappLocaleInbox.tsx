import { useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  companyWaInvoke,
  type CompanyWaMessage,
  useCompanyWhatsappLocale,
} from "@/hooks/useCompanyWhatsappLocale";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
const MESSAGE_STATE: Record<string, string> = {
  received: "Ricevuto", sending: "Invio in corso", sent: "Accettato dal provider",
  delivered: "Consegnato", read: "Letto", failed: "Non inviato", unknown: "Esito da verificare",
};
export default function CompanyWhatsappLocaleInbox(
  { companyId, canSend = false }: { companyId: string; canSend?: boolean },
) {
  const state = useCompanyWhatsappLocale(companyId);
  type Cursor = { before: string; before_id: string };
  type Page<T> = { next_cursor: Cursor | null } & T;
  type Thread = Pick<
    CompanyWaMessage,
    | "id"
    | "session_id"
    | "chat_id"
    | "contact_id"
    | "body"
    | "direction"
    | "status"
    | "created_at"
  >;
  const q = useInfiniteQuery({
    queryKey: ["company-openwa-threads", companyId],
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) =>
      companyWaInvoke<Page<{ threads: Thread[] }>>("threads", companyId, {
        ...pageParam,
        limit: 50,
      }),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: 10000,
    retry: false,
  });
  const [chat, setChat] = useState(""),
    [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    [file, setFile] = useState<File | null>(null);
  const requestId = useRef<string | null>(null);
  const activeChat = useRef("");
  const draftVersion = useRef(0);
  const sending = useRef(false);
  const threadRows = q.data?.pages.flatMap((page) => page.threads) ?? [];
  const chats = [
    ...new Set(
      q.data?.pages.flatMap((page) => page.threads).map((thread) =>
        `${thread.session_id}|${thread.chat_id}`
      ) ?? [],
    ),
  ];
  const [sessionId, chatId] = chat.split("|");
  const history = useInfiniteQuery({
    queryKey: ["company-openwa-thread-messages", companyId, sessionId, chatId],
    enabled: !!chat,
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) =>
      companyWaInvoke<Page<{ messages: CompanyWaMessage[] }>>(
        "thread_messages",
        companyId,
        { session_id: sessionId, chat_id: chatId, ...pageParam, limit: 50 },
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: 10000,
    retry: false,
  });
  const selected = [
    ...new Map(
      history.data?.pages.flatMap((page) => page.messages).map(
        (message) => [message.id, message],
      ) ?? [],
    ).values(),
  ];
  const connected = state.data?.enabled && !state.data.suspended &&
    state.data.sessions.some((s) =>
      s.id === sessionId && s.state === "connected"
    );
  const canReply = canSend && connected &&
    /^\d+@c\.us$/.test(chatId ?? "");
  const send = async () => {
    if (!canReply || sending.current || (!text.trim() && !file)) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    const request = {
      id: requestId.current,
      chat,
      version: draftVersion.current,
    };
    setBusy(true);
    try {
      let media_base64: string | undefined;
      if (file) {
        if (file.size > 8_000_000) {
          throw new Error("Allegato troppo grande: massimo 8 MB.");
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        media_base64 = btoa(binary);
      }
      await companyWaInvoke(file ? "send_media" : "send_text", companyId, {
        session_id: sessionId,
        to: chatId,
        text,
        request_id: request.id,
        media_base64,
        media_type: file?.type,
      });
      // The response belongs to this submitted draft, not to whichever chat
      // or draft the user opened while the request was in flight.
      if (
        activeChat.current === request.chat &&
        draftVersion.current === request.version
      ) {
        setText("");
        setFile(null);
        requestId.current = null;
      }
      await Promise.all([q.refetch(), history.refetch()]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return (
    <section className="space-y-3" aria-label="Conversazioni WhatsApp Locale">
      <h2 className="text-lg font-semibold">WhatsApp Locale aziendale</h2>
      <p className="text-sm text-muted-foreground">Messaggi e risposte dei numeri Locale dell’azienda. Meta resta un canale separato; nessun cambio automatico di provider.</p>
      {(q.isError || history.isError) && (
        <p role="alert">
          Conversazioni non disponibili o permessi insufficienti.
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-[240px_1fr]">
        <div className="max-h-[60vh] overflow-auto space-y-2">
          {chats.map((c) => {
            const latest = threadRows.find((row) => `${row.session_id}|${row.chat_id}` === c);
            const session = state.data?.sessions.find((row) => row.id === latest?.session_id);
            return (
            <Button
              key={c}
              aria-label={c.split("|")[1]}
              variant={chat === c ? "default" : "outline"}
              className="h-auto w-full justify-start whitespace-normal text-left"
              onClick={() => {
                activeChat.current = c;
                draftVersion.current++;
                setChat(c);
                setText("");
                setFile(null);
                requestId.current = null;
              }}
            >
              <span className="min-w-0 space-y-1">
                <span className="block break-all">{c.split("|")[1]}</span>
                <span className="block text-xs">Locale · {session?.phone ? `+${session.phone}` : "Numero da verificare"}</span>
                <span className="block line-clamp-2 text-xs font-normal">{latest?.direction === "inbound" ? "Ricevuto" : "In uscita"}: {latest?.body || "Allegato"}</span>
              </span>
            </Button>
          ); })}
          {q.hasNextPage && (
            <Button
              variant="outline"
              disabled={q.isFetchingNextPage}
              onClick={() => void q.fetchNextPage()}
            >
              Carica altre conversazioni
            </Button>
          )}
          {!chats.length && !q.isLoading && <p>Nessun messaggio.</p>}
        </div>
        <div className="space-y-3">
          {chat && <div className="rounded border p-2 text-sm">
            <strong>Canale: WhatsApp Locale</strong>
            <p>Numero aziendale: {state.data?.sessions.find((s) => s.id === sessionId)?.phone ? `+${state.data.sessions.find((s) => s.id === sessionId)!.phone}` : "Identità da verificare"}</p>
            <p className="text-xs text-muted-foreground">La risposta usa questa sessione e questa conversazione, senza passare a Meta.</p>
          </div>}
          <div className="max-h-[50vh] overflow-auto space-y-2">
            {history.hasNextPage && (
              <Button
                variant="outline"
                disabled={history.isFetchingNextPage}
                onClick={() => void history.fetchNextPage()}
              >
                Carica messaggi precedenti
              </Button>
            )}
            {chat && history.isLoading && (
              <p role="status">Caricamento messaggi…</p>
            )}
            {selected.slice().reverse().map((m) => (
              <div
                key={m.id}
                className={`max-w-[90%] rounded-lg border p-3 ${
                  m.direction === "outbound" ? "ml-auto bg-primary/10" : ""
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                {m.media_path && (
                  <Button
                    variant="link"
                    onClick={async () => {
                      try {
                        const r = await companyWaInvoke<{ url: string }>(
                          "media",
                          companyId,
                          { message_id: m.id },
                        );
                        window.open(r.url, "_blank", "noopener,noreferrer");
                      } catch (e) {
                        toast.error((e as Error).message);
                      }
                    }}
                  >
                    Apri allegato
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">
                  {m.direction === "inbound" ? "Ricevuto" : "In uscita"} · WhatsApp Locale · {new Date(m.created_at).toLocaleString("it-IT")} · {MESSAGE_STATE[m.status] ?? m.status}
                </p>
              </div>
            ))}
          </div>
          {chat && canSend && (
            <>
              <Textarea
                aria-label="Risposta WhatsApp Locale"
                value={text}
                onChange={(e) => {
                  draftVersion.current++;
                  setText(e.target.value);
                  requestId.current = null;
                }}
                maxLength={4096}
              />
              <label className="block text-sm">
                Allega una foto o un PDF (massimo 8 MB)<input
                  key={`${chat}:${file?.name ?? "empty"}`}
                  className="block w-full text-sm"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => {
                    draftVersion.current++;
                    setFile(e.target.files?.[0] ?? null);
                    requestId.current = null;
                  }}
                />
              </label>
              <Button
                disabled={busy || !canReply || (!text.trim() && !file)}
                onClick={() => void send()}
              >
                Invia con questo numero WhatsApp Locale
              </Button>
              {!canReply && (
                <p className="text-sm text-muted-foreground">
                  Ricollega il numero o verifica l’identità del mittente per
                  rispondere.
                </p>
              )}
            </>
          )}
          {chat && !canSend && (
            <p className="text-sm text-muted-foreground">
              Stai consultando i messaggi. Per inviare serve il permesso di
              modifica del CRM o delle integrazioni.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
