/** Movimenti letti da un estratto conto: normalizzazione e quadratura coi saldi, senza AI (25/12/2026). */
import { num } from "./controlliDocumento.ts";

type Dati = Record<string, unknown>;
export interface MovimentoLetto { date: string; description: string; amount: number }

export interface QuadraturaEstratto {
  saldo_iniziale: number;
  saldo_finale: number;
  /** Quanto manca ai movimenti letti per arrivare al saldo finale. Zero = tornano. */
  differenza: number;
  quadra: boolean;
  /** Un solo movimento che, col segno opposto, farebbe tornare i conti. */
  segno_da_controllare: MovimentoLetto | null;
}

function dataVera(v: unknown): string | null {
  const s = String(v ?? "").trim().slice(0, 10);
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const it = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/);
  if (!iso && !it) return null;
  const data = iso ? s : `${it![3].length === 2 ? `20${it![3]}` : it![3]}-${it![2].padStart(2, "0")}-${it![1].padStart(2, "0")}`;
  const d = new Date(`${data}T00:00:00Z`);
  // «31/02» diventerebbe marzo: non è una data letta bene.
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === data ? data : null;
}

/** «1.234,56-» è un'uscita: molte banche scrivono il segno in fondo. */
export function importoBanca(v: unknown): number | null {
  if (typeof v !== "string") return num(v);
  const s = v.replace(/(?:EUR|€|\s)/gi, "").replace(/[−–]/g, "-").replace(/^\+/, "");
  return num(/^[^-].*-$/.test(s) ? `-${s.slice(0, -1)}` : s.replace(/\+$/, ""));
}

export function movimentiLetti(righe: Dati[]): { movimenti: MovimentoLetto[]; scartate: number } {
  const movimenti: MovimentoLetto[] = [];
  let scartate = 0;
  for (const r of righe) {
    const date = dataVera(r.date ?? r.data);
    const amount = importoBanca(r.amount ?? r.importo);
    if (amount === 0) continue; // Una riga a zero non è un movimento, e non è un errore di lettura.
    if (!date || amount === null) { scartate++; continue; }
    movimenti.push({ date, amount, description: String(r.description ?? r.causale ?? r.descrizione ?? "Movimento").slice(0, 300) });
  }
  return { movimenti, scartate };
}

export function quadraturaEstratto(blocchi: Dati[], movimenti: MovimentoLetto[]): QuadraturaEstratto | null {
  const iniziale = blocchi.map((b) => importoBanca(b.saldo_iniziale)).find((v) => v !== null) ?? null;
  const finale = [...blocchi].reverse().map((b) => importoBanca(b.saldo_finale)).find((v) => v !== null) ?? null;
  if (iniziale === null || finale === null) return null;
  const centesimi = (n: number) => Math.round(n * 100);
  const manca = centesimi(finale) - centesimi(iniziale) - movimenti.reduce((s, m) => s + centesimi(m.amount), 0);
  const sospetti = manca === 0 ? [] : movimenti.filter((m) => centesimi(m.amount) * -2 === manca);
  return {
    saldo_iniziale: iniziale, saldo_finale: finale, differenza: manca / 100, quadra: manca === 0,
    segno_da_controllare: sospetti.length === 1 ? sospetti[0] : null,
  };
}
