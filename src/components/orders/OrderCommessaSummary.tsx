import type { ReactNode } from "react";
import { CalendarDays, Flag, HardHat, ListChecks, type LucideIcon } from "lucide-react";
import { differenceInCalendarDays, format, isBefore, parseISO, startOfDay } from "date-fns";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { Cerchio, DA_FARE, type ColoreCerchio } from "@/components/orders/RiquadroNumero";
import { ritardoLavori } from "@/lib/orders/etichettePipeline";

interface Props {
  statusName?: string;
  statusColor?: string | null;
  progress?: { total: number; done: number; inCorso: number; avgPct: number | null };
  progressLoading?: boolean;
  progressError?: boolean;
  workStartDate?: string | null;
  workEndDate?: string | null;
  expectedDate?: string | null;
  nextTask?: {
    title: string;
    due_date: string | null;
    assigned?: { first_name?: string | null; last_name?: string | null } | null;
  } | null;
  taskLoading?: boolean;
  taskError?: boolean;
  onOpenWork: () => void;
  onOpenPlanning: () => void;
  onOpenTasks: () => void;
  /** Senza attività aperte la voce diventa «Aggiungi attività». Assente per chi non può o a commessa chiusa. */
  onAddTask?: () => void;
  /** Commessa finita o annullata: niente ritardi. */
  chiusa?: boolean;
  /** Il controllo dello stato, al posto del nome in sola lettura. */
  statoControllo?: ReactNode;
  /** Il semaforo dei tempi, sotto le date. */
  tempi?: ReactNode;
}

function dateLabel(value?: string | null) {
  if (!value) return null;
  const date = parseISO(value);
  return Number.isNaN(date.getTime()) ? null : format(date, "d MMM yyyy", { locale: dateFnsCampo() });
}

/** Quanta parte del periodo inizio → fine è già passata; `null` se manca una data o sono invertite. */
function tempoTrascorso(inizio?: string | null, fine?: string | null, oggi = new Date()) {
  if (!inizio || !fine) return null;
  const da = parseISO(inizio), a = parseISO(fine);
  const durata = differenceInCalendarDays(a, da) + 1;
  if (!Number.isFinite(durata) || durata <= 0) return null;
  return Math.min(100, Math.max(0, (differenceInCalendarDays(oggi, da) / durata) * 100));
}

// 23/12/2026 (richiesta dell'utente): una fascia bassa a quattro voci, senza riquadri. Sopra il nome e,
// dove c'è una percentuale vera, un cerchio piccolo; sotto il valore. Quello che non entra resta nel suggerimento.
const base = "striscia-commessa-valore min-w-0 max-w-full truncate text-xs font-bold leading-4";
const valore = `${base} text-[color:var(--blu)]`;
const nota = "min-w-0 max-w-full truncate text-[10px] leading-4 text-muted-foreground";

function Voce({ icona: Icona, nome, lato, children }: { icona: LucideIcon; nome: string; lato?: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="striscia-commessa-icona"><Icona aria-hidden="true" /></span>
      <span className="flex min-w-0 items-center gap-2 text-[10px] font-semibold uppercase leading-3 tracking-wide text-muted-foreground">
        <span className="shrink-0">{nome}</span>{lato}
      </span>
      {children}
    </>
  );
}

function Percentuale({ nome, valore: n, colore }: { nome: string; valore: number; colore: ColoreCerchio }) {
  return (
    <span className="flex shrink-0 items-center gap-1 tabular-nums tracking-normal text-[color:var(--blu)]">
      <Cerchio valore={n} testo="" nome={nome} colore={colore} avanzamento className="!h-3 !w-3" />{n}%
    </span>
  );
}

/** A read-only overview shared by every tab. Actions reuse the page's navigation
 * and status controls; no duplicate fetching, financial formulas or mutations. */
