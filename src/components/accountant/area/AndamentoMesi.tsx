/** Dodici mesi di imponibile emesso e ricevuto: colonne affiancate, con la tabella sotto. */
import type { MeseCliente } from "@/lib/commercialista/schedaCliente";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";

const SIGLE = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const NOMI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
const SERIE = [
  { campo: "emesse_imponibile", nome: "Emesso", colore: "bg-[#257de0] dark:bg-[#338ced]" },
  { campo: "ricevute_imponibile", nome: "Ricevuto", colore: "bg-[#f47230] dark:bg-[#e76624]" },
] as const;

export function AndamentoMesi({ mesi, prima, anno, finoA }: { mesi: MeseCliente[]; prima: MeseCliente[]; anno: number; finoA: number }) {
  const valori = mesi.flatMap((m) => SERIE.map((s) => Number(m[s.campo])));
  const alto = Math.max(0, ...valori), basso = Math.min(0, ...valori), scala = alto - basso;
  const quota = (v: number) => (scala ? (Math.abs(v) / scala) * 100 : 0), base = scala ? (-basso / scala) * 100 : 0;
  return (
    <section aria-labelledby="andamento" className="min-w-0 rounded-xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3 sm:px-4">
        <h2 id="andamento" className="text-base font-semibold">Andamento {anno}</h2>
        <p className="flex gap-4 text-xs text-muted-foreground">{SERIE.map((s) => <span key={s.campo} className="flex items-center gap-1.5"><span aria-hidden="true" className={`size-2.5 rounded-sm [print-color-adjust:exact] ${s.colore}`} />{s.nome}, imponibile</span>)}</p>
      </div>
      {scala === 0 ? <p className="p-4 text-sm text-muted-foreground">Nessuna fattura nel {anno}.</p> : (
        <div className="break-inside-avoid p-3 sm:px-4">
          <p className="border-b border-dashed pb-0.5 text-xs tabular-nums text-muted-foreground">{formatCurrencyCompact(alto)}</p>
          <ul aria-label={`Imponibile per mese, ${anno}`} className="relative flex h-40 gap-1 sm:gap-3">
            <li aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-b" style={{ bottom: `${base}%` }} />
            {mesi.map((m, i) => (
              <li key={m.mese} tabIndex={0} aria-label={`${NOMI[i]}: emesso ${formatCurrency(m.emesse_imponibile)}, ricevuto ${formatCurrency(m.ricevute_imponibile)}`} className="group relative flex min-w-0 flex-1 justify-center gap-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {SERIE.map((s) => {
                  const v = Number(m[s.campo]);
                  return <span key={s.campo} className="relative h-full w-full max-w-4"><span className={`absolute inset-x-0 [print-color-adjust:exact] group-hover:opacity-80 ${s.colore} ${v < 0 ? "rounded-b" : "rounded-t"}`} style={{ height: `${quota(v)}%`, ...(v < 0 ? { top: `${100 - base}%` } : { bottom: `${base}%` }) }} /></span>;
                })}
                <span aria-hidden="true" className={`pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-left text-xs text-popover-foreground shadow-sm group-hover:block group-focus-visible:block ${i < 6 ? "left-0" : "right-0"}`}>
                  <b>{NOMI[i]}</b><br />Emesso {formatCurrency(m.emesse_imponibile)}<br />Ricevuto {formatCurrency(m.ricevute_imponibile)}
                </span>
              </li>
            ))}
          </ul>
          <div aria-hidden="true" className="mt-1 flex gap-1 text-center text-[11px] text-muted-foreground sm:gap-3">{SIGLE.map((s) => <span key={s} className="min-w-0 flex-1 truncate">{s}</span>)}</div>
        </div>
      )}
      <div className="overflow-x-auto border-t print:overflow-visible">
        <table className="w-full min-w-[40rem] text-xs print:min-w-0">
          <thead className="text-muted-foreground"><tr className="border-b">
            {["Mese", "Emesse", "Imponibile", `Nel ${anno - 1}`, "IVA vendite", "Ricevute", "Imponibile", "IVA acquisti", "Da contab."].map((t, i) => <th key={i} scope="col" className={`whitespace-nowrap px-1.5 py-2 font-medium first:pl-4 last:pr-4 ${i ? "text-right" : "text-left"}`}>{t}</th>)}
          </tr></thead>
          <tbody>
            {mesi.map((m, i) => {
              const vuoto = i >= finoA && !Number(m.emesse) && !Number(m.ricevute);
              const c = "whitespace-nowrap px-1.5 py-1.5 text-right tabular-nums last:pr-4";
              return (
                <tr key={m.mese} className="border-b last:border-0">
                  <th scope="row" className="whitespace-nowrap py-1.5 pl-4 pr-2 text-left font-medium">{NOMI[i]}{m.chiuso && <span className="ml-1.5 text-xs font-normal text-emerald-700 dark:text-emerald-300">chiuso</span>}</th>
                  <td className={c}>{vuoto ? "—" : m.emesse}</td><td className={c}>{vuoto ? "—" : formatCurrency(m.emesse_imponibile)}</td>
                  <td className={`${c} text-muted-foreground`}>{prima[i] ? formatCurrency(prima[i].emesse_imponibile) : "—"}</td>
                  <td className={c}>{vuoto ? "—" : formatCurrency(m.emesse_iva)}</td><td className={c}>{vuoto ? "—" : m.ricevute}</td>
                  <td className={c}>{vuoto ? "—" : formatCurrency(m.ricevute_imponibile)}</td><td className={c}>{vuoto ? "—" : formatCurrency(m.ricevute_iva)}</td>
                  <td className={c}>{Number(m.da_contabilizzare) || "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
