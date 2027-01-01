import { useCompanyWhatsappThreads } from "@/hooks/useCompanyWhatsappThreads";
import { useConversationDrafts } from '@/hooks/useConversationDrafts';
import { RaccoltaAllegati } from '@/components/conversazioni/RaccoltaAllegati';
import { RicercaEvidenziata } from '@/components/conversazioni/RicercaEvidenziata';
import { AllegatiMessaggio } from '@/components/conversazioni/AllegatiMessaggio';
import { useAllegatiConversazione } from '@/hooks/useAllegatiConversazione';
import { allegatoMedia,leggiAllegati } from '@/lib/conversazioni/allegati';
import { PartnerDetailPanel } from '@/components/conversazioni/PartnerDetailPanel';
import { adapterAziendale } from '@/lib/conversazioni/adapterAziendale';
import { etichettaInterlocutore, testoRicerca, type Interlocutore } from '@/lib/conversazioni/aziendali';
import { ConversazioniAziendali } from "@/components/conversazioni/ConversazioniAziendali";
import { companyWhatsappInboxAccess } from "@/lib/companyWhatsappInboxAccess";
import type { ConversationProvider } from "@/components/whatsapp-locale/CompanyWhatsappProviderFilter";
import { usePermissions } from "@/hooks/usePermissions";
import { useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
import CompanyWhatsappLocaleInbox from "@/components/whatsapp-locale/CompanyWhatsappLocaleInbox";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useConversazioniList,
  useConversazioniTempoReale,
  useConversazioneTimeline,
  useConversazioneDettagli,
  useConversazioneOverlay,
  useConversazioniCerca,
  useAssistenteConversazione,
  type CanaleConversazione,
  type ConversazioneListItem,
} from "@/hooks/useConversazioni";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  Mail, MessageSquare, MessageCircle, StickyNote, Search, Inbox, Instagram, Facebook,
  AlertCircle, ChevronLeft, User, Briefcase, RefreshCw, UserCheck, CheckCircle2, RotateCcw, Info,
  Bot, PauseCircle, ExternalLink, Phone, Check, CheckCheck, X, MoreHorizontal, ChevronDown,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import ConversazioneComposer from "./ConversazioneComposer";
import ContactDetailPanel from "./ContactDetailPanel";
import {
  FILTRI_CANALE, chiaveDettaglio, contaPerCanale, formattaContatto, percorsoMessaggio,
  type FiltroCanale,
} from "@/lib/conversazioni/presentazione";
import { toast } from "sonner";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const CANALE_META: Record<CanaleConversazione, { label: string; Icon: typeof Mail; dot: string }> = {
  email:    { label: "Email",    Icon: Mail,          dot: "bg-blue-500" },
  sms:      { label: "SMS",      Icon: MessageSquare, dot: "bg-violet-500" },
  whatsapp: { label: "WhatsApp", Icon: MessageCircle, dot: "bg-green-500" },
  nota:     { label: "Nota",     Icon: StickyNote,    dot: "bg-amber-500" },
  instagram: { label: "Instagram", Icon: Instagram,   dot: "bg-pink-500" },
  messenger: { label: "Messenger", Icon: Facebook,    dot: "bg-blue-600" },
};

type RigaLocale = Omit<ConversazioneListItem, "entita_tipo"> & {
  entita_tipo: "openwa";
  session: string;
  chat: string;
  numero: string | null;
};
type RigaInbox = RigaLocale | ConversazioneListItem | (Omit<ConversazioneListItem,'entita_tipo'> & {entita_tipo:'fornitore'|'subappaltatore';partner:Interlocutore});
const keyOf = (c: {entita_tipo:string;entita_id:string}) => `${c.entita_tipo}:${c.entita_id}`;

function iniziali(nome: string | null, email: string | null): string {
  const base = (nome || email || "?").trim();
  const parts = base.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return base.slice(0, 2).toUpperCase();
}

function formatOra(ts: string | null): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(intlCampo(), {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(d);
}

function giornoDi(ts: string | null): string {
  if (!ts) return "";
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "" : d.toDateString();
}

/** «Oggi», «Ieri» o «25 settembre 2026», come nella chat del Team. */
function etichettaGiorno(ts: string | null, t: (testo: string) => string): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const oggi = new Date();
  const ieri = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - 1);
  if (d.toDateString() === oggi.toDateString()) return t("Oggi");
  if (d.toDateString() === ieri.toDateString()) return t("Ieri");
  return new Intl.DateTimeFormat(intlCampo(), { day: "numeric", month: "long", year: "numeric" }).format(d);
}

/** «modello · ✗ non consegnato: problema di pagamento…» → «Non consegnato: problema di pagamento…». */
function motivoMancataConsegna(esito: string, tr: (testo: string) => string): string {
  const t = esito.replace(/^modello\s*·\s*/i, "").replace(/^[×✕✗]\s*/, "").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : tr("Non consegnato");
}

function oraDi(ts: string | null): string {
  if (!ts) return "";
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat(intlCampo(), { hour: "2-digit", minute: "2-digit" }).format(d);
}

interface Props {
  companyIdOverride?: string;
}

