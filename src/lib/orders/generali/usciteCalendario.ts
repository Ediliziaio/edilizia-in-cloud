import { dividiAlCentesimo } from "./ripartoOperazione";
import type { RigaReale, ScadenzaIncassoPiano } from "./pianoConti";

export interface DateUscite {
  scadenze: Map<string, ScadenzaIncassoPiano[]>;
  movimenti: Map<string, ScadenzaIncassoPiano[]>;
}

export interface MovimentoCosto {
  id: string; cost_id: string | null; entry_date: string | null;
  amount: number; direction: string; reversal_of: string | null;
}

export const costoId = (r: RigaReale) =>
  r.tipo === "costo" && (r.fonte === "spesa" || r.fonte === "spesa_divisa") ? r.rifId : null;

// I movimenti servono a distribuire nel tempo il netto già attribuito dalla RPC.
// Le cifre lorde non si sommano ai costi, neppure per una fattura ripartita.
export function mesiPagati(rows: MovimentoCosto[]) {
  const scartati = new Set(rows.map(r => r.reversal_of).filter(Boolean));
  const result = new Map<string, ScadenzaIncassoPiano[]>();
  for (const r of new Map(rows.map(r => [r.id, r])).values()) {
    if (!r.cost_id || !["uscita","out"].includes(r.direction) || r.reversal_of || scartati.has(r.id) || !(r.amount > 0)) continue;
    const rate = result.get(r.cost_id) ?? [];
    rate.push({ mese: r.entry_date?.slice(0,7) ?? null, peso: Number(r.amount) });
    result.set(r.cost_id, rate);
  }
  return result;
}

export function usciteCalendario(righe: RigaReale[], date: DateUscite, oggi: string) {
  const avvisi: string[] = [];
  const flussi: RigaReale[] = [];
  const mese = oggi.slice(0,7);
  for (const r of righe) {
    if (r.tipo !== "costo" || r.importo <= 0) { flussi.push(r); continue; }
    const id = costoId(r) ?? (r.rifId ? r.fonte + ":" + r.rifId : null);
    const pagato = Math.min(r.importo, Math.max(0, r.pagato ?? 0));
    const aggiungi = (totale: number, rate: ScadenzaIncassoPiano[], saldato: boolean) => {
      if (!totale) return;
      const importi = dividiAlCentesimo(totale, rate.map(x => x.peso));
      rate.forEach(({mese: data}, index) => {
        if (!importi[index]) return;
        const valida = data && !data.startsWith("9999") && /^\d{4}-(0[1-9]|1[0-2])$/.test(data);
        if (!valida) avvisi.push(r.descrizione + " · manca la data di " + (saldato ? "pagamento" : "scadenza") +
          " per " + importi[index].toLocaleString("it-IT") + " €.");
        const scaduta = !saldato && valida && data < mese;
        flussi.push({...r, importo: importi[index], data: (scaduta || !valida ? mese : data) + "-01",
          descrizione: r.descrizione + (saldato ? " · pagato" : scaduta ? " · scaduto" : " · da pagare"),
          uscitaAttesa: !saldato});
      });
    };
    const movimenti = id ? date.movimenti.get(id) : null;
    // In assenza di dettaglio la RPC espone la data dell'ultimo saldo.
    aggiungi(pagato, movimenti?.length ? movimenti : [{ mese: r.pagatoIl?.slice(0,7) ?? null, peso: 1 }], true);
    const rate = id ? date.scadenze.get(id) : null;
    aggiungi(Math.round((r.importo - pagato)*100)/100, rate?.length ? rate : [{ mese: null, peso: 1 }], false);
  }
  return { flussi, avvisi };
}
