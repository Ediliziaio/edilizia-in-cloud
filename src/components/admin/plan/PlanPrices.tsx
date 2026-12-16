import { annualComparison, cents } from "@/lib/admin/planPrices";
import { formatCurrency } from "@/lib/formatters";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
const eur = (n: number) => formatCurrency(n / 100);
const pct = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 }) + "%";
export function PriceSummary({ month, year }: { month: number; year: number }) {
  const { total, saving, monthlyEquivalent, percent } = annualComparison(month, year);
  return (
    <div aria-live="polite" className="rounded-lg border bg-muted/30">
      <dl className="grid gap-3 p-4 sm:grid-cols-3 text-xs text-muted-foreground">
        <div>
          <dt>12 mensilità</dt>
          <dd className="text-base font-semibold text-foreground">{eur(total)}</dd>
        </div>
        <div>
          <dt>Mensile equivalente con l’annuale</dt>
          <dd className="text-base font-semibold text-foreground">{eur(monthlyEquivalent)}</dd>
        </div>
        <div>
          <dt>{saving < 0 ? "Maggior costo annuo" : "Risparmio annuo"}</dt>
          <dd
            className={
              "text-base font-semibold " + (saving < 0 ? "text-amber-700" : saving > 0 ? "text-emerald-700" : "text-foreground")
            }
          >
            {eur(Math.abs(saving))}
            {percent != null && saving !== 0 && " · " + pct(Math.abs(percent))}
          </dd>
        </div>
      </dl>
      {(!month || !year || saving < 0) && (
        <p className="px-4 pb-3 text-xs font-medium">
          {!month && !year
            ? "Entrambi i prezzi sono a zero."
            : !month || !year
              ? "Una tariffa è a zero. Verifica che sia intenzionale prima di salvare."
              : "L’annuale costa più di 12 rate mensili."}
        </p>
      )}
    </div>
  );
}
export type PriceDraft = { month: string; year: string; cost: string };
export function PlanPrices({ value, change }: { value: PriceDraft; change: (v: PriceDraft) => void }) {
  const m = cents(value.month),
    y = cents(value.year),
    c = cents(value.cost);
  function field(key: keyof PriceDraft, label: string) {
    const bad = cents(value[key]) === null && (key !== "cost" || !!value.cost);
    return (
      <label className="block text-sm font-medium">
        {label}
        <Input
          className="mt-1 text-base tabular-nums"
          inputMode="decimal"
          placeholder="0,00"
          value={value[key]}
          aria-invalid={bad}
          onChange={(e) => change({ ...value, [key]: e.target.value })}
        />
        {bad && <span className="text-xs text-destructive">Inserisci un importo positivo o zero con massimo due decimali.</span>}
      </label>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {field("month", "Mensile (€)")}
        {field("year", "Annuale (€)")}
      </div>
      <div className="flex flex-wrap gap-2 items-center text-xs">
        <span>Calcola annuale</span>
        {[12, 11, 10].map((n) => (
          <Button
            key={n}
            type="button"
            variant="outline"
            size="sm"
            disabled={m === null}
            onClick={() => change({ ...value, year: (((m ?? 0) * n) / 100).toFixed(2).replace(".", ",") })}
          >
            {n === 12 ? "Prezzo pieno" : n === 11 ? "1 mese gratis" : "2 mesi gratis"}
          </Button>
        ))}
      </div>
      {m !== null && y !== null && <PriceSummary month={m} year={y} />}
      <div className="border-t pt-3 space-y-2">
        <h3 className="text-sm font-semibold">Costo mensile per azienda e margini di listino</h3>
        <p className="text-xs text-muted-foreground">
          Usa costi e prezzi sulla stessa base IVA. Il costo si applica anche alle aziende in prova. Lascia vuoto per rimuoverlo.
        </p>
        <div className="grid gap-3 sm:grid-cols-3 items-center">
          {field("cost", "Costo per azienda (€)")}
          {[m === null ? null : m * 12, y].map((revenue, i) => (
            <div key={i} className="text-xs text-muted-foreground">
              {i ? "Margine su un anno prepagato" : "Margine su 12 mensilità"}
              <div className="mt-1 font-semibold text-sm text-foreground">
                {c === null || revenue === null
                  ? "—"
                  : eur(revenue - c * 12) + (revenue ? " · " + pct((100 * (revenue - c * 12)) / revenue) : "")}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
