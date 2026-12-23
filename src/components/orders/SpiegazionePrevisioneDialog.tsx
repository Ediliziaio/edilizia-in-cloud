/**
 * «Come si arriva a questo numero»: si apre cliccando una riga di totale della
 * previsione a fine lavori (ricavi, costi diretti, margini, struttura). Usa solo
 * i numeri che il prospetto ha già: niente letture nuove, niente conti diversi.
 */
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ColonnePrevisione } from "@/lib/orders/previsioneAFinire";

export interface RigaSpiegazione {
  key: string;
  label: string;
  /** «+», «−», «=» o «÷» davanti al nome: si legge come un'operazione. */
  segno?: string;
  c: ColonnePrevisione;
  forte?: boolean;
  /** Finale aperto: il limite già certo («≤ …», «≥ …») al posto del trattino. */
  limite?: string;
  percentuale?: boolean;
  /** Le voci fatte di fatture: si aprono con il loro elenco. */
  onApri?: () => void;
}

const valore = (v: number | null, percentuale?: boolean) =>
  v == null ? "—" : percentuale ? `${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%` : formatCurrency(v);

export function SpiegazionePrevisioneDialog({ titolo, descrizione, righe, note, onClose }: {
  titolo: string; descrizione: string; righe: RigaSpiegazione[]; note: string[]; onClose: () => void;
}) {
  const t = useT();
  const cella = "whitespace-nowrap px-2 py-1.5 text-right tabular-nums";
  const mancanti = righe.some((r) => [r.c.budget, r.c.consuntivo, r.c.aFinire, r.c.finale].some((v) => v == null));
  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) onClose(); }}>
      <DialogContent ampiezza="spazio" className="max-h-[88dvh] overflow-y-auto" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{titolo}</DialogTitle>
          <DialogDescription>{descrizione}</DialogDescription>
        </DialogHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="pb-1 text-left font-medium">{t("Voce")}</th>
                <th scope="col" className="w-[17%] px-2 pb-1 text-right font-medium">{t("Budget")}</th>
                <th scope="col" className="w-[17%] px-2 pb-1 text-right font-medium">{t("Ad oggi")}</th>
                <th scope="col" className="w-[17%] px-2 pb-1 text-right font-medium">{t("A finire")}</th>
                <th scope="col" className="w-[17%] px-2 pb-1 text-right font-medium">{t("Finale")}</th>
              </tr>
            </thead>
            <tbody>
              {righe.map((r) => (
                <tr key={r.key} className={cn("border-t", r.forte && "border-t-2 border-slate-300 bg-slate-50/70 font-semibold dark:bg-muted/20")}>
                  <th scope="row" className={cn("py-1.5 pr-2 text-left", r.forte ? "font-semibold" : "font-normal")}>
                    <span className="inline-flex min-w-0 items-baseline gap-1.5">
                      <span className="w-3 shrink-0 text-center text-muted-foreground" aria-hidden="true">{r.segno ?? ""}</span>
                      {r.onApri
                        ? <button type="button" className="truncate text-left text-primary underline decoration-dotted underline-offset-2 hover:decoration-solid"
                            title={t("Apri fatture e costi")} onClick={r.onApri}>{r.label}</button>
                        : <span className="truncate">{r.label}</span>}
                    </span>
                  </th>
                  <td className={cella}>{valore(r.c.budget, r.percentuale)}</td>
                  <td className={cella}>{valore(r.c.consuntivo, r.percentuale)}</td>
                  <td className={cn(cella, "text-muted-foreground")}>{valore(r.c.aFinire, r.percentuale)}</td>
                  <td className={cella}>{r.c.finale == null && r.limite ? r.limite : valore(r.c.finale, r.percentuale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="space-y-1 text-xs text-muted-foreground">
          {note.map((n) => <li key={n}>{n}</li>)}
          {mancanti && <li>{t("Un «—» vuol dire che il dato manca: non vale zero, e il totale resta aperto finché non c'è.")}</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
