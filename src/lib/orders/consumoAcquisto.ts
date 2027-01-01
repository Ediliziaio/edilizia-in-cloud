import { isDemoCompanyId } from "@/lib/constants/demoCompany";

export function consumiInProva(azienda: string | null | undefined, pilota?: string) {
  return pilota !== "off" && (isDemoCompanyId(azienda) || (!!azienda && azienda === pilota));
}

/** Una riga di acquisto, quantità espresse nell'unità dell'ordine.
 * Il valore del consumo è una simulazione separata dal costo contabilizzato. */
export function consumoAcquisto(d: {
  quantita: number; ordinato: number; consegnati: number; usati: number; rientrati: number;
  registrato: number; fatturati: number;
}) {
  const { quantita, ordinato, consegnati, usati, rientrati, registrato, fatturati } = d;
  if (!Object.values(d).every(x => Number.isFinite(x) && x >= 0) || !quantita || !ordinato ||
      rientrati > 0 || consegnati > quantita || usati > consegnati || fatturati > usati ||
      (fatturati > 0) !== (registrato > 0)) return null;
  const quota = (n: number) => Math.round(ordinato * 100 * n / quantita);
  const provvisorio = quota(usati) - quota(fatturati);
  return {
    provvisorio: provvisorio / 100,
    consumato: (Math.round(registrato * 100) + provvisorio) / 100,
    residuo: (quota(quantita) - quota(usati)) / 100,
  };
}

export type Ordine = { id: string; ordinato: number; registrato: number; costiDiretti: string[]; fatture: { id: string }[]; oda_number: string | null };
export type Riga = { id: string; purchase_order_id: string; quantity: number; order_item_id: string | null; unit_of_measure: string; line_total: number };
export type Consegna = { id: string; consegna_origine_id: string | null; riga_id: string; purchase_order_item_id: string; order_item_id: string; quantita: number; unita_misura: string; tipo: string };
export type Quota = { id: string; ddt_riga: string; quantita_ddt: number; rettifica_di: string | null; fattura_id: string; unita_ddt: string; fattura: { stato: string; company_cost_id: string | null } | null };

type Saldo = { riga: string; disponibili: number | null; consegnati: number; usati: number; rientrati: number };
type Fonti = { saldi: Saldo[]; righe: Riga[]; consegne: Consegna[]; quote: Quota[] };
const cent = (n: number) => Math.round(n * 100);
const pari = (a: number, b: number) => Math.abs(a - b) < 0.000001;

// Gli storni hanno quantità positiva e puntano alla quota originaria.
// Il costo registrato contiene già le note di credito: si rettificano solo i pezzi.
function quantitaNetta(q: Quota[], c: Consegna, o: Ordine) {
  const netti = new Map<string, number>();
  for (const x of q) {
    if (x.fattura?.stato !== "contabilizzata" || x.unita_ddt !== c.unita_misura || !(x.quantita_ddt > 0)) return null;
    if (x.rettifica_di) continue;
    if (!o.fatture.some(f => f.id === x.fattura_id) &&
        !(x.fattura.company_cost_id && o.costiDiretti.includes(x.fattura.company_cost_id))) return null;
    netti.set(x.id, x.quantita_ddt);
  }
  for (const x of q) {
    if (!x.rettifica_di) continue;
    const origine = netti.get(x.rettifica_di);
    if (origine == null || x.quantita_ddt > origine + 1e-7) return null;
    netti.set(x.rettifica_di, Math.max(0, origine - x.quantita_ddt));
  }
  const n = [...netti.values()].reduce((s, v) => s + v, 0);
  return n > c.quantita + 1e-7 ? null : n;
}

