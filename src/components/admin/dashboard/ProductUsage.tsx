import { CompanyPanel } from "./DashboardInsights";
import { formatCurrency } from "@/lib/formatters";
import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";
import { ArrowRight, Building2, ChartNoAxesCombined, PanelRightOpen } from "lucide-react";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { TendinaBarra } from "@/components/admin/TendinaBarra";
import { Button } from "@/components/ui/button";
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
  expired: "bg-orange-500/10 text-orange-800 dark:text-orange-300",
};

function usageComment(row: AdminCompany, now: number) {
  if (row.insoluto) return ["Insoluto", "text-destructive"];
  if (usageMatches(row, "never", now)) return ["Primo accesso atteso", "text-orange-700 dark:text-orange-300"];
  if (usageMatches(row, "quiet", now)) return ["Inattiva da 21+ gg", "text-orange-700 dark:text-orange-300"];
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
  const cercate=selectUsageCompanies(rows, "all", search, sort, now);
  const base=status ? cercate.filter(row=>row.stato===status) : cercate;
  // In «Aziende» i numeri sono gli stati: si contano prima della tendina dello stato, che è lo stesso filtro.
  const segmentBase=(mode==="Aziende" ? cercate : base).filter(row=>usageMatches(row,filter,now));
  const matches=segments.find(([label])=>label===segment)?.[1];
  const scoped=matches ? base.filter(matches) : base;
  const selected=scoped.filter(row=>usageMatches(row,filter,now));
  const scope = JSON.stringify([segment,status,filter,search,sort,rows.map(row=>row.id)]);
  const pageSize = size || Math.max(1, selected.length);
  const lastPage = Math.max(0, Math.ceil(selected.length / pageSize) - 1);
  const page = pagination.scope === scope ? Math.min(pagination.page, lastPage) : 0;
  const shown = selected.slice(page * pageSize, (page + 1) * pageSize);
  const titolo = mode==="Aziende" ? "Aziende e avvio" : mode==="Economia" ? "Canoni per azienda" : "Chi usa il prodotto";
  const tutte = <Link to="/admin/aziende" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">Tutte le aziende <ArrowRight className="h-3 w-3" aria-hidden="true" /></Link>;
  const somma = (campo: "utenti_attivi_7g" | "ordini_30g" | "preventivi_30g") => selected.reduce((n, r) => n + r[campo], 0);
  const reset = () => { setSegment(""); setStatus(""); setSearch(""); setFilter("all"); };
  return <section id="utilizzo" aria-label="Chi usa il prodotto" className="space-y-3">
    {canCreate && companyPanel && <CompanyPanel company={companyPanel} close={()=>setSelectedId(null)}/>}
    {rows.length>0 && <NumeriPagina titolo={titolo} icona={Building2} destra={tutte} numeri={mode==="Aziende"
      ? segments.map(([label,match])=>{
          const stato=Object.keys(STATES).find(key=>STATES[key]===label) ?? "";
          return { nome: label, valore: segmentBase.filter(match).length, attivo: status===stato, onClick: ()=>setStatus(status===stato?"":stato) };
        })
      : segments.length>0
      ? segments.map(([label,match])=>({ nome: label, valore: segmentBase.filter(match).length, tono: label==="Con insoluti" ? "critico" : "neutro", attivo: segment===label, onClick: ()=>setSegment(segment===label?"":label) }))
      : FILTERS.map(item=>({ nome: item.label, valore: scoped.filter(row=>usageMatches(row,item.id,now)).length, attivo: item.id!=="all" && filter===item.id, onClick: ()=>setFilter(filter===item.id?"all":item.id) }))} />}
    {rows.length === 0 ? <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Nessuna azienda cliente ancora. {canCreate && <Link to="/admin/aziende/nuova" className="text-primary underline">Crea la prima</Link>}</div> : <>
      <BarraElenco label="Cerca e filtra le aziende" classeFiltri={FILTRI_A_CAPO} destra={
        <TendinaBarra etichetta="Ordina utilizzo aziende" valore={sort} onCambia={(v)=>setSort(v as UsageSort)}>
          <option value="access">Ultima attività</option><option value="users">Utenti con accesso 7g</option><option value="documents">Documenti creati 30g</option><option value="name">Nome azienda</option>
        </TendinaBarra>
      }>
        <CampoRicerca etichetta="Cerca nell’utilizzo aziende" placeholder="Cerca azienda o piano…" valore={search} onCambia={setSearch} rigaIntera />
        <TendinaBarra etichetta="Stato azienda" valore={status} onCambia={setStatus}>
          <option value="">Tutti gli stati</option>{Array.from(new Set(rows.map(r=>r.stato))).sort().map(key=><option key={key} value={key}>{STATES[key]??key}</option>)}
        </TendinaBarra>
        <TendinaBarra etichetta="Accessi e documenti" valore={filter} onCambia={(v)=>setFilter(v as UsageFilter)}>
          {FILTERS.map(item=><option key={item.id} value={item.id}>{item.id==="all" ? "Tutti gli accessi" : item.label}</option>)}
        </TendinaBarra>
        {(segment || status || search || filter !== "all") && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={reset}>Azzera filtri utilizzo</Button>}
      </BarraElenco>
      <div className="overflow-hidden rounded-xl border bg-card">
      {shown.length === 0 ? <div role="status" className="p-8 text-center text-sm text-muted-foreground">Nessuna azienda corrisponde ai filtri di utilizzo.</div> : <Table aria-label="Utilizzo del prodotto per azienda" key={scope + ":" + size + ":" + page} className="whitespace-nowrap text-[13px] tabular-nums [&_td]:px-3 [&_td]:py-1.5 [&_th]:h-9 [&_th]:px-3 [&_th]:text-xs">
        <TableHeader>
          <TableRow>
            <TableHead>Azienda</TableHead>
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
          return <TableRow key={company.id}>
            <TableCell>
              <Link to={url} title={company.nome} className="block max-w-[clamp(9rem,14vw,17rem)] truncate font-semibold hover:text-primary hover:underline">{company.nome}</Link>
            </TableCell>
            <TableCell className="text-muted-foreground"><span className="block max-w-44 truncate" title={company.piano ?? undefined}>{company.piano ?? "Senza piano"}</span></TableCell>
            <TableCell><span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium", stateColors[company.stato] ?? "bg-muted")}>
              <span className="size-1.5 rounded-full bg-current"/>{STATES[company.stato] ?? company.stato}
            </span></TableCell>
            {economic ? <>
              <TableCell>{({active:"Attivo",trialing:"In prova",past_due:"Scaduto",canceled:"Annullato",unpaid:"Non pagato"} as Record<string,string>)[company.stripe??""] ?? company.stripe ?? "Non rilevato"}</TableCell>
              <TableCell className="text-right">{formatCurrency(company.mrr_listino)}</TableCell>
              <TableCell>{company.insoluto?<Link className="font-medium text-destructive underline" to="/admin/insoluti">Da verificare</Link>:"—"}</TableCell>
            </> : <>
            <TableCell title={time===null?undefined:new Date(time).toLocaleString("it-IT")} className={quiet ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground"}>{lastAccess.replace(/^circa /,"")}</TableCell>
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
            <TableCell className={cn("text-xs font-medium",color)}>{comment}</TableCell>
            {canCreate && <TableCell><div className="flex items-center justify-center">
              <button type="button" className="rounded-md p-1.5 text-primary hover:bg-muted" title="Riepilogo" aria-label={`Riepilogo di ${company.nome}`} onClick={()=>setSelectedId(company.id)}><PanelRightOpen className="size-4"/></button>
              <Link className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-primary" title="Costi e margine" to={url+"?tab=economia"} aria-label={`Costi e margine di ${company.nome}`}><ChartNoAxesCombined className="size-4"/></Link>
            </div></TableCell>}
          </TableRow>;
        })}</TableBody>
      </Table>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
        <p><span role="status" aria-live="polite">{selected.length ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, selected.length)} di ${selected.length}` : "0"} {selected.length === 1 ? "azienda" : "aziende"}{selected.length !== rows.length ? ` · ${rows.length} totali` : ""}</span>
          {mode==="Utilizzo" && <span> · {somma("utenti_attivi_7g")} utenti con login in 7 giorni · {somma("ordini_30g")} ordini e {somma("preventivi_30g")} preventivi in 30 giorni</span>}</p>
        <div className="flex items-center gap-2">
          {selected.length > pageSize && <nav aria-label="Pagine utilizzo aziende" className="flex items-center gap-2"><Button variant="ghost" size="sm" className="h-7 text-xs" disabled={page === 0} onClick={() => setPagination({ scope, page: page - 1 })}>Precedenti</Button><span>{page + 1} / {lastPage + 1}</span><Button variant="ghost" size="sm" className="h-7 text-xs" disabled={page >= lastPage} onClick={() => setPagination({ scope, page: page + 1 })}>Successive</Button></nav>}
          <TendinaBarra etichetta="Aziende per pagina" valore={size} className="max-sm:flex-none" onCambia={(v)=>{ setSize(Number(v)); setPagination({ scope: "", page: 0 }); }}>
            {sizes.map(n=><option key={n} value={n}>{n ? `${n} per pagina` : "Tutte"}</option>)}
          </TendinaBarra>
        </div>
      </div>
      <details className="border-t px-3 py-2 text-xs text-muted-foreground"><summary className="w-fit cursor-pointer hover:text-foreground">Come leggere i dati</summary><p className="mt-2 leading-5">{mode==="Economia" ? "Canoni mensili Stripe: apri Riepilogo per verificare periodo e copertura dei costi. " : ""}Commento automatico basato su insoluti, accessi e documenti. Ultima attività della sessione e nuovi login sono misure diverse: una sessione già aperta può restare attiva senza un nuovo login. Salute storica mostra l’ultimo punteggio disponibile, senza data di rilevazione. I documenti sono ordini e preventivi creati in 30 giorni. I filtri senza accessi considerano aziende attive, gratuite o in prova; date non valide escluse dal filtro a 21g.</p></details>
      </div>
    </>}
  </section>;
}
