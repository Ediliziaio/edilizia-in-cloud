/**
 * Rendiconti per committente: per ogni committente, cosa è già fatturato e cosa no.
 * Il rendiconto del periodo (SAL) diventa «fatturato» da trigger quando gli si collega una fattura valida:
 * qui si legge soltanto lo stato che già arriva con ogni rendiconto giornaliero.
 */
import type { RendicontoGiornaliero } from "@/lib/rendiconti/rendicontiGiornalieri";

export type Situazione = "bozza" | "da_sal" | "nel_sal" | "fatturato";
export const SITUAZIONI: Situazione[] = ["bozza", "da_sal", "nel_sal", "fatturato"];
/** Filtro dell'elenco: una situazione, «da_fatturare» (bozza + da SAL + nel SAL) o «validi» (tutti tranne gli annullati). */
export type FiltroFatturazione = Situazione | "da_fatturare" | "validi";

export function rispettaFatturazione(r: Pick<RendicontoGiornaliero, "stato" | "sal_id" | "sal_stato">, f: FiltroFatturazione): boolean {
  const s = situazioneFatturazione(r);
  if (!s) return false;
  if (f === "validi") return true;
  if (f === "da_fatturare") return s !== "fatturato";
  return s === f;
}

/** I campi che servono; `RendicontoAzienda` è assegnabile. */
export type RigaInput = Pick<RendicontoGiornaliero, "id" | "order_id" | "data" | "stato" | "totale" | "senza_prezzo" | "sal_id" | "sal_stato"> & {
  commessa_nome: string;
  commessa_codice: string | null;
  committente_id: string | null;
  committente_nome: string;
};

/** null = fuori dai conti (annullato). */
export function situazioneFatturazione(r: Pick<RigaInput, "stato" | "sal_id" | "sal_stato">): Situazione | null {
  if (r.stato === "annullato") return null;
  if (r.sal_stato === "fatturato") return "fatturato";
  if (r.stato === "bozza") return "bozza";
  if (!r.sal_id) return "da_sal";
  return "nel_sal";
}

export interface Conti {
  interventi: number;
  totale: number;
  senzaPrezzo: number;
  conteggi: Record<Situazione, number>;
  importi: Record<Situazione, number>;
  daFatturare: number;
  daFatturareN: number;
  fatturato: number;
  fatturatoN: number;
  /** 0-100 sul totale in euro (sui conteggi se il totale è zero). */
  percFatturata: number;
  primaData: string | null;
  ultimaData: string | null;
}

export interface RiepilogoCommessa extends Conti {
  orderId: string;
  nome: string;
  codice: string | null;
}

export interface RiepilogoCommittente extends Conti {
  /** Stessa chiave del filtro dell'elenco (`chiaveCommittente`): l'id del cliente, o `nome:<nome>` senza scheda. */
  chiave: string;
  committenteId: string | null;
  nome: string;
  commesse: RiepilogoCommessa[];
}

export const NOME_SENZA_COMMITTENTE = "Senza committente";

function vuoti(): Conti {
  return {
    interventi: 0, totale: 0, senzaPrezzo: 0,
    conteggi: { bozza: 0, da_sal: 0, nel_sal: 0, fatturato: 0 },
    importi: { bozza: 0, da_sal: 0, nel_sal: 0, fatturato: 0 },
    daFatturare: 0, daFatturareN: 0, fatturato: 0, fatturatoN: 0, percFatturata: 0, primaData: null, ultimaData: null,
  };
}

const arrotonda = (n: number) => Math.round(n * 100) / 100;

function somma(c: Conti, r: RigaInput, s: Situazione) {
  const t = Number(r.totale) || 0;
  c.interventi += 1;
  c.totale += t;
  c.senzaPrezzo += Number(r.senza_prezzo) || 0;
  c.conteggi[s] += 1;
  c.importi[s] += t;
  if (r.data) {
    if (!c.primaData || r.data < c.primaData) c.primaData = r.data;
    if (!c.ultimaData || r.data > c.ultimaData) c.ultimaData = r.data;
  }
}

function chiudi(c: Conti) {
  c.daFatturare = c.importi.bozza + c.importi.da_sal + c.importi.nel_sal;
  c.daFatturareN = c.conteggi.bozza + c.conteggi.da_sal + c.conteggi.nel_sal;
  c.fatturato = c.importi.fatturato;
  c.fatturatoN = c.conteggi.fatturato;
  c.totale = arrotonda(c.totale);
  for (const s of SITUAZIONI) c.importi[s] = arrotonda(c.importi[s]);
  c.daFatturare = arrotonda(c.daFatturare);
  c.fatturato = arrotonda(c.fatturato);
  // Per difetto: 99,6% resta 99%, perché «100%» deve voler dire che non c'è più niente da fatturare.
  // Il piccolo margine assorbe la virgola mobile (29 su 100 dava 28,999…→28).
  const perDifetto = (parte: number, tutto: number) => Math.min(100, Math.floor((parte * 100) / tutto + 1e-9));
  c.percFatturata = c.totale > 0 ? perDifetto(c.fatturato, c.totale)
    : c.interventi > 0 ? perDifetto(c.fatturatoN, c.interventi) : 0;
}

export function riepilogoPerCommittente(righe: RigaInput[]): RiepilogoCommittente[] {
  const gruppi = new Map<string, { chiave: string; id: string | null; nome: string; conti: Conti; commesse: Map<string, RiepilogoCommessa> }>();
  for (const r of righe) {
    const s = situazioneFatturazione(r);
    if (!s) continue;
    // Una commessa senza scheda cliente ma con un nome resta col suo nome, non finisce in «Senza committente».
    const nome = (r.committente_nome ?? "").trim() || NOME_SENZA_COMMITTENTE;
    const chiave = r.committente_id ?? `nome:${nome}`;
    let g = gruppi.get(chiave);
    if (!g) {
      g = { chiave, id: r.committente_id ?? null, nome, conti: vuoti(), commesse: new Map() };
      gruppi.set(chiave, g);
    }
    somma(g.conti, r, s);
    let c = g.commesse.get(r.order_id);
    if (!c) {
      c = { ...vuoti(), orderId: r.order_id, nome: r.commessa_nome, codice: r.commessa_codice };
      g.commesse.set(r.order_id, c);
    }
    somma(c, r, s);
  }
  const out: RiepilogoCommittente[] = [];
  for (const g of gruppi.values()) {
    const commesse = [...g.commesse.values()];
    commesse.forEach(chiudi);
    commesse.sort((a, b) => b.daFatturare - a.daFatturare || a.nome.localeCompare(b.nome, "it"));
    chiudi(g.conti);
    out.push({ ...g.conti, chiave: g.chiave, committenteId: g.id, nome: g.nome, commesse });
  }
  return out.sort((a, b) => b.daFatturare - a.daFatturare || a.nome.localeCompare(b.nome, "it"));
}

/** Somma dei committenti: la riga di totale in testa. */
export function totaleRiepilogo(committenti: RiepilogoCommittente[]): Conti {
  const t = vuoti();
  for (const c of committenti) {
    t.interventi += c.interventi; t.totale += c.totale; t.senzaPrezzo += c.senzaPrezzo;
    for (const s of SITUAZIONI) { t.conteggi[s] += c.conteggi[s]; t.importi[s] += c.importi[s]; }
    if (c.primaData && (!t.primaData || c.primaData < t.primaData)) t.primaData = c.primaData;
    if (c.ultimaData && (!t.ultimaData || c.ultimaData > t.ultimaData)) t.ultimaData = c.ultimaData;
  }
  chiudi(t);
  return t;
}
