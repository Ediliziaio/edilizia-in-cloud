import type { Movimento } from "./investitoriConti";
import { movimentoPrevisto } from "./movimentiFonti";
import type { ContoUnita } from "./unitaConti";
import type { ForecastMovement } from "@/lib/finance/forecastLedger";

const cent = (n: number) => Math.round(n * 100);

/** Prezzo totale incluse varianti, sulla quota di comuni attuale. Non modifica il listino. */
export function sogliaVendita(conto: ContoUnita, residui: number, obiettivo: number) {
  const parti = [conto.costoDiretto, conto.costoEreditato, conto.provvigione, conto.quotaComuni];
  if (parti.some(x => x == null || !Number.isFinite(x)) || !Number.isFinite(residui) || residui < 0 ||
      !Number.isFinite(obiettivo) || obiettivo < 0 || obiettivo >= 100) return null;
  const registrati = parti.reduce<number>((s, x) => s + cent(x!), 0);
  const finale = registrati + cent(residui);
  const divisore = 10000 - cent(obiettivo);
  if (finale <= 0 || divisore <= 0 || !Number.isSafeInteger(finale * 10000)) return null;
  const minimo = Math.ceil(finale * 10000 / divisore);
  return {
    registrati: registrati / 100, finale: finale / 100, minimo: minimo / 100,
    differenza: conto.prezzo == null ? null : (cent(conto.prezzo) - minimo) / 100,
  };
}

type Flusso = Pick<ForecastMovement, "id" | "direction" | "date" | "cents" | "possibleDuplicate" | "estimated">;
const giorno = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const giornoMs = 86400000;

/** Orizzonte mobile di 91 giorni. Flussi in centesimi, senza includere le fonti di finanziamento. */
export function previsione13Settimane(oggi: string, flussi: readonly Flusso[], saldo: number, ritardoMesi: number, fonti: readonly Movimento[] = []) {
  return proietta(oggi, flussi, saldo, ritardoMesi, fonti, 91);
}

/** Dal giorno corrente alla fine del sesto mese di calendario, primo mese incluso. */
export function cassaSemestre(oggi: string, flussi: readonly Flusso[], saldo: number, ritardoMesi: number, fonti: readonly Movimento[] = []) {
  const d = new Date(oggi);
  const fine = Date.UTC(d.getUTCFullYear(), d.getUTCMonth()+6, 1);
  const p = proietta(oggi, flussi, saldo, ritardoMesi, fonti, (fine-d.getTime())/giornoMs);
  const mesi = new Map<string,{data:string;entrate:number;uscite:number;finanziamenti:number;saldo:number;minimo:number}>();
  for (const g of p.giorni) {
    const data = g.data.slice(0,7);
    const m = mesi.get(data) ?? {data,entrate:0,uscite:0,finanziamenti:0,saldo:0,minimo:g.saldo};
    m.entrate += g.entrate;
    m.uscite += g.uscite;
    m.finanziamenti += g.finanziamenti;
    m.saldo = g.saldo;
    m.minimo = Math.min(m.minimo,g.saldo);
    mesi.set(data,m);
  }
  return {...p,mesi:[...mesi.values()]};
}

function proietta(oggi:string, flussi:readonly Flusso[], saldo:number, ritardoMesi:number, fonti:readonly Movimento[], durata:number) {
  const inizio = Date.parse(oggi);
  const giorni = Array.from({length: durata}, (_, i) => ({
    data: giorno(inizio + i * giornoMs), entrate: 0, uscite: 0, finanziamenti: 0, saldo: 0,
  }));
  let esclusi = 0, stimati = 0;
  for (const r of new Map(flussi.map(f => [f.id, f])).values()) {
    if (!r.date || r.possibleDuplicate || !Number.isSafeInteger(r.cents) ||
        !Number.isFinite(Date.parse(r.date)) || giorno(Date.parse(r.date)) !== r.date) {
      esclusi++;
      continue;
    }
    const data = new Date(Math.max(inizio, Date.parse(r.date)));
    if (r.direction === "in" && ritardoMesi) {
      const ultimo = new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth() + ritardoMesi + 1, 0));
      data.setUTCMonth(data.getUTCMonth() + ritardoMesi, Math.min(ultimo.getUTCDate(), data.getUTCDate()));
    }
    const g = giorni[(data.getTime() - inizio) / giornoMs];
    if (!g) continue;
    if (r.estimated) stimati++;
    if (r.direction === "in") g.entrate += r.cents;
    else g.uscite += r.cents;
  }
  // Le tranche non sono ricavi e non seguono il ritardo simulato degli acquirenti.
  for (const m of new Map(fonti.map(f => [f.id, f])).values()) {
    if (m.tipo === "accollo" || !movimentoPrevisto(m, oggi)) continue;
    const data = Date.parse(m.data);
    if (!Number.isFinite(data) || giorno(data) !== m.data || !Number.isSafeInteger(cent(m.importo)) || m.importo <= 0) {
      esclusi++;
      continue;
    }
    const g = giorni[Math.max(0, (data - inizio) / giornoMs)];
    if (!g) continue;
    g.finanziamenti += (m.tipo === "versamento" ? 1 : -1) * cent(m.importo);
  }
  let primo: string | null = null;
  let minimo = 0, picco: string | null = null;
  for (const g of giorni) {
    saldo += g.entrate - g.uscite + g.finanziamenti;
    if (saldo < 0 && !primo) primo = g.data;
    g.saldo = saldo;
    if (saldo < minimo) { minimo = saldo; picco = g.data; }
  }
  return { giorni, primo, picco, scoperto: -minimo || 0, esclusi, stimati };
}
