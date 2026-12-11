import { useState } from "react";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";
import { ArrowRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AdminCompany } from "@/lib/admin/dashboardPayloads";
import { accessTime, selectUsageCompanies, usageMatches, type UsageFilter, type UsageSort } from "@/lib/admin/productUsage";
const FILTERS: { id: UsageFilter; label: string }[] = [
  { id: "all", label: "Tutte" }, { id: "recent", label: "Con accessi 7g" },
  { id: "documents", label: "Con documenti 30g" }, { id: "quiet", label: "Senza accessi da 21g" }, { id: "never", label: "Mai entrate" },
];
const STATES: Record<string, string> = { active: "Attiva", free: "Gratuita", trial: "In prova", expired: "Scaduta", suspended: "Sospesa", cancelled: "Annullata", inactive: "Inattiva" };
const PAGE_SIZE = 6;
export function ProductUsage({ rows, canCreate, measuredAt }: { rows: AdminCompany[]; canCreate: boolean; measuredAt?: number }) {
  const [filter, setFilter] = useState<UsageFilter>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<UsageSort>("access");
  const [pagination, setPagination] = useState({ scope: "", page: 0 });
  const [openedAt] = useState(Date.now);
  const now = measuredAt ?? openedAt;
  const selected = selectUsageCompanies(rows, filter, search, sort, now);
  const scope = JSON.stringify([filter, search, sort, rows.map(row => row.id)]);
  const lastPage = Math.max(0, Math.ceil(selected.length / PAGE_SIZE) - 1);
  const page = pagination.scope === scope ? Math.min(pagination.page, lastPage) : 0;
  const shown = selected.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const reset = () => { setSearch(""); setFilter("all"); };
  return <section aria-label="Chi usa il prodotto" className="space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <div><h2 className="text-sm font-semibold">Chi usa il prodotto</h2><p className="mt-1 text-xs text-muted-foreground">Accessi e nuovi documenti: due segnali distinti di utilizzo.</p></div>
      <Link to="/admin/aziende" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Tutte le aziende <ArrowRight className="h-3 w-3" aria-hidden="true" /></Link>
    </div>
    {rows.length === 0 ? <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Nessuna azienda cliente ancora. {canCreate && <Link to="/admin/aziende/nuova" className="text-primary underline">Crea la prima</Link>}</div> : <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap gap-2 border-b p-3" role="group" aria-label="Filtra utilizzo aziende">
        {FILTERS.map(item => <Button key={item.id} type="button" size="sm" variant={filter === item.id ? "secondary" : "ghost"} className="h-8 gap-2 text-xs" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}<span className="tabular-nums text-muted-foreground">{rows.filter(row => usageMatches(row, item.id, now)).length}</span></Button>)}
      </div>
      <div className="flex flex-wrap items-center gap-3 p-3">
        <div className="relative min-w-48 flex-1"><Search aria-hidden="true" className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="h-9 pl-9" aria-label="Cerca nell’utilizzo aziende" placeholder="Cerca azienda o piano…" value={search} onChange={event => setSearch(event.target.value)} /></div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">Ordina per<select aria-label="Ordina utilizzo aziende" className="h-9 rounded-md border bg-background px-2 text-foreground" value={sort} onChange={event => setSort(event.target.value as UsageSort)}><option value="access">Ultimo accesso</option><option value="users">Utenti con accesso 7g</option><option value="documents">Documenti creati 30g</option><option value="name">Nome azienda</option></select></label>
        {(search || filter !== "all") && <Button variant="ghost" size="sm" onClick={reset}>Azzera filtri utilizzo</Button>}
      </div>
      {shown.length === 0 ? <div role="status" className="border-t p-8 text-center text-sm text-muted-foreground">Nessuna azienda corrisponde ai filtri di utilizzo.</div> : <div className="overflow-x-auto"><Table aria-label="Utilizzo del prodotto per azienda" className="min-w-[700px]">
        <TableHeader><TableRow><TableHead>Azienda</TableHead><TableHead>Ultimo accesso</TableHead><TableHead className="text-right">Utenti con accesso · 7g</TableHead><TableHead className="text-right">Nuovi documenti · 30g</TableHead><TableHead className="text-right">Salute</TableHead></TableRow></TableHeader>
        <TableBody>{shown.map(company => {
          const time = accessTime(company.ultimo_accesso, now);
          const lastAccess = time === null ? company.ultimo_accesso === null && company.utenti_attivi_7g === 0 ? "Mai entrata" : "Data non disponibile" : formatDistanceToNow(new Date(time), { addSuffix: true, locale: it });
          const quiet = usageMatches(company, "quiet", now);
          return <TableRow key={company.id}>
            <TableCell><Link to={`/admin/aziende/${encodeURIComponent(company.id)}`} className="font-medium hover:underline">{company.nome}</Link><div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>{company.piano ?? "Senza piano"} · {STATES[company.stato] ?? company.stato}</span>{company.insoluto && <Badge variant="destructive" className="text-[10px]">Insoluto</Badge>}</div></TableCell>
            <TableCell className={`text-xs ${quiet ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{lastAccess}</TableCell>
            <TableCell className="text-right tabular-nums"><span className="font-medium">{company.utenti_attivi_7g}</span><p className="text-[11px] text-muted-foreground">{company.utenti_totali} registrati</p></TableCell>
            <TableCell className="text-right text-xs tabular-nums"><span>Ordini {company.ordini_30g}</span><span className="mx-2 text-muted-foreground">·</span><span>Preventivi {company.preventivi_30g}</span></TableCell>
            <TableCell className="text-right text-xs tabular-nums" title="Indicatore sintetico della piattaforma; non misura il tempo di utilizzo">{company.salute === null || company.salute < 0 || company.salute > 100 ? <span className="text-muted-foreground">N/D</span> : <span>{company.salute}<span className="text-muted-foreground">/100</span></span>}</TableCell>
          </TableRow>;
        })}</TableBody>
      </Table></div>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
        <p role="status" aria-live="polite">{selected.length ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, selected.length)} di ${selected.length}` : "0"} aziende{selected.length !== rows.length ? ` · ${rows.length} totali` : ""}</p>
        {selected.length > PAGE_SIZE && <nav aria-label="Pagine utilizzo aziende" className="flex items-center gap-2"><Button variant="ghost" size="sm" className="h-7 text-xs" disabled={page === 0} onClick={() => setPagination({ scope, page: page - 1 })}>Precedenti</Button><span>{page + 1} / {lastPage + 1}</span><Button variant="ghost" size="sm" className="h-7 text-xs" disabled={page >= lastPage} onClick={() => setPagination({ scope, page: page + 1 })}>Successive</Button></nav>}
      </div>
      <p className="border-t px-3 py-2 text-[11px] leading-5 text-muted-foreground">Gli accessi sono login registrati, non ore lavorate. I documenti sono ordini e preventivi creati in 30 giorni. I filtri senza accessi considerano aziende attive, gratuite o in prova; date non valide escluse dal filtro a 21g.</p>
    </div>}
  </section>;
}
