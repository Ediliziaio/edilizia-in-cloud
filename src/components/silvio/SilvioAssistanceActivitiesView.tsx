import {pendingAssignment,urgentTicket} from "@/lib/centralinoTicket";
import { AssistanceBadges } from "./AssistanceBadges";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Bot,
  ClipboardList,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FishAssistanceActivity } from "@/lib/fishAssistanceActivities";
import {
  ASSISTANCE_REASON_LABELS,
  ASSISTANCE_STAGE_LABELS,
} from "../../../shared/fish/assistance";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const cancelled = (row: FishAssistanceActivity) =>
  (row.stage === "scheduled" && !row.appointment_id) ||
  (!!row.appointment &&
    ["annullato", "cancellato", "cancelled", "disdetto"].includes(
      row.appointment.status,
    ));
/** Filtro attivo su bianco con testo blu: la variante «secondary» è blu notte. */
const scelta = (attiva: boolean) =>
  attiva
    ? "h-8 bg-orange-50 font-semibold text-orange-700 shadow-sm ring-1 ring-orange-200 hover:bg-orange-50 hover:text-orange-700 dark:bg-orange-950/50 dark:text-orange-300 dark:ring-orange-900 dark:hover:text-orange-300"
    : "h-8 text-slate-600 dark:text-slate-300";
export const needsOffice = (row: FishAssistanceActivity) =>
  row.stage === "needs_office" || cancelled(row);
