import { UniformSelect } from "@/components/ui/uniform-select";
import { useRef, useState, type ReactElement, type SetStateAction } from "react";
import { ArrowUpRight, ChevronDown, Plus, UsersRound } from "lucide-react";
import {
  useDailyHours,
  type DailyHoursController,
} from "@/hooks/useDailyHours";
import { dailyHoursDraftError, dailyHoursNumber, type DailyHoursLine, type DailyHoursType, type DailyHoursUnassigned } from "@/lib/orders/dailyHours";
import { oggiRoma } from "@/hooks/useOperai";
import { formatCurrency } from "@/lib/formatters";
import { riepilogoOreCantiere } from "@/lib/personale/hrMensileRiepilogo";
import { HrRegistroDocumenti } from "./HrRegistroDocumenti";
import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { DailyHoursLedger } from "./DailyHoursLedger";
import { HrRegistroAssignmentDialog, HrRegistroBatchDialog, HrRegistroTipologieOre } from "./HrRegistroModuli";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

interface InitialEntry { day: string; employeeId: string; orderId?: string }

export function DailyHoursPanel({
  orderId,
  month,
  onMonthChange,
  embedded = false,
  initialEntry,
}: {
  orderId?: string;
  month?: string;
  onMonthChange?: (month: string) => void;
  embedded?: boolean;
  initialEntry?: InitialEntry;
}) {
  const t = useT();
  const periodo = month
    ? {
        da: `${month}-01`,
        a: `${month}-${new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()}`,
      }
    : undefined;
  const controller = useDailyHours(orderId, periodo);
  if (!controller.allowed)
    return embedded ? (
      <p className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">
        {t("Registro ore non disponibile con i permessi attuali.")}
      </p>
    ) : null;
  const visibleController =
    month && onMonthChange
      ? {
          ...controller,
          month,
          setMonth: (value: SetStateAction<string>) =>
            onMonthChange(typeof value === "function" ? value(month) : value),
        }
      : controller;
  return (
    <DailyHoursView
      key={`${controller.companyId}-${orderId ?? "all"}-${initialEntry?.day ?? ""}-${initialEntry?.employeeId ?? ""}-${initialEntry?.orderId ?? ""}`}
      controller={visibleController}
      orderId={orderId}
      embedded={embedded}
      initialEntry={initialEntry}
    />
  );
}
export function DailyHoursView({
  controller: c,
  orderId,
  embedded = false,
  initialEntry,
}: {
  controller: DailyHoursController;
  orderId?: string;
  embedded?: boolean;
  initialEntry?: InitialEntry;
}) {
  const t = useT();
  const [open, setOpen] = useState(() => c.canEdit && !!initialEntry);
  const [day, setDay] = useState(initialEntry?.day ?? oggiRoma());
  const [employee, setEmployee] = useState(initialEntry?.employeeId ?? "");
  const [job, setJob] = useState(orderId ?? initialEntry?.orderId ?? "");
  const [hours, setHours] = useState("");
  const [overtime, setOvertime] = useState("");
  const [activity, setActivity] = useState("");
  const [hourType, setHourType] = useState<DailyHoursType>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [corrections, setCorrections] = useState<DailyHoursLine[]>([]);
  const [assignment, setAssignment] = useState<DailyHoursUnassigned | null>(null);
  const saving = useRef(false);
  const lines = c.data?.lines ?? [];
  const unassigned = c.data?.unassigned ?? [];
  const ore = riepilogoOreCantiere(lines, unassigned);
  const oreSenzaAttribuzione = riepilogoOreCantiere([], unassigned);
  const unassignedHours = oreSenzaAttribuzione.approvate + oreSenzaAttribuzione.inAttesa;
  const registered = lines.filter((r) => !r.pending);
  const incomplete = unassigned.some((r) => !r.pending) || registered.some((r) => r.cost == null);
  const hasKnownCost = registered.some((r) => r.cost != null);
  const total = registered.reduce((s, r) => s + (r.cost ?? 0), 0);
  async function save() {
    if (saving.current) return;
    const invalid = dailyHoursDraftError({ day, orderId: job, employeeId: employee, ordinary: hours, overtime, activity, note }, oggiRoma());
    if (invalid) {
      setError(invalid);
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await c.save({
        requestId,
        orderId: job,
        employeeId: employee,
        day,
        hours: dailyHoursNumber(hours),
        ...(overtime ? { overtime: dailyHoursNumber(overtime) } : {}),
        ...(activity ? { activity } : {}),
        ...(hourType ? { hourType } : {}),
        note,
      });
      c.setMonth(day.slice(0, 7));
      setMessage(
        result.da_valorizzare
          ? t("Ore salvate, da valorizzare. Imposta la tariffa e verifica il rapportino prima dell’approvazione.")
          : t("Ore confermate: costo della commessa aggiornato."),
      );
      setRequestId(crypto.randomUUID());
      setHours("");
      setOvertime("");
      setActivity("");
      setHourType(undefined);
      setNote("");
      setOpen(false);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t("Registrazione non riuscita. Riprova."),
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function cancel() {
    const row = lines.find((r) => r.reportId === cancelId);
    if (!row) return;
    setBusy(true);
    setError("");
    try {
      await c.cancel(row.reportId, row.updatedAt, row.orderId);
      setCancelId(null);
      setMessage(
        t("Registrazione annullata. Le ore e gli eventuali costi sono stati stornati."),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Annullamento non riuscito."));
    } finally {
      setBusy(false);
    }
  }
  // Nella pagina del personale da telefono è il «+» della testata, come in ogni altra pagina; dentro una commessa il «+»
  // è della commessa e qui resta il pulsante.
  const inTestata = (pulsanti: ReactElement) => orderId ? pulsanti : <NuovoInTestata
    dati={{ etichetta: t("Registra ore"), onClick: () => { setError(""); setOpen(true); } }}
    altre={[{ gruppo: t("Registra ore"), etichetta: t("Inserimento rapido"), icona: UsersRound, onSelect: () => setBatchOpen(true) }]}>{pulsanti}</NuovoInTestata>;

  return (
    <section
      className={cn("min-w-0 space-y-2", !embedded && "rounded-lg border border-slate-200 bg-white p-3")}
      aria-label={t("Registro giornaliero ore")}
    >
      {!embedded && <h3 className="text-sm font-semibold text-slate-900">{t("Registro ore per cantiere")}</h3>}
      {message && (
        <p
          role="status"
          className="py-1 text-sm text-emerald-800"
        >
          {message}
        </p>
      )}
      {!embedded && (
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="daily-month">{t("Mese")}</Label>
          <Input
            id="daily-month"
            className="h-11 w-44"
            type="month"
            value={c.month}
            onChange={(e) => {
              if (/^\d{4}-(?:0[1-9]|1[0-2])$/.test(e.target.value))
                c.setMonth(e.target.value);
            }}
          />
          <Button variant="ghost" className="min-h-11" onClick={c.retry}>
            {t("Aggiorna")}
          </Button>
        </div>
      )}
      {c.error ? (
        <p role="alert" className="text-sm text-destructive">
          {c.error}{" "}
          <Button variant="outline" className="min-h-11" onClick={c.retry}>
            {t("Riprova")}
          </Button>
        </p>
      ) : c.loading ? (
        <p role="status">{t("Caricamento registro…")}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-b border-slate-200 pb-2">
            <dl className={cn("grid grow grid-cols-2 gap-x-3 gap-y-1 sm:flex sm:flex-wrap sm:gap-x-5", c.showCosts && "grid-cols-3")}>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-slate-600">{t("Ore approvate")}</dt>
                <dd className="text-base font-semibold tabular-nums leading-tight text-slate-900">
                  {ore.approvate.toLocaleString(intlCampo())} h
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-slate-600">{t("Ore in attesa")}</dt>
                <dd className={cn("text-base font-semibold tabular-nums leading-tight", ore.inAttesa > 0 ? "text-amber-800" : "text-slate-900")}>
                  {ore.inAttesa.toLocaleString(intlCampo())} h
                </dd>
              </div>
              {c.showCosts && <div className="min-w-0">
                <dt className="text-xs font-medium text-slate-600">{t("Costo confermato")}</dt>
                <dd className={cn("text-base font-semibold tabular-nums leading-tight", incomplete ? "text-amber-800" : "text-slate-900")}>
                  <span>{incomplete ? t("Da completare") : formatCurrency(total)}</span>
                  {incomplete && hasKnownCost && <span className="mt-0.5 block text-[11px] font-normal text-slate-600">
                    {t("Importo noto: {costo}", { costo: formatCurrency(total) })}
                  </span>}
                </dd>
              </div>}
            </dl>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {ore.inAttesa > 0 && <a className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-amber-900 underline decoration-amber-400 underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary md:min-h-9"
                aria-label={t("Rivedi i rapportini in attesa")}
                href={`/azienda/ordini?tab=rapportini&rap_stato=inviato&rap_periodo=mese&rap_mese=${c.month}`}>
                {t("Rapportini in attesa")}<ArrowUpRight aria-hidden="true" className="size-3.5" />
              </a>}
              {c.canEdit && inTestata(<div className="inline-flex rounded-md" role="group" aria-label={t("Registrazione ore")}>
                <Button className="min-h-11 gap-1.5 rounded-r-none px-3 focus-visible:z-10 md:h-9 md:min-h-9"
                  onClick={() => { setError(""); setOpen(true); }}>
                  <Plus aria-hidden="true" className="size-4" />{t("Registra ore")}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon" className="size-11 rounded-l-none border-l border-white/30 focus-visible:z-10 md:size-9"
                      aria-label={t("Altre modalità di registrazione")}>
                      <ChevronDown aria-hidden="true" className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem className="min-h-11 gap-2" onSelect={() => setBatchOpen(true)}>
                      <UsersRound aria-hidden="true" className="size-4" />{t("Inserimento rapido")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>)}
            </div>
          </div>
          {unassigned.length > 0 && <details id="ore-senza-attribuzione" open={!lines.length}
            className="group border-b border-slate-200">
            <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 py-1 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary md:min-h-8 [&::-webkit-details-marker]:hidden">
              <ChevronDown aria-hidden="true" className="size-4 text-slate-600 transition-transform group-open:rotate-180" />
              <span className="font-semibold text-slate-900">{t("Ore da attribuire")}</span>
              <span className="text-xs tabular-nums text-slate-700">
                {t(orderId ? "{ore} h" : "{ore} h nel mese", { ore: unassignedHours.toLocaleString(intlCampo()) })}
              </span>
            </summary>
            <p className="border-t border-slate-200 py-2 pl-5 text-xs tabular-nums text-slate-700">
              {t("{approvate} h approvate · {inAttesa} h in attesa", {
                approvate: oreSenzaAttribuzione.approvate.toLocaleString(intlCampo()),
                inAttesa: oreSenzaAttribuzione.inAttesa.toLocaleString(intlCampo()),
              })}
            </p>
            <ul className="divide-y divide-slate-200 border-t border-slate-200 pl-5">
              {unassigned.map(group => <li key={group.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div className="min-w-0">
                  <p className="break-words font-medium text-slate-800">{group.name || t("{n} persone da identificare", { n: group.count })} · {group.hours.toLocaleString(intlCampo())} h</p>
                  <p className="break-words text-xs text-slate-600">{group.day} · {c.data?.orders.find(job => job.id === group.orderId)?.name} {group.activity && `· ${group.activity}`}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 [&_button]:min-h-11">
                  <a className="inline-flex min-h-11 items-center text-xs font-medium text-blue-700 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                    href={`/azienda/ordini?tab=rapportini&rap_periodo=mese&rap_mese=${group.day.slice(0, 7)}&rap_id=${group.reportId}`}>
                    {group.sourceDocument ? t("Rapportino con allegati") : t("Apri rapportino")}
                  </a>
                  <HrRegistroDocumenti documents={group.documents} />
                  {c.canEdit && group.groupId && <Button size="sm" variant="outline" onClick={() => setAssignment(group)}>{t("Attribuisci ore")}</Button>}
                </div>
              </li>)}
            </ul>
          </details>}
          <DailyHoursLedger
            key={c.month}
            controller={c}
            busy={busy}
            onCorrect={setCorrections}
            onCancel={(reportId) => {
              setError("");
              setCancelId(reportId);
            }}
          />
        </>
      )}
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Registra ore giornaliere")}</DialogTitle>
            <DialogDescription>
              {t("Registra le ore di una persona su una commessa per il giorno selezionato.")}
            </DialogDescription>
          </DialogHeader>
          <fieldset disabled={busy} className="space-y-3 [&_input]:min-h-11 [&_[role=combobox]]:min-h-11">
            <div>
              <Label htmlFor="daily-day">{t("Data")}</Label>
              <Input
                id="daily-day"
                type="date"
                max={oggiRoma()}
                value={day}
                onChange={(e) => {
                  setDay(e.target.value);
                  setRequestId(crypto.randomUUID());
                }}
              />
            </div>
            <div>
              <Label htmlFor="daily-person">{t("Dipendente")}</Label>
              <UniformSelect
                id="daily-person"
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={employee}
                onChange={(e) => {
                  setEmployee(e.target.value);
                  setRequestId(crypto.randomUUID());
                }}
              >
                <option value="">{t("Seleziona dipendente")}</option>
                {c.data?.activePeople.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </UniformSelect>
            </div>
            <div>
              <Label htmlFor="daily-job">{t("Cantiere / commessa")}</Label>
              <UniformSelect
                id="daily-job"
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={job}
                disabled={!!orderId}
                onChange={(e) => {
                  setJob(e.target.value);
                  setRequestId(crypto.randomUUID());
                }}
              >
                <option value="">{t("Seleziona cantiere")}</option>
                {c.data?.orders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </UniformSelect>
            </div>
            <div>
              <Label htmlFor="daily-hours">{t("Ore lavorate")}</Label>
              <Input
                id="daily-hours"
                inputMode="decimal"
                value={hours}
                placeholder={t("Es. 7,5")}
                onChange={(e) => {
                  setHours(e.target.value);
                  setRequestId(crypto.randomUUID());
                }}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {t("Se lavori in due cantieri, registra una riga per ciascuno. Il totale giornaliero non può superare 24 ore.")}
              </p>
            </div>
            <div>
              <Label htmlFor="daily-overtime">{t("Ore straordinarie")}</Label>
              <Input id="daily-overtime" inputMode="decimal" value={overtime} onChange={(e) => {
                setOvertime(e.target.value);
                setRequestId(crypto.randomUUID());
              }} />
              <p className="mt-1 text-xs text-muted-foreground">{t("Le ore straordinarie si aggiungono alle ore lavorate indicate sopra.")}</p>
            </div>
            <div>
              <Label htmlFor="daily-activity">{t("Attività")}</Label>
              <Input id="daily-activity" value={activity} maxLength={500} onChange={(e) => {
                setActivity(e.target.value);
                setRequestId(crypto.randomUUID());
              }} />
            </div>
            <div>
              <Label htmlFor="daily-hour-type">{t("Tipologia ore")}</Label>
              <UniformSelect id="daily-hour-type" className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={hourType ?? ""} onChange={e => {
                  setHourType((e.target.value || undefined) as DailyHoursType | undefined);
                  setRequestId(crypto.randomUUID());
                }}><HrRegistroTipologieOre /></UniformSelect>
              <p className="mt-1 text-xs text-muted-foreground">{t("La tipologia descrive le ore indicate. Il costo segue la tariffa valida alla data.")}</p>
            </div>
            <div>
              <Label htmlFor="daily-note">{t("Note (facoltative)")}</Label>
              <Textarea
                id="daily-note"
                value={note}
                maxLength={4000}
                onChange={(e) => {
                  setNote(e.target.value);
                  setRequestId(crypto.randomUUID());
                }}
              />
            </div>
            <p className="rounded-lg bg-slate-50 p-3 text-sm">
              {t("La tariffa valida alla data aggiorna il costo della commessa. Se la tariffa manca, le ore restano in attesa di valorizzazione.")}
            </p>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </fieldset>
          <DialogFooter className="[&_button]:min-h-11">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {t("Chiudi")}
            </Button>
            <Button disabled={busy} onClick={save}>
              {busy ? t("Salvataggio…") : t("Conferma ore")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!cancelId}
        onOpenChange={(v) => {
          if (!v && !busy) setCancelId(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Annullare queste ore?")}</DialogTitle>
            <DialogDescription>
              {t("Storno le ore e il costo storico di questa registrazione. La traccia rimane nei rapportini. Poi puoi inserire la giornata corretta.")}
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert">{error}</p>}
          <DialogFooter className="[&_button]:min-h-11">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setCancelId(null)}
            >
              {t("Mantieni")}
            </Button>
            <Button variant="destructive" disabled={busy} onClick={cancel}>
              {t("Annulla ore")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {batchOpen && <HrRegistroBatchDialog controller={c} orderId={orderId} onClose={() => setBatchOpen(false)} />}
      {corrections.length > 0 && <HrRegistroBatchDialog controller={c} corrections={corrections} onClose={() => setCorrections([])} />}
      {assignment && <HrRegistroAssignmentDialog controller={c} group={assignment} onClose={() => setAssignment(null)} />}
    </section>
  );
}
