import { UniformSelect } from "@/components/ui/uniform-select";
import { CompanyPanel } from "./DashboardInsights";
import { formatCurrency } from "@/lib/formatters";
import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";
import { ArrowRight, Search, PanelRightOpen, ChartNoAxesCombined } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AdminCompany } from "@/lib/admin/dashboardPayloads";
import { accessTime, selectUsageCompanies, usageMatches, type UsageFilter, type UsageSort } from "@/lib/admin/productUsage";
const FILTERS: { id: UsageFilter; label: string }[] = [
  { id: "all", label: "Tutte" }, { id: "recent", label: "Con accessi 7g" },
  { id: "documents", label: "Con documenti 30g" }, { id: "quiet", label: "Senza accessi da 21g" }, { id: "never", label: "Mai entrate" },
];
const STATES: Record<string, string> = { active: "Attiva", free: "Gratuita", trial: "In prova", expired: "Scaduta", suspended: "Sospesa", cancelled: "Annullata", inactive: "Inattiva" };
const stateColors: Record<string,string> = {
  active: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  trial: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  free: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  suspended: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  expired: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
};

function usageComment(row: AdminCompany, now: number) {
  if (row.insoluto) return ["Insoluto", "text-destructive"];
  if (usageMatches(row, "never", now)) return ["Primo accesso atteso", "text-amber-700 dark:text-amber-300"];
  if (usageMatches(row, "quiet", now)) return ["Inattiva da 21+ gg", "text-amber-700 dark:text-amber-300"];
  if (row.ordini_30g + row.preventivi_30g > 0) return ["Documenti creati", "text-emerald-700 dark:text-emerald-300"];
  if (row.utenti_attivi_7g > 0) return ["Login, nessun doc.", "text-sky-700 dark:text-sky-300"];
  return ["Nessun doc. recente", "text-muted-foreground"];
}

