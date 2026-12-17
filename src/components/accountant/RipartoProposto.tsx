import { confrontaRiparto, type QuotaRiparto } from "@/lib/commercialista/ripartoProposta";
import { cn } from "@/lib/utils";

const euro = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const quote = (v: unknown): QuotaRiparto[] =>
  Array.isArray(v) ? v.filter((q): q is QuotaRiparto => !!q && typeof q === "object" && typeof (q as QuotaRiparto).order_id === "string")
    .map((q) => ({ order_id: q.order_id, commessa: q.commessa ?? null, importo: Number(q.importo) || 0 })) : [];

/**
 * Il riparto proposto dallo studio, commessa per commessa: prima, dopo, differenza.
 * Lo vedono lo studio nello storico e l'azienda prima di decidere: cambia solo il costo
 * delle commesse, la fattura e il debito verso il fornitore restano come sono.
 */
export function RipartoProposto({ payload }: { payload: Record<string, unknown> }) {
  const prima = quote((payload.prima as { quote?: unknown } | undefined)?.quote);
  const dopo = quote(payload.quote);
  const righe = confrontaRiparto(prima, dopo);
  const imponibile = Number(payload.imponibile) || 0;
  const totale = dopo.reduce((s, q) => s + q.importo, 0);
  const fuori = Math.round((imponibile - totale) * 100) / 100;
  const applicata = payload.applicata as { il?: string } | undefined;
  return (
    <div className="mt-2 space-y-2 text-sm">
      <p className="font-medium">
        Fattura {String(payload.fattura ?? "")}{payload.fornitore ? ` · ${String(payload.fornitore)}` : ""}
        <span className="font-normal text-muted-foreground"> · imponibile {euro(imponibile)}</span>
      </p>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-xs sm:text-sm">
          <caption className="sr-only">Costo della fattura sulle commesse, prima e dopo il riparto proposto</caption>
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr><th scope="col" className="px-1.5 py-1.5 sm:px-2 text-left font-medium">Commessa</th><th scope="col" className="px-1.5 py-1.5 sm:px-2 text-right font-medium">Prima</th>
              <th scope="col" className="px-1.5 py-1.5 sm:px-2 text-right font-medium">Dopo</th><th scope="col" className="px-1.5 py-1.5 sm:px-2 text-right font-medium">Differenza</th></tr>
          </thead>
          <tbody className="divide-y">
            {righe.map((r) => (
              <tr key={r.order_id}>
                <th scope="row" className="px-1.5 py-1.5 sm:px-2 text-left font-medium">{r.commessa}</th>
                <td className="px-1.5 py-1.5 sm:px-2 text-right tabular-nums text-muted-foreground">{r.prima ? euro(r.prima) : "—"}</td>
                <td className="px-1.5 py-1.5 sm:px-2 text-right tabular-nums">{r.dopo ? euro(r.dopo) : "—"}</td>
                <td className={cn("px-1.5 py-1.5 sm:px-2 text-right tabular-nums", r.differenza > 0 ? "text-amber-800 dark:text-amber-300" : r.differenza < 0 ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}>
                  {r.differenza > 0 ? "+" : ""}{euro(r.differenza)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t text-xs">
            <tr><th scope="row" className="px-1.5 py-1.5 sm:px-2 text-left font-medium">Sulle commesse</th>
              <td className="px-1.5 py-1.5 sm:px-2 text-right tabular-nums">{euro(prima.reduce((s, q) => s + q.importo, 0))}</td>
              <td className="px-1.5 py-1.5 sm:px-2 text-right tabular-nums">{euro(totale)}</td><td /></tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        {fuori > 0 ? `${euro(fuori)} restano senza commessa. ` : ""}La fattura e il debito verso il fornitore non cambiano.
        {applicata?.il ? ` Applicato il ${new Date(applicata.il).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : ""}
      </p>
      {typeof payload.motivo === "string" && <p className="whitespace-pre-wrap break-words text-muted-foreground">{payload.motivo}</p>}
    </div>
  );
}
