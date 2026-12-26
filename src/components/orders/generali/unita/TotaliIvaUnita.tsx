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
  const aliquota = righe[0]?.aliquota;
  const unica = aliquota != null && righe.every(r => r.aliquota === aliquota);
  const scenario = unica ? aliquota + "%" : lordo == null ? "da verificare" : "mista";
  return (
    <section aria-label="Totali IVA della selezione" className="border-t bg-card px-4 py-3 text-xs tabular-nums">
      {iva === "scheda" && unica && aliquota === 10 && quattro !== null && netto !== null && (
        <div className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span>Simulazione sullo stesso imponibile</span>
          <span>IVA 4% <b>{euro(centesimi(quattro - netto))}</b></span>
          <span>Totale con IVA 4% <b>{euro(quattro)}</b></span>
        </div>
      )}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2 text-sm">
        <strong>Valore previsto · {righe.length} unità</strong>
        <span className="whitespace-nowrap">Imponibile <b>{euro(netto)}</b></span>{" "}
        <span className="whitespace-nowrap">+ IVA {scenario} <b>{euro(debito)}</b></span>{" "}
        <span className="whitespace-nowrap">= Totale con IVA {scenario} <strong>{euro(lordo)}</strong></span>
      </div>
      <p className="mt-1 text-muted-foreground">
        Include le unità libere a listino. Usa il prezzo di trattativa o rogito quando presente e somma i lavori extra accettati.
        {iva !== "scheda" && " Aliquota simulata su tutte le unità."}
      </p>
      {lordo == null && <p className="mt-2">Verifica i prezzi e le aliquote mancanti.</p>}
      {!(iva === "scheda" && unica && aliquota === 10 && quattro !== null && netto !== null) && <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
        <span>Confronto sullo stesso imponibile</span>
        {(!unica || aliquota !== 4) && <span>Totale con IVA 4% <b>{euro(quattro)}</b></span>}
        {(!unica || aliquota !== 10) && <span>Totale con IVA 10% <b>{euro(dieci)}</b></span>}
      </div>}
      <div className="mt-2 font-medium">Vendite confermate · {vendute.length} {vendute.length > 0 &&
        <> · Netto {euro(vendite.netto)} · Totale IVA inclusa {euro(vendite.lordo)}{iva !== "scheda" && " (simulazione)"}</>}</div>
      <details className="mt-2 border-t pt-2">
        <summary className="cursor-pointer font-medium">Simula IVA a debito e a credito</summary>
        <div className="my-2 flex flex-wrap items-center gap-4">
          <span>IVA a debito ({scenario}) <b>{euro(debito)}</b></span>
          <label>IVA a credito ipotizzata (€)
            <input className="ml-2 w-28 rounded border bg-background p-1 text-right" inputMode="decimal" placeholder="Importo"
              value={testo} onChange={ev => scrivi(ev.target.value)} aria-invalid={!!testo && credito == null} />
          </label>
          {testo && credito == null && <span role="alert">Inserisci un importo positivo o zero con al massimo due decimali.</span>}
          {saldo != null && <strong>{saldo < 0 ? "Saldo a credito" : saldo > 0 ? "Saldo a debito" : "Saldo"} {euro(Math.abs(saldo))}</strong>}
        </div>
        {credito != null && <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2 rounded-md bg-muted/50 p-3">
          {([["4%",quattro],["10%",dieci]] as const).map(([nome,totale])=>{
            if (totale == null || netto == null) return null;
            const delta = centesimi(totale - netto - credito);
            return <span key={nome}>IVA {nome} · {delta < 0 ? "Credito" : delta > 0 ? "Debito" : "Saldo"} <b>{euro(Math.abs(delta))}</b></span>;
          })}
        </div>}
        {testo && credito == null && <p role="alert">Inserisci un credito positivo o zero, con al massimo due decimali.</p>}
        <p>Simulazione sull’intera selezione, incluse le unità libere. Inserisci solo l’IVA detraibile stimata per queste unità. Il valore resta temporaneo. Per la liquidazione effettiva consulta la contabilità.</p>
      </details>
    </section>
  );
}
