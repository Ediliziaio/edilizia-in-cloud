import { parseISO } from "date-fns";
import { taskToday } from "@/lib/attivita/workspace";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { BulkActionsBar } from "@/components/tasks/BulkActionsBar";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useViewPreference } from "@/hooks/useViewPreference";
import { useDashboardTasks } from "@/hooks/useDashboardTasks";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import type { Field } from "@/lib/attivita/editSubtask";
import { conteggiQuando, dashboardTasksForAssignee, filterDashboardTasks, matchesTaskSearch, ordinaAttivita, ordinaPerLavoro, type DashboardTask, type DashboardTaskFilter } from "@/lib/attivita/dashboardTasks";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { canReceiveTask } from "@/lib/attivita/recipients";
import { isTaskBlockedStatus, isTaskDoneStatus } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { BarraAttivita, NuovaAttivita, PilloleQuando, RicercaAttivita } from "./BarraAttivita";
import { useColonneAttivita, type ChiaveColonna } from "./colonneAttivita";
import { FinestraLavoro } from "./FinestraLavoro";
import { ProgettiBacheca } from "./ProgettiBacheca";
import { ProgettiElenco, type GruppoProgetto } from "./ProgettiElenco";
import { NewProject, useInternalProjects } from "./ProgettiInterni";
import { pilloleQuando } from "./pilloleQuando";
import type { RigaLavoro } from "./RigaAttivita";
import { Squadra } from "./Squadra";
import { ElencoInArrivo, ErroreElenco } from "./StatiElenco";
import { filtroScelto, tendina } from "./taskViewStyles";

type Props = {
  search?: string;
  setSearch?: (value: string) => void;
  /** La pillola «Quando»: di partenza solo le aperte. */
  filtro?: DashboardTaskFilter;
  setFiltro?: (filtro: DashboardTaskFilter) => void;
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
  /** Lo stesso cambio su più righe: senza, non si possono scegliere. */
  cambiaMolte?: (scelte: DashboardTask[], field: Field, value: string, nome?: string) => Promise<boolean>;
  /** Mette l'attività in una commessa: la conferma si dà nella scheda. */
  sposta?: (row: DashboardTask, order: string) => void;
};
const TaskGantt = lazy(() => import("./TaskGantt"));
const Office = lazy(() => import("@/components/orders/OfficeWorkspace").then(m => ({ default: m.OfficeWorkspace })));
const persona = (row: DashboardTask) => [row.assignee?.first_name, row.assignee?.last_name].filter(Boolean).join(" ");
const SENZA = "none";
const COLONNE_PROGETTI: readonly ChiaveColonna[] = ["scadenza", "persona", "stato", "priorita", "collegata", "categoria", "ore", "creata", "note"];
const COLONNE_SPENTE: readonly ChiaveColonna[] = ["creata"];

