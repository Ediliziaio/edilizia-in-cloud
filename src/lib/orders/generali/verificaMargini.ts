import type { RigaEconomica } from "./confrontoUnita";
import type { Confronto } from "./pianoConti";
import { dividiAlCentesimo } from "./ripartoOperazione";
import { statoVenditaConfermato } from "./unita";

const cent = (n: number) => Math.round(n * 100);
export type Metodo = "attuale" | "mq" | "millesimi" | "uguale" | "prezzo";
export interface IpotesiMargini {
  sconto: number;
  aumento: number;
  obiettivo: number;
  criteri: Partial<Record<string, Metodo>>;
}

export function controlloMargini(righe: RigaEconomica[], piano: Confronto) {
  const somma = (campo: "prezzo" | "registrato" | "stimato" | "margine") => {
    let n = 0;
    for (const r of righe) {
      const v = r[campo];
      if (v == null || !Number.isFinite(v)) return null;
      n += cent(v);
    }
    return n;
  };
  const t = piano.totali;
  const delta = (n: number | null, base: number) => n == null ? null : (n - cent(base)) / 100;
  const differenze = {
    "Ricavi netti": delta(somma("prezzo"), t.ricavi.stima),
    "Costi registrati": delta(somma("registrato"), t.costi.reale),
    "Costi finali": delta(somma("stimato"), t.costi.stima),
    "Margine": delta(somma("margine"), t.margine.stima),
  };
  const incoerenti = righe.filter(r => r.prezzo == null || r.stimato == null || r.margine == null ||
    cent(r.prezzo) - cent(r.stimato) !== cent(r.margine));
  const uniche = new Set(righe.map(r => r.u.orderId)).size === righe.length;
  return { differenze, incoerenti, coerente: !!righe.length && uniche && !incoerenti.length &&
    Object.values(differenze).every(v => v === 0) };
}

// Simulazione separata dal budget. I costi già registrati restano sulle unità di origine.
// Si distribuisce solo il residuo comune, aggregato per criterio prima dell'arrotondamento.
export function simulaMargini(righe: RigaEconomica[], piano: Confronto, ip: IpotesiMargini) {
  if (![ip.sconto, ip.aumento, ip.obiettivo].every(n => Number.isFinite(n) && n >= 0 && n <= 100) ||
      cent(ip.obiettivo) >= 10000) return { errore: "Controlla le percentuali. Il margine obiettivo deve essere inferiore al 100%." };
  const lista = [...righe].sort((a,b) => a.u.orderId.localeCompare(b.u.orderId));
  if (!lista.length || new Set(lista.map(r => r.u.orderId)).size !== lista.length ||
    lista.some(r => r.registrato == null || r.prezzo == null || !Number.isFinite(r.registrato) ||
      !Number.isFinite(r.prezzo) || (statoVenditaConfermato(r.u.stato) && r.vendita == null))) {
    return { errore: "Verifica prezzi, costi e vendite confermate prima di simulare." };
  }
  const reali = lista.map(r => cent(r.registrato!));
  const oggi = reali.reduce((s,n) => s+n,0);
  const t = piano.totali.costi;
  if (oggi !== cent(t.reale)) return { errore: "I costi attribuiti differiscono dal reale del piano. Verifica costi diretti, provvigioni e costi comuni." };
  const gruppi = new Map<string, number>();
  for (const r of piano.costi) {
    if (!r.aFinire) continue;
    const k = r.voce?.figliaId ? "id:" + r.voce.figliaId : ip.criteri[r.categoria] ?? "attuale";
    gruppi.set(k, (gruppi.get(k) ?? 0) + cent(r.aFinire));
  }
  const basi = [...gruppi.values()];
  if (basi.some(n => !Number.isSafeInteger(n) || n < 0) || basi.reduce((s,n) => s+n,0) + oggi !== cent(t.stima))
    return { errore: "Il residuo delle voci non coincide con la stima finale." };
  const residuo = Math.round((cent(t.stima) - oggi) * (10000 + cent(ip.aumento)) / 10000);
  const importi = dividiAlCentesimo(residuo/100, basi);
  const costi = [...reali];
  for (const [i,k] of [...gruppi.keys()].entries()) {
    const pesi = lista.map(({u,c}) => k.startsWith("id:") ? Number(u.orderId === k.slice(3)) :
      k === "uguale" ? 1 : k === "mq" ? u.mq : k === "millesimi" ? u.millesimi :
      k === "prezzo" ? (u.rogito ?? u.trattato ?? u.listino) : c?.peso);
    if (pesi.some(n => n == null || !Number.isFinite(n) || n < 0 || (!k.startsWith("id:") && !n)) || !pesi.some(Boolean))
      return { errore: "Riparto non disponibile. Completa i dati per tutte le unità o verifica la commessa collegata." };
    // A pesi invariati, arrotonda una sola volta la parte comune cumulata.
    // Due riparti indipendenti sposterebbero centesimi fra unità anche dopo Ripristina.
    const comuni = lista.map(r => cent(r.c?.quotaComuni ?? 0));
    const cumulato = k === "attuale" ? comuni.reduce((s,n) => s+n,0) : 0;
    const quote = dividiAlCentesimo((cent(importi[i]) + cumulato) / 100, pesi as number[]);
    quote.forEach((q,j) => { costi[j] += cent(q) - (k === "attuale" ? comuni[j] : 0); });
  }
  const risultati = lista.map((r,i) => {
    const prezzo = cent(r.prezzo!);
    const base = Math.max(0, prezzo - cent(r.c?.varianti ?? 0));
    const ricavo = r.vendita != null ? prezzo : prezzo - Math.round(base * cent(ip.sconto) / 10000);
    const costo = costi[i];
    const minimo = costo > 0 && Number.isSafeInteger(costo * 10000)
      ? Math.ceil(costo * 10000 / (10000 - cent(ip.obiettivo))) / 100 : null;
    return { id: r.u.orderId, nome: r.u.sigla, ricavo: ricavo/100, costo: costo/100, margine: (ricavo-costo)/100, minimo };
  });
  const ricavo = risultati.reduce((s,r) => s+cent(r.ricavo),0);
  const costo = oggi + residuo;
  if (risultati.reduce((s,r) => s+cent(r.costo),0) !== costo) return { errore: "Riparto incompleto." };
  return { risultati, ricavo: ricavo/100, costo: costo/100, margine: (ricavo-costo)/100 };
}

// Stessa base del simulatore, senza sconti né maggiorazioni. Un errore non deve
// sostituire i costi specifici con una ripartizione indistinta del budget.
export function stimePerUnita(righe: RigaEconomica[], piano: Confronto, criteri: Record<string,Metodo>) {
  const sim = simulaMargini(righe,piano,{sconto:0,aumento:0,obiettivo:0,criteri});
  const quote = new Map(sim.risultati?.map(r => [r.id, r]));
  return {
    errore: sim.errore,
    righe: righe.map(r => {
      const q = quote.get(r.u.orderId);
      return {...r, stimato:q?.costo ?? null, margine:q?.margine ?? null};
    }),
  };
}

// Positivo = ancora da vendere, negativo = eccedenza sui ricavi necessari.
export function obiettivoResiduo(costo: number, obiettivo: number, confermato: number) {
  const base = cent(costo) * 10000;
  const divisore = 10000 - cent(obiettivo);
  if (!Number.isSafeInteger(base) || !Number.isSafeInteger(cent(confermato)) ||
      !Number.isFinite(divisore) || divisore <= 0 || divisore > 10000 || costo < 0) return null;
  return (Math.ceil(base / divisore) - cent(confermato)) / 100;
}