export function riconcilia(o: Ordine, { saldi, righe, consegne, quote }: Fonti) {
  const articoli = righe.filter(r => r.purchase_order_id === o.id);
  if (!articoli.length || !Number.isFinite(o.registrato) || o.registrato < 0 ||
      articoli.reduce((s, r) => s + cent(r.line_total), 0) !== cent(o.ordinato)) return null;
  let anticipo = 0;
  let provvisorio = 0, residuo = 0, fatturato = false, utilizzato = false;
  const documenti = new Set<string>();
  for (const r of articoli) {
    if (!r.order_item_id || !r.unit_of_measure || !(r.line_total > 0) ||
        righe.filter(x => x.order_item_id === r.order_item_id).length !== 1) return null;
    const voci = saldi.filter(s => s.riga === r.order_item_id);
    const s = voci[0];
    if (voci.length !== 1 || s.disponibili == null || s.disponibili < 0 || s.rientrati < 0 ||
        !pari(s.consegnati, s.usati + s.rientrati + s.disponibili)) return null;
    const bolle = consegne.filter(c => c.order_item_id === r.order_item_id);
    const ingressi = bolle.filter(c => c.tipo === "ingresso");
    if (bolle.some(c => c.purchase_order_item_id !== r.id || !c.riga_id || c.unita_misura !== r.unit_of_measure ||
        !(c.quantita > 0) || consegne.filter(x => x.riga_id === c.riga_id).length !== 1 ||
        (c.tipo !== "ingresso" && (c.tipo !== "reso" || !ingressi.some(i => i.id === c.consegna_origine_id) ||
          quote.some(q => q.ddt_riga === c.riga_id))))) return null;
    let consegnati = 0, fatturati = 0;
    for (const c of ingressi) {
      const resi = bolle.filter(x => x.tipo === "reso" && x.consegna_origine_id === c.id).reduce((a,x) => a + x.quantita, 0);
      const q = quote.filter(x => x.ddt_riga === c.riga_id);
      if (new Set(q.map(x => x.id)).size !== q.length) return null;
      const n = quantitaNetta(q, c, o);
      if (n == null || n > c.quantita - resi + 1e-7) return null;
      for (const x of q) {
        documenti.add(x.fattura_id);
        if (x.fattura?.company_cost_id) documenti.add(x.fattura.company_cost_id);
      }
      consegnati += c.quantita - resi;
      fatturati += n;
    }
    if (!pari(consegnati, s.consegnati)) return null;
    // Solo una riga e un unico prezzo documentato: il valore già fatturato
    // per i pezzi ancora presenti in cantiere resta fuori dal consumo.
    if (fatturati > s.usati + 1e-7) {
      if (articoli.length !== 1 || s.rientrati || o.registrato <= 0 ||
          quote.filter(x => ingressi.some(i => i.riga_id === x.ddt_riga)).length !== 1 ||
          cent(o.registrato) !== cent(r.line_total * fatturati / r.quantity) ||
          fatturati > r.quantity || s.usati < 0 || s.consegnati > r.quantity) return null;
      anticipo = cent(o.registrato) - cent(r.line_total * s.usati / r.quantity);
      residuo = cent(r.line_total) - cent(r.line_total * s.usati / r.quantity);
      fatturato = utilizzato = true;
      continue;
    }
    // Calcolo provvisorio al prezzo della singola riga. L'importo reale è unico per ODA.
    const d = consumoAcquisto({ quantita: r.quantity, ordinato: r.line_total, usati: s.usati,
      consegnati: s.consegnati, rientrati: 0, fatturati: Number(fatturati.toFixed(6)), registrato: fatturati > 0 ? o.registrato : 0 });
    if (!d) return null;
    provvisorio += cent(d.provvisorio);
    residuo += cent(d.residuo);
    fatturato ||= fatturati > 0;
    utilizzato ||= s.usati > 0;
  }
  if (!utilizzato || fatturato !== (o.registrato > 0) || o.fatture.some(f => !documenti.has(f.id)) ||
      o.costiDiretti.some(id => !documenti.has(id))) return null;
  return { consumato: (cent(o.registrato) + provvisorio - anticipo) / 100, provvisorio: provvisorio / 100, residuo: residuo / 100 };
}
