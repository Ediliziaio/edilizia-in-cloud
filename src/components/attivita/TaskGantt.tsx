import { DatiDaCompletare, PaginaPiano } from "./PaginaPiano";
import { Margini } from "./Margini";
import { rischiPiano } from "@/lib/attivita/rischi";
import { useState } from "react";
import { addDays, differenceInCalendarDays, format, isWeekend, parseISO } from "date-fns";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { ChevronDown, ChevronLeft, ChevronRight, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { giornoRoma } from "@/lib/attivita/squadra";
import { critical } from "@/lib/attivita/taskPlus";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { getTaskStatusDefinition, TASK_STATUS_TONE_CLASSES, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { pillola, tendina } from "./taskViewStyles";
import { usePlan } from "./usePlan";

type Props = {
  company: string;
  all: DashboardTask[];
  editable: boolean;
  rows: DashboardTask[];
  open: (r: DashboardTask) => void;
  project: (r: DashboardTask) => string;
  person: (r: DashboardTask) => string;
  statuses: TaskStatusDefinition[];
  projectId: (r: DashboardTask) => string;
};
const DURATE = [7, 14, 28];
const inizio = (r: DashboardTask) => (r.planned_start || r.due_date)?.slice(0, 10) ?? "";
const fine = (r: DashboardTask) => (r.due_date || r.planned_start)?.slice(0, 10) ?? "";
/** Dove cade un'attività rispetto ai giorni mostrati. */
type Posto = "dentro" | "prima" | "dopo" | "senza";

export default function TaskGantt({ rows, open, project, person, statuses, projectId, company, all, editable }: Props) {
  const t = useT();
  const today = giornoRoma(new Date());
  const [offset, setOffset] = useState(-2);
  const [span, setSpan] = useState(14);
  const [chiusi, setChiusi] = useState<string[]>([]);
  const [mostraFuori, setMostraFuori] = useState(false);
  const [mostraSenza, setMostraSenza] = useState(false);
  const corto = (day: string) => dataBreve(day, today);
  const days = Array.from({ length: span }, (_, i) => format(addDays(parseISO(today), offset + i), "yyyy-MM-dd"));
  const primo = days[0], ultimo = days[span - 1];
  const posto = (r: DashboardTask): Posto => !inizio(r) ? "senza" : fine(r) < primo ? "prima" : inizio(r) > ultimo ? "dopo" : "dentro";
  const conta = (dove: Posto[]) => rows.filter(r => dove.includes(posto(r))).length;
  const fuori = conta(["prima", "dopo"]), senza = conta(["senza"]);
  const visibili = rows.filter(r => { const dove = posto(r); return dove === "dentro" || (dove === "senza" ? mostraSenza : mostraFuori); });
  const vicini = [
    rows.filter(r => posto(r) === "prima").map(fine).sort().at(-1),
    rows.filter(r => posto(r) === "dopo").map(inizio).sort()[0],
  ];
  const vaiA = (day: string) => setOffset(differenceInCalendarDays(parseISO(day), parseISO(today)) - 2);

  const ordine = new Intl.Collator("it", {numeric:true});
  const ordinate = visibili.sort((a,b)=>ordine.compare(project(a),project(b)) || projectId(a).localeCompare(projectId(b)) || (inizio(a)||"z").localeCompare(inizio(b)||"z"));
  const raggruppa = (pagina: DashboardTask[]) => {
    const gruppi = new Map<string, DashboardTask[]>();
    for (const r of pagina) {
      const id = projectId(r);
      if (!gruppi.has(id)) gruppi.set(id, []);
      gruppi.get(id)!.push(r);
    }
    return gruppi;
  };
  const status = (r: DashboardTask) => getTaskStatusDefinition(r.status, statuses);
  const locked = (r: DashboardTask) => !!r.completed_at || ["done", "blocked"].includes(status(r).stage);
  const plan = usePlan(company, all, editable, locked, rows);
  const active = rows.filter(r => !locked(r));
  const path = plan.edges?.length ? critical(active, plan.edges) : undefined;
  const rischi = rischiPiano(rows.filter(r=>!r.completed_at && status(r).stage!=="done"),plan.edges ?? [],today);
  const [tariffa, setTariffa] = useState("");
  const style = { gridTemplateColumns: `clamp(150px,24vw,300px) repeat(${span},minmax(${span > 14 ? 30 : 42}px,1fr))` };
  const dayColor = (d: string) => d === today ? "bg-primary/5" : isWeekend(parseISO(d)) ? "bg-muted/50" : "";

  return <section aria-label={t("Cronoprogramma")} className="overflow-hidden rounded-xl border bg-card text-sm">
    {plan.dialog}
    <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
      <div className="flex items-center rounded-md border">
        <Button variant="ghost" size="sm" className="size-8 p-0" aria-label={t("Periodo precedente")} title={t("Periodo precedente")} onClick={() => setOffset(offset - span)}><ChevronLeft aria-hidden className="size-4 rtl:rotate-180" /></Button>
        <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setOffset(-2)}>{t("Oggi")}</Button>
        <Button variant="ghost" size="sm" className="size-8 p-0" aria-label={t("Periodo successivo")} title={t("Periodo successivo")} onClick={() => setOffset(offset + span)}><ChevronRight aria-hidden className="size-4 rtl:rotate-180" /></Button>
      </div>
      <strong className="text-sm" aria-live="polite">{corto(primo)} – {corto(ultimo)}</strong>
      <div className="ms-auto flex flex-wrap items-center gap-1.5">
        {/* Di base si vede solo ciò che cade nel periodo: il resto si aggiunge con un tocco. */}
        {fuori > 0 && <button type="button" aria-pressed={mostraFuori} className={pillola} onClick={() => setMostraFuori(v => !v)}>{t("Fuori periodo")} <span className="tabular-nums">{fuori}</span></button>}
        {senza > 0 && <button type="button" aria-pressed={mostraSenza} className={pillola} onClick={() => setMostraSenza(v => !v)}>{t("Senza data")} <span className="tabular-nums">{senza}</span></button>}
        <select aria-label={t("Durata")} className={tendina + " h-8 rounded-md border bg-background px-2 text-xs"} value={span} onChange={e => setSpan(Number(e.target.value))}>
          {DURATE.map(n => <option key={n} value={n}>{t("{n} giorni", { n })}</option>)}
        </select>
      </div>
    </div>
    <DatiDaCompletare rows={active} open={open} project={project} />
    {!!rischi?.length && <details className="border-t px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium text-amber-800 dark:text-amber-300">{t("Lavorazioni a rischio")} · {rischi.length}</summary>
      <p className="my-2 text-xs text-muted-foreground">{t("Stima minima sui lavori visibili. Include arretrati e dipendenze con date note, anche nei festivi. Le attività con più lavori a valle vengono prima.")}</p>
      <label className="text-xs">{t("Simula un costo di fermo al giorno (€)")} <input type="number" min="0" className="w-24 rounded border bg-background p-1" value={tariffa} onChange={e=>setTariffa(e.target.value)}/></label>
      <PaginaPiano titolo={t("Lavorazioni a rischio")} righe={rischi}>{pagina=><div className="mt-2 max-h-56 overflow-auto">{pagina.map(({row,giorni,successive})=>
        <button type="button" key={row.id} className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 border-t py-2 text-start text-xs hover:bg-muted" onClick={()=>open(row)}>
          <span>{project(row)} · {row.title} {row.stock_item?.name && " · "+row.stock_item.name}</span>
          <span className="font-medium">{giorni===1 ? t("1 giorno") : t("{n} giorni",{n:giorni})} · {t("Attività collegate a valle")} {successive}
            {Number(tariffa)>0 && Number.isFinite(Number(tariffa)*giorni) && " · "+(Number(tariffa)*giorni).toLocaleString("it-IT",{style:"currency",currency:"EUR"})}</span>
        </button>)}</div>}</PaginaPiano>
    </details>}
    {path === null && <p role="alert" className="border-t px-3 py-2 text-xs text-destructive">{t("Dipendenze circolari. Controlla il piano.")}</p>}
    {plan.failed && <p role="alert" className="border-t px-3 py-2 text-xs text-destructive">{t("Dipendenze non disponibili")}</p>}
    {path && active.length > 0 && <details className="border-t px-3 py-2 text-xs">
      <summary className="cursor-pointer font-medium">{!!path.missing && t("Parziale") + " · "}{t("Percorso critico: {giorni} giorni, {n} attività senza margine", { giorni: path.days, n: active.filter(r => path.slack.get(r.id) === 0).length })}</summary>
      <p className="my-2 text-muted-foreground">{t("Quanto può slittare ogni attività senza spostare la fine. Conta giorni di calendario; chi non ha date vale un giorno.")}
        {path.missing > 0 && " " + t("Legami con attività fuori dall’elenco: {n}.", { n: path.missing })}</p>
      <Margini rows={active} slack={path.slack} open={open} />
    </details>}
    <div onDragOver={e => { if (editable) e.preventDefault(); }} onDrop={plan.drop} onDragEnd={plan.reset}>
      <PaginaPiano key={[primo,ultimo,mostraFuori,mostraSenza,ordinate[0]?.id].join(":")} righe={ordinate} titolo={t("Righe del cronoprogramma")} limite={100}>{pagina=><div className="max-h-[65vh] overflow-auto border-y">
        <div style={{ minWidth: `calc(clamp(150px,24vw,300px) + ${span * (span > 14 ? 30 : 42)}px)` }}>
          <div className="sticky top-0 z-20 grid border-b bg-card text-center text-xs" style={style}>
            <div className="sticky start-0 z-10 flex items-center bg-card px-3 font-medium text-muted-foreground">{t("Attività")} · {visibili.length}</div>
            {days.map(d => <div key={d} className={cn("flex flex-col items-center gap-0.5 border-s py-1.5", dayColor(d))}>
              <span className="text-[11px] text-muted-foreground">{format(parseISO(d), span > 14 ? "EEEEE" : "EEE", { locale: dateFnsCampo() })}</span>
              <span aria-current={d === today ? "date" : undefined} className={cn("grid size-6 place-items-center rounded-full font-semibold tabular-nums", d === today && "bg-primary text-primary-foreground")}>{Number(d.slice(-2))}</span>
            </div>)}
          </div>
          {!visibili.length && <div className="sticky start-0 w-fit max-w-full space-y-2 px-3 py-6 text-muted-foreground">
            <p>{t("Nessuna attività in questo periodo.")}</p>
            <p className="flex flex-wrap gap-2">
              {vicini[0] && <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => vaiA(vicini[0]!)}><ChevronLeft aria-hidden className="size-3.5 rtl:rotate-180" />{t("Vai al {data}", { data: corto(vicini[0]) })}</Button>}
              {vicini[1] && <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => vaiA(vicini[1]!)}>{t("Vai al {data}", { data: corto(vicini[1]) })}<ChevronRight aria-hidden className="size-3.5 rtl:rotate-180" /></Button>}
            </p>
          </div>}
          {Array.from(raggruppa(pagina), ([id, items]) => {
            const chiuso = chiusi.includes(id);
            return <div key={id}>
              <button type="button" aria-expanded={!chiuso} onClick={() => setChiusi(chiuso ? chiusi.filter(x => x !== id) : [...chiusi, id])}
                className="flex w-full items-center border-b bg-muted/30 text-start hover:bg-muted/60">
                <span className="sticky start-0 flex min-w-0 items-center gap-2 px-3 py-1.5 font-semibold">
                  <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform", chiuso && "-rotate-90 rtl:rotate-90")} />
                  <span className="truncate">{project(items[0])}</span><span className="text-xs font-normal tabular-nums text-muted-foreground">{items.length}</span>
                </span>
              </button>
              {!chiuso && items.map(r => {
                const start = r.planned_start?.slice(0, 10), end = r.due_date?.slice(0, 10), dove = posto(r), state = status(r);
                const late = !!end && end < today && state.stage !== "done" && state.stage !== "blocked";
                const mobile = editable && !locked(r);
                const label = [r.title, person(r), t(state.label), start && t("Inizio") + " " + corto(start), end && t("Scadenza") + " " + corto(end)].filter(Boolean).join(" · ");
                const punto = TASK_STATUS_TONE_CLASSES[state.tone].dot;
                return <div key={r.id} data-plan-row className="group grid border-b last:border-b-0 hover:bg-muted/20" style={style}>
                  <button type="button" onClick={() => open(r)} aria-label={label} title={label} className="sticky start-0 z-10 min-w-0 bg-card px-3 py-1.5 text-start hover:text-primary">
                    <span className="block truncate text-[13px] font-medium">{r.title}</span>
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", punto)} />
                      <span className="truncate">{person(r)}</span>
                      {late && <Flag aria-hidden className="size-3 shrink-0 text-destructive" />}
                    </span>
                    {plan.parents.has(r.id) && <span className="block truncate text-xs text-primary" title={plan.parents.get(r.id)?.join(", ")}>{t("Dopo")} {plan.parents.get(r.id)?.join(", ")}</span>}
                    {plan.conflict.has(r.id) && <span className="block text-xs text-amber-700 dark:text-amber-400">{t("Periodi sovrapposti")}</span>}
                  </button>
                  {dove === "senza" ? <button type="button" onClick={() => open(r)} className="border-s px-3 text-start text-xs text-muted-foreground hover:text-primary hover:underline" style={{ gridColumn: "2/-1" }}>+ {t("Pianifica")}</button>
                    : dove !== "dentro" ? <button type="button" onClick={() => vaiA(dove === "prima" ? fine(r) : inizio(r))} className="flex items-center gap-1 border-s px-3 text-start text-xs text-primary hover:underline" style={{ gridColumn: "2/-1" }}>
                      {dove === "prima" ? <ChevronLeft aria-hidden className="size-3.5 rtl:rotate-180" /> : <ChevronRight aria-hidden className="size-3.5 rtl:rotate-180" />}{t("Vai al {data}", { data: corto(dove === "prima" ? fine(r) : inizio(r)) })}</button>
                      : <>
                        {days.map((d, i) => <div aria-hidden key={d} data-day className={cn("border-s", dayColor(d))} style={{ gridRow: 1, gridColumn: i + 2 }} />)}
                        <button type="button" title={label} aria-label={(mobile ? t("Ripianifica") : t("Apri")) + " " + label} draggable={mobile} onDragStart={plan.start(r, "move")}
                          onClick={() => mobile ? plan.propose({ id: r.id, delta: 1, mode: "move" }) : open(r)}
                          className={cn("relative mx-1 flex h-6 items-center justify-center self-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", punto)}
                          style={{ gridRow: 1, gridColumn: `${Math.max(0, differenceInCalendarDays(parseISO(inizio(r)), parseISO(primo))) + 2} / ${Math.min(span - 1, differenceInCalendarDays(parseISO(fine(r)), parseISO(primo))) + 3}` }}>
                          {mobile && <>
                            <span draggable onDragStart={plan.start(r, "start")} title={t("Trascina l’inizio")} className="absolute start-0 z-10 h-full w-2 cursor-ew-resize rounded-s-md bg-black/20" />
                            <span draggable onDragStart={plan.start(r, "end")} title={t("Trascina la scadenza")} className="absolute end-0 z-10 h-full w-2 cursor-ew-resize rounded-e-md bg-black/20" />
                          </>}
                          {end && end <= ultimo && <span className={cn("size-3 rotate-45 rounded-sm border-2 border-white", late ? "bg-destructive" : "bg-slate-800", start && start !== end && "absolute end-2.5")} />}
                        </button>
                      </>}
                </div>;
              })}
            </div>;
          })}
        </div>
      </div>}</PaginaPiano>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-2 rotate-45 bg-slate-800 dark:bg-slate-300" />{t("Scadenza")}</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-2 rotate-45 bg-destructive" />{t("Scaduta")}</span>
        {editable && <span className="max-sm:hidden">{t("Trascina la barra per spostarla, i bordi per cambiare inizio o scadenza.")}</span>}
      </div>
    </div>
  </section>;
}
