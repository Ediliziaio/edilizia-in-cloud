import { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Calculator,
  ChevronLeft,
  ChevronRight,
  HardHat,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import {
  calendarDate,
  type ForecastProjection,
} from "@/lib/finance/forecastLedger";
import { cashByOrder, simulatePayment } from "@/lib/finance/forecastInsights";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
const euro = (n: number | null) => (n === null ? "—" : formatCurrency(n / 100));
const day = (iso: string) =>
  calendarDate(iso).toLocaleDateString(intlCampo(), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
type Props = { plan: ForecastProjection; threshold: number };

export function PaymentPreview({
  plan,
  threshold,
  opening,
}: { opening: number | null } & Props) {
  const t = useT();
  const [amount, change] = useState("");
  const start = plan.days[0].date;
  const [date, choose] = useState(start);
  const result = useMemo(
    () => simulatePayment(plan, opening, threshold, date, amount),
    [plan, opening, threshold, date, amount],
  );
  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) {
          change("");
          choose(start);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" className="gap-2">
          <Calculator className="size-4" />
          {t("Simula un pagamento")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Simula un pagamento")}</DialogTitle>
          <DialogDescription>
            {t(
              "Aggiungi una spesa al piano filtrato. Nessuna scadenza verrà salvata.",
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-2 text-sm">
            {t("Importo")} (€)
            <Input
              autoFocus
              placeholder="0,00"
              inputMode="decimal"
              value={amount}
              aria-invalid={!!amount && !result}
              onChange={(e) => change(e.target.value.trim())}
            />
          </label>
          <label className="grid min-w-0 gap-2 text-sm">
            {t("Data di pagamento")}
            <Input
              type="date"
              min={start}
              max={plan.days[plan.days.length - 1].date}
              value={date}
              onChange={(e) => choose(e.target.value)}
            />
          </label>
        </div>
        <div aria-live="polite">
          {amount && !result && (
            <p role="alert" className="text-sm text-destructive">
              {t("Inserisci un importo positivo e una data nel periodo.")}
            </p>
          )}
          {opening === null ? (
            <p>{t("Serve un saldo di partenza")}</p>
          ) : (
            <table className="w-full text-right text-sm tabular-nums">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th />
                  <th>{t("Piano")}</th>
                  <th>{t("Simulazione")}</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    [t("Saldo finale"), "finalBalance"],
                    [t("Saldo minimo"), "minimum"],
                    [t("Ti mancano"), "need"],
                  ] as const
                ).map(([label, key]) => (
                  <tr key={key} className="border-b">
                    <th className="py-3 text-left font-medium">{label}</th>
                    <td>{euro(plan[key])}</td>
                    <td className="font-semibold">
                      {euro(result?.[key] ?? null)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {result && opening !== null && (
            <p
              className={cn(
                "mt-3 rounded-lg bg-muted p-3 text-sm",
                result.need && "text-destructive",
              )}
            >
              {result.firstBelow
                ? t("Sotto la soglia dal {firstBelow}", {
                    firstBelow: day(result.firstBelow),
                  })
                : t("La cassa prevista resta sopra la soglia")}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ForecastBreakdown({
  plan,
  threshold,
  openDay,
  selectOrder,
  order,
}: Props & {
  openDay: (date: string) => void;
  selectOrder: (id: string) => void;
  order: string;
}) {
  const t = useT();
  const [selected, setMonth] = useState("");
  const months = [...new Set(plan.days.map((d) => d.date.slice(0, 7)))];
  const index = Math.max(0, months.indexOf(selected));
  const month = months[index];
  const first = calendarDate(month + "-01");
  const offset = (first.getDay() + 6) % 7;
  const rows = cashByOrder(plan.included);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
  return (
    <div className="grid min-w-0 gap-3 xl:grid-cols-2">
      <section className="min-w-0 rounded-xl border bg-card p-3 sm:p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[color:var(--blu)] dark:text-foreground">
          <CalendarDays className="size-4" />
          {t("Calendario di cassa")}
        </h2>
        <div className="my-1 flex items-center justify-between">
          <Button
            size="icon"
            variant="ghost"
            aria-label={t("Mese precedente")}
            disabled={!index}
            onClick={() => setMonth(months[index - 1])}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <strong className="text-sm capitalize" aria-live="polite">
            {first.toLocaleDateString(intlCampo(), {
              month: "long",
              year: "numeric",
            })}
          </strong>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t("Mese successivo")}
            disabled={index === months.length - 1}
            onClick={() => setMonth(months[index + 1])}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: 7 }, (_, i) => (
            <span
              key={i}
              className="pb-1 text-center text-xs text-muted-foreground"
            >
              {new Date(2026, 0, 5 + i).toLocaleDateString(intlCampo(), {
                weekday: "short",
              })}
            </span>
          ))}
          {plan.days
            .filter((d) => d.date.startsWith(month))
            .map((d) => {
              const n = Number(d.date.slice(-2)),
                pos = offset + n;
              const low = d.balance !== null && d.balance < threshold;
              const title = [
                day(d.date),
                t("Entrate") + " " + euro(d.income),
                t("Uscite") + " " + euro(d.expense),
                t("Saldo a fine giornata") + " " + euro(d.balance),
                low ? t("sotto soglia") : "",
              ].join(" ");
              return (
                <button
                  key={d.date}
                  style={{
                    gridColumn: ((pos - 1) % 7) + 1,
                    gridRow: Math.ceil(pos / 7) + 1,
                  }}
                  onClick={() => openDay(d.date)}
                  title={title}
                  aria-label={title}
                  className={cn(
                    "relative flex min-h-10 flex-col items-center justify-center rounded-lg border border-transparent bg-muted/40 text-sm hover:border-primary focus-visible:ring-2",
                    low &&
                      "border-orange-400 bg-orange-50 text-orange-950 dark:bg-orange-950 dark:text-orange-100",
                    d.balance !== null &&
                      d.balance < 0 &&
                      "border-red-300 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100",
                  )}
                >
                  {n}
                  <span className="flex h-2 gap-1">
                    {!!d.income && (
                      <span className="size-1.5 rounded-full bg-emerald-600" />
                    )}
                    {!!d.expense && (
                      <span className="size-1.5 rounded-full bg-orange-500" />
                    )}
                  </span>
                </button>
              );
            })}
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
          {[
            ["bg-emerald-600", t("Entrate")],
            ["bg-orange-500", t("Uscite")],
            ["border border-orange-400 bg-orange-50", t("sotto soglia")],
            ["border border-red-300 bg-red-50", t("Saldo negativo")],
          ].map(([color, label]) => (
            <span className="flex items-center gap-1" key={color}>
              <i className={cn("size-2 rounded-full", color)} />
              {label}
            </span>
          ))}
        </div>
      </section>
      <section className="min-w-0 rounded-xl border bg-card p-3 sm:p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[color:var(--blu)] dark:text-foreground">
          <HardHat className="size-4" />
          {t("Flusso per commessa")}
        </h2>
        <p className="mb-3 mt-1 text-xs text-muted-foreground">
          {t(
            "Entrate meno uscite nel periodo. Solo movimenti collegati a una commessa.",
          )}
        </p>
        {order && (
          <Button variant="outline" size="sm" onClick={() => selectOrder("")}>
            {t("Tutte le commesse")}
          </Button>
        )}
        {!rows.length && (
          <p className="py-6 text-sm text-muted-foreground">
            {t("Nessun movimento in questo periodo.")}
          </p>
        )}
        <div className="max-h-72 divide-y overflow-auto">
          {rows.map((r) => (
            <button
              type="button"
              key={r.id}
              onClick={() => selectOrder(r.id)}
              className="block w-full rounded-md px-1 py-2 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset"
            >
              <span className="flex items-center gap-2 text-sm">
                <span
                  className="min-w-0 flex-1 truncate font-medium"
                  title={r.label}
                >
                  {r.label || r.id}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums max-sm:hidden">
                  {t("Entrate")} {euro(r.income)} · {t("Uscite")} {euro(r.expense)}
                </span>
                <strong
                  className={cn(
                    "shrink-0 tabular-nums",
                    r.net < 0 ? "text-destructive" : "text-foreground",
                  )}
                >
                  {euro(r.net)}
                </strong>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
              </span>
              <span className="mt-1.5 block h-1 max-sm:mb-1.5 overflow-hidden rounded-full bg-muted">
                <span
                  className={cn(
                    "block h-full rounded-full",
                    r.net < 0 ? "bg-orange-500" : "bg-emerald-600",
                  )}
                  style={{ width: (Math.abs(r.net) * 100) / max + "%" }}
                />
              </span>
              <span className="text-xs text-muted-foreground sm:hidden">
                {t("Entrate")} {euro(r.income)} · {t("Uscite")}{" "}
                {euro(r.expense)}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