export function VisteLavoro({
  search: queryText, setSearch: changeSearch, filtro: filtroPagina, setFiltro: cambiaFiltro, suspendedScope, mode, companyId, userId, admin, team, readOnly, busy,
  canLink, canOpenOffice, open, substitute, create, cambia, cambiaMolte, sposta,
}: Props) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const [project, setProject] = useState(params.get("progetto") || "");
  const [localSearch, setLocalSearch] = useState("");
  const search = queryText ?? localSearch;
  const setSearch = changeSearch ?? setLocalSearch;
  const [filtroLocale, setFiltroLocale] = useState<DashboardTaskFilter>("tutte");
  const filtro = filtroPagina ?? filtroLocale, setFiltro = cambiaFiltro ?? setFiltroLocale;
  const [who, setWho] = useState("");
  const telefono = useIsMobile();
  const [ordine, setOrdine] = useState("");
  const [concluse, setConcluse] = useViewPreference<boolean>("attivita.progetti-conclusi", false);
  const [scelte, setScelte] = useState<ReadonlySet<string>>(new Set());
  const { scelte: colonne, pannello } = useColonneAttivita("attivita-progetti", COLONNE_PROGETTI, COLONNE_SPENTE);
  const { data: staff = [] } = useCompanyStaffUsers(admin && mode === "progetti" ? companyId : null);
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
  const oggi = parseISO(taskToday());
  // I numeri delle pillole seguono progetto e persona, non la ricerca: dicono quanto c'è, non quanto si è trovato.
  const nelPerimetro = rows.filter(r => (!project || projectId(r) === project) && (!who || r.assigned_to === who));
  const conta = query.isSuccess ? conteggiQuando(nelPerimetro, oggi, statuses) : undefined;
  const cercate = nelPerimetro.filter(r => matchesTaskSearch(r, needle, nomi.get(projectId(r))));
  // «Aperte» tiene anche le chiuse, che ogni vista mette da parte: ripiegate nell'elenco, colonna stretta in bacheca.
  const diQuando = filtro !== "tutte" ? filterDashboardTasks(cercate, filtro, oggi, "", null, statuses)
    : mode === "gantt" && !needle ? cercate.filter(r => !isTaskDoneStatus(r.status, statuses)) : cercate;
  const visible = ordine && mode === "progetti" ? ordinaAttivita(diQuando, ordine, statuses) : ordinaPerLavoro(diQuando, statuses);
  const filtrato = !!(needle || project || who);

  const riga: RigaLavoro = {
    statuses, persona, cambia, apri: (row, messaggi) => messaggi ? open(row, true) : open(row),
    gestibile: r => !busy && !readOnly && (admin || r.assigned_to === userId) && !isTaskBlockedStatus(r.status, statuses),
    dataModificabile: r => admin || !r.ufficio_id || r.created_by === userId,
    persone: admin && staff.length ? staff.filter(canReceiveTask).map(p => ({ value: p.id, label: [p.first_name, p.last_name].filter(Boolean).join(" ") || t("Utente") })) : undefined,
    personaModificabile: r => admin && !r.ufficio_id,
  };
  const indicizza = (elenco: DashboardTask[]) => {
    const indice = new Map<string, DashboardTask[]>();
    for (const r of elenco) {
      const id = projectId(r);
      if (!indice.has(id)) indice.set(id, []);
      indice.get(id)!.push(r);
    }
    return indice;
  };
  const perProgetto = indicizza(mode === "progetti" ? rows : []);
  const inVista = indicizza(mode === "progetti" ? visible : []);
  const gruppi: GruppoProgetto[] = (mode === "progetti" ? projects : []).map(([id, nome]) => {
    const interno = id.startsWith("internal:");
    return {
      id, nome, righe: inVista.get(id) ?? [], tutte: perProgetto.get(id) ?? [],
      puoAggiungere: !readOnly && !busy && id !== SENZA && (interno ? admin : canLink),
      conUfficio: canOpenOffice && !interno && id !== SENZA,
    };
  // Un progetto interno ancora vuoto si vede, così si può riempire; una commessa senza attività no.
  }).filter(g => g.righe.length || (g.id.startsWith("internal:") && filtro === "tutte" && !who && !needle && (!project || project === g.id)));

  // Un progetto senza niente da fare è concluso: sta in fondo, dietro un comando, finché non lo si cerca.
  const concluso = (g: GruppoProgetto) => filtro === "tutte" && !needle && !project && g.righe.length > 0 && g.righe.every(r => isTaskDoneStatus(r.status, statuses));
  const conclusi = gruppi.filter(concluso), inCorso = conclusi.length ? gruppi.filter(g => !concluso(g)) : gruppi;
  const puoScegliere = mode === "progetti" && !telefono && !readOnly && !!cambiaMolte;
  const righeScelte = puoScegliere ? visible.filter(r => scelte.has(r.id) && riga.gestibile(r)) : [];
  const attesa = query.isLoading && <ElencoInArrivo />;
  const guasto = query.isError && <ErroreElenco riprova={() => void query.refetch()} />;
  if (mode === "squadra") return <Squadra {...{ companyId, userId, admin, busy, canLink, riga, substitute }} attesa={attesa || guasto} rows={ordinaPerLavoro(rows, statuses)}
    create={readOnly ? undefined : create} project={r => nomi.get(projectId(r)) ?? "—"} />;
  const nuovoProgetto = mode === "progetti" && admin && !readOnly && !!catalog.data;
  const scelta = (attiva: boolean) => cn(tendina, "h-9 min-w-0 rounded-md border bg-background px-2 text-[13px] max-sm:flex-1 sm:h-8 sm:max-w-44 sm:text-xs", attiva && filtroScelto);
  const spunta = puoScegliere ? (row: DashboardTask) => <label className="riga-attivita-prima tap-compact flex shrink-0 cursor-pointer items-center" onClick={e => e.stopPropagation()}>
    <input type="checkbox" className="size-4 accent-primary disabled:opacity-40" disabled={!riga.gestibile(row)} checked={scelte.has(row.id)} aria-label={t("Seleziona attività") + ": " + row.title}
      onChange={() => setScelte(prima => { const dopo = new Set(prima); if (!dopo.delete(row.id)) dopo.add(row.id); return dopo; })} />
  </label> : undefined;
  const elenco = (quali: GruppoProgetto[]) => <ProgettiElenco gruppi={quali} riga={riga} aggiungi={id => createFor(id)} apriUfficio={setOffice} colonne={colonne} chiuseRipiegate={filtro === "tutte" && !needle}
    prima={spunta} scelta={row => scelte.has(row.id)}
    testata={{ ordine, ordina: setOrdine, fine: !telefono && <SceltaColonne colonne={pannello} compatto />, prima: spunta && <span aria-hidden className="riga-attivita-prima flex shrink-0 items-center"><span className="w-4" /></span> }} />;
  const tendine = <>
      {projects.length > 1 && <select aria-label={t("Progetto")} className={scelta(!!project)} value={project} onChange={e => setProject(e.target.value)}>
        <option value="">{t(telefono ? "Progetti" : "Tutti i progetti")}</option>
        {projects.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>}
      {people.length > 1 && <select aria-label={t("Persona")} className={scelta(!!who)} value={who} onChange={e => setWho(e.target.value)}>
        <option value="">{t(telefono ? "Persone" : "Tutte le persone")}</option>
        {people.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>}
  </>;
  // Da telefono un filtro da solo non si prende una riga: sta davanti alle pillole.
  const accantoAllePillole = telefono && (projects.length > 1) !== (people.length > 1);
  return <div className="min-w-0 space-y-3">
    <h2 className="sr-only">{team ? t("Attività del team") : t("Mie e delle mie aree")}</h2>
    <NuovaAttivita crea={() => createFor(project)} spento={!puoCreare} azioni={nuovoProgetto ? <NewProject companyId={companyId}
      onCreated={id => { setWho(""); setSearch(""); setFiltro("tutte"); setProject("internal:" + id); }} /> : undefined} />
    <BarraAttivita filtriSotto ricerca={<RicercaAttivita valore={search} cambia={setSearch} />}>
      {!accantoAllePillole && tendine}
    </BarraAttivita>
    {accantoAllePillole ? <div className="flex min-w-0 items-center gap-2"><div className="flex w-28 shrink-0">{tendine}</div><div className="min-w-0 flex-1">
      <PilloleQuando<DashboardTaskFilter> etichetta="Quando" pillole={pilloleQuando(conta)} scelta={filtro} scegli={setFiltro} />
    </div></div> : <PilloleQuando<DashboardTaskFilter> etichetta="Quando" pillole={pilloleQuando(conta)} scelta={filtro} scegli={setFiltro} />}
    <div role="status" className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", (attesa || guasto || (!filtrato && !suspendedScope)) && "sr-only !mt-0")}>
      <span>{t(visible.length === 1 ? "{n} risultato su {totale}" : "{n} risultati su {totale}", { n: visible.length, totale: rows.length })}</span>
      {filtrato && <button type="button" className="font-medium text-primary hover:underline" onClick={() => { setSearch(""); setProject(""); setWho(""); }}>{t("Togli i filtri")}</button>}
      {suspendedScope && <span>{t("Filtro personale sospeso in questa vista")}</span>}
    </div>
    {catalog.isError && <Button size="sm" variant="outline" onClick={() => void catalog.refetch()}>{t("Progetti")} · {t("Riprova")}</Button>}
    {righeScelte.length > 0 && cambiaMolte && <BulkActionsBar canAssign={admin} companyId={companyId} scelte={righeScelte} statusOptions={statuses} cambia={cambiaMolte} busy={busy} onClear={() => setScelte(new Set())} />}
    {attesa || guasto || (!(mode === "progetti" ? gruppi : visible).length ? <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{t(filtrato || filtro !== "tutte" ? "Nessuna attività trovata" : "Nessuna attività")}</p>
      : mode === "gantt" ? <Suspense fallback={<div aria-busy className="h-64 animate-pulse rounded-xl border bg-muted/40" />}>
        <TaskGantt company={companyId} all={rows} editable={admin && !readOnly && !busy} statuses={statuses} projectId={projectId} rows={visible} open={open}
          person={r => persona(r) || "—"} project={r => nomi.get(projectId(r)) || "—"} /></Suspense>
        : mode === "progetti" ? <>
          {inCorso.length > 0 ? elenco(inCorso) : <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">{t("Nessuna attività aperta")}</p>}
          {conclusi.length > 0 && <button type="button" aria-expanded={concluse} onClick={() => setConcluse(v => !v)}
            className="flex min-h-8 items-center gap-1.5 rounded text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronRight aria-hidden className={cn("size-3.5 transition-transform rtl:rotate-180", concluse && "rotate-90 rtl:rotate-90")} />
            {t("Progetti senza attività aperte ({n})", { n: conclusi.length })}</button>}
          {concluse && conclusi.length > 0 && elenco(conclusi)}
        </>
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
