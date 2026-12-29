import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { useCompanyWhatsappThreads } from "@/hooks/useCompanyWhatsappThreads";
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
import { MessageCircle, Search, RefreshCw, ArrowLeft, Smartphone, Clock, UserRound, Bot, Phone, PanelRightClose, PanelRightOpen } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useAreaVisibile } from "@/hooks/useAreaVisibile";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { attesaDa } from "@/lib/whatsapp/attesa";
import { CommesseCliente } from "@/components/whatsapp/CommesseCliente";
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

const FILTRO = "inline-flex min-h-8 items-center gap-1 rounded-full bg-muted px-2.5 text-xs aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300 max-md:min-h-9";
const AVVISO = "text-orange-700 dark:text-orange-300";
/** La colonna del cliente resta come l'ha lasciata chi lavora, su questo computer. */
const COLONNA = "wa-colonna-cliente";
function colonnaAperta() {
  try { return localStorage.getItem(COLONNA) !== "chiusa"; } catch { return true; }
}

export default function CompanyWhatsappLocaleInbox(
  { companyId, canSend = false, initialChat = "", initialLine="", canSchedule=false, access: crmAccess, canViewOpportunities=false, canViewContacts=false, canViewOrders=false }: { companyId: string; canSend?: boolean; initialChat?:string; initialLine?:string; canSchedule?:boolean;access?:CrmRights;canViewOpportunities?:boolean; canViewContacts?:boolean; canViewOrders?:boolean },
) {
  const t = useT();
  const { user } = useAuth();
  const access = useWhatsAppAccess();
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
  // Da 1280 in su il cliente sta in una colonna fissa: aperta o ridotta a una striscia, non copre mai i messaggi.
  const largo = !useSottoLarghezza(1280);
  const [colonna,setColonna] = useState(colonnaAperta);
  const mostraCliente = largo ? colonna : details;
  const chiudiCliente = (aperta:boolean)=>{
    if(!aperta){ stopSearch(); setFind(""); }
    if(!largo){ setDetails(aperta); return; }
    setColonna(aperta);
    try { localStorage.setItem(COLONNA, aperta ? "aperta" : "chiusa"); } catch { /* vale per questa pagina */ }
  };
  const [find,setFind] = useState("");
  type Cursor = { before: string; before_id: string };
  type Page<T> = { next_cursor: Cursor | null } & T;
  const [updating,update]=useState(false);
  const [mine,onlyMine]=useState(false);
  const { q, threadRows, names, rows } = useCompanyWhatsappThreads(companyId, user?.id, canViewContacts, access.read, access.key);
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
  const chats = [
    ...new Set(
      (access.read ? q.data : undefined)?.pages.flatMap((page) => page.threads).map((thread) =>
        `${thread.session_id}|${thread.chat_id}`
      ) ?? [],
    ),
  ];
  const [sessionId, chatId] = chat.split("|");
  const history = useInfiniteQuery({
    queryKey: ["company-openwa-thread-messages", companyId, sessionId, chatId, user?.id, access.key],
    enabled: !!chat && access.read,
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
      (access.read ? history.data : undefined)?.pages.flatMap((page) => page.messages).map(
        (message) => [message.id, message],
      ) ?? [],
    ).values(),
  ];
  const shared=rows.get(chat)?.workspace;
  // Serve anche all'elenco: accanto a ogni chat c'è il nome di chi se ne occupa.
  const staff=useCompanyStaffUsers(threadRows.some(row=>row.workspace) ? companyId : undefined,"sales");
  const chiSegue=(id?:string|null)=>{
    if(!id) return null;
    if(id===user?.id) return t("Tu");
    const persona=staff.data?.find(p=>p.id===id);
    return [persona?.first_name,persona?.last_name].filter(Boolean).join(" ") || t("Un collega");
  };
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
    enabled:!!crmId && !!user?.id && canViewOpportunities && mostraCliente,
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
  }).sort((a,b)=>waiting
    // «Da rispondere»: per primo chi aspetta da più tempo, preferiti compresi.
    ? Date.parse(rows.get(a)?.created_at??"")-Date.parse(rows.get(b)?.created_at??"")
    : Number(!!pinned[b])-Number(!!pinned[a]));
  const daRispondere=chats.filter(c=>rows.get(c)?.direction==="inbound" && archived[c]!==rows.get(c)?.id && (!line || rows.get(c)?.session_id===line)).length;
  const operativa=(session?:string)=>state.data?.sessions.some(row=>row.id===session && row.purpose==="operativo") ?? false;
  const silvioQui=!!shared && operativa(sessionId);
  const attesa=rows.get(chat)?.direction==="inbound" ? attesaDa(rows.get(chat)?.created_at) : null;
  const connected = state.data?.enabled && !state.data.suspended &&
    state.data.sessions.some((s) =>
      s.id === sessionId && s.state === "connected"
    );
  const canReply = access.read && canSend && access.overlaySend && connected &&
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
  // Un tocco solo: la chat passa a me e, dove risponde Silvio, Silvio si ferma. «Lascia» fa il contrario.
  const prendi=async(mia:boolean)=>{
    if(updating||!shared||!user?.id)return;
    const id=rows.get(chat)?.id;
    update(true);
    try{
      const base={session_id:sessionId,chat_id:chatId,last_id:id};
      if(silvioQui && !!shared.paused!==mia) await companyWaInvoke("update_chat",companyId,{...base,field:"paused",value:mia});
      await companyWaInvoke("update_chat",companyId,{...base,field:"assignee",value:mia?user.id:null});
    }catch(error){toast.error((error as Error).message)}
    finally{await q.refetch();update(false)}
  };
  const area=useAreaVisibile(!!chat);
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
    <section aria-label="Conversazioni WhatsApp QR Code"
      className={cn("overflow-hidden border bg-card", area ? "fixed inset-x-0 z-50 !mt-0 rounded-none" : chat ? "rounded-xl max-md:fixed max-md:inset-0 max-md:z-50 max-md:!mt-0 max-md:rounded-none max-md:border-0 max-md:pb-[env(safe-area-inset-bottom)] max-md:pt-[env(safe-area-inset-top)]" : "rounded-xl")}
      style={area ? { top: area.inizio, height: area.altezza } : undefined}>
      <div className={cn("flex", area ? "h-full" : chat ? "h-[calc(100dvh-15rem)] min-h-[360px] max-md:h-full max-md:min-h-0" : "h-[calc(100dvh-15rem)] min-h-[360px] max-md:h-[calc(100dvh-18rem)]")}>
        <aside className={`${chat ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-r md:w-72 lg:w-80`}>
          <div className="space-y-2 border-b p-2.5">
            <div className="flex items-center gap-1.5">
              <h2 className="sr-only">Conversazioni</h2>
              <div className="relative min-w-0 flex-1"><Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="h-9 pl-9" aria-label="Cerca conversazioni" placeholder="Cerca nome, numero o anteprima…" value={search} onChange={e => setSearch(e.target.value)} /></div>
              <Button variant="ghost" size="icon" className="shrink-0" aria-label="Aggiorna conversazioni" disabled={q.isFetching} onClick={() => { void q.refetch(); if (chat) void history.refetch(); }}><RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} /></Button>
            </div>
            <div className="flex flex-wrap gap-1">
              <button type="button" className={FILTRO} aria-pressed={!waiting && !showArchive && !mine} onClick={()=>{setWaiting(false);setArchive(false);onlyMine(false)}}>Tutte</button>
              <button type="button" className={FILTRO} aria-pressed={waiting} onClick={()=>{setWaiting(true);setArchive(false)}}><span>Da rispondere</span>{daRispondere>0 && <strong className="tabular-nums">{daRispondere}</strong>}</button>
              {threadRows.some(r=>r.workspace) && <button type="button" aria-pressed={mine} onClick={()=>onlyMine(!mine)} className={FILTRO}>Assegnate a me</button>}
              <button type="button" className={FILTRO} aria-pressed={showArchive} onClick={()=>{setWaiting(false);setArchive(true)}}>Archiviate</button>
            </div>
            {(line || (state.data?.sessions.length??0)>1) && <select className="h-9 w-full rounded-md border bg-background px-2 text-xs" aria-label="Numero aziendale" value={line} onChange={e=>{setLine(e.target.value);choose("")}}>
              <option value="">Tutti i numeri</option>
              {state.data?.sessions.map(s=><option key={s.id} value={s.id}>{s.profile_name || s.purpose} · {s.phone ? `+${s.phone}` : "In collegamento"}</option>)}
            </select>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {q.isLoading && <p role="status" className="p-4 text-sm text-muted-foreground">Caricamento conversazioni…</p>}
            {q.isError && <p role="alert" className="p-3 text-sm text-destructive">Conversazioni non disponibili. Riprova con Aggiorna conversazioni.</p>}
            {visibleChats.map(c => {
              const latest = rows.get(c);
              const session = state.data?.sessions.find(row => row.id === latest?.session_id);
              const aspetta = latest?.direction === "inbound" ? attesaDa(latest.created_at) : null;
              const segue = chiSegue(latest?.workspace?.assignee);
              const silvio = !!latest?.workspace && !latest.workspace.paused && operativa(latest.session_id);
              return <button key={c} type="button" aria-label={c.split("|")[1]} aria-pressed={chat === c}
                className={`flex w-full items-start gap-2.5 border-b px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${chat === c ? "bg-orange-50 dark:bg-orange-500/15" : "hover:bg-muted/60"}`}
                onClick={() => { if (c === chat) return; choose(c); }}>
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">{contact(c)?.split(" ").map(w=>w[0]).join("").slice(0,2).toUpperCase()||<MessageCircle className="h-4 w-4" />}</span>
                <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-2"><span className="truncate text-sm font-medium">{!!pinned[c] && "★ "}{contact(c)||phoneLabel(c.split("|")[1])}</span><time className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{latest && (day(latest.created_at)===day(new Date().toISOString())?clock(latest.created_at):new Date(latest.created_at).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" }))}</time></span>
                  <span className="block truncate text-xs text-muted-foreground"><span className={latest?.direction === "inbound" ? "sr-only" : undefined}>{latest?.direction === "inbound" ? "Ricevuto" : "In uscita"}: </span>{latest?.body || "Allegato"}</span>
                  <span className="mt-1 flex min-h-4 items-center gap-2 overflow-hidden whitespace-nowrap text-[11px] text-muted-foreground">
                    {aspetta && <span className={`inline-flex shrink-0 items-center gap-1 font-medium ${AVVISO}`}><Clock aria-hidden="true" className="h-3 w-3" />{t("Aspetta da {tempo}", { tempo: aspetta })}</span>}
                    {segue ? <span className="inline-flex min-w-0 items-center gap-1"><UserRound aria-hidden="true" className="h-3 w-3 shrink-0" /><span className="truncate">{segue}</span></span>
                      : silvio && <span className="inline-flex shrink-0 items-center gap-1"><Bot aria-hidden="true" className="h-3 w-3" />Silvio</span>}
                    <span className={(state.data?.sessions.length??0)>1 ? "ml-auto min-w-0 shrink-[4] truncate" : "sr-only"} title={session?.phone ? `+${session.phone}` : undefined}>{(state.data?.sessions.length??0)>1 && session?.profile_name ? <>{session.profile_name}<span className="sr-only">QR Code · {session.phone ? `+${session.phone}` : "Numero da verificare"}</span></> : <>QR Code · {session?.phone ? `+${session.phone}` : "Numero da verificare"}</>}</span>
                  </span>
                </span>
              </button>;
            })}
            {!q.isLoading && !q.isError && !visibleChats.length && <div className="p-6 text-center text-sm text-muted-foreground">{showArchive ? "Nessuna chat archiviata corrisponde ai filtri." : search || waiting || line ? "Nessuna conversazione corrisponde alla ricerca." : "Non ci sono ancora conversazioni. I messaggi inviati dalle schede e le risposte compariranno qui."}</div>}
            {q.hasNextPage && <Button variant="ghost" className="w-full" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Carica altre conversazioni</Button>}
          </div>
        </aside>
        <div className={`${chat ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>
          {!chat ? <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center"><MessageCircle aria-hidden="true" className="h-9 w-9 text-emerald-600" /><h3 className="font-semibold">{daRispondere>0 ? (daRispondere===1 ? t("Una persona aspetta risposta") : t("{n} persone aspettano risposta", { n: daRispondere })) : "Le conversazioni del tuo numero aziendale"}</h3><p className="max-w-sm text-sm text-muted-foreground">Seleziona una chat per leggere i messaggi, consultare gli allegati e rispondere.</p><p className="max-w-sm text-xs text-muted-foreground">Puoi iniziare una conversazione dal pulsante Contatta di clienti, commesse e opportunità.</p></div> : <>
            <header className="border-b px-3 py-2">
              <div className="flex items-center gap-2">
                <Button className="-ml-2 shrink-0 md:hidden" variant="ghost" size="icon" aria-label="Torna alle conversazioni" onClick={() => { choose(""); }}><ArrowLeft className="h-4 w-4" /></Button>
                <div className="min-w-0 flex-1"><h3 className="truncate font-semibold leading-tight">{contact(chat)||phoneLabel(chatId)}</h3><p className="sr-only">Canale: WhatsApp QR Code</p>{/* Il numero del cliente, mai il nostro: sotto il suo nome veniva preso per il suo. */}{!!contact(chat) && <p className="truncate text-xs text-muted-foreground">{phoneLabel(chatId)}</p>}</div>
                <span className={`flex shrink-0 items-center gap-1 text-[11px] font-medium ${connected ? "text-emerald-700 dark:text-emerald-300 max-sm:sr-only" : AVVISO}`}><Smartphone aria-hidden="true" className="h-3 w-3" />{connected ? "Connesso" : "Da ricollegare"}</span>
                {canReply && <Button asChild variant="ghost" size="icon" className="shrink-0 md:hidden"><a href={`tel:${phoneLabel(chatId)}`} aria-label={t("Chiama")}><Phone className="h-4 w-4" /></a></Button>}
                {!largo && <Button size="sm" variant="outline" className="shrink-0" aria-expanded={details} onClick={()=>chiudiCliente(!details)}>Dettagli</Button>}
              </div>
              {shared && <div className="mt-1.5 flex min-h-8 items-center gap-2 text-xs">
                <p className="min-w-0 flex-1 leading-snug text-muted-foreground md:truncate">
                  {attesa && <span className={`font-medium ${AVVISO}`}>{t("Aspetta da {tempo}", { tempo: attesa })} · </span>}
                  {shared.assignee===user?.id ? t("Te ne occupi tu") : shared.assignee ? t("Se ne occupa {nome}", { nome: chiSegue(shared.assignee)! }) : t("Nessuno se ne occupa")}
                  {silvioQui && <> · <span className={shared.paused ? AVVISO : undefined}>{shared.paused ? "Silvio in pausa" : t("Silvio attivo")}</span></>}
                </p>
                {canSend && <Button size="sm" variant="outline" className="h-8 shrink-0" disabled={updating}
                  title={silvioQui ? (shared.assignee===user?.id ? t("La chat torna libera e Silvio riprende a rispondere.") : t("La chat passa a te e Silvio smette di rispondere qui.")) : undefined}
                  onClick={()=>void prendi(shared.assignee!==user?.id)}>
                  {shared.assignee===user?.id ? (silvioQui ? t("Lascia a Silvio") : t("Lascia")) : shared.assignee ? t("Passa a me") : t("Prendi in mano")}
                </Button>}
              </div>}
            </header>
            <div className="relative flex min-h-0 flex-1">
            {largo && !colonna && <div className="order-last flex w-11 shrink-0 flex-col items-center border-l py-1.5"><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Apri la colonna")} title={t("Apri la colonna")} onClick={()=>chiudiCliente(true)}><PanelRightOpen className="h-4 w-4" /></Button></div>}
            {mostraCliente && <aside aria-label={t("Cliente")} className={cn("flex min-w-0 flex-col gap-4 overflow-y-auto bg-card p-3 text-sm", largo ? "order-last w-72 pb-20 shrink-0 border-l 2xl:w-80" : "absolute inset-0 z-10 sm:left-auto sm:w-80 sm:border-l sm:shadow-md")}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <strong className="block truncate">{contact(chat) || t("Non ancora in rubrica")}</strong>
                  <span className="block text-muted-foreground">{phoneLabel(chatId)}</span>
                  {(state.data?.sessions.length??0)>1 && <span className="block text-muted-foreground">Rispondi dal numero aziendale {state.data?.sessions.find(s => s.id === sessionId)?.phone ? `+${state.data.sessions.find(s => s.id === sessionId)!.phone}` : "da verificare"}</span>}
                  {contact(chat) && <Link className={`font-medium underline-offset-2 hover:underline ${AVVISO}`} to={"/azienda/marketing/contatti/"+rows.get(chat)?.contact_id}>Apri nel CRM</Link>}
                </div>
                <Button size="icon" variant="ghost" className="-mr-1 -mt-1 h-8 w-8 shrink-0 max-md:h-10 max-md:w-10" aria-label={t("Chiudi la colonna")} title={t("Chiudi la colonna")} onClick={()=>chiudiCliente(false)}><PanelRightClose className="h-4 w-4" /></Button>
              </div>
              {crmId && canViewOrders && <CommesseCliente companyId={companyId} contactId={crmId} />}
              {crmId && canViewOpportunities && <div>
                <p className="text-xs font-medium text-muted-foreground">Opportunità aperte</p>
                {opportunities.isError ? "Dati non disponibili" : !opportunities.data ? "Caricamento…" : <span className="font-medium tabular-nums">{opportunities.data.length} · {opportunities.data.reduce((sum,row)=>sum+Number(row.value??0),0).toLocaleString("it-IT",{style:"currency",currency:"EUR"})}</span>}
              </div>}
              {shared && canSend && <div className="space-y-2">
                <label className="block text-xs font-medium text-muted-foreground">Assegna a
                  <select className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm font-normal text-foreground" value={shared.assignee??""} disabled={updating||!staff.data} onChange={e=>void changeChat("assignee",e.target.value||null)}>
                    <option value="">Nessun assegnatario</option>
                    {shared.assignee&&!staff.data?.some(r=>r.id===shared.assignee)&&<option value={shared.assignee}>Collaboratore</option>}
                    {staff.data?.map(r=><option key={r.id} value={r.id}>{r.first_name} {r.last_name}</option>)}
                  </select>
                </label>
                {silvioQui && <>
                  <Button size="sm" variant="outline" className="w-full" disabled={updating} onClick={()=>void changeChat("paused",!shared.paused)}>{shared.paused?"Riattiva Silvio":"Metti in pausa Silvio"}</Button>
                  <p className="text-xs text-muted-foreground">Vale per i nuovi messaggi di questa chat, per tutta la squadra.</p>
                </>}
              </div>}
              {crmId && crmAccess && <Suspense fallback={<p>Caricamento…</p>}><ChatCrm key={crmId} companyId={companyId} contactId={crmId} name={contact(chat)} access={crmAccess}/></Suspense>}
              <div className="space-y-2">
                <Input type="search" className="h-9 w-full" placeholder="Cerca nei messaggi caricati" aria-label="Cerca nei messaggi caricati" value={find} onChange={e=>{stopSearch();setFind(e.target.value)}}/>
                {find.trim() && (history.hasNextPage || scanning) && <Button variant="outline" size="sm" onClick={()=>scanning?stopSearch():void scanHistory()}>{scanning?"Interrompi ricerca":"Cerca in tutto lo storico"}</Button>}
                {find && <p className="text-xs text-muted-foreground">{messages.length} {messages.length===1?"risultato":"risultati"}</p>}
              </div>
              {rows.has(chat) && <div className="space-y-2">
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" className="flex-1" disabled={updating} onClick={()=>void changeChat("pinned",!pinned[chat])}>{pinned[chat]?"Rimuovi dai preferiti":"Fissa in alto"}</Button>
                  <Button size="sm" variant="outline" className="flex-1" disabled={updating} onClick={()=>void changeChat("archived",archived[chat]!==rows.get(chat)?.id)}>{archived[chat]===rows.get(chat)?.id?"Ripristina":"Archivia"}</Button>
                </div>
                <p className="text-xs text-muted-foreground">{shared?"Preferiti e archivio sono personali e sincronizzati.":"Preferiti e archivio restano in questa scheda del browser."} Un nuovo messaggio riporta la chat in elenco.</p>
              </div>}
            </aside>}
            <div className="flex min-w-0 flex-1 flex-col">
            {!mostraCliente && find && <Button variant="secondary" size="sm" onClick={()=>{stopSearch();setFind("")}}>Cancella filtro · {find}</Button>}
            <div ref={log} onScroll={e=>{
              const el=e.currentTarget;
              follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<60;
              if(follow.current)setUnseen(false);
            }} role="log" aria-label="Messaggi della conversazione" className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-slate-50 p-3 dark:bg-muted/30 sm:p-4">
              {history.hasNextPage && <div className="text-center"><Button variant="outline" size="sm" disabled={scanning || history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>Carica messaggi precedenti</Button></div>}
              {history.isLoading && <p role="status" className="text-center text-sm text-muted-foreground">Caricamento messaggi…</p>}
              {history.isError && <p role="alert" className="text-sm text-destructive">Messaggi non disponibili. Aggiorna la conversazione per riprovare.</p>}
              {messages.map((m,index) => <div key={m.id}>
                {(!index || day(messages[index-1].created_at)!==day(m.created_at)) && <div className="my-3 text-center"><time className="rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground">{day(m.created_at)===day(new Date().toISOString())?"Oggi":day(m.created_at)}</time></div>}
                <article className={`w-fit max-w-[88%] lg:max-w-[72%] rounded-2xl border px-3 py-2 shadow-sm ${m.direction === "outbound" ? "ml-auto rounded-tr-sm border-emerald-100 bg-emerald-100/70 dark:bg-emerald-950" : "rounded-tl-sm bg-background"}`}>
                <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
                {m.media_path&&<AllegatiMessaggio companyId={companyId} files={[{id:m.id,nome:m.media_path.split('/').pop()??'Allegato WhatsApp',mime:m.media_type??undefined,companyWaMessageId:m.id}]}/>}
                <p className="sr-only">{m.direction === "inbound" ? "Ricevuto" : "In uscita"} · WhatsApp QR Code · {new Date(m.created_at).toLocaleString("it-IT")} · {MESSAGE_STATE[m.status] ?? m.status}</p>
                <div className="mt-0.5 text-right text-[11px] text-muted-foreground" title={MESSAGE_STATE[m.status]??m.status}>{clock(m.created_at)} {m.direction==="outbound" && <span className={m.status==="read"?"text-blue-600":m.status==="failed"?"text-destructive":""}>{["read","delivered"].includes(m.status)?"✓✓":m.status==="sent"?"✓":MESSAGE_STATE[m.status]??m.status}</span>}</div>
              </article></div>)}
            </div>
            {unseen && <Button variant="secondary" size="sm" onClick={()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight;follow.current=true;setUnseen(false);}}>Vai agli ultimi messaggi ↓</Button>}
            <div className="max-h-[80%] shrink-0 overflow-auto border-t p-2 max-md:[&_textarea]:text-base">
              {canSend && canReply && !recording && <ChatComposerTools key={chat} companyId={companyId} mode={compose} setMode={setCompose}
                canSchedule={!!(crmId && canSchedule && !file)} to={phoneLabel(chatId)} busy={busy||fileLoading} text={text}
                last={selected.find(m=>m.direction==="inbound")?.body??""}
                apply={value=>{changeDraft();setText(value);setCompose(null)}} schedule={send}/>}
              {canSend ? <><CompanyWhatsappEditor key={chat} compact onRecording={setRecording} label="Risposta WhatsApp QR Code" text={text} onTextChange={value => { changeDraft(); setText(value); }} file={file}
                onFileChange={value => { changeDraft(); setFile(value); }} busy={busy} disabled={!!compose || !canReply || fileLoading} onSend={() => void send()} sendLabel="Invia con questo numero WhatsApp QR Code" />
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
