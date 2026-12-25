import { useState, type ReactNode } from "react";
import { addDays, format, parseISO } from "date-fns";
import type { TaskReport } from "@/lib/attivita/serverPage";
import { taskToday } from "@/lib/attivita/workspace";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { TASK_CATEGORY_LABELS } from "@/lib/taskCategories";
import { PRIORITY_CONFIG, PRIORITY_ORDER } from "@/lib/taskPriorities";
import { TASK_STATUS_TONE_CLASSES, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { PRIORITY_DOT } from "./CampoRapido";

type Campo = "stato" | "priorita" | "categoria";
type Voce = { valore: string; nome: string; numero: number; colore: string };

function Numero({ valore, etichetta, nota, allarme }: { valore: ReactNode; etichetta: string; nota?: string; allarme?: boolean }) {
  return <div className="min-w-0 rounded-lg border bg-slate-50/70 px-3 py-2 dark:bg-white/5">
    <dt className="truncate text-xs text-muted-foreground">{etichetta}</dt>
    <dd className="flex flex-wrap items-baseline gap-x-2"><strong className={cn("text-xl font-semibold tabular-nums", allarme ? "text-destructive" : "text-[color:var(--blu)]")}>{valore}</strong>
      {nota && <span className="text-xs text-muted-foreground">{nota}</span>}</dd>
  </div>;
}

/** Una riga per voce, la barra dice la quota: un clic apre quelle attività nell'elenco. */
function Barre({ titolo, voci, totale, scegli }: { titolo: string; voci: Voce[]; totale: number; scegli: (valore: string) => void }) {
  const t = useT();
  return <section aria-label={titolo} className="min-w-0 rounded-xl border bg-card p-3">
    <h4 className="px-1.5 pb-1 text-xs font-semibold text-muted-foreground">{titolo}</h4>
    {voci.map(({ valore, nome, numero, colore }) => {
      const quota = totale ? Math.round(100 * numero / totale) : 0;
      return <button key={valore} type="button" disabled={!numero} onClick={() => scegli(valore)} title={numero ? t("Apri nell’elenco") : undefined}
        className="grid w-full grid-cols-[minmax(0,8rem)_minmax(0,1fr)_2.5rem_2.25rem] items-center gap-2 rounded-md px-1.5 py-1.5 text-start text-[13px] enabled:hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground">
        <span className="truncate" title={nome}>{nome}</span>
        <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full", colore)} style={{ width: numero ? `max(4px, ${quota}%)` : 0 }} /></span>
        <span className="text-end font-medium tabular-nums">{numero}</span>
        <span className="text-end text-xs tabular-nums text-muted-foreground">{numero > 0 && quota + "%"}</span>
      </button>;
    })}
    {!voci.length && <p className="px-1.5 py-1 text-sm text-muted-foreground">{t("Nessuna attività")}</p>}
  </section>;
}

/** Com'è messo il lavoro del team: tre numeri, le chiusure di due settimane e dove si concentrano le attività. */
export function TaskStatsView({ report, scadute, statuses, filtra }: {
  report: TaskReport; scadute: number; statuses: TaskStatusDefinition[]; filtra: (campo: Campo, valore: string) => void;
}) {
  const t = useT();
  const [attivo, setAttivo] = useState("");
  const oggi = parseISO(taskToday()), locale = dateFnsCampo();
  const giorni = Array.from({ length: 14 }, (_, i) => format(addDays(oggi, i - 13), "yyyy-MM-dd"));
  const chiuse = (giorno: string) => report.days[giorno] ?? 0;
  const picco = Math.max(1, ...giorni.map(chiuse)), nelPeriodo = giorni.reduce((n, giorno) => n + chiuse(giorno), 0);
  const leggi = (giorno: string) => `${format(parseISO(giorno), "EEEE d MMMM", { locale })} · ${t("{n} completate", { n: chiuse(giorno) })}`;
  const ore = report.avgHours;
  const tempo = ore == null ? "—" : ore < 1 ? t("meno di un’ora") : ore < 24 ? t(ore === 1 ? "{n} ora" : "{n} ore", { n: ore }) : t(Math.round(ore / 24) === 1 ? "{n} giorno" : "{n} giorni", { n: Math.round(ore / 24) });
  return <section aria-label={t("Analisi")} className="space-y-3">
    <dl className="eic-riepilogo grid grid-cols-2 gap-2 p-3 lg:grid-cols-4">
      <Numero valore={report.total} etichetta={t("Totale attività")} />
      <Numero valore={report.completed} etichetta={t("Completate")} nota={report.total ? t("{n}% del totale", { n: Math.round(100 * report.completed / report.total) }) : undefined} />
      <Numero valore={scadute} etichetta={t("Scadute")} allarme={scadute > 0} />
      <Numero valore={tempo} etichetta={t("Tempo medio di chiusura")} nota={ore == null ? undefined : t("su {n} attività", { n: report.sample })} />
    </dl>
    <div className="grid gap-3 lg:grid-cols-2">
      <section aria-label={t("Completate negli ultimi 14 giorni")} className="min-w-0 rounded-xl border bg-card p-3">
        <h4 className="flex min-w-0 items-baseline justify-between gap-2 px-1.5 text-xs font-semibold text-muted-foreground">
          <span className="truncate">{t("Completate negli ultimi 14 giorni")}</span>
          <span aria-hidden className="shrink-0 font-normal first-letter:uppercase">{attivo ? leggi(attivo) : nelPeriodo}</span>
        </h4>
        <ul className="mt-2 flex h-32 gap-1 px-1.5" onMouseLeave={() => setAttivo("")}>
          {giorni.map((giorno, i) => <li key={giorno} title={leggi(giorno)} onMouseEnter={() => setAttivo(giorno)} className="flex min-w-0 flex-1 flex-col rounded-md hover:bg-muted">
            <span className="sr-only">{leggi(giorno)}</span>
            <span aria-hidden className="flex w-full flex-1 items-end justify-center border-b">
              <span className="w-full max-w-7 rounded-t bg-[hsl(var(--chart-1))]" style={{ height: chiuse(giorno) ? `max(4px, ${100 * chiuse(giorno) / picco}%)` : 0 }} /></span>
            <span aria-hidden className="h-4 whitespace-nowrap text-center text-[10px] leading-4 text-muted-foreground">{i % 2 ? format(parseISO(giorno), "d MMM", { locale }) : ""}</span>
          </li>)}
        </ul>
      </section>
      <Barre titolo={t("Per stato")} totale={report.total} scegli={valore => filtra("stato", valore)}
        voci={statuses.filter(s => report.statuses[s.value]).map(s => ({ valore: s.value, nome: t(s.label), numero: report.statuses[s.value], colore: TASK_STATUS_TONE_CLASSES[s.tone].dot }))} />
      <Barre titolo={t("Per priorità")} totale={report.total} scegli={valore => filtra("priorita", valore)}
        voci={[...PRIORITY_ORDER].reverse().map(p => ({ valore: p, nome: t(PRIORITY_CONFIG[p].label), numero: report.priorities[p] ?? 0, colore: PRIORITY_DOT[p] }))} />
      <Barre titolo={t("Per categoria")} totale={report.total} scegli={valore => filtra("categoria", valore)}
        voci={Object.entries(report.categories).sort(([, a], [, b]) => b - a).map(([valore, numero]) => ({ valore, nome: TASK_CATEGORY_LABELS[valore] ? t(TASK_CATEGORY_LABELS[valore]) : valore, numero, colore: "bg-[hsl(var(--chart-1))]" }))} />
    </div>
    <p className="px-1 text-xs text-muted-foreground">{t("Conta tutti gli stati, con i filtri e la ricerca scelti qui sopra.")}</p>
  </section>;
}
