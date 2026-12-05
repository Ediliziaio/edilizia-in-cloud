import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { salvaFileBozza } from "@/lib/conversazioni/bozzaEmail";
import { useAuth } from "@/contexts/AuthContext";
import { useConversationDraftField } from "@/hooks/useConversationDraftField";
import { useWhatsappLocaleDraftFile } from "@/hooks/useWhatsappLocaleDraftFile";
import { AllegatiMessaggio } from '@/components/conversazioni/AllegatiMessaggio';
import { refreshCompanyWhatsappConversations } from "@/lib/companyWhatsappRefresh";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  companyWaInvoke,
  type CompanyWaMessage,
  useCompanyWhatsappLocale,
} from "@/hooks/useCompanyWhatsappLocale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MessageCircle, Search, RefreshCw, ArrowLeft, Smartphone } from "lucide-react";
import { whatsappAttachmentError } from "@/lib/companyWhatsappMedia";
import { CompanyWhatsappEditor } from "./CompanyWhatsappEditor";
const MESSAGE_STATE: Record<string, string> = {
  received: "Ricevuto", sending: "Invio in corso", sent: "Accettato dal provider",
  delivered: "Consegnato", read: "Letto", failed: "Non inviato", unknown: "Esito da verificare",
};
export default function CompanyWhatsappLocaleInbox(
  { companyId, canSend = false, initialChat = "" }: { companyId: string; canSend?: boolean; initialChat?:string },
) {
  const { user } = useAuth();
  const access = useWhatsAppAccess();
  const state = useCompanyWhatsappLocale(companyId);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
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
    queryKey: ["company-openwa-threads", companyId, access.key],
    enabled: access.read,
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) =>
      companyWaInvoke<Page<{ threads: Thread[] }>>("threads", companyId, {
        ...pageParam,
        limit: 50,
      }),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const [chat, setChat] = useState(initialChat);
  const [busy, setBusy] = useState(false);
  const draftKey = user?.id && chat
    ? `company-wa-draft:${user.id}:${companyId}:${chat}`
    : undefined;
  const [text, setText] = useConversationDraftField(draftKey);
  const { file, setFile, loading: fileLoading, error: fileError } = useWhatsappLocaleDraftFile(draftKey);
  const requestIds = useRef(new Map<string, string>());
  const activeDraft = useRef(draftKey);
  useLayoutEffect(() => { activeDraft.current = draftKey; }, [draftKey]);
  const draftVersions = useRef(new Map<string, number>());
  const changeDraft = () => {
    if (!draftKey) return;
    draftVersions.current.set(draftKey, (draftVersions.current.get(draftKey) ?? 0) + 1);
    requestIds.current.delete(draftKey);
  };
  const sending = useRef(false);
  const threadRows = (access.read ? q.data : undefined)?.pages.flatMap((page) => page.threads) ?? [];
  const chats = [
    ...new Set(
      (access.read ? q.data : undefined)?.pages.flatMap((page) => page.threads).map((thread) =>
        `${thread.session_id}|${thread.chat_id}`
      ) ?? [],
    ),
  ];
  const [sessionId, chatId] = chat.split("|");
  const history = useInfiniteQuery({
    queryKey: ["company-openwa-thread-messages", companyId, sessionId, chatId, access.key],
    enabled: !!chat && access.read,
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) =>
      companyWaInvoke<Page<{ messages: CompanyWaMessage[] }>>(
        "thread_messages",
        companyId,
        { session_id: sessionId, chat_id: chatId, ...pageParam, limit: 50 },
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const selected = [
    ...new Map(
      (access.read ? history.data : undefined)?.pages.flatMap((page) => page.messages).map(
        (message) => [message.id, message],
      ) ?? [],
    ).values(),
  ];
  const latestId = selected[0]?.id;
  useEffect(() => { bottom.current?.scrollIntoView?.({ block: "nearest" }); }, [chat, latestId]);
  const phoneLabel = (id: string) => /^\d+@c\.us$/.test(id) ? `+${id.split("@")[0]}` : "Contatto da identificare";
  const visibleChats = chats.filter(c => {
    const row = threadRows.find(t => `${t.session_id}|${t.chat_id}` === c);
    const sender = state.data?.sessions.find(t => t.id === row?.session_id);
    return `${phoneLabel(c.split("|")[1])} ${row?.body ?? ""} ${sender?.phone ?? ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  });
  const connected = state.data?.enabled && !state.data.suspended &&
    state.data.sessions.some((s) =>
      s.id === sessionId && s.state === "connected"
    );
  const canReply = canSend && access.overlaySend && connected &&
    /^\d+@c\.us$/.test(chatId ?? "");
  const send = async () => {
    if (!draftKey || !canReply || fileLoading || sending.current || (!text.trim() && !file)) return;
    sending.current = true;
    if (!requestIds.current.has(draftKey)) requestIds.current.set(draftKey, crypto.randomUUID());
    const request = {
      id: requestIds.current.get(draftKey)!,
      key: draftKey,
      version: draftVersions.current.get(draftKey) ?? 0,
    };
    setBusy(true);
    try {
      if (text.trim().length > (file ? 1024 : 4096)) throw new Error("Il messaggio supera il limite di caratteri.");
      let media_base64: string | undefined;
      if (file) {
        const error = whatsappAttachmentError(file);
        if (error) throw new Error(error);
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
      if ((draftVersions.current.get(request.key) ?? 0) === request.version) {
        if (activeDraft.current === request.key) {
          setText("");
          setFile(null);
        } else {
          // Clear the acknowledged draft even if its chat is no longer visible.
          try { sessionStorage.removeItem(request.key); } catch { /* Storage may be unavailable. */ }
          await salvaFileBozza(request.key, []);
        }
        requestIds.current.delete(request.key);
      }
      await refreshCompanyWhatsappConversations(queryClient, companyId);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return (
    <section aria-label="Conversazioni WhatsApp Locale" className="overflow-hidden rounded-2xl border bg-background shadow-sm">
      <div className="flex h-[min(72dvh,780px)] min-h-[480px]">
        <aside className={`${chat ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-r md:w-80 lg:w-[340px]`}>
          <div className="space-y-3 border-b p-3">
            <div className="flex items-center justify-between"><div><h2 className="font-semibold">Conversazioni</h2><p className="text-xs text-muted-foreground">Numero aziendale · WhatsApp Locale</p></div>
              <Button variant="ghost" size="icon" aria-label="Aggiorna conversazioni" disabled={q.isFetching} onClick={() => { void q.refetch(); if (chat) void history.refetch(); }}><RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} /></Button>
            </div>
            <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" aria-label="Cerca conversazioni" placeholder="Cerca numero o messaggio…" value={search} onChange={e => setSearch(e.target.value)} /></div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {q.isLoading && <p role="status" className="p-4 text-sm text-muted-foreground">Caricamento conversazioni…</p>}
            {q.isError && <p role="alert" className="p-3 text-sm text-destructive">Conversazioni non disponibili. Riprova con Aggiorna conversazioni.</p>}
            {visibleChats.map(c => {
              const latest = threadRows.find(row => `${row.session_id}|${row.chat_id}` === c);
              const session = state.data?.sessions.find(row => row.id === latest?.session_id);
              return <button key={c} type="button" aria-label={c.split("|")[1]} aria-pressed={chat === c}
                className={`mb-1 flex w-full items-start gap-3 rounded-xl p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${chat === c ? "bg-primary/10" : "hover:bg-muted/60"}`}
                onClick={() => { if (c === chat) return; setChat(c); }}>
                <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><MessageCircle className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-2"><span className="truncate text-sm font-medium">{phoneLabel(c.split("|")[1])}</span><time className="shrink-0 text-[10px] text-muted-foreground">{latest && new Date(latest.created_at).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" })}</time></span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">{latest?.direction === "inbound" ? "Ricevuto" : "In uscita"}: {latest?.body || "Allegato"}</span>
                  <span className="mt-1 block truncate text-[10px] text-muted-foreground">Locale · {session?.phone ? `+${session.phone}` : "Numero da verificare"}</span>
                </span>
              </button>;
            })}
            {!q.isLoading && !q.isError && !visibleChats.length && <div className="p-6 text-center text-sm text-muted-foreground">{search ? "Nessuna conversazione corrisponde alla ricerca." : "Non ci sono ancora conversazioni. I messaggi inviati dalle schede e le risposte compariranno qui."}</div>}
            {q.hasNextPage && <Button variant="ghost" className="w-full" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Carica altre conversazioni</Button>}
          </div>
        </aside>
        <div className={`${chat ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>
          {!chat ? <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center"><span className="rounded-full bg-emerald-50 p-5 text-emerald-600"><MessageCircle className="h-10 w-10" /></span><h3 className="font-semibold">Le conversazioni del tuo numero aziendale</h3><p className="max-w-sm text-sm text-muted-foreground">Seleziona una chat per leggere i messaggi, consultare gli allegati e rispondere.</p><p className="max-w-sm text-xs text-muted-foreground">Puoi iniziare una conversazione dal pulsante Contatta di clienti, commesse e opportunità.</p></div> : <>
            <header className="flex items-center gap-3 border-b p-3">
              <Button className="md:hidden" variant="ghost" size="icon" aria-label="Torna alle conversazioni" onClick={() => { setChat(""); }}><ArrowLeft className="h-4 w-4" /></Button>
              <div className="min-w-0 flex-1"><h3 className="truncate font-semibold">{phoneLabel(chatId)}</h3><p className="text-xs text-muted-foreground">Canale: WhatsApp Locale</p><p className="text-xs text-muted-foreground">Numero aziendale: {state.data?.sessions.find(s => s.id === sessionId)?.phone ? `+${state.data.sessions.find(s => s.id === sessionId)!.phone}` : "Identità da verificare"}</p></div>
              <span className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11px] ${connected ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}><Smartphone className="h-3 w-3" />{connected ? "Connesso" : "Da ricollegare"}</span>
            </header>
            <div role="log" aria-label="Messaggi della conversazione" className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-4">
              {history.hasNextPage && <div className="text-center"><Button variant="outline" size="sm" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>Carica messaggi precedenti</Button></div>}
              {history.isLoading && <p role="status" className="text-center text-sm text-muted-foreground">Caricamento messaggi…</p>}
              {history.isError && <p role="alert" className="text-sm text-destructive">Messaggi non disponibili. Aggiorna la conversazione per riprovare.</p>}
              {selected.slice().reverse().map(m => <article key={m.id} className={`w-fit max-w-[90%] rounded-2xl border px-3 py-2 shadow-sm ${m.direction === "outbound" ? "ml-auto rounded-tr-sm border-emerald-100 bg-emerald-50" : "rounded-tl-sm bg-background"}`}>
                <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
                {m.media_path&&<AllegatiMessaggio companyId={companyId} files={[{id:m.id,nome:m.media_path.split('/').pop()??'Allegato WhatsApp',mime:m.media_type??undefined,companyWaMessageId:m.id}]}/>}
                <p className="mt-1 text-[10px] text-muted-foreground">{m.direction === "inbound" ? "Ricevuto" : "In uscita"} · WhatsApp Locale · {new Date(m.created_at).toLocaleString("it-IT")} · {MESSAGE_STATE[m.status] ?? m.status}</p>
              </article>)}
              <div ref={bottom} />
            </div>
            <div className="shrink-0 border-t p-3">
              {canSend ? <><CompanyWhatsappEditor label="Risposta WhatsApp Locale" text={text} onTextChange={value => { changeDraft(); setText(value); }} file={file}
                onFileChange={value => { changeDraft(); setFile(value); }} busy={busy} disabled={!canReply || fileLoading} onSend={() => void send()} sendLabel="Invia con questo numero WhatsApp Locale" />
                {fileError && <p role="alert" className="mt-2 text-xs text-destructive">Non riesco a conservare l’allegato su questo dispositivo. Mantieni aperta la conversazione.</p>}
                {!canReply && <p className="mt-2 text-xs text-muted-foreground">Ricollega il numero o verifica l’identità del mittente per rispondere.</p>}</> : <p className="text-sm text-muted-foreground">Stai consultando i messaggi. Per inviare serve il permesso di modifica del CRM o delle integrazioni.</p>}
            </div>
          </>}
        </div>
      </div>
    </section>
  );
}
