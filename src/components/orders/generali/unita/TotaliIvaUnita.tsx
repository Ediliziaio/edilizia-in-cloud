import { useState } from "react";
import { centesimi, minimoNumerico, totaliScenario } from "@/lib/orders/generali/confrontoUnita";
import { euroPreciso as euro } from "./aspetto";

interface Props {
  righe: { prezzo: number | null; aliquota: number | null; vendita: number | null }[];
  iva: string;
}

export function TotaliIvaUnita({ righe, iva }: Props) {
  const [testo, scrivi] = useState("");
  const credito = minimoNumerico(testo);
  const { netto, lordo, quattro, dieci, debito } = totaliScenario(righe);
  const saldo = credito == null || debito == null ? null : centesimi(debito - credito);
  const vendute = righe.filter(r => r.vendita != null);
  const vendite = totaliScenario(vendute.map(r => ({ ...r, prezzo: r.vendita })));
  const scenario = iva === "scheda" ? "da scheda" : iva + "%";
  return (
    <section aria-label="Totali IVA della selezione" className="border-t bg-muted/20 px-4 py-3 text-xs tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>Valore previsto · {righe.length} unità
          <div className="text-muted-foreground">Prezzi netti con varianti, listino se manca la vendita</div>
        </div>
        <div>Totale imponibile<strong className="block text-base">{euro(netto)}</strong></div>
        <div>Totale con IVA 4%<strong className="block text-base">{euro(quattro)}</strong></div>
        {iva !== "10" && <div>Totale con IVA 10%<strong className="block text-base">{euro(dieci)}</strong></div>}
        {iva !== "4" && <div>Totale con IVA {scenario}<strong className="block text-base">{euro(lordo)}</strong></div>}
      </div>
      {lordo == null && <p className="mt-2">Verifica i prezzi e le aliquote mancanti.</p>}
      <div className="mt-2 text-muted-foreground">Vendite confermate · {vendute.length} · Netto {euro(vendite.netto)} · Con IVA {scenario} {euro(vendite.lordo)}</div>
      <details className="mt-2 border-t pt-2">
        <summary className="cursor-pointer font-medium">Simula IVA a debito e a credito · IVA sulle vendite previste {euro(debito)}</summary>
        <div className="my-2 flex flex-wrap items-center gap-4">
          <span>IVA a debito ({scenario}) <b>{euro(debito)}</b></span>
          <label>IVA a credito ipotizzata (€)
            <input className="ml-2 w-28 rounded border bg-background p-1 text-right" inputMode="decimal" placeholder="Importo"
              value={testo} onChange={ev => scrivi(ev.target.value)} aria-invalid={!!testo && credito == null} />
          </label>
          {testo && credito == null && <span role="alert">Inserisci un importo positivo o zero con al massimo due decimali.</span>}
          {saldo != null && <strong>{saldo < 0 ? "Saldo a credito" : saldo > 0 ? "Saldo a debito" : "Saldo"} {euro(Math.abs(saldo))}</strong>}
        </div>
        <p>Simulazione sull’intera selezione, incluse le unità libere. Inserisci solo l’IVA detraibile stimata per queste unità. Il valore resta temporaneo. Per la liquidazione effettiva consulta la contabilità.</p>
      </details>
    </section>
  );
}
