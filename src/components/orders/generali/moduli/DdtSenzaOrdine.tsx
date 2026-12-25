import { Link } from "react-router-dom";
import { formatCurrency } from "@/lib/formatters";
import type { DocumentoConsegna, riconciliaDdtDiretto } from "@/lib/orders/generali/controlloForniture";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";

export interface ControlloDdtDiretto {
  bolla: DocumentoConsegna;
  controllo: ReturnType<typeof riconciliaDdtDiretto>;
}

export function DdtSenzaOrdine({
  righe,
  nomi,
  soloProblemi,
  onApriFattura,
}: {
  righe: ControlloDdtDiretto[];
  nomi: Map<string, string>;
  soloProblemi: boolean;
  onApriFattura: (id: string) => void;
}) {
  const tr = useT();
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  const tab = useTabellaAScelta<ControlloDdtDiretto>("cantiere_ddt_senza_ordine", [
    { chiave: "ddt", titolo: tr("Commessa / bolla"), prima: true, classe: "p-3", valore: (r) => r.bolla.numero_ddt },
    { chiave: "merce", titolo: tr("Merce ricevuta"), classe: "p-3", valore: (r) => r.controllo.righe.length },
    { chiave: "valore", titolo: tr("Valore della bolla"), classe: "p-3", valore: (r) => r.controllo.valore },
    { chiave: "fatture", titolo: tr("Fatture collegate"), classe: "p-3", valore: (r) => r.controllo.fatturato },
    { chiave: "controlli", titolo: tr("Controlli"), classe: "p-3", valore: (r) => r.controllo.avvisi.length },
  ]);
  if (!righe.length) return null;
  const visibili = soloProblemi ? righe.filter((r) => r.controllo.avvisi.length) : righe;
  return (
    <section aria-labelledby="ddt-senza-ordine" className="space-y-3">
      <h3 id="ddt-senza-ordine" className="font-semibold">
        {tr("Bolle senza ordine d'acquisto")}
      </h3>
      <p className="text-sm text-muted-foreground">
        {tr("Bolla → fattura → pagamento. L'ordine è facoltativo. Il valore della bolla descrive la merce; il costo contabile e il pagamento restano sulla fattura, senza sommare di nuovo la bolla. Per completare un collegamento apri la fattura e usa «Aggiungi una bolla».")}
      </p>
      <div className="flex justify-end max-sm:hidden"><SceltaColonne colonne={tab.scelta} /></div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm" aria-label={tr("Riconciliazione bolle senza ordine")}>
          <thead className="bg-muted text-left">
<tr>{tab.teste()}</tr>
          </thead>
          <tbody className="divide-y">
            {tab.ordina(visibili).map(({ bolla, controllo: c }) => (
              <tr key={bolla.id}>
                {tab.celle({
                  ddt: (
                    <td className="p-3">
                      <span className="block text-xs text-muted-foreground">
                        {nomi.get(bolla.order_id ?? "") ?? tr("Commessa collegata")}
                      </span>
                      <Link to={`/azienda/ddt/${bolla.id}`} className="text-primary underline">
                        {tr("Bolla")} {bolla.numero_ddt}
                      </Link>
                    </td>
                  ),
                  merce: (
                    <td className="p-3">
                      {c.righe.map((r) => (
                        <p key={r.id}>
                          {r.descrizione ?? tr("Materiale")} · {r.quantita ?? tr("Quantità da completare")}{" "}
                          {r.unita_misura ?? ""}
                        </p>
                      ))}
                    </td>
                  ),
                  valore: (
                    <td className="p-3 tabular-nums">
                      {c.valore === null ? tr("Da completare") : formatCurrency(c.valore)}
                    </td>
                  ),
                  fatture: (
                    <td className="space-y-1 p-3">
                      {c.fatture.map((f) => (
                        <button
                          key={f.id}
                          className="block text-left text-primary underline"
                          onClick={() => onApriFattura(f.id)}
                        >
                          {tr("Fattura {numero}", { numero: f.numero_fattura })}
                        </button>
                      ))}
                      {!c.fatture.length && (
                        <span className="text-muted-foreground">{tr("Nessuna fattura collegata")}</span>
                      )}
                      {c.fatturato !== null && (
                        <p className="text-xs text-muted-foreground">
                          {tr("Fatturato netto {importo}", { importo: formatCurrency(c.fatturato) })}
                        </p>
                      )}
                    </td>
                  ),
                  controlli: (
                    <td className="space-y-1 p-3">
                      {c.avvisi.map((a) => (
                        <p key={a} className="text-xs text-amber-800">
                          {a}
                        </p>
                      ))}
                      {c.fatturaCondivisa && (
                        <p className="text-xs text-muted-foreground">
                          {tr("Fattura su più bolle: importi non ripartiti tra le bolle.")}
                        </p>
                      )}
                      {c.bollaMista && (
                        <p className="text-xs text-muted-foreground">
                          {tr("La bolla comprende anche righe con ordine; confronto del totale escluso.")}
                        </p>
                      )}
                      {!c.avvisi.length && !c.fatturaCondivisa && !c.bollaMista && (
                        <span className="text-emerald-700">{tr("Importi coerenti")}</span>
                      )}
                    </td>
                  ),
                })}
              </tr>
            ))}
            {!visibili.length && (
              <tr>
                <td colSpan={tab.quante} className="p-4 text-muted-foreground">
                  {tr("Nessuna anomalia nelle bolle senza ordine lette.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
