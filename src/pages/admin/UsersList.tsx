import "./directory.css";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuCheckboxItem } from "@/components/ui/dropdown-menu";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useAccountsOverview, useCompanyGroups } from "@/hooks/superadmin/useCompanyGroups";
import { nomeRuolo as nomeRuoloAzienda } from "@/lib/permessi/ruoliUtente";
import { useEffect, useRef, useState } from "react";
import { formatDistanceToNow, format, isValid } from "date-fns";
import { it } from "date-fns/locale";
import {
  Search, ChevronLeft, ChevronRight, Ban, CheckCircle2, KeyRound,
  MonitorSmartphone,
} from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useDebounce } from "@/hooks/useDebounce";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  useAdminUsers, useAdminUserSessions, useAdminUserActions,
  type AdminUserRow,
} from "@/hooks/superadmin/useAdminUsers";

const fields = ["Azienda principale","Ruoli","Stato","Ultima attività","Ultimo login","Sessioni","Tentativi falliti","Email","Telefono","Registrazione","Blocco fino al"];
function dateLabel(value?:string|null, time=false) {
  return value && isValid(new Date(value)) ? format(new Date(value), time ? "dd/MM/yyyy HH:mm" : "dd/MM/yyyy") : "—";
}
const PAGE_SIZE = 50;
const RUOLI_PIATTAFORMA: Record<string, string> = {
  super_admin: "Superadmin", customer: "Cliente portale", accountant: "Commercialista",
  multi_company_user: "Accesso a più aziende", referrer: "Segnalatore",
  platform_callcenter: "Call Center piattaforma", platform_sales: "Venditore piattaforma",
  platform_support: "Assistenza piattaforma", platform_admin: "Amministratore piattaforma",
};
function nomeRuolo(role: string) { return RUOLI_PIATTAFORMA[role] ?? nomeRuoloAzienda(role); }

const FILTRI_STATO = [
  { valore: null as null, etichetta: "Tutti" },
  { valore: "attivi" as const, etichetta: "Attivi" },
  { valore: "bloccati" as const, etichetta: "Bloccati" },
  { valore: "mai_entrati" as const, etichetta: "Mai entrati" },
];

function quandoDa(iso: string | null): string {
  if (!iso) return "mai";
  if (!isValid(new Date(iso))) return "Data non disponibile";
  return formatDistanceToNow(new Date(iso), { addSuffix: true, locale: it });
}

