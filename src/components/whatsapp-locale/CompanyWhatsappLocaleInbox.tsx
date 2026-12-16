import { UniformSelect } from "@/components/ui/uniform-select";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { ChatComposerTools } from "./ChatComposerTools";
import { lazy,Suspense } from "react";
import type { CrmRights } from "./ChatCrm";
const ChatCrm=lazy(()=>import("./ChatCrm"));
import { salvaFileBozza } from "@/lib/conversazioni/bozzaEmail";
import { useAuth } from "@/contexts/AuthContext";
import { useConversationDraftField } from "@/hooks/useConversationDraftField";
import { useWhatsappLocaleDraftFile } from "@/hooks/useWhatsappLocaleDraftFile";
import { AllegatiMessaggio } from '@/components/conversazioni/AllegatiMessaggio';
import { refreshCompanyWhatsappConversations } from "@/lib/companyWhatsappRefresh";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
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
// Personal view only: no read receipts or changes for other operators.
function useChatMarks(key: string) {
  function load(): Record<string,string> {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(key) ?? "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch { return {}; }
  }
  const [stored, set] = useState(()=>({key, value:load()}));
  const value = stored.key===key ? stored.value : load();
  if (stored.key!==key) set({key,value});
  function mark(chat:string, id:string) {
    const next={...value};
    if(id) next[chat]=id;
    else delete next[chat];
    set({key,value:next});
    try { sessionStorage.setItem(key,JSON.stringify(next)); } catch { /* in-memory only */ }
  }
  return [value,mark] as const;
}