const sizes = [10, 20, 50, 0];
export function ProductUsage({ rows, canCreate, measuredAt, mode }: { mode?: string; rows: AdminCompany[]; canCreate: boolean; measuredAt?: number }) {
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const companyPanel=rows.find(row=>row.id===selectedId);
  const [segment,setSegment]=useState("");
  const [status,setStatus]=useState("");
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find(item => item.id === params.get("uso"))?.id ?? "all";
  const setFilter = (value: UsageFilter) => {
    const next = new URLSearchParams(params);
    if (value === "all") next.delete("uso");
    else next.set("uso", value);
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const [search, setSearch] = useState("");
  const location = useLocation();
  useEffect(() => {
    if (location.hash !== "#utilizzo") return;
    document.getElementById("utilizzo")?.scrollIntoView?.({ block: "start" });
  }, [location.key, location.hash]);
  const [sort, setSort] = useState<UsageSort>("access");
  const [size, setSize] = useState(20);
  const [pagination, setPagination] = useState({ scope: "", page: 0 });
  const [lastNavigation, setLastNavigation] = useState(location.key);
  if (lastNavigation !== location.key) {
    setLastNavigation(location.key);
    if (location.hash === "#utilizzo") {
      setSegment(""); setStatus(""); setSearch("");
      setPagination({ scope: "", page: 0 });
    }
  }
  const [openedAt] = useState(Date.now);
  const now = measuredAt ?? openedAt;
  const economic=mode==="Economia" && canCreate;
  const segments: [string,(row:AdminCompany)=>boolean][] = mode==="Aziende" ?
    Object.keys(STATES).filter(key=>rows.some(r=>r.stato===key)).map(key=>[STATES[key],(r:AdminCompany)=>r.stato===key] as [string,(r:AdminCompany)=>boolean]) :
    economic ? [
      ["Con canone Stripe",r=>r.mrr_incassato>0],
      ["Senza canone Stripe",r=>r.mrr_incassato===0],
      ["Con insoluti",r=>r.insoluto],
    ] : mode==="Utilizzo" ? [
      ["Con login · 7g",r=>r.utenti_attivi_7g>0],
      ["Con ordini · 30g",r=>r.ordini_30g>0],
      ["Con preventivi · 30g",r=>r.preventivi_30g>0],
      ["Senza documenti · 30g",r=>r.ordini_30g+r.preventivi_30g===0],
    ] : [];
  const base=selectUsageCompanies(status ? rows.filter(row=>row.stato===status) : rows, "all", search, sort, now);
  const segmentBase=base.filter(row=>usageMatches(row,filter,now));
  const matches=segments.find(([label])=>label===segment)?.[1];
  const scoped=matches ? base.filter(matches) : base;
  const selected=scoped.filter(row=>usageMatches(row,filter,now));
  const scope = JSON.stringify([segment,status,filter,search,sort,rows.map(row=>row.id)]);
  const pageSize = size || Math.max(1, selected.length);
  const lastPage = Math.max(0, Math.ceil(selected.length / pageSize) - 1);
  const page = pagination.scope === scope ? Math.min(pagination.page, lastPage) : 0;
  const shown = selected.slice(page * pageSize, (page + 1) * pageSize);
  const reset = () => { setSegment(""); setStatus(""); setSearch(""); setFilter("all"); };
  return <section id="utilizzo" aria-label="Chi usa il prodotto" className="space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <div><h2 className="text-sm font-semibold">{mode==="Aziende"?"Aziende e percorso di avvio":mode==="Economia"?"Canoni per azienda":"Chi usa il prodotto"}</h2><p className="mt-1 text-xs text-muted-foreground">{mode==="Aziende" && canCreate ? "Apri Riepilogo per vedere le prime attività e il rapporto costi." : mode==="Economia" ? "Canoni mensili Stripe. Apri Riepilogo per verificare periodo e copertura dei costi." : "Ultima attività della sessione e nuovi login sono misure diverse."}</p></div>
      <Link to="/admin/aziende" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Tutte le aziende <ArrowRight className="h-3 w-3" aria-hidden="true" /></Link>
    </div>
    {canCreate && companyPanel && <CompanyPanel company={companyPanel} close={()=>setSelectedId(null)}/>}
    {segments.length>0 && <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Filtri rapidi">
      {segments.map(([label,match])=>{
        const count=segmentBase.filter(match).length;
        return <button key={label} type="button" aria-label={label+" "+count} aria-pressed={segment===label} onClick={()=>setSegment(segment===label?"":label)}
          className="flex-1 rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/5">
          <span className="block text-xs font-medium text-muted-foreground">{label}</span>
          <span className="my-1 block text-xl font-semibold tabular-nums">{count}</span>
          <span className="block h-1 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full",label==="Con insoluti"?"bg-rose-500":label==="Attiva"?"bg-emerald-500":"bg-blue-500")} style={{width:100*count/(segmentBase.length||1)+"%"}}/></span>
        </button>;
      })}
    </div>}
    {mode==="Utilizzo" && <p className="text-xs text-muted-foreground">Nella selezione · <strong>{selected.reduce((n,r)=>n+r.utenti_attivi_7g,0)}</strong> utenti con login in 7 giorni · <strong>{selected.reduce((n,r)=>n+r.ordini_30g,0)}</strong> ordini e <strong>{selected.reduce((n,r)=>n+r.preventivi_30g,0)}</strong> preventivi in 30 giorni</p>}
    {rows.length === 0 ? <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Nessuna azienda cliente ancora. {canCreate && <Link to="/admin/aziende/nuova" className="text-primary underline">Crea la prima</Link>}</div> : <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap gap-1 border-b bg-muted/30 p-2" role="group" aria-label="Filtra utilizzo aziende">
        {FILTERS.map(item => <Button key={item.id} type="button" size="sm" variant={filter === item.id ? "secondary" : "ghost"} className="h-8 gap-2 rounded-full text-xs aria-pressed:bg-slate-900 aria-pressed:text-white aria-pressed:[&>span]:text-white" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}<span className="tabular-nums text-muted-foreground">{scoped.filter(row => usageMatches(row, item.id, now)).length}</span></Button>)}
      </div>
      <div className="flex flex-wrap items-center gap-3 p-3">
        <div className="relative min-w-48 flex-1"><Search aria-hidden="true" className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="h-9 pl-9" aria-label="Cerca nell’utilizzo aziende" placeholder="Cerca azienda o piano…" value={search} onChange={event => setSearch(event.target.value)} /></div>
        {mode!=="Aziende" && <UniformSelect aria-label="Stato azienda" className="h-9 rounded-md border bg-background px-2 text-xs" value={status} onChange={event=>setStatus(event.target.value)}><option value="">Tutti gli stati</option>{Array.from(new Set(rows.map(r=>r.stato))).sort().map(key=><option key={key} value={key}>{STATES[key]??key}</option>)}</UniformSelect>}
        <label className="flex items-center gap-2 text-xs text-muted-foreground">Ordina per<UniformSelect aria-label="Ordina utilizzo aziende" className="h-9 rounded-md border bg-background px-2 text-foreground" value={sort} onChange={event => setSort(event.target.value as UsageSort)}><option value="access">Ultima attività</option><option value="users">Utenti con accesso 7g</option><option value="documents">Documenti creati 30g</option><option value="name">Nome azienda</option></UniformSelect></label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">Mostra
          <UniformSelect aria-label="Aziende per pagina" className="h-9 rounded-md border bg-background px-2 text-foreground" value={size} onChange={event=>{
            setSize(Number(event.target.value));
            setPagination({scope:"",page:0});
          }}>
            {sizes.map(n=><option key={n} value={n}>{n || "Tutte"}</option>)}
          </UniformSelect>
        </label>
        {(segment || status || search || filter !== "all") && <Button variant="ghost" size="sm" onClick={reset}>Azzera filtri utilizzo</Button>}
      </div>
      {shown.length === 0 ? <div role="status" className="border-t p-8 text-center text-sm text-muted-foreground">Nessuna azienda corrisponde ai filtri di utilizzo.</div> : <div className="overflow-x-auto"><Table aria-label="Utilizzo del prodotto per azienda" key={scope + ":" + size + ":" + page} wrapperClassName="max-h-[min(56vh,36rem)]" className="whitespace-nowrap text-xs tabular-nums [&_td]:px-2 [&_td]:py-1.5 [&_th]:h-10 [&_th]:px-2 [&_th]:text-[11px]">
        <TableHeader className="sticky top-0 z-20 bg-muted">
          <TableRow>
            <TableHead className="sticky left-0 z-10 bg-muted">Azienda</TableHead>
            <TableHead>Piano</TableHead>
            <TableHead>Stato</TableHead>
            {economic ? <>
              <TableHead>Abbonamento Stripe</TableHead>
              <TableHead className="text-right">Listino / mese</TableHead>
              <TableHead>Insoluti</TableHead>
            </> : <>
            <TableHead>Ultima attività</TableHead>
            <TableHead className="text-right">Registrati</TableHead>
            <TableHead className="text-right" title="Utenti distinti con accesso negli ultimi 7 giorni">Login 7g</TableHead>
            <TableHead className="text-right">Ordini 30g</TableHead>
            <TableHead className="text-right">Preventivi 30g</TableHead>
            <TableHead className="text-right" title="Ultimo punteggio storico disponibile">Salute</TableHead>
            </>}
            {canCreate && <TableHead className="text-right">Stripe / mese</TableHead>}
            <TableHead>Commento</TableHead>
            {canCreate && <TableHead className="text-center">Azioni</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>{shown.map(company => {
          const time = accessTime(company.ultimo_accesso, now);
          const lastAccess = time === null ? company.ultimo_accesso === null && company.utenti_attivi_7g === 0 ? "Mai entrata" : "Data non disponibile" : formatDistanceToNow(new Date(time), { addSuffix: true, locale: it });
          const quiet = usageMatches(company, "quiet", now);
          const [comment, color] = economic
            ? company.insoluto ? ["Verifica pagamento","text-destructive"]
              : company.mrr_incassato>0 ? ["Canone attivo","text-emerald-700 dark:text-emerald-300"]
              : ["Nessun canone Stripe","text-muted-foreground"]
            : usageComment(company, now);
          const score = company.salute;
          const url = "/admin/aziende/" + encodeURIComponent(company.id);
          return <TableRow key={company.id} className="group hover:bg-sky-500/5">
            <TableCell className="sticky left-0 z-10 bg-card">
              <Link to={url} title={company.nome} className="block max-w-[clamp(9rem,14vw,17rem)] truncate font-semibold hover:text-primary hover:underline">{company.nome}</Link>
            </TableCell>
            <TableCell className="text-muted-foreground">{company.piano ?? "Senza piano"}</TableCell>
            <TableCell><span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium", stateColors[company.stato] ?? "bg-muted")}>
              <span className="size-1.5 rounded-full bg-current"/>{STATES[company.stato] ?? company.stato}
            </span></TableCell>
            {economic ? <>
              <TableCell>{({active:"Attivo",trialing:"In prova",past_due:"Scaduto",canceled:"Annullato",unpaid:"Non pagato"} as Record<string,string>)[company.stripe??""] ?? company.stripe ?? "Non rilevato"}</TableCell>
              <TableCell className="text-right">{formatCurrency(company.mrr_listino)}</TableCell>
              <TableCell>{company.insoluto?<Link className="font-medium text-destructive underline" to="/admin/insoluti">Da verificare</Link>:"—"}</TableCell>
            </> : <>
            <TableCell title={time===null?undefined:new Date(time).toLocaleString("it-IT")} className={quiet ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}>{lastAccess.replace(/^circa /,"")}</TableCell>
            <TableCell className="text-right text-muted-foreground">{company.utenti_totali}</TableCell>
            {[company.utenti_attivi_7g,company.ordini_30g,company.preventivi_30g].map((value,index)=>
              <TableCell key={index} className={cn("text-right",value ? "font-semibold" : "text-muted-foreground")}>{value}</TableCell>)}
            <TableCell className="text-right" title="Punteggio storico su 100">
              {score===null || score<0 || score>100 ? "N/D" : <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-8 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-indigo-500" style={{width:score+"%"}}/></span>
                {score}<span className="sr-only">/100</span>
              </span>}
            </TableCell>
            </>}
            {canCreate && <TableCell className={cn("text-right font-medium",company.mrr_incassato>0?"text-emerald-700 dark:text-emerald-300":"text-muted-foreground")}>{formatCurrency(company.mrr_incassato)}</TableCell>}
            <TableCell className={cn("text-[11px] font-medium",color)}>{comment}</TableCell>
            {canCreate && <TableCell><div className="flex items-center justify-center">
              <button type="button" className="rounded-md p-1.5 text-primary hover:bg-muted" title="Riepilogo" aria-label={`Riepilogo di ${company.nome}`} onClick={()=>setSelectedId(company.id)}><PanelRightOpen className="size-4"/></button>
              <Link className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-primary" title="Costi e margine" to={url+"?tab=economia"} aria-label={`Costi e margine di ${company.nome}`}><ChartNoAxesCombined className="size-4"/></Link>
            </div></TableCell>}
          </TableRow>;
        })}</TableBody>
      </Table></div>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
        <p role="status" aria-live="polite">{selected.length ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, selected.length)} di ${selected.length}` : "0"} {selected.length === 1 ? "azienda" : "aziende"}{selected.length !== rows.length ? ` · ${rows.length} totali` : ""}</p>
        {selected.length > pageSize && <nav aria-label="Pagine utilizzo aziende" className="flex items-center gap-2"><Button variant="ghost" size="sm" className="h-7 text-xs" disabled={page === 0} onClick={() => setPagination({ scope, page: page - 1 })}>Precedenti</Button><span>{page + 1} / {lastPage + 1}</span><Button variant="ghost" size="sm" className="h-7 text-xs" disabled={page >= lastPage} onClick={() => setPagination({ scope, page: page + 1 })}>Successive</Button></nav>}
      </div>
      <details className="border-t px-3 py-2 text-xs text-muted-foreground"><summary className="w-fit cursor-pointer hover:text-foreground">Come leggere i dati</summary><p className="mt-2 leading-5">Commento automatico basato su insoluti, accessi e documenti. Una sessione già aperta può restare attiva senza un nuovo login. Salute storica mostra l’ultimo punteggio disponibile, senza data di rilevazione. I documenti sono ordini e preventivi creati in 30 giorni. I filtri senza accessi considerano aziende attive, gratuite o in prova; date non valide escluse dal filtro a 21g.</p></details>
    </div>}
  </section>;
}