/** Pannello laterale con la storia dell'utente e le azioni amministrative. */
const eventNames:Record<string,string> = {
  reset_password:"Password reimpostata", reset_email_accepted:"Richiesta email accettata",reset_email_failed:"Invio email non riuscito",
  block_user:"Account bloccato",unblock_user:"Account sbloccato",revoke_sessions:"Sessioni revocate",
};
function SchedaUtente({
  utente, aperta, onClose,remember,
}: { utente: AdminUserRow | null; aperta: boolean; remember:()=>void; onClose: () => void }) {
  const [sessionPage,setSessionPage]=useState(0);
  const [confirm,setConfirm]=useState<"block"|"revoke"|null>(null);
  const [reason,setReason]=useState("");
  const lock=useRef(false);
  const { data: detail, isLoading, error: sessionError, refetch: retrySessions } = useAdminUserSessions(utente?.id ?? null,sessionPage);
  const sessioni=detail?.sessions?.slice(0,20) ?? [];
  const { setBlocked, revokeSessions, resetPassword } = useAdminUserActions();
  const [confermaReset, setConfermaReset] = useState(false);
  const resetting = useRef(false);

  if (!utente) return null;
  const busy=setBlocked.isPending || revokeSessions.isPending || resetPassword.isPending;
  const temporary=utente.temporaneo;
  const blocked=utente.bloccato || temporary;
  const action=confirm==="revoke"?"Chiudi tutte le sessioni":blocked?"Sblocca":"Blocca";

  return (
    <>
      <Sheet open={aperta} onOpenChange={(v) => !v && onClose()}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex flex-wrap items-center gap-2">
              {utente.nome ?? utente.email}
              {blocked && <Badge variant="destructive">{temporary && !utente.blocco_manuale ? "Blocco temporaneo":"Bloccato"}</Badge>}
            </SheetTitle>
            <SheetDescription className="break-all">{utente.email || "Email non disponibile"}</SheetDescription>
          </SheetHeader>

          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-3 text-sm [overflow-wrap:anywhere]">
              <div>
                <p className="text-xs text-muted-foreground">Azienda</p>
                {utente.azienda_id ? <a onClick={remember} href={`/admin/aziende/${utente.azienda_id}?tab=team`} className="text-primary hover:underline">{utente.azienda_nome ?? "Apri team"}</a> : "—"}
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Telefono</p>
                <p className="font-medium">{utente.telefono ?? "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Ultima attività</p>
                <p className="font-medium">{dateLabel(utente.ultimo_accesso,true)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Tentativi falliti</p>
                <p className={`font-medium ${utente.tentativi_falliti > 0 ? "text-amber-600" : ""}`}>
                  {utente.tentativi_falliti}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-muted-foreground">Ruoli</p>
                <div className="flex flex-wrap gap-1 mt-1">
                  {(utente.ruoli ?? []).map((r) => (
                    <Badge key={r} variant="secondary" className="text-[10px]">{nomeRuolo(r)}</Badge>
                  ))}
                  {(!utente.ruoli || utente.ruoli.length === 0) && (
                    <span className="text-sm text-muted-foreground">nessun ruolo assegnato</span>
                  )}
                </div>
              </div>
              <div><p className="text-xs text-muted-foreground">Ultimo login</p>{utente.ultimo_login===undefined?"Non disponibile":dateLabel(utente.ultimo_login,true)}</div>
              <div><p className="text-xs text-muted-foreground">Registrazione</p>{dateLabel(utente.creato_il)}</div>
              {detail?.shared && <div className="col-span-2 flex flex-wrap gap-2">
                <span className="text-muted-foreground">Aziende condivise</span>
                {detail.shared.length ? detail.shared.map(c=><a key={c.id} href={`/admin/aziende/${c.id}?tab=team`} className="text-primary hover:underline">{c.name}</a>) : "Nessuna"}
              </div>}
              {temporary && <p className="col-span-2 text-amber-700">Blocco temporaneo fino al {dateLabel(utente.bloccato_fino,true)}{utente.blocco_manuale && " · presente anche un blocco manuale"}</p>}
              {blocked && utente.motivo_blocco && (
                <div className="col-span-2 rounded-md bg-destructive/10 p-2.5">
                  <p className="text-xs text-destructive font-medium">Motivo del blocco</p>
                  <p className="text-sm">{utente.motivo_blocco}</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 border-y py-3">
              <Button variant="outline" size="sm" disabled={busy} onClick={()=>{setReason("");setConfirm("block");}}>
                {blocked ? <CheckCircle2 className="mr-1 h-4 w-4"/> : <Ban className="mr-1 h-4 w-4"/>}
                {blocked ? "Sblocca" : "Blocca"}
              </Button>
              <Button variant="outline" size="sm" disabled={busy || !utente.email || utente.ruoli?.includes("super_admin")} onClick={()=>setConfermaReset(true)}>
                <KeyRound className="mr-1 h-4 w-4"/>Reset password
              </Button>
              <Button variant="outline" size="sm" disabled={busy} onClick={()=>setConfirm("revoke")}>
                <MonitorSmartphone className="mr-1 h-4 w-4"/>Chiudi tutte le sessioni
              </Button>
            </div>
            {detail?.events && <details>
              <summary className="cursor-pointer text-sm font-medium">Registro amministrativo · ultimi 25 eventi</summary>
              {!detail.events.length && <p className="py-2 text-xs">Nessun evento registrato</p>}
              {detail.events.map((event,i)=><div key={i} className="flex justify-between gap-2 border-b py-2 text-xs">
                <span>{eventNames[event.action] ?? event.action}</span><span>{dateLabel(event.created_at,true)}</span>
              </div>)}
            </details>}
            <div>
              <h3 className="text-sm font-semibold mb-2">Storico sessioni</h3>
              <p className="mb-2 text-xs text-muted-foreground">{utente.sessioni_attive} con attività nelle ultime 24 ore. Lo storico include anche sessioni più vecchie.</p>
              {(sessionPage>0 || (detail?.sessions?.length??0)>20) && <div className="flex justify-between">
                <Button size="sm" disabled={!sessionPage || isLoading} onClick={()=>setSessionPage(p=>p-1)}>Più recenti</Button>
                <Button size="sm" disabled={(detail?.sessions?.length??0)<=20 || isLoading} onClick={()=>setSessionPage(p=>p+1)}>Più vecchie</Button>
              </div>}
              {isLoading && <Skeleton className="h-24 w-full" />}
              {!isLoading && !sessionError && (sessioni ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">Nessun accesso registrato.</p>
              )}
              {sessionError && <div role="alert" className="text-sm text-destructive"><p>Impossibile caricare le sessioni.</p><Button variant="outline" size="sm" onClick={() => void retrySessions()}>Riprova sessioni</Button></div>}
              <div className="space-y-2">
                {(!sessionError ? sessioni ?? [] : []).map((s) => (
                  <div key={s.id} className="rounded-md border p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        {[s.browser, s.sistema, s.dispositivo].filter(Boolean).join(" · ") || "dispositivo sconosciuto"}
                      </span>
                      {s.attiva
                        ? <Badge className="text-[10px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">aperta</Badge>
                        : <Badge variant="outline" className="text-[10px]">chiusa</Badge>}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                      <span className="font-mono">{s.ip ?? "IP non registrato"}</span>
                      <span>{s.ultima_attivita && isValid(new Date(s.ultima_attivita)) ? format(new Date(s.ultima_attivita), "d MMM yyyy HH:mm", { locale: it }) : "—"}</span>
                      {s.azienda_nome && <span>{s.azienda_nome}</span>}
                    </div>
                    {s.motivo_revoca && (
                      <p className="mt-1 text-amber-700 dark:text-amber-400">{s.motivo_revoca}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={!!confirm} onOpenChange={open=>{if(!open && !busy)setConfirm(null);}}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{action} · {utente.nome || utente.email}</AlertDialogTitle>
            <AlertDialogDescription>{utente.email} · {utente.azienda_nome || "Senza azienda"}. {confirm==="revoke"
              ? "Verranno chiusi gli accessi su tutti i dispositivi, anche quelli inattivi da più di 24 ore."
              : blocked ? "Saranno rimossi i blocchi manuali e temporanei." : "L’utente perderà l’accesso a tutte le aziende e le sessioni saranno chiuse."}</AlertDialogDescription>
          </AlertDialogHeader>
          {confirm==="block" && !blocked && <Input aria-label="Motivo del blocco" placeholder="Motivo del blocco" value={reason} maxLength={240} onChange={e=>setReason(e.target.value)}/>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Annulla</AlertDialogCancel>
            <AlertDialogAction disabled={busy || (confirm==="block" && !blocked && !reason.trim())} onClick={e=>{
              e.preventDefault();
              if(lock.current || !confirm)return;
              lock.current=true;
              const opts={onSuccess:()=>{setConfirm(null);onClose();},onSettled:()=>{lock.current=false;}};
              if(confirm==="revoke")revokeSessions.mutate({userId:utente.id},opts);
              else setBlocked.mutate({userId:utente.id,blocked:!blocked,reason:blocked?undefined:reason.trim()},opts);
            }}>Conferma</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confermaReset} onOpenChange={(open) => { if (!resetting.current) setConfermaReset(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset password di {utente.nome ?? utente.email}?</AlertDialogTitle>
            <AlertDialogDescription>
              Verrà richiesto l’invio di una nuova password a {utente.email}. La consegna può richiedere tempo.
              La password attuale smette subito di funzionare. L'operazione resta
              nel registro attività.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetPassword.isPending}>Annulla</AlertDialogCancel>
            <AlertDialogAction disabled={resetPassword.isPending} onClick={(event) => {
              event.preventDefault();
              if (resetting.current) return;
              resetting.current = true;
              resetPassword.mutate(utente.id, {
                onSuccess: () => setConfermaReset(false),
                onSettled: () => { resetting.current = false; },
              });
            }}>
              {resetPassword.isPending ? "Invio in corso…" : "Reset e invia"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * Elenco utenti di tutta la piattaforma (F2-01).
 *
 * Risponde alla domanda che prima non aveva risposta: dove sta questa persona,
 * quando è entrata l'ultima volta, da quale dispositivo, ed è bloccata?
 */
export default function UsersList({adminId="local"}:{adminId?:string}) {
  const preferenceKey="directory:v2:"+adminId;
  const [order,setOrder]=useState(()=>{
    try {
      const keys:unknown=JSON.parse(localStorage.getItem(preferenceKey+":order")??"null");
      if(Array.isArray(keys) && keys.length===fields.length && fields.every(f=>keys.includes(f)))return keys as string[];
    }catch{ /* preferenze facoltative */ }
    return fields;
  });
  const [mobileFilters,setMobileFilters]=useState(false);
  const wrapper=useRef<HTMLDivElement>(null);
  const [back]=useState(()=>history.state?.directory?.adminId===adminId ? history.state.directory : undefined);

  const [target,setTarget]=useState(()=>new URLSearchParams(location.search).get("utente")||"");
  const [ricerca, setRicerca] = useState<string>(back?.search??target);
  const [scope,setScope]=useState<string>(back?.scope??"all");
  const [sort,setSort]=useState<string>(back?.sort??"activity");
  const [asc,setAsc]=useState<boolean>(back?.asc??false);
  const [size,setSize]=useState<number>(back?.size??PAGE_SIZE);
  const [stato, setStato] = useState<"attivi" | "bloccati" | "mai_entrati" | null>(back?.stato??null);
  const [companyId, setCompanyId] = useState<string>(back?.companyId??"");
  const [role, setRole] = useState<string>(back?.role??"");
  const [group, setGroup] = useState<string>(back?.group??"");
  const { data: overview, error: overviewError,refetch:retryOverview } = useAccountsOverview();
  const { data: groups = [], error: groupsError,refetch:retryGroups } = useCompanyGroups();
  const [hidden, setHidden] = useState<string[]>(()=>{
    try {
      const saved = JSON.parse(localStorage.getItem(preferenceKey) ?? "[]");
      return Array.isArray(saved) ? fields.filter(f=>saved.includes(f)) : [];
    } catch { return []; }
  });

  const [pagina, setPagina] = useState<number>(back?.pagina??0);
  const [selezionato, setSelezionato] = useState<AdminUserRow | null>(null);
  const ricercaDebounced = useDebounce(ricerca, 350);
  const isMobile = useIsMobile();

  const { data, isLoading, isFetching, error, refetch } = useAdminUsers({
    search: ricercaDebounced, stato, companyId, role, group, page: pagina, pageSize:size,scope,sort,asc,
  });

  const righe = ricerca===ricercaDebounced ? data?.rows ?? [] : [];
  const totale = data?.total ?? 0;
  const pagineTotali = Math.max(1, Math.ceil(totale / size));

  const restored=useRef(false);
  useEffect(()=>{
    if(back && wrapper.current && righe.length && !restored.current){
      wrapper.current.scrollTop=back.top;
      wrapper.current.scrollLeft=back.left;
      restored.current=true;
    }
  },[back,righe.length]);
  function remember(){
    history.replaceState({...history.state,directory:{adminId,search:ricerca,scope,sort,asc,size,stato,companyId,role,group,pagina,top:wrapper.current?.scrollTop,left:wrapper.current?.scrollLeft}},"");
  }
  const visible=order.filter(f=>scope==="missing" ? ["Email","Ultimo login"].includes(f) : (!isMobile || ["Azienda principale","Stato"].includes(f)) && (isMobile || !hidden.includes(f)) && !(data?.legacy && f==="Ultimo login"));
  const sortable:Record<string,string>={"Persona":"name","Ultima attività":"activity","Ultimo login":"login","Registrazione":"created","Azienda principale":"company"};
  function header(name:string){
    const key=sortable[name];
    if(!key || data?.legacy)return name;
    return <button className="hover:text-primary" onClick={()=>{setAsc(key===sort?!asc:true);setSort(key);setPagina(0);}}>{name} {key===sort?(asc?"↑":"↓"):""}</button>;
  }
  const selected=scope==="missing"?undefined:righe.find(u=>u.id===(selezionato?.id || target));
  if (ricerca===ricercaDebounced && pagina && data && !isFetching && !error && !righe.length) setPagina(0);
  function reset(){
    setCompanyId("");setRole("");setGroup("");setRicerca("");setStato(null);setPagina(0);setScope("all");setTarget("");
  }
  const [viewOpen,setViewOpen]=useState(false);
  const [viewName,setViewName]=useState("");
  const [saveError,setSaveError]=useState(false);
  const preset={scope,sort,asc,size,stato,companyId,role,group,order,hidden};
  type View = {name:string;settings:typeof preset};
  const [views,setViews]=useState<View[]>(()=>{
    try {
      const entries=JSON.parse(localStorage.getItem(preferenceKey+":views")??"[]");
      return Array.isArray(entries)?entries.filter(v=>typeof v?.name==="string" && Array.isArray(v.settings?.order) && fields.every(f=>v.settings.order.includes(f)) && Array.isArray(v.settings.hidden)):[];
    }catch{return [];}
  });
  function saveViews(next:View[]){
    try{localStorage.setItem(preferenceKey+":views",JSON.stringify(next));setViews(next);setSaveError(false);setViewName("");}
    catch{setSaveError(true);}
  }
  function applyView(v:View){
    const settings=v.settings;
    reset();
    setScope(settings.scope);setSort(settings.sort);setAsc(settings.asc);setSize(settings.size);setStato(settings.stato);
    setCompanyId(settings.companyId);setRole(settings.role);setGroup(settings.group);
    setOrder(settings.order);setHidden(settings.hidden);setViewOpen(false);
  }
  const [byCompany, setByCompany] = useState(false);
  const [companySearch, setCompanySearch] = useState("");
  const distribution = (overview?.companies ?? [])
    .filter(c => (c.accounts > 0 || !!c.shared) && c.name.toLocaleLowerCase("it").includes(companySearch.trim().toLocaleLowerCase("it")))
    .sort((a,b) => b.accounts-a.accounts || a.name.localeCompare(b.name,"it"));

  return (
    <div className="min-w-0 space-y-4 p-3 md:p-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Utenti</h1>
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="outline" onClick={()=>setViewOpen(true)}>Viste</Button>
          {overview && <Button size="sm" variant="outline" onClick={()=>setByCompany(true)}>Account per azienda</Button>}
        </div>
        <Sheet open={viewOpen} onOpenChange={setViewOpen}>
          <SheetContent className="overflow-auto">
            <SheetHeader><SheetTitle>Viste personali</SheetTitle>
              <SheetDescription>Salva filtri, ordinamento e colonne su questo dispositivo. Il testo cercato non viene memorizzato nella vista.</SheetDescription>
            </SheetHeader>
            <form className="my-4 flex gap-2" onSubmit={e=>{e.preventDefault();if(viewName.trim()) saveViews([...views,{name:viewName.trim(),settings:preset}]);}}>
              <Input aria-label="Nome vista" placeholder="Nome vista" maxLength={60} value={viewName} onChange={e=>setViewName(e.target.value)}/>
              <Button disabled={!viewName.trim() || views.some(v=>v.name===viewName.trim())}>Salva</Button>
            </form>
            {saveError && <p role="alert">Salvataggio locale non disponibile.</p>}
            {views.map(v=><div key={v.name} className="flex items-center justify-between border-t py-2">
              <button className="truncate text-sm font-medium hover:underline" disabled={data?.legacy && v.settings.scope!=="all"} onClick={()=>applyView(v)}>{v.name}</button>
              <Button variant="ghost" size="sm" aria-label={"Elimina vista "+v.name} onClick={()=>saveViews(views.filter(x=>x!==v))}>Elimina</Button>
            </div>)}
          </SheetContent>
        </Sheet>
      </header>
      {overview && <>
        <div aria-label="Riepilogo account" className="grid grid-cols-2 gap-y-3 rounded-xl border bg-card py-3 text-xs text-muted-foreground md:grid-cols-4 [&>span]:px-4 [&>span:nth-child(even)]:border-l md:[&>span+span]:border-l [&_strong]:block [&_strong]:text-xl [&_strong]:tabular-nums">
          <span><strong className="text-foreground">{overview.accounts}</strong> account totali</span>
          <span><strong className="text-blue-700 dark:text-blue-300">{overview.with_profile}</strong> con profilo in elenco</span>
          <span><button className="text-left enabled:hover:underline" disabled={overview.legacy || !overview.without_profile} onClick={()=>{reset();setScope("missing");}}><strong className="text-amber-700 dark:text-amber-300">{overview.without_profile}</strong> senza profilo</button></span>
          <span><strong className="text-foreground">{overview.portal}</strong> solo portale clienti</span>
        </div>
        <Sheet open={byCompany} onOpenChange={open=>{setByCompany(open);if(!open)setCompanySearch("");}}>
          <SheetContent className="flex flex-col gap-4 sm:max-w-lg">
            <SheetHeader>
              <SheetTitle>Account per azienda</SheetTitle>
              <SheetDescription>Ogni account è contato una sola volta, nella sua azienda principale. {overview.legacy?"La ricerca per azienda include anche gli accessi condivisi.":"Seleziona il nome per aprire gli account principali o il numero di accessi condivisi per consultarli separatamente."}</SheetDescription>
            </SheetHeader>
            <Input placeholder="Cerca azienda…" aria-label="Cerca azienda nel riepilogo" value={companySearch} onChange={e=>setCompanySearch(e.target.value)}/>
            <div className="min-h-0 overflow-auto rounded-lg border">
              <div className="sticky top-0 grid grid-cols-[1fr_60px_54px_60px] gap-1 bg-muted p-2 text-right text-[11px] font-medium">
                <span className="text-left">Azienda</span><span>Principali</span><span>Portale</span><span>Condivisi</span>
              </div>
              {distribution.map(c=>{
                function openCompany(shared:boolean){
                  reset(); setCompanyId(c.id ?? "00000000-0000-0000-0000-000000000000");
                  setScope(overview?.legacy?"all":shared?"shared":"primary");
                  setCompanySearch("");setByCompany(false);
                }
                return <div key={c.id??"none"} className="flex items-center border-t px-2 text-sm tabular-nums hover:bg-muted/50">
                  <button type="button" aria-label={`${c.name} · ${c.accounts} account, di cui ${c.portal} portale`}
                    className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_60px_54px] gap-1 py-3 text-right hover:text-primary" onClick={()=>openCompany(false)}>
                    <span className="truncate text-left font-medium" title={c.name}>{c.name}</span>
                    <span>{c.accounts}</span><span className="text-muted-foreground">{c.portal}</span>
                  </button>
                  <button type="button" className="ml-1 w-[60px] text-right text-primary disabled:text-muted-foreground" aria-label={`Accessi condivisi di ${c.name}`} disabled={!c.shared} onClick={()=>openCompany(true)}>{c.shared??"—"}</button>
                </div>;
              })}
              {!distribution.length && <p className="p-5 text-center text-sm text-muted-foreground">Nessuna azienda trovata</p>}
            </div>
            <p className="text-xs text-muted-foreground">Portale indica gli account dei clienti già inclusi nel totale. Gli account senza profilo non compaiono nell’elenco utenti.</p>
          </SheetContent>
        </Sheet>
      </>}
      {(overviewError || groupsError) && <p role="alert" className="text-sm text-destructive">Impossibile caricare il riepilogo o i gruppi. {overviewError && <Button onClick={()=>void retryOverview()}>Riprova riepilogo</Button>}{groupsError && <Button onClick={()=>void retryGroups()}>Riprova gruppi</Button>}</p>}
      <Card className="min-w-0 overflow-hidden rounded-xl shadow-none">
        <CardHeader className="space-y-3 border-b p-3">
          {scope==="missing" && <div className="text-sm font-medium">Account senza profilo · sola lettura</div>}
          <div className="grid grid-cols-2 items-center gap-2 xl:grid-cols-[1.6fr_1.2fr_1fr_1fr]">
            <div className="relative col-span-2 xl:col-span-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={ricerca}
                onChange={(e) => { setRicerca(e.target.value); setPagina(0); }}
                aria-label="Cerca utenti"
                placeholder="Nome, email, telefono o ID…"
                className="h-9 pl-8 text-sm"
              />
            </div>

            {isMobile && <Button variant="outline" aria-expanded={mobileFilters} onClick={()=>setMobileFilters(!mobileFilters)}>Filtri · {[companyId,role,group].filter(Boolean).length}</Button>}
            {(!isMobile || mobileFilters) && <>
            <label className="min-w-0"><span className="sr-only">Azienda accessibile</span>
              <UniformSelect disabled={scope==="missing"} aria-label="Azienda accessibile" className="h-9 w-full min-w-0 truncate rounded-md border bg-background px-2 text-sm" value={companyId} onChange={e => { setScope("all");setCompanyId(e.target.value); setGroup(""); setPagina(0); }}>
                <option value="">Tutte le aziende</option>
                <option value="00000000-0000-0000-0000-000000000000">Senza azienda principale</option>
                {overview?.companies.filter(c => c.id).sort((a,b) => a.name.localeCompare(b.name, "it")).map(c => <option key={c.id!} value={c.id!}>{c.name}</option>)}
              </UniformSelect>
            </label>
            <label className="min-w-0"><span className="sr-only">Ruolo</span>
              <UniformSelect disabled={scope==="missing"} aria-label="Ruolo" className="h-9 w-full min-w-0 truncate rounded-md border bg-background px-2 text-sm" value={role} onChange={e => { setRole(e.target.value); setPagina(0); }}>
                <option value="">Tutti i ruoli</option>
                {overview?.roles.map(r => <option key={r} value={r}>{nomeRuolo(r)}</option>)}
              </UniformSelect>
            </label>
            <label className="min-w-0"><span className="sr-only">Gruppo aziendale</span>
              <UniformSelect disabled={scope==="missing"} aria-label="Gruppo aziendale" className="h-9 w-full min-w-0 truncate rounded-md border bg-background px-2 text-sm" value={group} onChange={e => { setScope("all");setGroup(e.target.value); setCompanyId(""); setPagina(0); }}>
                <option value="">Tutti i gruppi</option>
                {groups.map(g => <option key={g.name} value={g.name}>{g.name} · {g.companyIds.length} aziende</option>)}
              </UniformSelect>
            </label>
          </>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {scope!=="missing" && FILTRI_STATO.map((f) => (
              <Button
                key={f.etichetta}
                variant="ghost" aria-pressed={stato===f.valore}
                size="sm"
                className="h-7 rounded-full px-3 text-xs text-muted-foreground aria-pressed:bg-slate-900 aria-pressed:text-white dark:aria-pressed:bg-white dark:aria-pressed:text-black"
                onClick={() => { setStato(f.valore); setPagina(0); }}
              >
                {f.etichetta}
              </Button>
            ))}
            {scope!=="all" && scope!=="missing" && <Button size="sm" variant="outline" onClick={()=>{setScope("all");setPagina(0);}}>{scope==="primary"?"Solo principali":"Solo condivisi"} ×</Button>}
            {(scope!=="all" || companyId || role || group || ricerca || stato) && <Button variant="ghost" size="sm" className="h-7 text-xs text-primary" onClick={reset}>Azzera filtri</Button>}
            <span className="ml-auto text-xs text-muted-foreground" role="status">{error ? "Account non disponibili" : isLoading || isFetching || ricerca!==ricercaDebounced ? "Aggiornamento…" : totale.toLocaleString("it-IT")+(overview && scope!=="missing" && totale!==overview.with_profile ? " su "+overview.with_profile : "")+" risultati"}</span>
            <UniformSelect aria-label="Righe per pagina" className="h-8 rounded border px-2 text-xs" value={String(size)} onChange={e=>{setSize(Number(e.target.value));setPagina(0);}}>
              {[25,50,100].map(n=><option key={n} value={String(n)}>{n} righe</option>)}
            </UniformSelect>
            {!isMobile && scope!=="missing" && <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-7 text-xs">Colonne · {visible.length+1}</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-[65dvh] overflow-y-auto">
                <Button variant="ghost" size="sm" onClick={()=>{setHidden([]);setOrder(fields);try{localStorage.removeItem(preferenceKey);localStorage.removeItem(preferenceKey+":order");}catch{ /* locale */ }}}>Ripristina colonne</Button>
                {order.map((name,i)=><div className="flex items-center" key={name}><DropdownMenuCheckboxItem className="flex-1" key={name} disabled={data?.legacy && name==="Ultimo login"} checked={visible.includes(name)}
                  onSelect={e=>e.preventDefault()} onCheckedChange={checked=>{
                    const next=checked?hidden.filter(f=>f!==name):[...hidden,name];
                    setHidden(next);
                    try { localStorage.setItem(preferenceKey, JSON.stringify(next)); } catch { /* solo sessione */ }
                  }}>{name}</DropdownMenuCheckboxItem>
                  <Button size="sm" variant="ghost" className="h-7" disabled={!i} aria-label={"Sposta prima "+name} onClick={()=>{
                    const next=order.slice();
                    [next[i],next[i-1]]=[next[i-1],next[i]];
                    setOrder(next);
                    try{localStorage.setItem(preferenceKey+":order",JSON.stringify(next));}catch{ /* locale */ }
                  }}>↑</Button></div>)}
              </DropdownMenuContent>
            </DropdownMenu>}
          </div>
        </CardHeader>

        <CardContent className="p-0 overflow-x-auto">
          {error && (
            <div role="alert" className="text-sm text-destructive p-6 space-y-2"><p>Impossibile caricare gli utenti.</p><Button variant="outline" size="sm" onClick={() => void refetch()}>Riprova caricamento utenti</Button></div>
          )}

          <Table aria-label="Elenco utenti" wrapperRef={wrapper} wrapperClassName="admin-directory directory-users" className="min-w-full">
            <TableHeader>
              <TableRow>
                <TableHead className="directory-pin">{header("Persona")}</TableHead>
                {visible.map(name=><TableHead key={name}>{header(name)}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                [...Array(8)].map((_, i) => (
                  <TableRow key={i}>
                    {[...Array(visible.length+1)].map((__, j) => (
                      <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                    ))}
                  </TableRow>
                ))}

              {ricerca===ricercaDebounced && !isLoading && !error && righe.length === 0 && (
                <TableRow>
                  <TableCell colSpan={visible.length+1} className="text-center text-muted-foreground py-10">
                    Nessun utente corrisponde alla ricerca
                  </TableCell>
                </TableRow>
              )}

              {!isLoading && !error && righe.map((u) => {
                const roles = (u.ruoli ?? []).map(nomeRuolo);
                const cells: Record<string,React.ReactNode> = {
                  "Azienda principale": <span className="block max-w-[190px] truncate" title={u.azienda_nome ?? ""}>{u.azienda_nome || "—"}</span>,
                  Ruoli: <span className="block max-w-[180px] truncate" title={roles.join(", ")}>{roles.length ? roles.map((role,i)=><span key={role} className={i?"ml-2 text-muted-foreground":""}>{role}</span>) : "—"}</span>,
                  Stato: <span className={`rounded-full px-2 py-1 text-[11px] font-medium ${u.bloccato ? "bg-red-50 text-red-700" : u.ultimo_accesso ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                    {u.bloccato ? (u.blocco_manuale===false?"Temporaneo":"Bloccato") : u.ultimo_accesso ? "Abilitato" : "Mai entrato"}
                  </span>,
                  "Ultimo login":dateLabel(u.ultimo_login,true),
                  "Ultima attività": <span title={quandoDa(u.ultimo_accesso)}>{u.ultimo_accesso && !isValid(new Date(u.ultimo_accesso)) ? "Data non disponibile" : dateLabel(u.ultimo_accesso,true)}</span>,
                  Sessioni: <span className={u.sessioni_attive>0?"font-semibold text-emerald-700":"text-muted-foreground"}>{u.sessioni_attive} {u.sessioni_attive===1?"sessione attiva":"sessioni attive"}</span>,
                  "Tentativi falliti": <span className={u.tentativi_falliti>0?"font-semibold text-amber-700":"text-muted-foreground"}>{u.tentativi_falliti}</span>,
                  Email: <span className="block max-w-[215px] truncate text-muted-foreground" title={u.email ?? ""}>{u.email || "—"}</span>,
                  Telefono: u.telefono || "—",
                  Registrazione: dateLabel(u.creato_il),
                  "Blocco fino al": u.temporaneo ? dateLabel(u.bloccato_fino,true) : "—",
                };
                return <TableRow key={u.id} className={scope==="missing"?"directory-row":"directory-row cursor-pointer even:bg-muted/20"} onClick={()=>{if(scope!=="missing" && !u.senza_profilo)setSelezionato(u);}}>
                  <TableCell className="directory-pin">
                    {scope==="missing" || u.senza_profilo ? <span>Senza profilo</span> : <button type="button" className="directory-name block text-left hover:text-primary hover:underline" title={u.nome || u.email || u.id}
                      aria-label={`Apri scheda di ${u.nome ?? u.email ?? u.id}`}>{u.nome || (visible.includes("Email")?"Senza nome":u.email) || "Senza nome"}</button>}
                  </TableCell>
                  {visible.map(name=><TableCell key={name}>{cells[name]}</TableCell>)}
                </TableRow>;
              })}
            </TableBody>
          </Table>
        </CardContent>

        {(pagineTotali > 1 || pagina > 0) && (
          <div className="flex items-center justify-between border-t px-4 py-3">
            <p className="text-xs text-muted-foreground">Pagina {pagina + 1}{totale > 0 ? ` di ${pagineTotali}` : ""}</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" aria-label="Pagina utenti precedente" disabled={pagina === 0 || isFetching}
                onClick={() => setPagina((p) => Math.max(0, p - 1))}>
                <ChevronLeft className="h-4 w-4" />
                {!isMobile && <span className="ml-1">Precedente</span>}
              </Button>
              <Button variant="outline" size="sm" aria-label="Pagina utenti successiva" disabled={pagina + 1 >= pagineTotali || isFetching}
                onClick={() => setPagina((p) => p + 1)}>
                {!isMobile && <span className="mr-1">Successiva</span>}
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      <SchedaUtente
        remember={remember} key={selected?.id}
        utente={error?null:selected??null}
        aperta={!!selected}
        onClose={() => {
          setSelezionato(null);setTarget("");
          if(location.search.includes("utente=")){
            const url=new URL(location.href);
            url.searchParams.delete("utente");
            history.replaceState(history.state,"",url);
            setRicerca("");
          }
        }}
      />
    </div>
  );
}