function dateLabel(date: string, time: string | null, t: ReturnType<typeof useT>) {
  const parsed = new Date(`${date}T12:00:00`);
  if (!Number.isFinite(parsed.getTime())) return t("Data da verificare");
  const data = new Intl.DateTimeFormat(intlCampo(), { day: "numeric", month: "long", year: "numeric" }).format(parsed);
  return time ? t("{data} alle {ora}", { data, ora: time.slice(0, 5) }) : data;
}
export function SilvioAssistanceActivitiesView({
  activities,
  loading = false,
  error = false,
  onRefresh,
  canViewCustomers = true,
  canViewCalendar = true,
  canConfigure = true,
  showRecordLinks = true,
}: {
  activities: FishAssistanceActivity[];
  loading?: boolean;
  error?: boolean;
  onRefresh: () => void;
  canViewCustomers?: boolean;
  canViewCalendar?: boolean;
  canConfigure?: boolean;
  showRecordLinks?: boolean;
}) {
  const t = useT();
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const filtered = activities.filter(
    (row) =>
      (filter !== "office" || needsOffice(row)) &&
      (filter !== "urgent" || urgentTicket(row)) &&
      (filter !== "free" || pendingAssignment(row)) &&
      `${row.customerName || ""} ${row.problem || ""} ${row.ticket_id || ""}`
        .toLocaleLowerCase("it")
        .includes(search.trim().toLocaleLowerCase("it")),
  );
  return (
    <section className="space-y-3" aria-label={t("Assistenza dal centralino")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Richieste di assistenza</h2>
          <p className="text-sm text-muted-foreground max-md:hidden">
            Cliente, segnalazione e appuntamento di ogni richiesta arrivata al telefono.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw
            className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`}
          />
          {t("Aggiorna")}
        </Button>
      </div>
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          {t("Non riesco a caricare le attività di assistenza. Controlla che il collegamento a Silvio sia disponibile e riprova. Lo storico delle chiamate resta nel centralino.")}
        </div>
      ) : loading ? (
        <p role="status" className="p-5 text-sm text-muted-foreground">
          {t("Carico i percorsi di assistenza…")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              className="flex flex-wrap gap-0.5 rounded-lg border bg-muted/50 p-0.5"
              aria-label={t("Filtra attività")}
            >
              <Button
                size="sm"
                variant="ghost" className={scelta(filter === "all")}
                aria-pressed={filter === "all"}
                onClick={() => setFilter("all")}
              >{t("Tutte ({n})", { n: activities.length })}</Button>
              <Button
                size="sm"
                variant="ghost" className={scelta(filter === "office")}
                aria-pressed={filter === "office"}
                onClick={() => setFilter("office")}
              >{t("Da seguire ({n})", { n: activities.filter(needsOffice).length })}</Button>
              {activities.some(urgentTicket) && <Button size="sm" variant="ghost" className={scelta(filter === "urgent")} aria-pressed={filter==="urgent"} onClick={()=>setFilter("urgent")}>{t("Priorità alta")}</Button>}
              {activities.some(pendingAssignment) && <Button size="sm" variant="ghost" className={scelta(filter === "free")} aria-pressed={filter==="free"} onClick={()=>setFilter("free")}>{t("Da assegnare")}</Button>}
            </div>
            <Input
              className="min-w-48 flex-1 sm:max-w-sm"
              aria-label={t("Cerca attività di assistenza")}
              placeholder={t("Cliente, problema o riferimento ticket")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {!filtered.length ? (
            <div className="rounded-xl border border-dashed bg-muted/20 px-4 py-6 text-center">
              <ClipboardList className="mx-auto mb-3 h-7 w-7 text-muted-foreground" />
              <p className="font-medium">
                {activities.length
                  ? t("Nessuna richiesta con questi filtri")
                  : t("Le richieste di assistenza arriveranno qui")}
              </p>
              <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-muted-foreground">
                {activities.length
                  ? t("Cambia filtro o cerca un altro riferimento.")
                  : t("Configura il flusso Assistenza completa. Quando riceve una chiamata, Silvio segue la verifica del cliente, la segnalazione e l’appuntamento.")}
              </p>
              {!activities.length && canConfigure && (
                <Button asChild className="mt-4" variant="outline">
                  <Link to="/azienda/agenti-ai?crea=assistenza">
                    {t("Configura l’assistenza")}
                  </Link>
                </Button>
              )}
            </div>
          ) : (
            <div className="divide-y overflow-hidden rounded-xl border bg-card">
              {filtered.map((row) => {
                const passi = [
                  { label: t("Cliente verificato"),
                    note: row.identity_verified_at ? t("Nome e indirizzo verificati") : t("Dati da verificare") },
                  { label: t("Segnalazione"),
                    note: row.ticket_id
                      ? row.ticket_action === "updated" ? t("Pratica esistente aggiornata") : t("Ticket salvato")
                      : t("In attesa della conferma") },
                  { label: t("Appuntamento"),
                    note: cancelled(row) ? t("Da verificare in agenda")
                      : row.appointment ? dateLabel(row.appointment.date, row.appointment.time, t)
                      : row.appointment_id ? t("Prenotazione salvata") : t("Da concordare con il cliente") },
                ];
                return (
                <article
                  key={row.id}
                  id={`assistenza-${row.id}`}
                  className={`grid gap-x-4 gap-y-1.5 border-l-[3px] px-3 py-2 text-sm md:max-lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:grid-cols-[minmax(10rem,1fr)_minmax(0,1.7fr)_minmax(11rem,0.9fr)_auto] lg:items-center ${needsOffice(row) ? "border-l-amber-400" : row.stage === "scheduled" ? "border-l-emerald-500" : "border-l-[#1b3f6b]"}`}
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <Bot aria-hidden="true" className="h-4 w-4 shrink-0 text-[#1b3f6b] dark:text-slate-300" />
                      <span className="truncate">{row.customerName || (row.identity_verified_at ? t("Cliente verificato") : t("Chiamante da verificare"))}</span>
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {new Intl.DateTimeFormat(intlCampo(), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(row.created_at))}
                      {row.ticket_id
                        ? ` · ${t("Ticket {codice}", { codice: row.ticket_id.slice(0, 8).toUpperCase() })}`
                        : ` · ${t("Richiesta dal centralino")}`}
                    </p>
                  </div>
                  <div className="min-w-0">
                    {row.problem && <p className="line-clamp-2 lg:line-clamp-1" title={row.problem}>{row.problem}</p>}
                    <p className="text-xs text-muted-foreground">
                      {cancelled(row)
                        ? t("La prenotazione richiede una verifica. Concordare il seguito senza riprenotare automaticamente.")
                        : row.reason
                          ? t(ASSISTANCE_REASON_LABELS[row.reason])
                          : row.stage === "scheduled"
                            ? t("Percorso completato. Il ticket resta disponibile per seguire l’intervento.")
                            : t("La richiesta resta salvata anche se la chiamata si interrompe.")}
                    </p>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 md:max-lg:order-2">
                    <Badge
                      variant="outline"
                      className={
                        needsOffice(row)
                          ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100"
                          : row.stage === "scheduled"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100"
                            : "border-slate-300 bg-card text-[#1b3f6b] dark:border-slate-600 dark:text-slate-200"
                      }
                    >
                      {cancelled(row) ? t("Appuntamento da verificare") : t(ASSISTANCE_STAGE_LABELS[row.stage])}
                    </Badge>
                    <AssistanceBadges row={row} calendar={canViewCalendar} />
                    <ol className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground" aria-label={t("Avanzamento della richiesta")}>
                      {passi.map((step, i) => (
                        <li key={step.label} className={i === 2 && row.appointment && !cancelled(row) ? "font-medium text-foreground" : "sr-only"}>
                          {!(i === 2 && row.appointment && !cancelled(row)) && `${step.label}: `}{step.note}
                        </li>
                      ))}
                    </ol>
                  </div>
                  {showRecordLinks && (
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs font-medium md:max-lg:order-1 lg:w-36 lg:flex-col">
                      {row.ticket_id && (
                        <Link className="underline underline-offset-4 max-md:py-1.5" to={`/azienda/assistenza/${row.ticket_id}`}>{t("Ticket e conversazione")}</Link>
                      )}
                      {row.customer_id && canViewCustomers && (
                        <Link className="underline underline-offset-4 max-md:py-1.5" to={`/azienda/clienti/${row.customer_id}`}>{t("Scheda cliente")}</Link>
                      )}
                      {row.appointment_id && canViewCalendar && (
                        <Link className="underline underline-offset-4 max-md:py-1.5" to="/azienda/calendario">{t("Apri calendario")}</Link>
                      )}
                    </div>
                  )}
                </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