export default function CompanyWhatsappLocaleInbox(
  { companyId, canSend = false, initialChat = "", initialLine="", canSchedule=false, access, canViewOpportunities=false, canViewContacts=false }: { companyId: string; canSend?: boolean; initialChat?:string; initialLine?:string; canSchedule?:boolean;access?:CrmRights;canViewOpportunities?:boolean; canViewContacts?:boolean },
) {
  const { user } = useAuth();
  const state = useCompanyWhatsappLocale(companyId);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const scan = useRef(0);
  const [scanning,setScanning]=useState(false);
  useEffect(()=>()=>{scan.current++;},[]);
  const [unseen, setUnseen] = useState(false);
  const [line,setLine] = useState(initialLine);
  const scope = "wa-view:"+companyId+":"+user?.id;
  const [localPins,pin]=useChatMarks(scope+":pins");
  const [localArchive,archive]=useChatMarks(scope+":archive");
  const [showArchive,setArchive]=useState(false);
  const [waiting,setWaiting] = useState(false);
  const [details,setDetails] = useState(false);
  const [find,setFind] = useState("");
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
  > & {workspace?:{assignee:string|null;paused:boolean;pinned:boolean;archived:string|null}};
  const [updating,update]=useState(false);
  const [mine,onlyMine]=useState(false);
  const q = useInfiniteQuery({
    queryKey: ["company-openwa-threads", companyId,user?.id],
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) =>
      companyWaInvoke<Page<{ threads: Thread[] }>>("threads", companyId, {
        ...pageParam, workspace:true,
        limit: 50,
      }),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const [chat, setChat] = useState(initialChat);
  const [recording,setRecording]=useState(false);
  const [compose,setCompose]=useState<"ai"|"schedule"|null>(null);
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
    queryKey: ["company-openwa-thread-messages", companyId, sessionId, chatId,user?.id],
    enabled: !!chat,
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) =>
      companyWaInvoke<Page<{ messages: CompanyWaMessage[] }>>(
        "thread_messages",
        companyId,
        { session_id: sessionId, chat_id: chatId, ...pageParam, limit: 50 },
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: scanning ? false : 10000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const selected = [
    ...new Map(
      history.data?.pages.flatMap((page) => page.messages).map(
        (message) => [message.id, message],
      ) ?? [],
    ).values(),
  ];
  const contacts = [...new Set(threadRows.flatMap(row=>row.contact_id ? [row.contact_id] : []))].sort();
  const names = useQuery({
    queryKey:["wa-contact-labels",companyId,user?.id,canViewContacts,contacts],
    enabled: canViewContacts && !!user?.id && contacts.length>0,
    retry:false,
    queryFn: async()=>{
      const {supabase}=await import("@/integrations/supabase/client");
      const labels: Record<string,string> = {};
      for(let j=0;j<contacts.length;j+=80){
        const {data,error}=await supabase.from("marketing_contacts").select("id,first_name,last_name").eq("company_id",companyId).in("id",contacts.slice(j,j+80));
        if(error) throw error;
        for(const row of data??[]) labels[row.id]=[row.first_name,row.last_name].filter(Boolean).join(" ");
      }
      return labels;
    },
  });
  const rows = new Map(threadRows.slice().reverse().map(t=>[t.session_id+"|"+t.chat_id,t]));
  const shared=rows.get(chat)?.workspace;
  const staff=useCompanyStaffUsers(shared && details && canSend ? companyId : undefined,"sales");
  const pinned={...localPins},archived={...localArchive};
  for(const [key,row] of rows){
    if(row.workspace){
      pinned[key]=row.workspace.pinned?"1":"";
      archived[key]=row.workspace.archived??"";
    }
  }
  const contact = (key:string)=>names.data?.[rows.get(key)?.contact_id??""];
  const crmId = canViewContacts && contact(chat) ? rows.get(chat)?.contact_id : undefined;
  const opportunities=useQuery({
    queryKey:["wa-open-opportunities",companyId,user?.id,crmId,canViewOpportunities],
    enabled:!!crmId && !!user?.id && canViewOpportunities && details,
    retry:false,
    queryFn:async()=>{
      const {supabase}=await import("@/integrations/supabase/client");
      const {data,error}=await supabase.from("marketing_opportunities")
        .select("id,value").eq("company_id",companyId).eq("contact_id",crmId!)
        .eq("status","open").is("deleted_at",null);
      if(error) throw error;
      return data;
    }
  });
  const latestId = selected[0]?.id;
  useLayoutEffect(()=>{ follow.current=true; },[chat]);
  useEffect(()=>{
    const el=log.current;
    if(!el || !latestId) return;
    if(follow.current) el.scrollTop=el.scrollHeight;
    else setUnseen(true);
  },[chat,latestId]);
  const stopSearch=()=>{scan.current++;setScanning(false);};
  const scanHistory=async()=>{
    if(scanning || !history.hasNextPage) return;
    const run=++scan.current;
    setScanning(true);
    try {
      let cursor=history.data?.pages.at(-1)?.next_cursor;
      while(cursor && scan.current===run) {
        const result=await history.fetchNextPage({cancelRefetch:false});
        const next=result.data?.pages.at(-1)?.next_cursor;
        if(result.isError || next?.before_id===cursor.before_id) break;
        cursor=next;
      }
    } finally { if(scan.current===run) setScanning(false); }
  };
  const choose=(key:string)=>{stopSearch();setRecording(false);setCompose(null);setChat(key);setUnseen(false);setDetails(false);setFind("");};
  const day=(iso:string)=>new Date(iso).toLocaleDateString("it-IT");
  const clock=(iso:string)=>new Date(iso).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"});
  const messages=selected.slice().reverse().filter(m=>!find.trim()||m.body?.toLowerCase().includes(find.trim().toLowerCase()));

  const phoneLabel = (id: string) => /^\d+@c\.us$/.test(id) ? `+${id.split("@")[0]}` : "Contatto da identificare";
  const visibleChats = chats.filter(c => {
    const row = rows.get(c);
    if(mine && row?.workspace?.assignee!==user?.id) return false;
    if((!!archived[c] && archived[c]===row?.id)!==showArchive) return false;
    if((line && row?.session_id!==line) || (waiting && row?.direction!=="inbound")) return false;
    const sender = state.data?.sessions.find(t => t.id === row?.session_id);
    return `${contact(c)??""} ${phoneLabel(c.split("|")[1])} ${row?.body ?? ""} ${sender?.phone ?? ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  }).sort((a,b)=>Number(!!pinned[b])-Number(!!pinned[a]));
  const connected = state.data?.enabled && !state.data.suspended &&
    state.data.sessions.some((s) =>
      s.id === sessionId && s.state === "connected"
    );
  const canReply = canSend && connected &&
    /^\d+@c\.us$/.test(chatId ?? "");
  const changeChat=async(field:"archived"|"pinned"|"assignee"|"paused",value:string|boolean|null)=>{
    if(updating)return;
    const id=rows.get(chat)?.id;
    if(!shared){
      if(field==="pinned")pin(chat,value?"1":"");
      if(field==="archived"){archive(chat,value?id??"":"");choose("")}
      return;
    }
    update(true);
    try{
      await companyWaInvoke("update_chat",companyId,{session_id:sessionId,chat_id:chatId,field,value,last_id:id});
      await q.refetch();
      if(field==="archived"&&draftKey===activeDraft.current)choose("");
    }catch(error){toast.error((error as Error).message)}
    finally{update(false)}
  };
  const send = async (schedule?:{at:string;purpose:string}) => {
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
        const error = whatsappAttachmentError(file,true);
        if (error) throw new Error(error);
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        media_base64 = btoa(binary);
      }
      if(schedule){
        if(!canSchedule || !crmId || file || !text.trim()) throw new Error("Per programmare serve una bozza di testo con contatto CRM.");
        await companyWaInvoke("schedule_chat",companyId,{
          session_id:sessionId,chat_id:chatId,contact_id:crmId,text,request_id:request.id,
          ...schedule,timezone:"Europe/Rome",window_start:"08:00",window_end:"20:00"
        });
        toast.success("Invio programmato. Verifica lo stato in Invii programmati.");
        void queryClient.invalidateQueries({queryKey:["company-openwa-queue",companyId]});
      } else await companyWaInvoke(file ? "send_media" : "send_text", companyId, {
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
          setCompose(null);
          setText("");
          setFile(null);
        } else {
          // Clear the acknowledged draft even if its chat is no longer visible.
          try { sessionStorage.removeItem(request.key); } catch { /* Storage may be unavailable. */ }
          await salvaFileBozza(request.key, []);
        }
        requestIds.current.delete(request.key);
      }
      if(activeDraft.current===request.key) follow.current=true;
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
      <div className="flex h-[calc(100dvh-15rem)] min-h-[360px]">
        <aside className={`${chat ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-r md:w-80 lg:w-[340px]`}>
          <div className="space-y-3 border-b p-3">
            <div className="flex items-center justify-between"><div><h2 className="font-semibold">Conversazioni</h2><p className="text-xs text-muted-foreground">{visibleChats.length} in elenco</p></div>
              <Button variant="ghost" size="icon" aria-label="Aggiorna conversazioni" disabled={q.isFetching} onClick={() => { void q.refetch(); if (chat) void history.refetch(); }}><RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} /></Button>
            </div>
            <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" aria-label="Cerca conversazioni" placeholder="Cerca nome, numero o anteprima…" value={search} onChange={e => setSearch(e.target.value)} /></div>
            <div className="flex flex-wrap items-center gap-1 text-xs">
              <button type="button" className="rounded-full bg-muted px-2.5 py-1.5 aria-pressed:bg-primary aria-pressed:text-primary-foreground" aria-pressed={!waiting && !showArchive && !mine} onClick={()=>{setWaiting(false);setArchive(false);onlyMine(false)}}>Tutte</button>
              <button type="button" className="rounded-full bg-muted px-2.5 py-1.5 aria-pressed:bg-primary aria-pressed:text-primary-foreground" aria-pressed={waiting} onClick={()=>{setWaiting(true);setArchive(false)}}>Da rispondere</button>
              {threadRows.some(r=>r.workspace) && <button type="button" aria-pressed={mine} onClick={()=>onlyMine(!mine)} className="rounded-full bg-muted px-2.5 py-1.5 aria-pressed:bg-primary aria-pressed:text-primary-foreground">Assegnate a me</button>}
              <button type="button" className="rounded-full bg-muted px-2.5 py-1.5 aria-pressed:bg-primary aria-pressed:text-primary-foreground" aria-pressed={showArchive} onClick={()=>{setWaiting(false);setArchive(true)}}>Archiviate</button>
            </div>
            {(line || (state.data?.sessions.length??0)>1) && <UniformSelect className="w-full rounded-md border bg-background p-2 text-xs" aria-label="Numero aziendale" value={line} onChange={e=>{setLine(e.target.value);choose("")}}>
              <option value="">Tutti i numeri</option>
              {state.data?.sessions.map(s=><option key={s.id} value={s.id}>{s.profile_name || s.purpose} · {s.phone || "In collegamento"}</option>)}
            </UniformSelect>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {q.isLoading && <p role="status" className="p-4 text-sm text-muted-foreground">Caricamento conversazioni…</p>}
            {q.isError && <p role="alert" className="p-3 text-sm text-destructive">Conversazioni non disponibili. Riprova con Aggiorna conversazioni.</p>}
            {visibleChats.map(c => {
              const latest = rows.get(c);
              const session = state.data?.sessions.find(row => row.id === latest?.session_id);
              return <button key={c} type="button" aria-label={c.split("|")[1]} aria-pressed={chat === c}
                className={`mb-1 flex w-full items-start gap-3 rounded-xl p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${chat === c ? "bg-primary/10" : "hover:bg-muted/60"}`}
                onClick={() => { if (c === chat) return; choose(c); }}>
                <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">{contact(c)?.split(" ").map(w=>w[0]).join("").slice(0,2).toUpperCase()||<MessageCircle className="h-5 w-5" />}</span>
                <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-2"><span className="truncate text-sm font-medium">{!!pinned[c] && "★ "}{contact(c)||phoneLabel(c.split("|")[1])}</span><time className="shrink-0 text-[10px] text-muted-foreground">{latest && (day(latest.created_at)===day(new Date().toISOString())?clock(latest.created_at):new Date(latest.created_at).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" }))}</time></span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">{latest?.direction === "inbound" ? "Ricevuto" : "In uscita"}: {latest?.body || "Allegato"}</span>
                  <span className="mt-1 block truncate text-[10px] text-muted-foreground">Locale · {session?.phone ? `+${session.phone}` : "Numero da verificare"}</span>
                </span>
              </button>;
            })}
            {!q.isLoading && !q.isError && !visibleChats.length && <div className="p-6 text-center text-sm text-muted-foreground">{showArchive ? "Nessuna chat archiviata corrisponde ai filtri." : search || waiting || line ? "Nessuna conversazione corrisponde alla ricerca." : "Non ci sono ancora conversazioni. I messaggi inviati dalle schede e le risposte compariranno qui."}</div>}
            {q.hasNextPage && <Button variant="ghost" className="w-full" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Carica altre conversazioni</Button>}
          </div>
        </aside>
        <div className={`${chat ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>
          {!chat ? <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center"><span className="rounded-full bg-emerald-50 p-5 text-emerald-600"><MessageCircle className="h-10 w-10" /></span><h3 className="font-semibold">Le conversazioni del tuo numero aziendale</h3><p className="max-w-sm text-sm text-muted-foreground">Seleziona una chat per leggere i messaggi, consultare gli allegati e rispondere.</p><p className="max-w-sm text-xs text-muted-foreground">Puoi iniziare una conversazione dal pulsante Contatta di clienti, commesse e opportunità.</p></div> : <>
            <header className="flex flex-wrap items-center gap-2 border-b p-3">
              <Button className="md:hidden" variant="ghost" size="icon" aria-label="Torna alle conversazioni" onClick={() => { choose(""); }}><ArrowLeft className="h-4 w-4" /></Button>
              <div className="min-w-[120px] flex-1"><h3 className="truncate font-semibold">{contact(chat)||phoneLabel(chatId)}</h3><p className="sr-only">Canale: WhatsApp Locale</p><p className="text-xs text-muted-foreground">Numero aziendale: {state.data?.sessions.find(s => s.id === sessionId)?.phone ? `+${state.data.sessions.find(s => s.id === sessionId)!.phone}` : "Identità da verificare"}</p></div>
              <span className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11px] ${connected?"max-sm:sr-only":""} ${connected ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}><Smartphone className="h-3 w-3" />{connected ? "Connesso" : "Da ricollegare"}</span>
              {shared?.paused && <span className="order-last w-full text-center text-xs text-amber-700 sm:order-none sm:w-auto">Silvio in pausa</span>}
              <Button size="sm" variant="outline" aria-expanded={details} onClick={()=>{setDetails(!details);if(details){stopSearch();setFind("")}}}>Dettagli</Button>
            </header>
            <div className="relative flex min-h-0 flex-1">
            {details && <aside className="absolute inset-0 z-10 flex min-w-0 flex-col gap-3 overflow-auto border-l bg-background p-4 text-sm sm:left-auto sm:w-72 sm:shadow-md xl:static xl:order-last xl:shrink-0 xl:shadow-none">
              <div className="flex items-center justify-between"><strong>Dettagli chat</strong><Button size="sm" variant="ghost" onClick={()=>{stopSearch();setDetails(false);setFind("")}}>Chiudi</Button></div>
              {contact(chat) && <strong>{contact(chat)}</strong>}
              <span>{phoneLabel(chatId)}</span>
              {contact(chat) && <a className="text-primary underline" href={"/azienda/marketing/contatti/"+rows.get(chat)?.contact_id}>Apri nel CRM</a>}
              {crmId && canViewOpportunities && <div className="rounded-xl bg-muted/60 p-3">
                <p className="mb-1 text-xs text-muted-foreground">Opportunità aperte</p>
                {opportunities.isError ? "Dati non disponibili" : !opportunities.data ? "Caricamento…" : <strong>{opportunities.data.length} · {opportunities.data.reduce((sum,row)=>sum+Number(row.value??0),0).toLocaleString("it-IT",{style:"currency",currency:"EUR"})}</strong>}
              </div>}
              {shared && canSend && <div className="space-y-2 border-y py-3">
                <label className="block text-xs">Assegna a
                  <UniformSelect className="mt-1 w-full rounded border bg-background p-2" value={shared.assignee??""} disabled={updating||!staff.data} onChange={e=>void changeChat("assignee",e.target.value||null)}>
                    <option value="">Nessun assegnatario</option>
                    {shared.assignee&&!staff.data?.some(r=>r.id===shared.assignee)&&<option value={shared.assignee}>Collaboratore</option>}
                    {staff.data?.map(r=><option key={r.id} value={r.id}>{r.first_name} {r.last_name}</option>)}
                  </UniformSelect>
                </label>
                {state.data?.sessions.some(r=>r.id===sessionId && r.purpose==="operativo") && <>
                  <Button size="sm" variant="outline" disabled={updating} onClick={()=>void changeChat("paused",!shared.paused)}>{shared.paused?"Riattiva Silvio":"Metti in pausa Silvio"}</Button>
                  <p className="text-xs text-muted-foreground">Vale per i nuovi messaggi di questa chat, per tutta la squadra.</p>
                </>}
              </div>}
              {crmId && access && <Suspense fallback={<p>Caricamento…</p>}><ChatCrm key={crmId} companyId={companyId} contactId={crmId} name={contact(chat)} access={access}/></Suspense>}
              <Input type="search" className="h-9 w-full" placeholder="Cerca nei messaggi caricati" aria-label="Cerca nei messaggi caricati" value={find} onChange={e=>{stopSearch();setFind(e.target.value)}}/>
              {find.trim() && (history.hasNextPage || scanning) && <Button variant="outline" size="sm" onClick={()=>scanning?stopSearch():void scanHistory()}>{scanning?"Interrompi ricerca":"Cerca in tutto lo storico"}</Button>}
              {find && <span>{messages.length} {messages.length===1?"risultato":"risultati"}</span>}
              {rows.has(chat) && <>
                <Button size="sm" variant="outline" disabled={updating} onClick={()=>void changeChat("pinned",!pinned[chat])}>{pinned[chat]?"Rimuovi dai preferiti":"Fissa in alto"}</Button>
                <Button size="sm" variant="outline" disabled={updating} onClick={()=>void changeChat("archived",archived[chat]!==rows.get(chat)?.id)}>{archived[chat]===rows.get(chat)?.id?"Ripristina":"Archivia"}</Button>
                <small className="text-muted-foreground">{shared?"Preferiti e archivio sono personali e sincronizzati.":"Preferiti e archivio restano in questa scheda del browser."} Un nuovo messaggio riporta la chat in elenco.</small>
              </>}
              <Button className="xl:hidden" onClick={()=>setDetails(false)}>Mostra messaggi</Button>
            </aside>}
            <div className="flex min-w-0 flex-1 flex-col">
            {!details && find && <Button variant="secondary" size="sm" onClick={()=>{stopSearch();setFind("")}}>Cancella filtro · {find}</Button>}
            <div ref={log} onScroll={e=>{
              const el=e.currentTarget;
              follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<60;
              if(follow.current)setUnseen(false);
            }} role="log" aria-label="Messaggi della conversazione" className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-slate-50 dark:bg-muted/30 p-4">
              {history.hasNextPage && <div className="text-center"><Button variant="outline" size="sm" disabled={scanning || history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>Carica messaggi precedenti</Button></div>}
              {history.isLoading && <p role="status" className="text-center text-sm text-muted-foreground">Caricamento messaggi…</p>}
              {history.isError && <p role="alert" className="text-sm text-destructive">Messaggi non disponibili. Aggiorna la conversazione per riprovare.</p>}
              {messages.map((m,index) => <div key={m.id}>
                {(!index || day(messages[index-1].created_at)!==day(m.created_at)) && <div className="my-3 text-center"><time className="rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground">{day(m.created_at)===day(new Date().toISOString())?"Oggi":day(m.created_at)}</time></div>}
                <article className={`w-fit max-w-[88%] lg:max-w-[72%] rounded-2xl border px-3 py-2 shadow-sm ${m.direction === "outbound" ? "ml-auto rounded-tr-sm border-emerald-100 bg-emerald-100/70 dark:bg-emerald-950" : "rounded-tl-sm bg-background"}`}>
                <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
                {m.media_path&&<AllegatiMessaggio companyId={companyId} files={[{id:m.id,nome:m.media_path.split('/').pop()??'Allegato WhatsApp',mime:m.media_type??undefined,companyWaMessageId:m.id}]}/>}
                <p className="sr-only">{m.direction === "inbound" ? "Ricevuto" : "In uscita"} · WhatsApp Locale · {new Date(m.created_at).toLocaleString("it-IT")} · {MESSAGE_STATE[m.status] ?? m.status}</p>
                <div className="mt-0.5 text-right text-[11px] text-muted-foreground" title={MESSAGE_STATE[m.status]??m.status}>{clock(m.created_at)} {m.direction==="outbound" && <span className={m.status==="read"?"text-blue-600":m.status==="failed"?"text-destructive":""}>{["read","delivered"].includes(m.status)?"✓✓":m.status==="sent"?"✓":MESSAGE_STATE[m.status]??m.status}</span>}</div>
              </article></div>)}
            </div>
            {unseen && <Button variant="secondary" size="sm" onClick={()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight;follow.current=true;setUnseen(false);}}>Vai agli ultimi messaggi ↓</Button>}
            <div className="max-h-[80%] shrink-0 overflow-auto border-t p-2">
              {canSend && canReply && !recording && <ChatComposerTools key={chat} companyId={companyId} mode={compose} setMode={setCompose}
                canSchedule={!!(crmId && canSchedule && !file)} to={phoneLabel(chatId)} busy={busy||fileLoading} text={text}
                last={selected.find(m=>m.direction==="inbound")?.body??""}
                apply={value=>{changeDraft();setText(value);setCompose(null)}} schedule={send}/>}
              {canSend ? <><CompanyWhatsappEditor key={chat} compact onRecording={setRecording} label="Risposta WhatsApp Locale" text={text} onTextChange={value => { changeDraft(); setText(value); }} file={file}
                onFileChange={value => { changeDraft(); setFile(value); }} busy={busy} disabled={!!compose || !canReply || fileLoading} onSend={() => void send()} sendLabel="Invia con questo numero WhatsApp Locale" />
                {fileError && <p role="alert" className="mt-2 text-xs text-destructive">Non riesco a conservare l’allegato su questo dispositivo. Mantieni aperta la conversazione.</p>}
                {!canReply && <p className="mt-2 text-xs text-muted-foreground">Ricollega il numero o verifica l’identità del mittente per rispondere.</p>}</> : <p className="text-sm text-muted-foreground">Stai consultando i messaggi. Per inviare serve il permesso di modifica del CRM o delle integrazioni.</p>}
            </div>
            </div></div>
          </>}
        </div>
      </div>
    </section>
  );
}
