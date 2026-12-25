import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, Search, X } from "lucide-react";
import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDashboardTasks } from "@/hooks/useDashboardTasks";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import type { Field } from "@/lib/attivita/editSubtask";
import { dashboardTasksForAssignee, matchesTaskSearch, ordinaPerLavoro, type DashboardTask } from "@/lib/attivita/dashboardTasks";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { isTaskBlockedStatus } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { FinestraLavoro } from "./FinestraLavoro";
import { ProgettiBacheca } from "./ProgettiBacheca";
import { ProgettiElenco, type GruppoProgetto } from "./ProgettiElenco";
import { NewProject, useInternalProjects } from "./ProgettiInterni";
import type { RigaLavoro } from "./RigaAttivita";
import { Squadra } from "./Squadra";
import { ElencoInArrivo, ErroreElenco } from "./StatiElenco";
import { filtroScelto, tendina } from "./taskViewStyles";

type Props = {
  search?: string;
  setSearch?: (value: string) => void;
  suspendedScope?: boolean;
  mode: "progetti" | "pipeline" | "gantt" | "squadra";
  companyId: string;
  userId: string;
  admin: boolean;
  team: boolean;
  readOnly: boolean;
  busy: boolean;
  canOpenOffice: boolean;
  canLink: boolean;
  substitute?: (row: DashboardTask, owner: string) => void;
  /** Apre la scheda; con `messaggi` direttamente sulla conversazione. */
  open: (row: DashboardTask, messaggi?: boolean) => void;
  create: (project: string, who?: string, title?: string, date?: string, notes?: string, stato?: string) => void;
  /** Cambia un campo sul posto, con cronologia e «Annulla». */
  cambia: (row: DashboardTask, field: Field, value: string) => void;
  /** Mette l'attività in una commessa: la conferma si dà nella scheda. */
  sposta?: (row: DashboardTask, order: string) => void;
};
const TaskGantt = lazy(() => import("./TaskGantt"));
const Office = lazy(() => import("@/components/orders/OfficeWorkspace").then(m => ({ default: m.OfficeWorkspace })));
const persona = (row: DashboardTask) => [row.assignee?.first_name, row.assignee?.last_name].filter(Boolean).join(" ");
const SENZA = "none";

