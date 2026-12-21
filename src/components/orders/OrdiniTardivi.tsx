import { Link } from "react-router-dom";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency as euro } from "@/lib/formatters";
import { totaliAcquisti } from "@/lib/orders/impegniAcquisti";
import { oltreFine } from "@/lib/orders/verificheMargine";

type Riga = { id: string; oda_number: string | null; issue_date: string | null;
  ordinato: number; registrato: number; impegno: number };
const data = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

export function OrdiniTardivi({ fine, ordini, link }: { fine: string; ordini: Riga[]; link: boolean }) {
  const t = useT();
  const righe = ordini.filter(o => oltreFine(o.issue_date, fine))
    .sort((a, b) => (a.issue_date ?? "").localeCompare(b.issue_date ?? "") ||
      (a.oda_number ?? "").localeCompare(b.oda_number ?? ""));
  if (!righe.length) return null;
  const totale = totaliAcquisti(righe);
  return (
    <details className="mt-1.5">
      <summary className="cursor-pointer font-semibold text-amber-900 underline decoration-dotted underline-offset-2 dark:text-amber-300">
        {t("Ordini di acquisto dopo la fine lavori · {n}", { n: righe.length })}
        {" · "}{euro(totale.registrato + totale.impegno)} prima dei resi
      </summary>
      <p className="my-2">Fine lavori {data(fine)}. Verifica data e commessa di destinazione.
        Gli importi sono già considerati nel conto. Il dettaglio precede le rettifiche di magazzino.</p>
      <div className="overflow-auto rounded border bg-background">
        <table className="w-full whitespace-nowrap text-right tabular-nums [&_th]:p-2 [&_td]:p-2">
          <thead className="bg-muted"><tr><th className="text-left">Ordine</th><th>Emissione</th>
            <th>Ordinato</th><th>Registrato</th><th>Impegno residuo</th><th>Prima dei resi</th></tr></thead>
          <tbody>{righe.map(o => (
            <tr key={o.id} className="border-t">
              <th scope="row" className="text-left">{link
                ? <Link className="text-primary underline" to={`/azienda/ordini-acquisto/${o.id}`}>{o.oda_number || "Apri ordine"}</Link>
                : o.oda_number || "—"}</th>
              <td>{data(o.issue_date!)}</td><td>{euro(o.ordinato)}</td>
              <td>{euro(o.registrato)}</td><td>{euro(o.impegno)}</td><td>{euro(o.registrato + o.impegno)}</td>
            </tr>
          ))}</tbody>
          <tfoot className="border-t font-semibold"><tr><th scope="row" colSpan={2} className="text-left">Totale</th>
            <td>{euro(righe.reduce((s, o) => s + o.ordinato, 0))}</td><td>{euro(totale.registrato)}</td>
            <td>{euro(totale.impegno)}</td><td>{euro(totale.registrato + totale.impegno)}</td></tr></tfoot>
        </table>
      </div>
    </details>
  );
}