function ConversazioniInboxClassica({ companyIdOverride }: Props = {}) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const showCompanyLocal = params.get("provider") === "openwa";
  const localPermissions = usePermissions();
  const { profile, effectiveCompany, user } = useAuth();
  const companyId = companyIdOverride ?? effectiveCompany?.id ?? profile?.company_id ?? null;
  const localWaState=useCompanyWhatsappLocale(companyId??undefined,companyId!=="00000000-0000-0000-0000-000000000001");

  const [search, setSearch] = useState("");
  const [chosenKey,setChosenKey]=useState<string|null>(null);
  const selectedKey=params.get('filo')??chosenKey;
  const setSelectedKey=(key:string|null)=>{setChosenKey(key);if(params.has('filo')){const next=new URLSearchParams(params);next.delete('filo');setParams(next,{replace:true});}};
  const [statoFilter, setStatoFilter] = useState<"aperte" | "tutte" | "non_lette" | "mie" | "chiuse">("tutte");
  const [canaleFilter, setCanaleFilter] = useState<CanaleConversazione | "tutti">(()=>params.get('provider')==='meta'?'whatsapp':'tutti');
  const [shownCount, setShownCount] = useState(30);
  const [cercaMessaggi,setCercaMessaggi]=useState('');
  const [raccoltaAperta,setRaccoltaAperta]=useState(false);
  const [messaggioTarget,setMessaggioTarget]=useState<{id:string}|null>(null);
  const bozze=useConversationDrafts(user?.id,companyId);
  const localAccess = companyWhatsappInboxAccess(companyId, localWaState.data, localPermissions);
  const local = useCompanyWhatsappThreads(companyId ?? "", user?.id,
    !!localPermissions.canViewMarketingContacts, localAccess.canRead);
  const localRows = Array.from(local.rows, ([key, row]): RigaLocale => ({
    entita_tipo: "openwa", entita_id: key, session: row.session_id, chat: row.chat_id!,
    numero: localWaState.data?.sessions.find(line => line.id === row.session_id)?.phone ?? null,
    nome: local.names.data?.[row.contact_id ?? ""] || null, email: null,
    telefono: row.chat_id?.endsWith("@c.us") ? "+" + row.chat_id.split("@")[0] : t("Contatto da identificare"),
    ultimo_ts: row.created_at, ultimo_canale: "whatsapp",
    ultimo_direzione: row.direction === "outbound" ? "out" : "in",
    anteprima: row.body || t("Allegato"), non_letti: 0, totale_messaggi: 1,
    stato: row.workspace?.archived === row.id ? "chiusa" : "aperta",
    assegnato_a: row.workspace?.assignee ?? null,
  }));
  const selectProvider = (provider: ConversationProvider, localRow?: RigaLocale) => {
    const next=new URLSearchParams(params);
    next.delete("session");
    next.delete("chat");
    if (localRow) {
      next.set("session", localRow.session);
      next.set("chat", localRow.chat);
    }
    if(provider==="other")next.delete("provider");else next.set("provider",provider);
    setParams(next,{replace:true});
    if (provider !== "openwa") setCanaleFilter(provider === "meta" ? "whatsapp" : "tutti");
  };
  // Scheda contatto/cliente in Sheet sotto xl (il pannello laterale fisso esiste solo da xl in su)
  const [schedaOpen, setSchedaOpen] = useState(false);

  const qc = useQueryClient();
  const { data: lista = [], isLoading, isError, isFetching } = useConversazioniList(companyId);
  const overlay = useConversazioneOverlay(companyId);
  const partnerAdapter=useMemo(()=>companyId?adapterAziendale(companyId):null,[companyId]);
  const [partnerSearch,setPartnerSearch]=useState('');
  useEffect(()=>{const timer=setTimeout(()=>setPartnerSearch(search.trim()),250);return()=>clearTimeout(timer);},[search]);
  const partnerQuery=useInfiniteQuery({queryKey:['inbox-partner-classica',companyId,partnerSearch],initialPageParam:0,enabled:!!partnerAdapter,queryFn:async({pageParam})=>{const pages=await Promise.all(['fornitore','subappaltatore'].map(tipo=>partnerAdapter!.elenco(partnerSearch,pageParam,tipo as 'fornitore'|'subappaltatore')));return {righe:pages.flatMap(p=>p.righe),altre:pages.some(p=>p.altre)};},getNextPageParam:(p,pages)=>p.altre?pages.length:undefined,retry:false,staleTime:30000,refetchInterval:60000,refetchIntervalInBackground:false});
  const partners=useMemo(()=>[...new Map((partnerQuery.data?.pages.flatMap(p=>p.righe)??[]).map(p=>[`${p.tipo}:${p.id}`,p])).values()],[partnerQuery.data]);
  const [selectedPartner,setSelectedPartner]=useState<Interlocutore|null>(null);
  const partnerRighe=useMemo(()=>partners.map((p):RigaInbox=>({entita_tipo:p.tipo as 'fornitore'|'subappaltatore',entita_id:p.id,nome:p.nome,email:p.email,telefono:p.telefono??null,ultimo_ts:p.ultimoTs??null,ultimo_canale:p.ultimoCanale??null,ultimo_direzione:null,anteprima:p.anteprima??etichettaInterlocutore[p.tipo],non_letti:p.nonLetti??0,totale_messaggi:0,stato:p.stato??'aperta',assegnato_a:p.assegnatoA??null,partner:p})),[partners]);
  // Ricerca full-content (degrada a client-side se l'RPC non è ancora deployata).
  const contentSearch = useConversazioniCerca(companyId, partnerSearch);

  const selectedItem = useMemo(
    () => lista.find((c) => keyOf(c) === selectedKey) ?? null,
    [lista, selectedKey],
  );

  // Mobile: filo aperto a tutto schermo come la chat del team (stessa classe su
  // <body>: via header, barra in basso, linguette e padding di <main>). Prima
  // i messaggi avevano 250px fra header, linguette, compositore e barra.
  useEffect(() => {
    const cls = "chat-mobile-conv-open";
    document.body.classList.toggle(cls, !!selectedItem && window.matchMedia("(max-width: 767px)").matches);
  return () => document.body.classList.remove(cls);
  }, [selectedItem]);

  const schedaHref = selectedItem
    ? selectedItem.entita_tipo === "contatto"
      ? `/azienda/marketing/contatti/${selectedItem.entita_id}`
      : `/azienda/clienti/${selectedItem.entita_id}`
    : "";

  const { data: timelineCanali = [], isLoading: timelineLoading, isError: timelineError, refetch: riprovaTimeline } = useConversazioneTimeline(
    selectedItem?.entita_tipo ?? null,
    selectedItem?.entita_id ?? null,
  );
  const inviiSistema=useQuery({queryKey:['inbox-invii-sistema',companyId,selectedItem?.entita_tipo,selectedItem?.entita_id],enabled:!!selectedItem,staleTime:60000,queryFn:async()=>{
    const {supabase}=await import('@/integrations/supabase/client');
    const call=supabase.rpc.bind(supabase) as unknown as (name:string,args:Record<string,unknown>)=>Promise<{data:import('@/hooks/useInviiEmailScheda').InvioEmailScheda[]|null;error:unknown}>;
    const {data,error}=await call('scheda_email_inviate',{p_tipo:selectedItem!.entita_tipo,p_id:selectedItem!.entita_id,p_limite:200});if(error)throw error;return data??[];
  }});
  const timelineTutta=useMemo(()=>{
    const rows=[...timelineCanali];const known=new Set(rows.filter(r=>r.ref_tabella==='email_delivery_log').map(r=>r.ref_id));
    for(const m of inviiSistema.data??[])if(!known.has(m.id))rows.push({canale:'email',direzione:'out',controparte:m.destinatario,oggetto:m.oggetto,testo:m.tipo_invio?`${t('Invio dal gestionale')} · ${m.tipo_invio}`:t('Invio dal gestionale'),media_url:null,ts:m.inviata_il,ref_tabella:'email_delivery_log',ref_id:m.id,mittente:m.mittente,destinatario:m.destinatario,fileAllegati:leggiAllegati(m.allegati,`delivery:${m.id}`)});
    return rows.sort((a,b)=>a.ts.localeCompare(b.ts)||a.ref_id.localeCompare(b.ref_id));
  },[timelineCanali,inviiSistema.data,t]);
  // Da quale numero/casella è partito (o arrivato) ogni messaggio.
  const { data: dettagli } = useConversazioneDettagli(
    selectedItem?.entita_tipo ?? null,
    selectedItem?.entita_id ?? null,
  );
  // Schede per canale nel filo: WhatsApp ed email si leggono separate.
  const [canaleFilo, setCanaleFilo] = useState<FiltroCanale>("tutti");
  const [emailAperte, setEmailAperte] = useState<Set<string>>(new Set());
  const contiCanale = useMemo(() => contaPerCanale(timelineTutta), [timelineTutta]);
  const timelineCanale = useMemo(
    () => (canaleFilo === "tutti" ? timelineTutta : timelineTutta.filter((m) => m.canale === canaleFilo)),
    [timelineTutta, canaleFilo],
  );
  const riferimentiAllegati=useMemo(()=>(raccoltaAperta||cercaMessaggi.trim()?timelineTutta:timelineCanale.slice(-shownCount)).map(m=>({fonte:m.ref_tabella,id:m.ref_id,testo:m.testo,mediaUrl:m.media_url})),[timelineTutta,timelineCanale,shownCount,raccoltaAperta,cercaMessaggi]);
  const allegati=useAllegatiConversazione(companyId,riferimentiAllegati);
  const timeline=useMemo(()=>timelineCanale.filter(m=>!cercaMessaggi.trim()||testoRicerca([m.oggetto,m.testo,...(allegati.data?.messaggi.get(`${m.ref_tabella}:${m.ref_id}`)?.allegati.length?allegati.data.messaggi.get(`${m.ref_tabella}:${m.ref_id}`)!.allegati:m.fileAllegati??[]).map(f=>f.nome)].join(' ')).includes(testoRicerca(cercaMessaggi))),[timelineCanale,cercaMessaggi,allegati.data]);
  const timelineVisibile=cercaMessaggi.trim()?timeline:timeline.slice(-shownCount);
  const gruppiAllegati=timelineTutta.map(m=>({id:`${m.ref_tabella}:${m.ref_id}`,data:m.ts,mittente:m.direzione==='out'?t('Azienda'):selectedItem?.nome??t('Contatto'),files:allegati.data?.messaggi.get(`${m.ref_tabella}:${m.ref_id}`)?.allegati.length?allegati.data.messaggi.get(`${m.ref_tabella}:${m.ref_id}`)!.allegati:m.fileAllegati??(allegatoMedia(m.media_url,m.testo??'',`${m.ref_tabella}:${m.ref_id}:media`)?[allegatoMedia(m.media_url,m.testo??'',`${m.ref_tabella}:${m.ref_id}:media`)!]:[])}));
  const vaiAlMessaggio=(id:string)=>{setRaccoltaAperta(false);setCercaMessaggi('');setCanaleFilo('tutti');setShownCount(timelineTutta.length);setMessaggioTarget({id});};

  // Cambiando conversazione si torna a «Tutto».


  // La chat parte dall'ultimo messaggio, come WhatsApp: all'apertura si va in
  // fondo, e quando arriva un messaggio nuovo si segue solo se si era già in
  // fondo (chi sta rileggendo quelli vecchi non viene strappato via).
  // Scroll diretto sul contenitore: scrollIntoView faceva scorrere anche la
  // pagina intorno. Solo scroll, niente setState.
  const threadRef = useRef<HTMLDivElement>(null);
  const inFondoRef = useRef(true);
  const apertaRef = useRef<string | null>(null);
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    const nuovaConversazione = apertaRef.current !== selectedKey;
    if (nuovaConversazione || inFondoRef.current) {
      el.scrollTop = el.scrollHeight;
      inFondoRef.current = true;
    }
    if (!timelineLoading) apertaRef.current = selectedKey;
  }, [timeline, selectedKey, timelineLoading]);

  useEffect(()=>{if(!messaggioTarget)return;const el=[...threadRef.current?.querySelectorAll<HTMLElement>('[data-message-id]')??[]].find(el=>el.dataset.messageId===messaggioTarget.id);if(el&&threadRef.current)threadRef.current.scrollTop=Math.max(0,el.offsetTop-threadRef.current.offsetTop-20);},[messaggioTarget]);

  // Tempo reale e giro ogni 25 secondi, una ricarica alla volta: vedi l'hook.
  useConversazioniTempoReale(companyId);

  const filtrate = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...lista,...localRows,...(partnerSearch===search.trim()?partnerRighe:[])].filter((c) => {
      if (statoFilter === "non_lette" && c.non_letti <= 0) return false;
      if (statoFilter === "mie" && c.assegnato_a !== user?.id) return false;
      if (statoFilter === "chiuse" && c.stato !== "chiusa") return false;
      // Le conversazioni chiuse compaiono solo nel filtro dedicato (archivio).
      if ((statoFilter === "aperte" || statoFilter === "non_lette" || statoFilter === "mie") && c.stato === "chiusa") return false;
      if (canaleFilter !== "tutti" && (c.entita_tipo === "openwa" || c.ultimo_canale !== canaleFilter)) return false;
      if (q) {
        const clientMatch =
          (c.entita_tipo === "openwa" && (c.numero ?? "").includes(q)) ||
          (c.nome || "").toLowerCase().includes(q) ||
          (c.email || "").toLowerCase().includes(q) ||
          (c.telefono || "").toLowerCase().includes(q) ||
          (c.anteprima || "").toLowerCase().includes(q);
        // Se la ricerca full-content è disponibile, includi anche le entità con un
        // messaggio che combacia nel TESTO (non solo nell'anteprima).
        const contentMatch =
          !!contentSearch.data?.available && contentSearch.data.keys.has(keyOf(c));
        if (!("partner" in c) && !clientMatch && !contentMatch) return false;
      }
      return true;
    }).sort((a,b)=>(b.ultimo_ts??"").localeCompare(a.ultimo_ts??"")||(a.nome??"").localeCompare(b.nome??""));
  }, [lista, localRows, partnerRighe, partnerSearch, search, statoFilter, canaleFilter, user?.id, contentSearch.data]);

  const nonLetteTot = useMemo(
    () => [...lista,...partnerRighe].reduce((n, c) => n + (c.stato !== "chiusa" && c.non_letti > 0 ? 1 : 0), 0),
    [lista,partnerRighe],
  );

  // Apre una conversazione e la segna come letta (scrive last_read_at sull'overlay
  // → il badge non-letti si azzera davvero; prima restava sempre acceso).
  const handleSelect = (c: RigaInbox) => {
    if (c.entita_tipo === "openwa") return selectProvider("openwa", c);
    setSelectedKey(keyOf(c));
    setShownCount(30);setCercaMessaggi('');setRaccoltaAperta(false);setMessaggioTarget(null);
    if ('partner' in c) {setSelectedPartner(c.partner);if(c.non_letti>0)void partnerAdapter?.aggiorna?.(c.partner,{last_read_at:new Date().toISOString()}).then(()=>qc.invalidateQueries({queryKey:['inbox-partner-classica',companyId]})).catch(()=>toast.error(t('Non riesco a segnare la conversazione come letta.')));return;}
    setSelectedPartner(null);setCanaleFilo("tutti");
    if (c.non_letti > 0) {
      overlay.mutate({
        entitaTipo: c.entita_tipo,
        entitaId: c.entita_id,
        patch: { last_read_at: new Date().toISOString() },
      });
    }
  };

  // Dagli avvisi della campanella: ?filo=<entita_tipo>:<entita_id> apre quel filo
  // come un tocco nella lista (quindi lo segna letto, e il trigger chiude anche
  // l'avviso). Il parametro si toglie subito: la freccia indietro torna alla lista.

  const filoLetto=useRef<string|null>(null);
  useEffect(()=>{
    const filo=params.get('filo');const c=lista.find(x=>keyOf(x)===filo);
    if(!filo||!c||filoLetto.current===filo)return;
    filoLetto.current=filo;
    if(c.non_letti>0)overlay.mutate({entitaTipo:c.entita_tipo,entitaId:c.entita_id,patch:{last_read_at:new Date().toISOString()}});
  },[params,lista,overlay]);

  const aggiornaStato = (stato: "aperta" | "chiusa") => {
    if (!selectedItem) return;
    overlay.mutate(
      { entitaTipo: selectedItem.entita_tipo, entitaId: selectedItem.entita_id, patch: { stato } },
      { onSuccess: () => toast.success(stato === "chiusa" ? t("Conversazione chiusa") : t("Conversazione riaperta")) },
    );
  };

  // L'agente WhatsApp (25/09/2026): chi prende la chat lo mette in pausa, e
  // l'agente smette di rispondere a quel contatto finché qualcuno non lo riattiva.
  const assistente = useAssistenteConversazione(
    companyId,
    selectedItem?.entita_tipo ?? null,
    selectedItem?.entita_id ?? null,
  );
  const cambiaPausaAssistente = () => {
    if (!selectedItem || !assistente.data) return;
    const pausa = !assistente.data.inPausa;
    overlay.mutate(
      {
        entitaTipo: selectedItem.entita_tipo,
        entitaId: selectedItem.entita_id,
        patch: {
          bot_in_pausa: pausa,
          bot_in_pausa_motivo: pausa ? "Presa in carico da una persona" : null,
          bot_in_pausa_il: pausa ? new Date().toISOString() : null,
        },
      },
      { onSuccess: () => toast.success(pausa ? t("Assistente in pausa: la conversazione la segui tu") : t("Assistente riattivato")) },
    );
  };

  const assegnaAMe = () => {
    if (!selectedItem || !user?.id) return;
    const mine = selectedItem.assegnato_a === user.id;
    overlay.mutate(
      {
        entitaTipo: selectedItem.entita_tipo,
        entitaId: selectedItem.entita_id,
        patch: { assegnato_a: mine ? null : user.id },
      },
      { onSuccess: () => toast.success(mine ? t("Assegnazione rimossa") : t("Assegnata a te")) },
    );
  };

  if (showCompanyLocal && localAccess.canRead && companyId) return <div className="space-y-3 p-3">
    <div className="flex items-center gap-3"><Button variant="ghost" size="sm" onClick={() => selectProvider("other")}><ChevronLeft className="mr-1 size-4"/>{t('Conversazioni')}</Button><span className="text-sm font-medium">WhatsApp QR Code aziendale</span></div>
    <CompanyWhatsappLocaleInbox key={companyId} companyId={companyId} canViewContacts={localPermissions.canViewMarketingContacts} canSend={localAccess.canSend} initialChat={params.get("session")&&params.get("chat")?`${params.get("session")}|${params.get("chat")}`:""}/>
  </div>;

  return (
    <div className="h-full flex overflow-hidden rounded-xl border bg-card">
      {/* ═══ Sidebar lista ═══ */}
      <aside className={cn(
        "w-full md:w-[300px] md:min-w-[260px] 2xl:w-[340px] min-h-0 border-r flex flex-col bg-background",
        (selectedItem||selectedPartner) ? "hidden md:flex" : "flex",
      )}>
        <div className="p-3 border-b">
          {/* Mobile: il titolo ripete la linguetta sopra; restano ricerca e stato. */}
          <div className="hidden md:flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Inbox className="h-4 w-4" /> {t("Conversazioni")}
            </h2>
            <Button
              variant="ghost" size="icon" className="h-7 w-7"
              aria-label={t("Aggiorna conversazioni")}
              disabled={isFetching}
              onClick={() => {
                // Una lettura già in corso si aspetta, non si rifà.
                void qc.invalidateQueries({queryKey:['inbox-partner-classica',companyId]});
                qc.invalidateQueries({ queryKey: ["conversazioni-lista", companyId] }, { cancelRefetch: false });
                if (selectedItem) qc.invalidateQueries({ queryKey: ["conversazione-timeline", selectedItem.entita_tipo, selectedItem.entita_id] }, { cancelRefetch: false });
              }}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
            </Button>
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Cerca cliente, fornitore o messaggio…")} aria-label={t("Cerca conversazione")} className="pl-8 h-9" />
          </div>
          {/* Filtri stato (triage GHL-style) */}
          <div className="mt-2 flex items-center gap-1 flex-wrap">
            {([
              { k: "non_lette", label: t("Non lette") },
              { k: "tutte", label: t("Tutte") },
              { k: "aperte", label: t("Aperte") },
              { k: "mie", label: t("Mie") },
              { k: "chiuse", label: t("Chiuse") },
            ] as const).map((f) => (
              <button
                key={f.k}
                type="button"
                aria-pressed={statoFilter===f.k}
                onClick={() => setStatoFilter(f.k)}
                className={cn(
                  "tap-compact rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors max-md:h-8 max-md:px-3 max-md:text-xs",
                  statoFilter === f.k ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "bg-muted text-muted-foreground hover:bg-muted/70",
                )}
              >
                {f.label}
                {f.k === "non_lette" && nonLetteTot > 0 && (
                  <span className="ml-1 rounded-full bg-orange-500/15 px-1 tabular-nums">{nonLetteTot}</span>
                )}
              </button>
            ))}
          </div>
          {/* One channel row; provider choices belong only to WhatsApp. */}
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => selectProvider("other")}
              aria-pressed={canaleFilter==='tutti'}
              className={cn("rounded-full px-2 py-0.5 text-[11px] max-md:h-8", canaleFilter === "tutti" ? "bg-foreground/10 font-medium" : "text-muted-foreground hover:bg-muted")}
            >
              {t("Tutti")}
            </button>
            {(Object.keys(CANALE_META) as CanaleConversazione[]).map((ch) => {
              const M = CANALE_META[ch];
              const active = canaleFilter === ch;
              if(ch==='whatsapp'&&localAccess.canRead)return <DropdownMenu key={ch}><DropdownMenuTrigger asChild><button type="button" aria-label={t("Filtra {cosa}",{cosa:t(M.label)})} title={t(M.label)} aria-pressed={active} className={cn("flex items-center gap-0.5 rounded-full p-1 transition-colors max-md:h-8 max-md:px-2",active?"border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300":"text-muted-foreground hover:bg-muted")}><M.Icon className="size-3.5"/><ChevronDown className="size-2.5"/></button></DropdownMenuTrigger><DropdownMenuContent align="start"><DropdownMenuItem onSelect={()=>selectProvider('meta')}>WhatsApp Meta</DropdownMenuItem><DropdownMenuItem onSelect={()=>selectProvider('openwa')}>WhatsApp QR Code aziendale</DropdownMenuItem></DropdownMenuContent></DropdownMenu>;
              return (
                <button
                  key={ch}
                  type="button"
                  aria-label={t("Filtra {cosa}", { cosa: t(M.label) })}
                  title={t(M.label)}
                  aria-pressed={active}
                  onClick={() => {selectProvider(active?'other':ch==='whatsapp'?'meta':'other');if(!active&&ch!=='whatsapp')setCanaleFilter(ch);}}
                  className={cn("rounded-full p-1 transition-colors max-md:h-8 max-md:w-8", active ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted")}
                >
                  <M.Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>
        </div>

        <ScrollArea className="flex-1 min-h-0">
          {isLoading ? (
            <div className="p-2 space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex gap-3 p-2">
                  <Skeleton className="h-10 w-10 rounded-full" />
                  <div className="flex-1 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-3 w-1/2" /></div>
                </div>
              ))}
            </div>
          ) : isError && filtrate.length===0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              <AlertCircle className="h-5 w-5 mx-auto mb-2 text-amber-500" />
              {t("Non riesco a caricare le conversazioni.")}
              <p className="text-xs mt-1">{t("Riprova tra qualche secondo. Se il problema persiste, contatta l'assistenza.")}</p>
            </div>
          ) : filtrate.length === 0 && !partnerQuery.isFetching && partnerSearch===search.trim() ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              <Inbox className="h-5 w-5 mx-auto mb-2 opacity-50" />
              {search ? t("Nessuna conversazione trovata.") : t("Nessuna conversazione.")}
            </div>
          ) : (
            <ul className="divide-y">
              {filtrate.map((c) => {
                const meta = c.ultimo_canale ? CANALE_META[c.ultimo_canale] : null;
                const attivo = keyOf(c) === selectedKey;
                const isCliente = c.entita_tipo === "cliente";
                return (
                  <li key={keyOf(c)}>
                    <button
                      onClick={() => handleSelect(c)}
                      aria-pressed={attivo}
                      className={cn(
                        "w-full text-left px-3 py-2.5 flex gap-3 hover:bg-muted/60 transition-colors",
                        attivo && "bg-muted",
                      )}
                    >
                      <div className="relative shrink-0">
                        <Avatar className="h-10 w-10">
                          <AvatarFallback className={cn("text-xs", isCliente ? "bg-indigo-100 text-indigo-700" : "bg-primary/10 text-primary")}>
                            {iniziali(c.nome, c.email)}
                          </AvatarFallback>
                        </Avatar>
                        {meta && (
                          <span className={cn("absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full ring-2 ring-background flex items-center justify-center", meta.dot)}>
                            <meta.Icon className="h-2.5 w-2.5 text-white" />
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-sm truncate flex items-center gap-1.5">
                            {"partner" in c ? <Briefcase className="h-3 w-3 text-blue-500 shrink-0"/> : isCliente ? <Briefcase className="h-3 w-3 text-indigo-500 shrink-0" /> : <User className="h-3 w-3 text-muted-foreground shrink-0" />}
                            {c.nome || c.email || c.telefono || t("Senza nome")}
                          </span>
                          <span className="text-[10px] text-muted-foreground shrink-0">{formatOra(c.ultimo_ts)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className="text-xs text-muted-foreground truncate">
                            {c.entita_tipo === "openwa" && <strong className="block truncate text-[11px] text-emerald-700 dark:text-emerald-400">WhatsApp QR Code {c.numero && "+" + c.numero}</strong>}
                            {bozze.has(keyOf(c))&&<span className="mr-1 font-semibold text-amber-700">{t("Bozza")} · </span>}{c.ultimo_direzione === "out" ? `${t("Tu:")} ` : ""}{c.anteprima || "—"}
                          </span>
                          {c.non_letti > 0 && (
                            <Badge className="h-5 min-w-5 px-1.5 rounded-full text-[10px] shrink-0">{c.non_letti}</Badge>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {localAccess.canRead && local.q.isError && <Button variant="ghost" onClick={()=>void local.q.refetch()}>{t("Riprova")} · WhatsApp QR Code</Button>}
          {localAccess.canRead && local.q.hasNextPage && canaleFilter === "tutti" &&
            <Button variant="ghost" className="w-full" disabled={local.q.isFetching} onClick={()=>void local.q.fetchNextPage()}>{t("Mostra altre")} · WhatsApp QR Code</Button>}
          {partnerQuery.isError&&<p role="alert" className="p-3 text-xs text-red-700">{t('Non riesco a caricare fornitori e subappaltatori.')} <Button size="sm" variant="ghost" onClick={()=>void partnerQuery.refetch()}>{t('Riprova')}</Button></p>}
          {(partnerQuery.isFetching||partnerSearch!==search.trim())&&<p role="status" className="p-3 text-xs text-muted-foreground">{t('Caricamento interlocutori…')}</p>}
          {partnerQuery.hasNextPage&&<Button variant="ghost" className="w-full" disabled={partnerQuery.isFetching} onClick={()=>void partnerQuery.fetchNextPage()}>{t('Mostra altri interlocutori')}</Button>}
        </ScrollArea>
      </aside>

      {/* ═══ Thread ═══ */}
      {/* key per conversazione + slide-in su mobile: il passaggio lista→thread non è più uno scatto secco */}
      <section
        key={`thread:${selectedKey ?? "vuota"}`}
        className={cn(
          "flex-1 min-w-0 min-h-0 flex flex-col bg-muted/20",
          (selectedItem||selectedPartner) ? "flex max-md:animate-in max-md:slide-in-from-right-4 max-md:fade-in-0 max-md:duration-200" : "hidden md:flex",
        )}
      >
        {selectedPartner&&companyId?<ConversazioniAziendali key={`${companyId}:${selectedPartner.tipo}:${selectedPartner.id}`} companyId={companyId} iniziale={selectedPartner} soloFilo onIndietro={()=>{setSelectedKey(null);setSelectedPartner(null);}} onAggiornato={()=>void qc.invalidateQueries({queryKey:['inbox-partner-classica',companyId]})}/>:!selectedItem ? (
          <div className="flex-1 flex items-center justify-center text-center text-muted-foreground p-8">
            <div>
              <MessageCircle className="h-10 w-10 mx-auto mb-3 opacity-30" />
              <p className="text-sm">{t("Seleziona una conversazione per vedere tutti i messaggi")}<br />{t("(email, WhatsApp, SMS e social), anche con fornitori e subappaltatori.")}</p>
            </div>
          </div>
        ) : (
          <>

            {/* Nome e recapiti su tutta la larghezza, azioni sotto: prima i
                pulsanti si mangiavano lo spazio e il nome usciva «Florin An…».
                Telefono: una riga sola (‹, avatar, nome col telefono, «⋯» con
                le azioni). Con la riga di bottoni sotto la testata prendeva
                ~175px su 812, e ogni bottone lì diventa di 44px. */}
            <header className="px-3 sm:px-4 py-2 border-b bg-background shrink-0 space-y-1.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <Button variant="ghost" size="icon" className="md:hidden -ml-1 h-8 w-8 shrink-0" aria-label={t("Torna alla lista")} onClick={() => setSelectedKey(null)}>
                  <ChevronLeft className="h-5 w-5" />
                </Button>
                <Link to={schedaHref} className="tap-compact shrink-0" aria-label={t("Apri la scheda del contatto")}>
                  <Avatar className="h-9 w-9">
                    <AvatarFallback className={cn("text-xs", selectedItem.entita_tipo === "cliente" ? "bg-indigo-100 text-indigo-700" : "bg-primary/10 text-primary")}>
                      {iniziali(selectedItem.nome, selectedItem.email)}
                    </AvatarFallback>
                  </Avatar>
                </Link>
                <div className="min-w-0 flex-1">
                  <Link
                    to={schedaHref}
                    className="tap-compact font-semibold text-sm hover:underline flex items-center gap-1.5 min-w-0"
                    title={t("Apri la scheda completa")}
                  >
                    <span className="truncate">{selectedItem.nome || selectedItem.email || t("Senza nome")}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
                  </Link>
                  <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    {selectedItem.telefono && (
                      <a href={`tel:${selectedItem.telefono}`} className="tap-compact inline-flex items-center gap-1 hover:text-foreground">
                        <Phone className="h-3 w-3" />{selectedItem.telefono}
                      </a>
                    )}
                    {selectedItem.email && (
                      <span className="inline-flex items-center gap-1 min-w-0 max-md:hidden"><Mail className="h-3 w-3 shrink-0" /><span className="truncate">{selectedItem.email}</span></span>
                    )}
                  </div>
                </div>
                <Badge variant="secondary" className="gap-1 shrink-0 max-md:hidden">
                  {selectedItem.entita_tipo === "cliente" ? <Briefcase className="h-3 w-3" /> : <User className="h-3 w-3" />}
                  {selectedItem.entita_tipo === "cliente" ? t("Cliente") : t("Contatto")}
                </Badge>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="tap-compact h-9 w-9 shrink-0 md:hidden" aria-label={t("Azioni sulla conversazione")}>
                      <MoreHorizontal className="h-5 w-5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem onClick={() => setSchedaOpen(true)}>
                      <Info className="h-4 w-4 mr-2" /> {t("Scheda")}
                    </DropdownMenuItem>
                    {selectedItem.entita_tipo === "contatto" && assistente.data?.haAgente && (
                      <DropdownMenuItem onClick={cambiaPausaAssistente} disabled={overlay.isPending}>
                        {assistente.data.inPausa
                          ? <><Bot className="h-4 w-4 mr-2" /> {t("Riattiva l'assistente")}</>
                          : <><PauseCircle className="h-4 w-4 mr-2" /> {t("Metti in pausa l'assistente")}</>}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={assegnaAMe} disabled={overlay.isPending}>
                      <UserCheck className="h-4 w-4 mr-2" />
                      {selectedItem.assegnato_a === user?.id ? t("Togli l'assegnazione") : t("Assegna a me")}
                    </DropdownMenuItem>
                    {selectedItem.stato === "chiusa" ? (
                      <DropdownMenuItem onClick={() => aggiornaStato("aperta")} disabled={overlay.isPending}>
                        <RotateCcw className="h-4 w-4 mr-2" /> {t("Riapri")}
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem onClick={() => aggiornaStato("chiusa")} disabled={overlay.isPending}>
                        <CheckCircle2 className="h-4 w-4 mr-2" /> {t("Chiudi")}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {/* Azioni GHL: scheda (sotto xl) / pausa assistente / assegna a me / chiudi-riapri */}
              <div className="flex flex-wrap items-center gap-1 max-md:hidden">
                <Button
                  variant="ghost" size="sm" className="h-7 gap-1.5 text-xs xl:hidden"
                  onClick={() => setSchedaOpen(true)}
                >
                  <Info className="h-3.5 w-3.5" /> {t("Scheda")}
                </Button>
                {selectedItem.entita_tipo === "contatto" && assistente.data?.haAgente && (
                  <Button
                    variant={assistente.data.inPausa ? "secondary" : "ghost"}
                    size="sm" className="h-7 gap-1.5 text-xs"
                    onClick={cambiaPausaAssistente} disabled={overlay.isPending}
                    title={assistente.data.inPausa
                      ? t("L'assistente non risponde a questo contatto{motivo}. Clicca per riattivarlo.", { motivo: assistente.data.motivo ? ` (${assistente.data.motivo})` : "" })
                      : t("Metti in pausa l'assistente WhatsApp per questo contatto")}
                  >
                    {assistente.data.inPausa ? <PauseCircle className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                    {assistente.data.inPausa ? t("Assistente in pausa") : t("Pausa assistente")}
                  </Button>
                )}
                <Button
                  variant={selectedItem.assegnato_a === user?.id ? "secondary" : "ghost"}
                  size="sm" className="h-7 gap-1.5 text-xs"
                  onClick={assegnaAMe} disabled={overlay.isPending}
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  {selectedItem.assegnato_a === user?.id ? t("Assegnata a te") : t("Assegna a me")}
                </Button>
                {selectedItem.stato === "chiusa" ? (
                  <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => aggiornaStato("aperta")} disabled={overlay.isPending}>
                    <RotateCcw className="h-3.5 w-3.5" />{t("Riapri")}
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => aggiornaStato("chiusa")} disabled={overlay.isPending}>
                    <CheckCircle2 className="h-3.5 w-3.5" />{t("Chiudi")}
                  </Button>
                )}
              </div>
            </header>

            {/* Canale del filo: WhatsApp ed email separati, con il conteggio */}
            {!timelineLoading && (contiCanale.whatsapp > 0 || contiCanale.email > 0 || contiCanale.sms > 0) && (
              <div className="flex items-center gap-1 border-b bg-background px-3 py-1.5 sm:px-6">
                {FILTRI_CANALE.filter((f) => f.chiave === "tutti" || contiCanale[f.chiave] > 0).map((f) => (
                  <button
                    key={f.chiave}
                    type="button"
                    onClick={() => setCanaleFilo(f.chiave)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition-colors",
                      canaleFilo === f.chiave
                        ? f.chiave === "whatsapp" ? "bg-green-600 text-white"
                          : "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
                        : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {f.chiave === "whatsapp" && <MessageCircle className="h-3 w-3" />}
                    {f.chiave === "email" && <Mail className="h-3 w-3" />}
                    {f.chiave === "sms" && <MessageSquare className="h-3 w-3" />}
                    {f.etichetta}
                    <span className="tabular-nums opacity-80">{contiCanale[f.chiave]}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2 border-b bg-background px-3 py-2"><Input aria-label={t('Cerca nello storico della conversazione')} placeholder={t('Cerca messaggi, oggetti o allegati…')} className="h-8 min-w-0 flex-1 text-xs" value={cercaMessaggi} onChange={e=>setCercaMessaggi(e.target.value)}/>{cercaMessaggi&&<button type="button" className="text-xs text-slate-500" onClick={()=>setCercaMessaggi('')}>{t('Azzera')}</button>}<Button size="sm" variant="outline" className="h-8 text-xs" onClick={()=>setRaccoltaAperta(true)}>{t('Allegati')}</Button></div>
            {cercaMessaggi.trim()&&<p role="status" className="border-b bg-background px-3 py-1 text-[11px] text-slate-500">{timeline.length} {t('risultati nello storico accessibile')}{allegati.isFetching?` · ${t('Ricerca negli allegati…')}`:''}</p>}
            {timelineError&&<p role="alert" className="border-b bg-amber-50 px-3 py-2 text-xs text-amber-800">{t('Non riesco a caricare lo storico. La bozza resta conservata.')} <button type="button" className="underline" onClick={()=>void riprovaTimeline?.()}>{t('Riprova storico')}</button></p>}
            <div
              ref={threadRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                inFondoRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              }}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-6 lg:px-10 py-3 bg-slate-50 dark:bg-gray-950"
            >
              {timelineLoading ? (
                <div className="space-y-3 max-w-3xl mx-auto">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className={cn("h-14 rounded-2xl w-2/3", i % 2 ? "ml-auto" : "")} />
                  ))}
                </div>
              ) : timeline.length === 0 ? (
                <div className="text-center text-sm text-muted-foreground py-10">{timelineError?t('Lo storico non è disponibile.'):cercaMessaggi.trim()?t('Nessun messaggio corrisponde alla ricerca.'):t("Nessun messaggio in questa conversazione.")}</div>
              ) : (
                // min-h-full + justify-end: con pochi messaggi stanno in basso
                // vicino alla barra, come nella chat del Team.
                <div className="flex min-h-full flex-col justify-end gap-1.5">
                  {!cercaMessaggi.trim()&&timeline.length > shownCount && (
                    <div className="text-center pb-1">
                      <Button
                        variant="ghost" size="sm" className="text-xs text-muted-foreground"
                        onClick={() => setShownCount((n) => n + 30)}
                      >{t("Carica precedenti ({n})", { n: timeline.length - shownCount })}</Button>
                    </div>
                  )}
                  {timelineVisibile.map((m, i, visibili) => {
                    // Il canale non basta: "whatsapp" copre sia quello
                    // ufficiale (Meta) sia quello locale. Li distingue la
                    // tabella d'origine — e per il locale `oggetto` porta il
                    // numero da cui e' partito, che con piu' numeri collegati
                    // e' l'informazione che serve davvero.
                    const locale = m.ref_tabella === "openwa_messages";
                    const meta = CANALE_META[m.canale] ?? CANALE_META.email;
                    const etichetta = locale ? "WhatsApp QR Code" : m.canale === "whatsapp" ? "WhatsApp Meta" : t(meta.label);
                    const out = m.direzione === "out";
                    // Per l'email `oggetto` è l'oggetto; per il WhatsApp
                    // ufficiale è l'esito («modello · ✓✓ letto», «× non consegnato: …»).
                    const oggetto = (m.oggetto ?? "").trim();
                    const eEmail = m.canale === "email";
                    const nonConsegnato = !eEmail && !locale && /non consegnat|fallit|rifiutat/i.test(oggetto);
                    const letto = !eEmail && /letto/i.test(oggetto);
                    const consegnato = !eEmail && /consegnat/i.test(oggetto) && !nonConsegnato;
                    const modello = !eEmail && /modello/i.test(oggetto);
                    const details=allegati.data?.messaggi.get(`${m.ref_tabella}:${m.ref_id}`);
                    const info={allegati:details?.allegati??[],mittente:details?.mittente??m.mittente,destinatario:details?.destinatario??m.destinatario};
                    const mediaFallback=allegatoMedia(m.media_url,m.testo??'',`${m.ref_tabella}:${m.ref_id}:media`);
                    const files=info?.allegati.length?info.allegati:m.fileAllegati?.length?m.fileAllegati:mediaFallback?[mediaFallback]:[];
                    const from=m.canale==='whatsapp'?formattaContatto(selectedItem.telefono||m.controparte):info.mittente||m.controparte;
                    const mittente=out?(m.canale==='whatsapp'?t('Azienda'):info.mittente||t('Azienda')):selectedItem.nome&&from&&!from.toLowerCase().includes(selectedItem.nome.toLowerCase())?`${selectedItem.nome} · ${from}`:from||selectedItem.nome||t('Mittente non indicato');
                    const testoVisibile=files.length&&(!m.testo||/^\[(audio|immagine|video|documento|allegato)\]$/i.test(m.testo.trim()))?null:m.testo||(m.media_url?t('Allegato'):'—');
                    const prima = visibili[i - 1];
                    const nuovoGiorno = !prima || giornoDi(prima.ts) !== giornoDi(m.ts);
                    return (
                      <div key={`${m.ref_tabella}:${m.ref_id}`} data-message-id={`${m.ref_tabella}:${m.ref_id}`} className={messaggioTarget?.id===`${m.ref_tabella}:${m.ref_id}`?"rounded-lg ring-2 ring-blue-300 ring-offset-2":undefined}>
                        {nuovoGiorno && (
                          <div className="flex justify-center my-3">
                            <span className="bg-white dark:bg-[#202c33] text-[#54656f] dark:text-gray-400 text-[11px] font-medium px-2.5 py-0.5 rounded-lg shadow-sm">
                              {etichettaGiorno(m.ts, t)}
                            </span>
                          </div>
                        )}
                        {eEmail ? (
                          // ── EMAIL: scheda con intestazione, non una bolla di chat ──
                          (() => {
                            const perc = percorsoMessaggio(dettagli?.get(chiaveDettaglio(m.ref_tabella, m.ref_id)))??(info?.mittente||info?.destinatario?{da:info?.mittente??'',a:info?.destinatario??'',via:''}:null);
                            const id = `${m.ref_id}-${i}`;
                            const testo = (m.testo ?? "").trim();
                            const lunga = testo.length > 360 || testo.split("\n").length > 8;
                            const aperta = emailAperte.has(id);
                            return (
                              <div className={cn("flex", out ? "justify-end" : "justify-start")}>
                                <div
                                  className={cn(
                                    "w-full max-w-[88%] rounded-lg border bg-white shadow-sm dark:bg-card",
                                    out ? "border-blue-200 border-r-4 border-r-blue-500" : "border-slate-200 border-l-4 border-l-blue-500",
                                  )}
                                >
                                  <div className="flex items-center gap-1.5 border-b bg-blue-50/70 px-3 py-1.5 text-[11px] dark:bg-blue-950/30">
                                    <Mail className="h-3.5 w-3.5 text-blue-600" />
                                    <span className="font-semibold text-blue-700 dark:text-blue-300">{out ? t("Email inviata") : t("Email ricevuta")}</span>
                                    <span className="ml-auto text-muted-foreground" title={formatOra(m.ts)}>{oraDi(m.ts)}</span>
                                  </div>
                                  <div className="space-y-0.5 px-3 pt-2 text-[11px] text-muted-foreground">
                                    {perc ? (
                                      <>
                                        <p><span className="font-medium text-foreground/70">{t("Da:")}</span> {perc.da || "—"}</p>
                                        <p><span className="font-medium text-foreground/70">A:</span> {perc.a || "—"}</p>
                                        {perc.via && <p><span className="font-medium text-foreground/70">{t("Tramite:")}</span> {perc.via}</p>}
                                      </>
                                    ) : (
                                      <p><span className="font-medium text-foreground/70">{out ? "A:" : t("Da:")}</span> {m.controparte || "—"}</p>
                                    )}
                                  </div>
                                  <div className="px-3 pb-2.5 pt-1.5">
                                    {oggetto && <p className="text-[13px] font-semibold leading-snug"><RicercaEvidenziata testo={oggetto} query={cercaMessaggi}/></p>}
                                    <p className={cn("mt-1 whitespace-pre-wrap break-words text-[13px] leading-snug", lunga && !aperta && "line-clamp-6")}>
                                      <RicercaEvidenziata testo={testo||"—"} query={cercaMessaggi}/>
                                    </p>
                                    <AllegatiMessaggio files={files} companyId={companyId??''} onRiprova={()=>void allegati.refetch()}/>
                                    {lunga && (
                                      <button
                                        type="button"
                                        className="mt-1 text-[11px] font-medium text-blue-600 hover:underline"
                                        onClick={() => setEmailAperte((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(id)) next.delete(id); else next.add(id);
                                          return next;
                                        })}
                                      >
                                        {aperta ? t("Mostra meno") : t("Mostra tutto")}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })()
                        ) : (
                          // ── WHATSAPP / SMS / altro: mittente unico, senza identificativi tecnici ──
                          (() => {
                            return (
                              <div className={cn("flex", out ? "justify-end" : "justify-start")}>
                                <div
                                  className={cn(
                                    "relative max-w-[75%] min-w-[96px] rounded-lg px-2.5 py-1.5 shadow-sm",
                                    out
                                      ? "bg-[#d9fdd3] dark:bg-[#005c4b] text-foreground rounded-tr-none"
                                      : "bg-white dark:bg-[#202c33] text-foreground rounded-tl-none border-l-4 border-l-green-500 border-y border-r border-y-green-100 border-r-green-100 dark:border-green-900/40",
                                  )}
                                >
                                  <p className="mb-0.5 flex flex-wrap items-center gap-1 text-[10px] font-semibold text-green-700 dark:text-green-400">
                                    <meta.Icon className="h-3 w-3" />
                                    {etichetta}{modello ? ` ${t("· modello")}` : ""}<span className="font-normal text-slate-500"> · {mittente}</span>
                                  </p>
                                  <>{testoVisibile&&<p className="text-[13px] leading-snug whitespace-pre-wrap break-words pr-[4.5rem]"><RicercaEvidenziata testo={testoVisibile} query={cercaMessaggi}/></p>}</>
                                  {!!files.length&&<div className="pb-4"><AllegatiMessaggio files={files} companyId={companyId??''} onRiprova={()=>void allegati.refetch()}/></div>}
                                  {nonConsegnato && (
                                    <p className="mt-1 text-[11px] font-medium text-red-600 dark:text-red-400 pr-[4.5rem]">
                                      {motivoMancataConsegna(oggetto, t)}
                                    </p>
                                  )}
                                  <span
                                    className="absolute bottom-1 right-2 flex items-center gap-0.5 text-[10px] text-[#667781] dark:text-gray-400"
                                    title={`${etichetta} · ${formatOra(m.ts)}`}
                                  >
                                    {oraDi(m.ts)}
                                    {out && !locale && (
                                      nonConsegnato ? <X className="h-3 w-3 text-red-500" />
                                        : letto ? <CheckCheck className="h-3.5 w-3.5 text-blue-500" />
                                        : consegnato ? <CheckCheck className="h-3.5 w-3.5" />
                                        : <Check className="h-3 w-3" />
                                    )}
                                  </span>
                                </div>
                              </div>
                            );
                          })()
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {!!allegati.data?.errori.length&&<p role="status" className="border-t px-3 py-1 text-[11px] text-slate-500">{t('Alcuni allegati non sono disponibili.')} <button className="underline" onClick={()=>void allegati.refetch()}>{t('Riprova allegati')}</button></p>}
            {inviiSistema.isError&&<p role="alert" className="border-t px-3 py-1 text-xs text-amber-700">{t('Alcuni invii del sistema non sono disponibili.')} <button className="underline" onClick={()=>void inviiSistema.refetch()}>{t('Riprova')}</button></p>}
            <ConversazioneComposer
              key={keyOf(selectedItem)}
              entitaTipo={selectedItem.entita_tipo}
              entitaId={selectedItem.entita_id}
              email={selectedItem.email}
              telefono={selectedItem.telefono}
            />
          </>
        )}
      </section>

      {raccoltaAperta&&selectedItem&&companyId&&<RaccoltaAllegati key={`assets:${selectedKey}`} companyId={companyId} gruppi={gruppiAllegati} onClose={()=>setRaccoltaAperta(false)} onMessaggio={vaiAlMessaggio} loading={allegati.isFetching} error={!!allegati.data?.errori.length||allegati.isError} onRetry={()=>void allegati.refetch()}/>}
      {selectedPartner&&companyId&&<PartnerDetailPanel key={`details:${selectedPartner.tipo}:${selectedPartner.id}`} persona={selectedPartner} companyId={companyId}/>}
      {/* ═══ Pannello laterale scheda (GHL-style) — fisso da xl in su ═══ */}
      {selectedItem && (
        <div className="hidden min-h-0 w-60 shrink-0 border-l xl:flex 2xl:w-72">
          <ContactDetailPanel entitaTipo={selectedItem.entita_tipo} entitaId={selectedItem.entita_id} />
        </div>
      )}

      {/* Scheda in Sheet sotto xl (prima era irraggiungibile da mobile/tablet) */}
      {selectedItem && (
        <Sheet open={schedaOpen} onOpenChange={setSchedaOpen}>
          <SheetContent side="right" className="p-0 sm:max-w-md">
            <VisuallyHidden><SheetTitle>{t("Scheda contatto")}</SheetTitle></VisuallyHidden>
            <ContactDetailPanel entitaTipo={selectedItem.entita_tipo} entitaId={selectedItem.entita_id} />
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

/** One inbox: native channel history, composer and partner document conversations. */
export default function ConversazioniInbox(props:Props={}) {return <ConversazioniInboxClassica {...props}/>;}