export function VisteLavoro({
  search: queryText, setSearch: changeSearch, suspendedScope, mode, companyId, userId, admin, team, readOnly, busy,
  canLink, canOpenOffice, open, substitute, create, cambia, sposta,
}: Props) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const [project, setProject] = useState(params.get("progetto") || "");
  const [localSearch, setLocalSearch] = useState("");
  const search = queryText ?? localSearch;
  const setSearch = changeSearch ?? setLocalSearch;
  const [who, setWho] = useState("");
  const [office, setOffice] = useState("");
  const query = useDashboardTasks(team ? "projects" : "personal");
  const rows = team ? query.data ?? [] : dashboardTasksForAssignee(query.data ?? [], "me", userId);
  const { statuses } = useTaskStatuses(companyId, [...new Set(rows.map(r => r.status))]);
  const catalog = useInternalProjects(companyId, userId);

  // Un collegamento con «commenti» (il cronometro in corso) porta alla conversazione della scheda.
  const richiesta = params.get("commenti") ?? "", aperta = useRef("");
  const cercata = richiesta ? rows.find(r => r.id === richiesta) : undefined;
  useEffect(() => {
    if (!cercata || aperta.current === cercata.id) return;
    aperta.current = cercata.id;
    open(cercata, true);
    const next = new URLSearchParams(params);
    next.delete("commenti");
    setParams(next, { replace: true });
  }, [cercata, open, params, setParams]);

  const projectId = (r: DashboardTask) => r.order_id || (catalog.data?.byTask.has(r.id) ? "internal:" + catalog.data.byTask.get(r.id) : SENZA);
  const nomi = new Map(rows.map(r => [projectId(r), r.order_id ? r.order?.order_code || t("Commessa") + " · " + r.order_id.slice(0, 8) : t("Senza commessa")]));
  for (const entry of catalog.data?.list ?? []) nomi.set("internal:" + entry.id, entry.name);
  // Prima i progetti per nome; chi non ne ha uno sta in fondo.
  const projects = [...nomi].sort(([a, x], [b, y]) => Number(a === SENZA) - Number(b === SENZA) || x.localeCompare(y, "it", { numeric: true }));
  const people = [...new Map(rows.filter(r => r.assigned_to).map(r => [r.assigned_to!, persona(r) || t("Responsabile assegnato")]))].sort((a, b) => a[1].localeCompare(b[1], "it"));
  const createFor = (id: string, stato?: string) => create(
    id.startsWith("internal:") ? (admin ? id : "") : canLink && id !== SENZA ? id : "",
    admin ? who : undefined, undefined, undefined, undefined, stato,
  );
  const puoCreare = !readOnly && !busy && !(project.startsWith("internal:") && !admin);
  const needle = search.trim().toLowerCase();
  const visible = ordinaPerLavoro(rows.filter(r => (!project || projectId(r) === project) && (!who || r.assigned_to === who)
    && matchesTaskSearch(r, needle, nomi.get(projectId(r)))), statuses);
  const filtrato = !!(needle || project || who);

  const riga: RigaLavoro = {
    statuses, persona, cambia, apri: (row, messaggi) => messaggi ? open(row, true) : open(row),
    gestibile: r => !busy && !readOnly && (admin || r.assigned_to === userId) && !isTaskBlockedStatus(r.status, statuses),
    dataModificabile: r => admin || !r.ufficio_id || r.created_by === userId,
  };
  const gruppi: GruppoProgetto[] = projects.map(([id, nome]) => {
    const interno = id.startsWith("internal:");
    return {
      id, nome, righe: visible.filter(r => projectId(r) === id), tutte: rows.filter(r => projectId(r) === id),
      puoAggiungere: !readOnly && !busy && id !== SENZA && (interno ? admin : canLink),
      conUfficio: canOpenOffice && !interno && id !== SENZA,
    };
  // Un progetto interno ancora vuoto si vede, così si può riempire; una commessa senza attività no.
  }).filter(g => g.righe.length || (g.id.startsWith("internal:") && !who && !needle && (!project || project === g.id)));

  if (query.isError) return <ErroreElenco riprova={() => void query.refetch()} />;
  const attesa = query.isLoading && <ElencoInArrivo />;
  if (mode === "squadra") return attesa || <Squadra {...{ companyId, userId, admin, busy, canLink, riga, substitute }} rows={ordinaPerLavoro(rows, statuses)}
    create={readOnly ? undefined : create} project={r => nomi.get(projectId(r)) ?? "—"} />;
  const nuovoProgetto = mode === "progetti" && admin && !readOnly && !!catalog.data;
  const scelta = (attiva: boolean) => cn(tendina, "h-9 min-w-0 rounded-md border bg-background px-2 text-[13px] sm:h-8 sm:text-xs", attiva && filtroScelto);
  return <div className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="sr-only">{team ? t("Attività del team") : t("Mie e delle mie aree")}</h2>
      <div className={cn("relative min-w-0 grow sm:max-w-md sm:basis-56", nuovoProgetto ? "basis-[calc(100%-2.75rem)]" : "basis-full")}>
        <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label={t("Cerca attività")} placeholder={t("Cerca attività...")} value={search} onChange={e => setSearch(e.target.value)}
          className="h-9 bg-card pe-9 ps-8 sm:h-8 md:text-xs [&::-webkit-search-cancel-button]:hidden" />
        {search && <button type="button" onClick={() => setSearch("")} aria-label={t("Pulisci ricerca")}
          className="tap-compact absolute end-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:text-foreground"><X aria-hidden className="size-3.5" /></button>}
      </div>
      {/* Sul telefono «Nuovo progetto» sta accanto alla ricerca: sotto restano i filtri e «Nuova». */}
      {nuovoProgetto && <div className="sm:order-2 sm:ms-auto"><NewProject companyId={companyId}
        onCreated={id => { setWho(""); setSearch(""); setProject("internal:" + id); }} /></div>}
      {projects.length > 1 && <select aria-label={t("Progetto")} className={cn(scelta(!!project), "max-sm:flex-1 sm:order-1 sm:max-w-48")} value={project} onChange={e => setProject(e.target.value)}>
        <option value="">{t("Tutti i progetti")}</option>
        {projects.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>}
      {people.length > 1 && <select aria-label={t("Persona")} className={cn(scelta(!!who), "max-sm:flex-1 sm:order-1 sm:max-w-48")} value={who} onChange={e => setWho(e.target.value)}>
        <option value="">{t("Tutte le persone")}</option>
        {people.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>}
      <NuovoInTestata dati={{ etichetta: t("Nuova attività"), onClick: () => createFor(project), disabled: !puoCreare }}>
      <Button size="sm" className={cn("h-9 shrink-0 gap-1 max-sm:ms-auto sm:order-3 sm:h-8", !nuovoProgetto && "sm:ms-auto")} disabled={!puoCreare} onClick={() => createFor(project)}>
        <Plus aria-hidden className="size-4 sm:size-3.5" />{t("Nuova")}
      </Button>
      </NuovoInTestata>
    </div>
    <div role="status" className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", (attesa || (!filtrato && !suspendedScope)) && "sr-only !mt-0")}>
      <span>{t(visible.length === 1 ? "{n} risultato su {totale}" : "{n} risultati su {totale}", { n: visible.length, totale: rows.length })}</span>
      {filtrato && <button type="button" className="font-medium text-primary hover:underline" onClick={() => { setSearch(""); setProject(""); setWho(""); }}>{t("Togli i filtri")}</button>}
      {suspendedScope && <span>{t("Filtro personale sospeso in questa vista")}</span>}
    </div>
    {catalog.isError && <Button size="sm" variant="outline" onClick={() => void catalog.refetch()}>{t("Progetti")} · {t("Riprova")}</Button>}
    {attesa || (!(mode === "progetti" ? gruppi : visible).length ? <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{t(filtrato ? "Nessuna attività trovata" : "Nessuna attività")}</p>
      : mode === "gantt" ? <Suspense fallback={<div aria-busy className="h-64 animate-pulse rounded-xl border bg-muted/40" />}>
        <TaskGantt company={companyId} all={rows} editable={admin && !readOnly && !busy} statuses={statuses} projectId={projectId} rows={visible} open={open}
          person={r => persona(r) || "—"} project={r => nomi.get(projectId(r)) || "—"} /></Suspense>
        : mode === "progetti" ? <ProgettiElenco gruppi={gruppi} riga={riga} aggiungi={id => createFor(id)} apriUfficio={setOffice} />
          : <ProgettiBacheca righe={visible} riga={riga} progetto={r => projectId(r) === SENZA ? "" : nomi.get(projectId(r)) ?? ""}
            aggiungi={puoCreare ? stato => createFor(project, stato) : undefined}
            destinazioni={readOnly ? undefined : {
              persone: people, commesse: projects.filter(([id]) => id !== SENZA && !id.startsWith("internal:")),
              consentita: (row, meta) => meta === "day" ? riga.dataModificabile(row) : admin && (meta === "person" ? !row.ufficio_id : canLink && !!sposta),
              pianifica: (row, meta, value) => meta === "order" ? sposta?.(row, value) : cambia(row, meta === "day" ? "due_date" : "assigned_to", value),
            }} />)}
    {canOpenOffice && office && nomi.has(office) && <FinestraLavoro titolo={t("Attività della commessa") + " · " + nomi.get(office)} chiudi={() => setOffice("")}>
      <div className="p-4"><Suspense fallback={<div aria-busy className="h-48 animate-pulse rounded-lg bg-muted" />}><Office orderId={office} inFinestra /></Suspense></div>
    </FinestraLavoro>}
  </div>;
}
