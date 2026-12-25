import { TabellaASchede } from "@/components/common/TabellaASchede";
import { useId, useMemo, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Ellipsis, Pencil, Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import type { DailyHoursController } from "@/hooks/useDailyHours";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { DAILY_HOURS_TYPES, type DailyHoursLine, type DailyHoursUnassigned } from "@/lib/orders/dailyHours";
import { preparaOreMensiliCantieri } from "@/lib/personale/hrOreMensiliExport";
import { orePresenze } from "@/lib/personale/presenze";
import { cn } from "@/lib/utils";
import { HrRegistroDocumenti } from "./HrRegistroDocumenti";
import { OreMensiliDownload } from "./OreMensiliDownload";

const PAGE_SIZE = 15;
const EMPTY_LINES: DailyHoursLine[] = [];
const EMPTY_UNASSIGNED: DailyHoursUnassigned[] = [];
const DATE_SHORT = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const selectClass = "h-11 w-full min-w-0 rounded-md border-slate-200 bg-white px-3 text-sm md:h-9";

function sourceLabel(line: DailyHoursLine) {
  if (line.source === "document") return "Da documento";
  return line.source === "office" || line.office ? "Inserito dall’ufficio" : "Rapportino cantiere";
}

function statoCorrisponde(stato: string, pending: boolean, costo: number | null, puoVedereCosti: boolean) {
  return !stato ||
    (stato === "confirmed" && !pending) ||
    (stato === "pending" && pending) ||
    (stato === "unpriced" && (!puoVedereCosti || pending || costo === null));
}

export function DailyHoursLedger({
  controller: c, onCancel, onCorrect, busy,
}: {
  controller: DailyHoursController;
  onCancel: (reportId: string) => void;
  onCorrect?: (lines: DailyHoursLine[]) => void;
  busy: boolean;
}) {
  const t = useT();
  const filtersId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [person, setPerson] = useState("");
  const [order, setOrder] = useState("");
  const [requestedStatus, setStatus] = useState("");
  const status = requestedStatus === "unpriced" && !c.showCosts ? "" : requestedStatus;
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const people = useMemo(() => new Map(c.data?.people.map(p => [p.id, p.name]) ?? []), [c.data?.people]);
  const orders = useMemo(() => new Map(c.data?.orders.map(o => [o.id, o.name]) ?? []), [c.data?.orders]);
  const lines = c.data?.lines ?? EMPTY_LINES;
  const anonymous = c.data?.unassigned ?? EMPTY_UNASSIGNED;
  const selectedLines = lines.filter(r => r.office && selected.has(r.key));
  const query = search.trim().toLocaleLowerCase("it-IT");
  const filtered = useMemo(() => {
    return lines.filter(r =>
      (!person || r.employeeId === person) &&
      (!order || r.orderId === order) &&
      statoCorrisponde(status, r.pending, r.cost, c.showCosts) &&
      (!query || `${people.get(r.employeeId) ?? ""} ${orders.get(r.orderId) ?? ""} ${r.note ?? ""} ${r.activity ?? ""} ${r.team?.name ?? ""}`
        .toLocaleLowerCase("it-IT").includes(query)),
    ).sort((a, b) => b.day.localeCompare(a.day) ||
      (people.get(a.employeeId) ?? "").localeCompare(people.get(b.employeeId) ?? "", "it") ||
      (orders.get(a.orderId) ?? "").localeCompare(orders.get(b.orderId) ?? "", "it") || a.key.localeCompare(b.key));
  }, [lines, query, person, order, status, people, orders, c.showCosts]);
  const filteredAnonymous = useMemo(() => person ? EMPTY_UNASSIGNED : anonymous.filter(r =>
    (!order || r.orderId === order) &&
    statoCorrisponde(status, r.pending, null, c.showCosts) &&
    (!query || `${orders.get(r.orderId) ?? ""} ${r.activity ?? ""}`.toLocaleLowerCase("it-IT").includes(query)),
  ), [anonymous, person, order, status, c.showCosts, query, orders]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const activeFilters = [person, order, status].filter(Boolean).length;
  const hasFilters = Boolean(search || activeFilters);
  const first = filtered.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0;
  const last = Math.min(currentPage * PAGE_SIZE, filtered.length);
  const isSelectedMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(c.month) &&
    lines.every(r => r.day.startsWith(`${c.month}-`)) &&
    anonymous.every(r => r.day.startsWith(`${c.month}-`));
  const downloadDisabled = !c.data || c.loading || !!c.error || busy || !isSelectedMonth || (!filtered.length && !filteredAnonymous.length);

  function reset() {
    setSearch("");
    setPerson("");
    setOrder("");
    setStatus("");
    setPage(1);
  }
  function toggleRow(key: string, checked: boolean) {
    setSelected(old => {
      const next = new Set(old);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  return <div className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div className="flex min-w-0 flex-1 basis-full items-center gap-2 lg:basis-72">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
          <Input aria-label={t("Cerca nelle ore di cantiere")} placeholder={t("Cerca persona, cantiere o nota…")}
            value={search} className="h-11 border-slate-200 bg-white pl-9 md:h-9"
            onChange={event => { setSearch(event.target.value); setPage(1); }} />
        </div>
        <Button type="button" variant={filtersOpen ? "secondary" : "outline"} aria-expanded={filtersOpen} aria-controls={filtersId}
          className="h-11 min-w-11 shrink-0 gap-1.5 px-2.5 md:h-9" onClick={() => setFiltersOpen(value => !value)}>
          <SlidersHorizontal aria-hidden="true" className="size-4" />
          {activeFilters ? t("Filtri ({n})", { n: activeFilters }) : t("Filtri")}
        </Button>
      </div>

      <p className="min-w-0 text-xs tabular-nums text-slate-600" aria-live="polite">
        {hasFilters
          ? t("{n} registrazioni su {totale} · {ore} nei risultati", { n: filtered.length, totale: lines.length, ore: orePresenze(filtered.reduce((sum, r) => sum + r.hours, 0)) })
          : t("{n} registrazioni nel mese", { n: filtered.length })}
      </p>
      {hasFilters && <Button variant="ghost" size="sm" className="ml-auto h-11 md:h-9" onClick={reset}>{t("Azzera filtri")}</Button>}
    </div>

    <div id={filtersId} hidden={!filtersOpen} className={cn(filtersOpen && "grid gap-2 sm:grid-cols-3")}>
      <UniformSelect className={selectClass} aria-label={t("Dipendente del registro")} value={person}
        onChange={event => { setPerson(event.target.value); setPage(1); }}>
        <option value="">{t("Tutti i dipendenti")}</option>
        {c.data?.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </UniformSelect>
      <UniformSelect className={selectClass} aria-label={t("Cantiere del registro")} value={order}
        onChange={event => { setOrder(event.target.value); setPage(1); }}>
        <option value="">{t("Tutti i cantieri")}</option>
        {c.data?.orders.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
      </UniformSelect>
      <UniformSelect className={selectClass} aria-label={t("Stato delle ore")} value={status}
        onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="">{t("Tutti gli stati")}</option>
        <option value="confirmed">{t("Approvate")}</option>
        <option value="pending">{t("In attesa")}</option>
        {c.showCosts && <option value="unpriced">{t("Da valorizzare")}</option>}
      </UniformSelect>
    </div>

    {c.allowed && c.companyId && <OreMensiliDownload
      mese={c.month}
      companyId={c.companyId}
      label={hasFilters ? t("Risultati filtrati") : t("Registro del periodo")}
      source="cantieri"
      disabled={downloadDisabled}
      scopeKey={JSON.stringify([c.companyId, c.month, c.showCosts, person, order, status, query])}
      versioneDati={c.data}
      prepara={(formato, companyName) => preparaOreMensiliCantieri({
        companyName,
        month: c.month,
        state: t("Registro ore di cantiere"),
        revision: null,
        generatedAt: new Date().toISOString(),
        notes: [hasFilters ? t("Registrazioni dei cantieri corrispondenti ai filtri del registro.") : t("Registrazioni disponibili per il periodo nel registro."),
          ...[query && `Ricerca: ${search.trim()}`, person && `Dipendente: ${people.get(person) ?? "Persona selezionata"}`,
            order && `Cantiere: ${orders.get(order) ?? "Cantiere selezionato"}`,
            status && `Stato: ${{ confirmed: "Approvate", pending: "In attesa", unpriced: "Da valorizzare" }[status] ?? status}`]
            .filter((nota): nota is string => !!nota)],
      }, { lines: filtered, unassigned: filteredAnonymous, people, orders }, formato)}
    />}

    {onCorrect && c.canEdit && selectedLines.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
      <Button size="sm" className="h-11 lg:h-8" disabled={busy} onClick={() => onCorrect(selectedLines)}>
        {t("Rettifica {n} registrazioni", { n: selectedLines.length })}
      </Button>
      <Button size="sm" variant="ghost" className="h-11 lg:h-8" onClick={() => setSelected(new Set())}>{t("Deseleziona righe")}</Button>
    </div>}

    {!filtered.length ? <div className="border-y border-slate-200 px-2 py-4 text-center text-sm text-slate-600">
      {hasFilters ? t(filteredAnonymous.length ? "Nessuna registrazione nominativa corrisponde ai filtri selezionati." : "Nessuna registrazione corrisponde ai filtri selezionati.")
        : anonymous.length ? t("Nessuna registrazione nominativa nel mese selezionato.") : t("Nessuna ora nel mese selezionato.")}
    </div> : <>
      <div className="min-w-0 lg:overflow-x-auto lg:border-y lg:border-slate-200">
        <TabellaASchede className="block w-full text-sm lg:table">
          <caption className="sr-only">{t("Registro delle ore per cantiere, pagina {currentPage} di {pages}", { currentPage, pages })}</caption>
          <thead className="sr-only bg-slate-50 text-left text-xs font-medium text-slate-700 lg:not-sr-only lg:table-header-group">
            <tr>
              <th scope="col" className="whitespace-nowrap px-3 py-2.5">{t("Data")}</th>
              <th scope="col" className="px-3 py-2.5">{t("Dipendente")}</th>
              <th scope="col" className="px-3 py-2.5">{t("Cantiere / commessa")}</th>
              <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right">{t("Ore")}</th>
              <th scope="col" className="px-3 py-2.5">{t("Stato")}</th>
              {c.showCosts && <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right">{t("Costo")}</th>}
              <th scope="col" className="px-3 py-2.5 text-right">{t("Azioni")}</th>
            </tr>
          </thead>
          <tbody className="block divide-y divide-slate-200 lg:table-row-group">
            {visible.map(r => <LedgerRow key={r.key} line={r}
              person={people.get(r.employeeId) || t("Dipendente non disponibile")}
              order={orders.get(r.orderId) || t("Commessa non disponibile")}
              canEdit={r.office && c.canEdit} showCosts={c.showCosts} selected={selected.has(r.key)} busy={busy}
              onSelect={onCorrect ? toggleRow : undefined} onCorrect={onCorrect} onCancel={onCancel} />)}
          </tbody>
        </TabellaASchede>
      </div>
      <nav aria-label={t("Paginazione registro ore")} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-xs tabular-nums text-slate-600">{t("{first}–{last} di {n} registrazioni", { first, last, n: filtered.length })}</p>
        {pages > 1 && <div className="flex items-center gap-2">
          <Button size="icon" variant="outline" className="size-11 lg:size-8" aria-label={t("Pagina precedente delle ore")}
            disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft aria-hidden="true" className="size-4" /></Button>
          <span className="text-xs tabular-nums" aria-live="polite">{t("Pagina {n} di {totale}", { n: currentPage, totale: pages })}</span>
          <Button size="icon" variant="outline" className="size-11 lg:size-8" aria-label={t("Pagina successiva delle ore")}
            disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}><ChevronRight aria-hidden="true" className="size-4" /></Button>
        </div>}
      </nav>
    </>}
  </div>;
}

function LedgerRow({ line: r, person, order, canEdit, showCosts, selected, busy, onSelect, onCorrect, onCancel }: {
  line: DailyHoursLine;
  person: string;
  order: string;
  canEdit: boolean;
  showCosts: boolean;
  selected: boolean;
  busy: boolean;
  onSelect?: (key: string, checked: boolean) => void;
  onCorrect?: (lines: DailyHoursLine[]) => void;
  onCancel: (reportId: string) => void;
}) {
  const t = useT();
  const team = r.team?.name ?? r.teamName;
  const type = r.hourType ? t(DAILY_HOURS_TYPES[r.hourType]) : null;
  return <tr className={cn(
    "grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-1 px-1 py-2 lg:table-row lg:p-0 lg:hover:bg-slate-50",
    selected && "bg-blue-50 lg:hover:bg-blue-50",
  )}>
    <td className="col-start-1 row-start-1 whitespace-nowrap text-xs font-medium tabular-nums text-slate-600 lg:px-2 lg:py-2 lg:align-top">
      <time dateTime={r.day}>{DATE_SHORT.format(new Date(`${r.day}T12:00:00Z`))}</time>
    </td>
    <th scope="row" className="col-start-2 row-start-1 min-w-0 break-words text-left font-semibold text-slate-900 lg:min-w-24 lg:px-2 lg:py-2 lg:align-top">
      {person}
    </th>
    <td className="col-span-3 col-start-1 row-start-2 min-w-0 lg:min-w-36 lg:px-2 lg:py-2 lg:align-top">
      <p className="break-words font-medium text-slate-800">{order}</p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
        <span>{t(sourceLabel(r))}</span>
        {team && <span>{team}</span>}
      </p>
      {(r.activity || type) && <p className="mt-1 break-words text-xs text-slate-700">{[r.activity, type].filter(Boolean).join(" · ")}</p>}
      {r.note && <details className="mt-0.5 text-xs text-slate-600">
        <summary className="min-h-11 w-fit cursor-pointer py-3 hover:text-slate-900 focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary lg:min-h-0 lg:py-0.5">{t("Note della registrazione")}</summary>
        <p className="break-words whitespace-pre-wrap rounded-md bg-slate-100 p-2">{r.note}</p>
      </details>}
    </td>
    <td className="col-start-3 row-start-1 whitespace-nowrap text-right text-sm font-semibold tabular-nums text-slate-900 lg:px-2 lg:py-2 lg:align-top">
      {orePresenze(r.hours)}
      {r.overtimeHours != null && r.overtimeHours > 0 && <span className="mt-0.5 block text-xs font-normal text-slate-600">
        {t("{ore} straordinarie incluse", { ore: orePresenze(r.overtimeHours) })}
      </span>}
    </td>
    <td className="col-span-2 col-start-1 row-start-3 lg:px-2 lg:py-2 lg:align-top">
      <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium",
        r.pending ? "text-amber-900" : "text-emerald-800")}>
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
        {r.pending ? t("In attesa") : t("Approvato")}
      </span>
    </td>
    {showCosts && <td className="col-start-3 row-start-3 whitespace-nowrap text-right text-sm font-medium tabular-nums text-slate-800 lg:px-2 lg:py-2 lg:align-top">
      <span className="mr-1 text-xs font-normal text-slate-600 lg:hidden">{t("Costo")}</span>
      {r.cost != null ? formatCurrency(r.cost) : r.pending
        ? <span className="text-slate-500"><span aria-hidden="true">—</span><span className="sr-only">{t("In attesa di approvazione")}</span></span>
        : <span className="text-xs font-medium text-amber-800">{t("Da completare")}</span>}
    </td>}
    <td className="col-span-3 col-start-1 row-start-4 lg:px-2 lg:py-1 lg:align-top">
      <div className="flex flex-wrap items-center gap-0.5 lg:justify-end">
        <a href={`/azienda/ordini/${r.orderId}?tab=cantiere&vista_cantiere=diario#section-rapportini`}
          className="inline-flex h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-md pr-2 text-xs font-medium text-blue-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary lg:h-8">
          {t("Apri rapportini")}<ArrowUpRight aria-hidden="true" className="size-3.5" />
        </a>
        {!!r.documents?.length && <div className="[&_button]:min-h-11 lg:[&_button]:min-h-8"><HrRegistroDocumenti documents={r.documents} /></div>}
        {canEdit && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button className="size-11 shrink-0 text-slate-700 lg:size-8" variant="ghost" size="icon" disabled={busy}
              aria-label={t("Azioni per le ore di {nome} del {giorno}", { nome: person, giorno: r.day })}>
              <Ellipsis aria-hidden="true" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onCorrect && <DropdownMenuItem className="gap-2" onSelect={() => onCorrect([r])}>
              <Pencil aria-hidden="true" className="size-4" />{t("Rettifica")}
            </DropdownMenuItem>}
            <DropdownMenuItem className="gap-2 text-red-700 focus:text-red-700" onSelect={() => onCancel(r.reportId)}>
              <X aria-hidden="true" className="size-4" />{t("Annulla registrazione")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
        {canEdit && onSelect && <label className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-md hover:bg-slate-100 lg:h-8 lg:w-8">
          <input type="checkbox" className="size-4 rounded border-slate-300 accent-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            aria-label={t("Seleziona ore di {nome} del {giorno}", { nome: person, giorno: r.day })}
            checked={selected} onChange={e => onSelect(r.key, e.target.checked)} />
        </label>}
      </div>
    </td>
  </tr>;
}