export function OrderCommessaSummary({
  statusName, statusColor, progress, progressLoading, progressError,
  workStartDate, workEndDate, expectedDate, nextTask, taskLoading, taskError,
  onOpenWork, onOpenPlanning, onOpenTasks, onAddTask, chiusa, statoControllo, tempi,
}: Props) {
  const t = useT();
  const hasPhases = !!progress?.total;
  const percent = Math.round(Math.min(100, Math.max(0, progress?.avgPct ?? 0)));
  const start = dateLabel(workStartDate);
  const end = dateLabel(workEndDate);
  const installation = dateLabel(expectedDate);
  // Quest'anno il giorno e il mese bastano: accanto al nome della voce c'è poco posto.
  const due = dateLabel(nextTask?.due_date)?.replace(new RegExp(` ${new Date().getFullYear()}$`), "");
  const overdue = !!due && isBefore(parseISO(nextTask!.due_date!), startOfDay(new Date()));
  const assignee = [nextTask?.assigned?.first_name, nextTask?.assigned?.last_name].filter(Boolean).join(" ");

  const progressoNoto = !progressError && !progressLoading && hasPhases;
  const trascorso = tempoTrascorso(workStartDate, workEndDate);
  const tempoPct = trascorso === null ? null : Math.round(trascorso);
  // Stessa regola della pipeline: data passata e lavori non finiti. Finché le fasi non sono lette non si dice niente.
  const ritardo = chiusa || progressLoading || progressError ? 0 : ritardoLavori({ work_end_date: end ? workEndDate! : null, expected_date: installation ? expectedDate! : null, fasiPipeline: progress ?? null });

  const date = ritardo > 0 ? (ritardo === 1 ? t("In ritardo di 1 giorno") : t("In ritardo di {n} giorni", { n: ritardo })) : end ? t("Fine {data}", { data: end }) : installation ? t("Posa {data}", { data: installation }) : start ? t("Inizio {data}", { data: start }) : t("Da pianificare");
  const dateNota = ritardo > 0 ? (end ? t("Fine {data}", { data: end }) : t("Posa {data}", { data: installation! })) : end || installation ? (start ? t("Inizio {data}", { data: start }) : t("Inizio non impostato")) : start ? t("Fine non impostata") : t("Nessuna data impostata");
  const attivita = taskError ? t("Dati non disponibili") : taskLoading ? t("Caricamento…") : nextTask?.title || t("Nessuna attività aperta");
  const aggiungiAttivita = !taskError && !taskLoading && !nextTask ? onAddTask : undefined;
  const scadenza = taskError || taskLoading || !nextTask ? null
    : due ? (overdue ? t("Scaduta il {data}", { data: due }) : t("Entro il {data}", { data: due })) : t("Senza scadenza");
  const fasi = progressError ? t("Dati non disponibili") : progressLoading ? t("Caricamento…") : hasPhases
    ? `${t("{fatte}/{totale} completate", { fatte: progress!.done, totale: progress!.total })}${progress!.inCorso > 0 ? ` · ${t("{n} in corso", { n: progress!.inCorso })}` : ""}`
    : t("Senza fasi");

  return (
    <section aria-label={t("Riepilogo commessa")} className="striscia-commessa">
      <div id="section-stato" className="scroll-mt-24">
        <Voce icona={Flag} nome={t("Stato commessa")}>
          <div className="striscia-commessa-riga">
            {statoControllo ?? (
              <p className={`${valore} flex items-center gap-2`}>
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: statusColor || "#64748b" }} />
                <span className="min-w-0 truncate">{statusName || t("Stato non impostato")}</span>
              </p>
            )}
          </div>
        </Voce>
      </div>
      <button type="button" onClick={onOpenWork} aria-label={t("Apri lavorazioni e squadra")} title={fasi}>
        <Voce icona={HardHat} nome={t("Lavorazioni")} lato={progressoNoto && <Percentuale valore={percent} nome={t("Avanzamento medio lavorazioni")} colore={percent >= 100 ? "verde" : "blu"} />}>
          <span className="striscia-commessa-riga"><span className={valore}>{fasi}</span></span>
        </Voce>
      </button>
      <div title={[date, dateNota, ritardo > 0 && start ? t("Inizio {data}", { data: start }) : "", tempoPct !== null ? t("{percentuale}% del tempo trascorso", { percentuale: tempoPct }) : ""].filter(Boolean).join(" · ")}>
        <button type="button" onClick={onOpenPlanning} className="striscia-commessa-azione" aria-label={t("Apri date e pianificazione")} />
        <Voce icona={CalendarDays} nome={t("Date lavori")} lato={<>
          {/* In ritardo il cerchio al 100% non dice nulla: lo dicono i giorni scritti sotto. */}
          {tempoPct !== null && ritardo === 0 && <Percentuale valore={tempoPct} nome={t("Tempo trascorso")} colore="blu" />}
          {tempi && <span className="striscia-commessa-tocco min-w-0 font-semibold normal-case tracking-normal empty:hidden">{tempi}</span>}
        </>}>
          <span className="striscia-commessa-riga"><span className={ritardo > 0 ? `${base} text-red-700 dark:text-red-300` : valore}>{date}</span><span className={nota}>{dateNota}</span></span>
        </Voce>
      </div>
      <button type="button" onClick={aggiungiAttivita ?? onOpenTasks} aria-label={aggiungiAttivita ? t("Aggiungi attività") : t("Apri attività della commessa")} title={[attivita, scadenza, scadenza && assignee].filter(Boolean).join(" · ")}>
        <Voce icona={ListChecks} nome={t("Prossima attività")}
          lato={scadenza && <span className={`striscia-commessa-scadenza font-medium normal-case tracking-normal ${overdue ? "text-red-700 dark:text-red-300" : ""}`}>
            <span>{scadenza}</span>{assignee && <span>{assignee}</span>}
          </span>}>
          <span className="striscia-commessa-riga">{aggiungiAttivita
            ? <><span className={`${base} ${DA_FARE}`}>{t("Aggiungi attività")}</span><span className={nota}>{attivita}</span></>
            : <span className={valore}>{attivita}</span>}</span>
        </Voce>
      </button>
    </section>
  );
}
