import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHrCommessaOre } from "@/hooks/useHrCommessaOre";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import { formatCurrency } from "@/lib/formatters";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export function HrOreFatturabili({ orderId }: { orderId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => oggiRoma().slice(0, 7));
  const q = useHrCommessaOre(orderId, month, open);
  if (!q.allowed) return null;
  const hours = (n: number | null) => n == null ? t("Da verificare") : `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} h`;
  const money = (n: number | null) => n == null ? t("Da verificare") : formatCurrency(n);
  const d = q.data;
  return <section className="rounded-2xl border bg-card px-4 py-1.5" aria-label={t("Ore lavorate e rendicontate")}>
    <Button variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={`hr-ore-${orderId}`} className="-ml-2 h-9 gap-2 whitespace-normal px-2 text-left">
      <ChevronRight className={`h-4 w-4 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />{t("Ore lavorate e rendicontate")}
    </Button>
    {open && <div id={`hr-ore-${orderId}`} className="mt-3 space-y-3 pb-3">
      <label className="flex max-w-sm items-center gap-3 text-sm">{t("Mese")}
        <Input type="month" min="1900-01" max="2200-12" value={month} onChange={(e) => { if (/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$|^2200-(0[1-9]|1[0-2])$/.test(e.target.value)) setMonth(e.target.value); }} />
      </label>
      {q.isPending && <p role="status">{t("Caricamento confronto ore…")}</p>}
      {q.isError && <div role="alert"><p>{t("Confronto non disponibile. Nessun totale parziale viene mostrato.")}</p><Button variant="outline" onClick={() => void q.refetch()}>{t("Riprova")}</Button></div>}
      {d && !q.isError && <>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">{t("Ore approvate")}</dt><dd className="font-semibold tabular-nums">{hours(d.workedHours)}</dd></div>
          {q.rights.amounts && <div><dt className="text-xs text-muted-foreground">{t("Ore rendicontate al cliente")}</dt><dd className="font-semibold tabular-nums">{hours(d.billableHours)}</dd></div>}
          {q.rights.costs && <div><dt className="text-xs text-muted-foreground">{t("Costo storico del lavoro")}</dt><dd className="font-semibold tabular-nums">{money(d.laborCost)}</dd></div>}
          {q.rights.amounts && <div><dt className="text-xs text-muted-foreground">{t("Ricavo netto confermato")}</dt><dd className="font-semibold tabular-nums">{money(d.revenue)}</dd></div>}
          {q.rights.costs && q.rights.amounts && q.rights.margins && <div><dt className="text-xs text-muted-foreground">{t("Margine manodopera prima degli altri costi")}</dt><dd className="font-semibold tabular-nums">{money(d.laborMargin)}</dd></div>}
        </dl>
        {(d.pendingReports > 0 || d.missingSnapshots > 0 || d.invalidSnapshots > 0 || (d.missingPrices ?? 0) > 0) && <p role="status" className="rounded-md border border p-3 text-sm">{t("Verifica i rapportini in attesa, i costi storici o i prezzi mancanti prima di usare questo confronto come risultato del mese.")}</p>}
        {(d.nonHourlyLines ?? 0) > 0 && <p className="text-sm">{t("Sono presenti voci a corpo o con unità diverse dalle ore: il ricavo resta quello del rendiconto, senza trasformarlo in ore.")}</p>}
        {q.rights.amounts && <p className="text-xs text-muted-foreground">{t("Righe confermate: {n} · bozze: {bozze} · in SAL fatturato: {fatturate}", { n: d.confirmedLines ?? 0, bozze: d.draftLines ?? 0, fatturate: d.invoicedLines ?? 0 })}</p>}
      </>}
      <p className="text-xs text-muted-foreground">{t("Il confronto usa lo stesso mese: ore dei rapportini approvati e voci di manodopera del rendiconto. Non rappresenta il margine complessivo della commessa né gli incassi.")}</p>
      {q.rights.amounts && <p className="text-xs text-muted-foreground">{t("Il ricavo è al netto dell’IVA secondo l’impostazione corrente del rendiconto di commessa. Non modifica gli importi dei SAL o delle fatture già emesse.")}</p>}
      {q.rights.amounts && <Link className="text-sm underline" to={`/azienda/ordini/${orderId}?tab=cantiere&vista_cantiere=diario&sezione=rendiconti`}>{t("Apri rendiconti e ore fatturabili")}</Link>}
    </div>}
  </section>;
}
