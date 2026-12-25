import { Link } from "react-router-dom";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency as euro } from "@/lib/formatters";
import { totaliAcquisti } from "@/lib/orders/impegniAcquisti";
import { oltreFine, pesoNettoOrdini } from "@/lib/orders/verificheMargine";
import { valorizzaRighe } from "@/lib/orders/economiaFasi";
import { useCostiMaterialiFasi } from "@/hooks/useCostiMaterialiFasi";

type Riga = { id: string; oda_number: string | null; issue_date: string | null;
  ordinato: number; registrato: number; impegno: number };
const data = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Quanto questi ordini tolgono al margine diretto, e come sarebbe senza. */
function EffettoSulMargine({ orderId, margine, lordo, ids }: { orderId: string; margine: number; lordo: number; ids: string[] }) {
  const t = useT();
  const { data } = useCostiMaterialiFasi(orderId, true);
  if (!data) return null;
  const netto = pesoNettoOrdini(lordo, new Set(ids), data.righeOda, valorizzaRighe(data.acquisti, data.movimenti).resiPerArticolo);
  return <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
    {netto == null
      ? t("Questi ordini pesano sul margine per {importo}, prima dei resi.", { importo: euro(lordo) })
      : <>{t("Questi ordini pesano sul margine per {importo}, al netto dei resi.", { importo: euro(netto) })}{" "}
        <strong>{t("Senza, il margine diretto sul contratto passerebbe da {prima} a {dopo}.", { prima: euro(margine), dopo: euro(margine + netto) })}</strong></>}
  </p>;
}

export function OrdiniTardivi({ fine, ordini, link, orderId, margine }: {
  fine: string; ordini: Riga[]; link: boolean; orderId?: string; margine?: number | null;
}) {
  const t = useT();
  const righe = ordini.filter(o => oltreFine(o.issue_date, fine))
    .sort((a, b) => (a.issue_date ?? "").localeCompare(b.issue_date ?? "") ||
      (a.oda_number ?? "").localeCompare(b.oda_number ?? ""));
  if (!righe.length) return null;
  const totale = totaliAcquisti(righe);
  const ordinato = righe.reduce((s, o) => s + o.ordinato, 0);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{t("Ordini di acquisto dopo la fine lavori · {n}", { n: righe.length })}</h3>
        <span className="text-sm text-muted-foreground">Fine lavori {data(fine)}</span>
      </div>
      {orderId && margine != null && <EffettoSulMargine orderId={orderId} margine={margine}
        lordo={totale.registrato + totale.impegno} ids={righe.map(r => r.id)} />}
      <div className="overflow-auto rounded border bg-background">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums [&_th]:p-2 [&_td]:p-2">
          <thead className="bg-muted"><tr><th className="text-left">Ordine</th><th>Emissione</th>
            <th>Ordinato</th><th>Registrato</th><th>Impegno residuo</th><th>Δ su ordinato</th></tr></thead>
          <tbody>{righe.map(o => (
            <tr key={o.id} className="border-t">
              <th scope="row" className="text-left">{link
                ? <Link className="text-primary underline" to={`/azienda/ordini-acquisto/${o.id}`}>{o.oda_number || "Apri ordine"}</Link>
                : o.oda_number || "—"}</th>
              <td>{data(o.issue_date!)}</td><td>{euro(o.ordinato)}</td>
              <td>{euro(o.registrato)}</td><td>{euro(o.impegno)}</td><td>{euro(o.registrato + o.impegno - o.ordinato)}</td>
            </tr>
          ))}</tbody>
          <tfoot className="border-t font-semibold"><tr><th scope="row" colSpan={2} className="text-left">Totale</th>
            <td>{euro(ordinato)}</td><td>{euro(totale.registrato)}</td>
            <td>{euro(totale.impegno)}</td><td>{euro(totale.registrato + totale.impegno - ordinato)}</td></tr></tfoot>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">
        Il conto include già <strong className="text-foreground">{euro(totale.registrato + totale.impegno)}</strong> prima dei resi.
        Lo scarto confronta registrato e impegno residuo con l’ordinato. Verifica data e commessa di destinazione.
      </p>
    </section>
  );
}
