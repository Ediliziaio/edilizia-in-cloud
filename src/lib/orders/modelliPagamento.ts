// src/lib/orders/modelliPagamento.ts
/**
 * Modelli di pagamento (07/10/2026): il piano rate di un'azienda in percentuali e momenti
 * d'incasso (la firma, l'inizio lavori, un SAL, la fine lavori…). Modulo puro: nessun React,
 * nessun Supabase. Gli stessi conti stanno in SQL (`rate_da_modello`): se cambi una regola qui,
 * cambiala anche là (la prova a secco della migrazione usa gli stessi numeri dei test).
 */
import type { Installment } from "@/lib/orderUtils";
import { EVENTI_RATA, type EventoRata } from "@/lib/orders/rateEventi";

/** «Quando la commessa arriva a…» dipende da uno stato scelto sulla singola rata: non è un evento da modello. */
// Dal 18/12/2026 il modello salva soglia («al 30% dei lavori») e fase: resta fuori solo lo stato della commessa.
const SOLO_COMMESSA = ["stato_commessa"] as const;
export type EventoModello = Exclude<EventoRata, typeof SOLO_COMMESSA[number]>;
export const EVENTI_MODELLO: readonly EventoModello[] = EVENTI_RATA
  .map((e) => e.value)
  .filter((v): v is EventoModello => !(SOLO_COMMESSA as readonly string[]).includes(v));

export type TipoRataModello = "deposit" | "balance";

/**
 * Come si calcola l'importo della rata (18/12/2026). Prima solo in percentuale; un'impresa che lavora
 * a misura chiedeva «libero, col rigo dell'importo»:
 *  · `percentuale` — una parte del totale IVA inclusa;
 *  · `importo` — una cifra fissa in euro, IVA inclusa («5.000 € alla firma»);
 *  · `misura` — si paga quello che misura il SAL: l'importo è una previsione (le rate a misura si
 *    dividono quello che le rate fisse lasciano);
 *  · `resto` — solo il saldo: tutto quello che manca al totale.
 */
export type BaseRataModello = "percentuale" | "importo" | "misura" | "resto";
export const BASI_RATA_MODELLO: readonly BaseRataModello[] = ["percentuale", "importo", "misura", "resto"];
/** I momenti in cui una rata «a misura» ha senso: c'è un SAL che misura. */
export const EVENTI_A_MISURA: readonly EventoModello[] = ["sal_numero", "sal_percentuale", "fase_completata"];
export const MAX_IMPORTO_RATA = 99_999_999.99;
export const MAX_NOME_FASE_RATA = 120;

export interface RataModello {
  nome: string;
  /** Percentuale sul totale IVA inclusa: da 0 (esclusa) a 100, al massimo due decimali. Zero se la base non è la percentuale. */
  percent: number;
  /** Assente = percentuale (i modelli salvati prima del 18/12/2026). */
  base?: BaseRataModello;
  /** Solo per la base `importo`: euro IVA inclusa. */
  importo?: number | null;
  /** Solo per «al raggiungimento di una percentuale di lavori»: la percentuale. */
  soglia?: number | null;
  /** Solo per «a completamento di una fase»: il nome della fase. */
  fase?: string | null;
  tipo: TipoRataModello;
  evento: EventoModello;
  /** Solo per l'evento «al SAL n°»: il numero del SAL. */
  numero: number | null;
  /** Giorni di anticipo dell'avviso «non hai ancora incassato». */
  preavviso: number;
}

export type OrigineModelloPagamento = "azienda" | "partenza";

export interface ModelloPagamento {
  /** uuid del modello dell'azienda; quelli di partenza non ancora suoi hanno «partenza:<chiave>». */
  id: string;
  origine: OrigineModelloPagamento;
  nome: string;
  descrizione: string;
  righe: RataModello[];
}

export const PREFISSO_PARTENZA_PAGAMENTO = "partenza:";
export const MAX_RATE_MODELLO = 12;
export const MAX_NOME_MODELLO_PAGAMENTO = 80;
export const MAX_NOME_RATA = 80;

export const eModelloPagamentoDiPartenza = (id: string): boolean => id.startsWith(PREFISSO_PARTENZA_PAGAMENTO);

const rata = (nome: string, percent: number, tipo: TipoRataModello, evento: EventoModello, numero: number | null = null): RataModello => ({
  nome, percent, tipo, evento, numero, preavviso: 7,
});

export interface ModelloPagamentoDiPartenza { chiave: string; nome: string; descrizione: string; righe: RataModello[] }

/** I modelli che un'azienda trova la prima volta: li fa suoi, e da lì li cambia, li toglie, ne aggiunge. */
export const MODELLI_PAGAMENTO_DI_PARTENZA: readonly ModelloPagamentoDiPartenza[] = [
  {
    chiave: "acconto-saldo", nome: "Acconto e saldo (30/70)", descrizione: "30% alla firma, il resto a fine lavori.",
    righe: [rata("Acconto alla firma", 30, "deposit", "firma_contratto"), rata("Saldo a fine lavori", 70, "balance", "fine_lavori")],
  },
  {
    chiave: "meta-meta", nome: "Metà e metà (50/50)", descrizione: "Metà alla firma, metà a fine lavori.",
    righe: [rata("Acconto alla firma", 50, "deposit", "firma_contratto"), rata("Saldo a fine lavori", 50, "balance", "fine_lavori")],
  },
  {
    chiave: "tre-rate", nome: "Tre rate con un SAL (30/40/30)", descrizione: "Acconto alla firma, un SAL a metà lavori, saldo a fine lavori.",
    righe: [
      rata("Acconto alla firma", 30, "deposit", "firma_contratto"),
      rata("SAL 1", 40, "deposit", "sal_numero", 1),
      rata("Saldo a fine lavori", 30, "balance", "fine_lavori"),
    ],
  },
  {
    chiave: "ristrutturazione-sal", nome: "Ristrutturazione a SAL", descrizione: "20% alla firma, tre SAL, saldo a fine lavori.",
    righe: [
      rata("Acconto alla firma", 20, "deposit", "firma_contratto"),
      rata("SAL 1", 25, "deposit", "sal_numero", 1),
      rata("SAL 2", 25, "deposit", "sal_numero", 2),
      rata("SAL 3", 20, "deposit", "sal_numero", 3),
      rata("Saldo a fine lavori", 10, "balance", "fine_lavori"),
    ],
  },
  {
    chiave: "serramenti", nome: "Serramenti: ordine, merce, posa", descrizione: "40% all'ordine, 40% all'arrivo della merce, il resto alla posa.",
    righe: [
      rata("Acconto all'ordine", 40, "deposit", "firma_contratto"),
      rata("All'arrivo della merce", 40, "deposit", "merce_magazzino"),
      rata("Saldo alla posa", 20, "balance", "data_posa"),
    ],
  },
  {
    chiave: "tutto-a-fine-lavori", nome: "Tutto a fine lavori", descrizione: "Un'unica rata, a fine lavori.",
    righe: [rata("Saldo a fine lavori", 100, "balance", "fine_lavori")],
  },
];

export function modelloPagamentoDiPartenza(m: ModelloPagamentoDiPartenza): ModelloPagamento {
  return {
    id: `${PREFISSO_PARTENZA_PAGAMENTO}${m.chiave}`, origine: "partenza", nome: m.nome, descrizione: m.descrizione,
    righe: m.righe.map((r) => ({ ...r })),
  };
}

/**
 * I modelli che si offrono: quelli dell'azienda se li ha già fatti suoi (anche se li ha tolti
 * tutti); finché non lo ha fatto, quelli di partenza, dopo gli eventuali modelli che ha già
 * salvato lei (senza ripetere quelli con lo stesso nome).
 */
export function modelliPagamentoDaOffrire(
  inizializzati: boolean,
  azienda: ReadonlyArray<ModelloPagamento>,
  partenza: ReadonlyArray<ModelloPagamentoDiPartenza> = MODELLI_PAGAMENTO_DI_PARTENZA,
): ModelloPagamento[] {
  if (inizializzati) return [...azienda];
  const nomi = new Set(azienda.map((m) => m.nome.trim().toLowerCase()));
  return [...azienda, ...partenza.filter((m) => !nomi.has(m.nome.trim().toLowerCase())).map(modelloPagamentoDiPartenza)];
}

/** Cosa si manda a inizializza_modelli_pagamento per darli all'azienda. */
export interface ModelloPagamentoPerServer { nome: string; descrizione: string; righe: RataModello[] }
export function modelliPagamentoPerInizializzare(
  partenza: ReadonlyArray<ModelloPagamentoDiPartenza> = MODELLI_PAGAMENTO_DI_PARTENZA,
): ModelloPagamentoPerServer[] {
  return partenza.map((m) => ({ nome: m.nome, descrizione: m.descrizione, righe: m.righe.map((r) => ({ ...r })) }));
}

/** Quanti modelli di partenza l'azienda non ha (più), per nome: serve a «Ripristina i predefiniti». */
export function modelliPagamentoMancanti(
  azienda: ReadonlyArray<ModelloPagamento>,
  partenza: ReadonlyArray<ModelloPagamentoDiPartenza> = MODELLI_PAGAMENTO_DI_PARTENZA,
): number {
  const nomi = new Set(azienda.map((m) => m.nome.trim().toLowerCase()));
  return partenza.filter((m) => !nomi.has(m.nome.trim().toLowerCase())).length;
}

// ── dalle due tabelle ai modelli ────────────────────────────────────────────
export interface RigaModelloPagamento { id: string; name: string; hint: string | null; position: number }
export interface RigaRataModelloPagamento {
  id: string; template_id: string; position: number; label: string; type: string;
  percent: number | string | null; trigger_evento: string; trigger_numero: number | null; giorni_preavviso: number;
  /** Colonne del 18/12/2026: assenti se la lettura arriva da un database più vecchio. */
  base?: string | null; importo?: number | string | null; trigger_soglia?: number | string | null; trigger_fase?: string | null;
}

export const baseRata = (v: unknown): BaseRataModello =>
  (BASI_RATA_MODELLO as readonly unknown[]).includes(v) ? (v as BaseRataModello) : "percentuale";

const eventoModello = (v: string): EventoModello => (EVENTI_MODELLO as readonly string[]).includes(v) ? (v as EventoModello) : "data_fissa";

export function assemblaModelliPagamento(
  modelli: ReadonlyArray<RigaModelloPagamento>,
  righe: ReadonlyArray<RigaRataModelloPagamento>,
): ModelloPagamento[] {
  const perPosizione = <T extends { position: number }>(a: T, b: T) => a.position - b.position;
  const perModello = new Map<string, RigaRataModelloPagamento[]>();
  for (const r of righe) perModello.set(r.template_id, [...(perModello.get(r.template_id) ?? []), r]);
  return [...modelli].sort(perPosizione).map((m): ModelloPagamento => ({
    id: m.id, origine: "azienda", nome: m.name, descrizione: m.hint ?? "",
    righe: [...(perModello.get(m.id) ?? [])].sort(perPosizione).map((r): RataModello => {
      const base = baseRata(r.base);
      const evento = eventoModello(r.trigger_evento);
      return {
        nome: r.label,
        percent: base === "percentuale" ? Number(r.percent) || 0 : 0,
        base,
        importo: base === "importo" ? Number(r.importo) || 0 : null,
        soglia: evento === "sal_percentuale" && r.trigger_soglia != null ? Number(r.trigger_soglia) || null : null,
        fase: evento === "fase_completata" ? r.trigger_fase ?? null : null,
        tipo: r.type === "balance" ? "balance" : "deposit",
        evento,
        numero: r.trigger_numero ?? null,
        preavviso: Number.isFinite(Number(r.giorni_preavviso)) ? Number(r.giorni_preavviso) : 7,
      };
    }),
  }));
}

// ── come si legge ───────────────────────────────────────────────────────────
const percentuale = (p: number): string => `${Number.isInteger(p) ? p : String(p).replace(".", ",")}%`;
const QUANDO: Record<Exclude<EventoRata, "stato_commessa">, string> = {
  data_fissa: "a una data da scegliere",
  firma_contratto: "alla firma del contratto",
  accettazione_preventivo: "all'accettazione del preventivo",
  merce_magazzino: "all'arrivo della merce",
  consegna_cantiere: "alla consegna in cantiere",
  inizio_lavori: "all'inizio dei lavori",
  data_posa: "alla posa",
  sal_numero: "al SAL",
  sal_percentuale: "al raggiungimento della percentuale di lavori",
  fase_completata: "a completamento della fase",
  fine_lavori: "a fine lavori",
  collaudo: "al collaudo",
  fattura_acconto: "alla fattura di acconto",
  fattura_saldo: "alla fattura di saldo",
};

/** «alla firma del contratto» · «al SAL n. 2» · «al 30% dei lavori» · «a completamento di: Strutture». */
export function quandoRata(evento: EventoModello, numero: number | null, soglia?: number | null, fase?: string | null): string {
  if (evento === "sal_numero") return numero ? `al SAL n. ${numero}` : "al SAL";
  if (evento === "sal_percentuale" && soglia) return `al ${percentuale(soglia)} dei lavori`;
  if (evento === "fase_completata" && fase?.trim()) return `a completamento di: ${fase.trim()}`;
  return QUANDO[evento];
}

/** Lo stesso, letto dalla rata intera. */
export const quandoRataModello = (r: Pick<RataModello, "evento" | "numero" | "soglia" | "fase">): string =>
  quandoRata(r.evento, r.numero, r.soglia, r.fase);

/** Come si legge il momento d'incasso di una rata qualsiasi, anche quelle che nei modelli non ci sono (lo stato della commessa). */
export function quandoSiIncassa(evento: string | null | undefined, numero: number | null | undefined): string {
  if (!evento || evento === "data_fissa") return "a una data precisa";
  if (evento === "stato_commessa") return "quando la commessa arriva allo stato scelto";
  if (Object.hasOwn(QUANDO, evento)) return quandoRata(evento as EventoModello, numero ?? null);
  return "a una data precisa";
}

const euro = (n: number): string =>
  // Raggruppamento sempre: il CLDR italiano scriverebbe «5000» ma «12.500» (vedi formatCurrency).
  `${new Intl.NumberFormat("it-IT", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2, useGrouping: "always" } as Intl.NumberFormatOptions).format(n)} €`;

/** Quanto vale la rata, senza il momento: «30%», «5.000 €», «a misura», «il resto». */
export function quantoRata(r: Pick<RataModello, "percent" | "base" | "importo">): string {
  switch (baseRata(r.base)) {
    case "importo": return euro(Number(r.importo) || 0);
    case "misura": return "a misura";
    case "resto": return "il resto";
    default: return percentuale(r.percent);
  }
}

/** «30% alla firma del contratto · a misura al SAL n. 1 · il resto a fine lavori». */
export function riepilogoModello(righe: ReadonlyArray<Pick<RataModello, "percent" | "evento" | "numero" | "base" | "importo" | "soglia" | "fase">>): string {
  return righe.map((r) => `${quantoRata(r)} ${quandoRataModello(r)}`).join(" · ");
}

// ── bozza e validazione (l'editor lavora su una bozza) ──────────────────────
export interface BozzaModelloPagamento { id: string | null; nome: string; descrizione: string; righe: RataModello[] }
export interface PayloadModelloPagamento { id: string | null; nome: string; descrizione: string | null; righe: RataModello[] }
export type EsitoBozzaPagamento = { ok: true; payload: PayloadModelloPagamento } | { ok: false; errore: string };

const arrotonda2 = (n: number): number => Math.round(n * 100) / 100;

export const bozzaPagamentoVuota = (): BozzaModelloPagamento => ({
  id: null, nome: "", descrizione: "",
  righe: [rata("Acconto", 30, "deposit", "firma_contratto"), rata("Saldo", 70, "balance", "fine_lavori")],
});

/** Duplicare un modello dà una bozza nuova, «Copia di …»; modificarlo ne tiene l'id. */
export function bozzaPagamentoDaModello(m: ModelloPagamento, comeCopia: boolean): BozzaModelloPagamento {
  return {
    id: comeCopia ? null : m.id,
    nome: comeCopia ? `Copia di ${m.nome}`.slice(0, MAX_NOME_MODELLO_PAGAMENTO) : m.nome,
    descrizione: m.descrizione,
    righe: m.righe.map((r) => ({ ...r })),
  };
}

/** Tutte le rate sono acconti, tranne l'ultima: è il saldo. «Il resto» vale solo per il saldo. */
export function normalizzaTipi(righe: ReadonlyArray<RataModello>): RataModello[] {
  return righe.map((r, i) => {
    const ultima = i === righe.length - 1;
    return {
      ...r,
      tipo: ultima ? "balance" : "deposit",
      ...(!ultima && r.base === "resto" ? { base: "percentuale" as const, percent: 0 } : {}),
    };
  });
}

/** La somma delle sole rate in percentuale (le altre non hanno una percentuale). */
export function sommaPercentuali(righe: ReadonlyArray<Pick<RataModello, "percent" | "base">>): number {
  return arrotonda2(righe.reduce((s, r) => s + (baseRata(r.base) === "percentuale" && Number.isFinite(r.percent) ? r.percent : 0), 0));
}

/** La somma delle rate a importo fisso, in euro. */
export function sommaImporti(righe: ReadonlyArray<Pick<RataModello, "base" | "importo">>): number {
  return arrotonda2(righe.reduce((s, r) => s + (baseRata(r.base) === "importo" ? Number(r.importo) || 0 : 0), 0));
}

/** Il modello è fatto solo di percentuali: allora devono fare 100, come sempre. */
export const soloPercentuali = (righe: ReadonlyArray<Pick<RataModello, "base">>): boolean =>
  righe.every((r) => baseRata(r.base) === "percentuale");

/**
 * Mette sull'ultima rata quello che manca. In un modello di sole percentuali, la percentuale che manca
 * a 100 (se si può: resta tra 0 e 100); altrimenti il saldo diventa «il resto».
 */
export function mettiIlResto(righe: ReadonlyArray<RataModello>): RataModello[] {
  if (righe.length === 0) return [];
  const ultimaI = righe.length - 1;
  if (soloPercentuali(righe)) {
    const resto = arrotonda2(100 - sommaPercentuali(righe.slice(0, -1)));
    if (resto <= 0 || resto > 100) return [...righe];
    return righe.map((r, i) => (i === ultimaI ? { ...r, percent: resto } : r));
  }
  if (righe.some((r) => baseRata(r.base) === "misura")) return [...righe];
  return righe.map((r, i) => (i === ultimaI ? { ...r, base: "resto" as const, percent: 0, importo: null } : r));
}

/** Una rata «al SAL» senza numero prende il primo libero. */
export function numeraSal(righe: ReadonlyArray<RataModello>): RataModello[] {
  const usati = new Set(righe.filter((r) => r.evento === "sal_numero" && r.numero).map((r) => r.numero));
  let prossimo = 1;
  return righe.map((r) => {
    if (r.evento !== "sal_numero" || r.numero) return r;
    while (usati.has(prossimo)) prossimo += 1;
    usati.add(prossimo);
    return { ...r, numero: prossimo };
  });
}

/**
 * Le regole del piano intero, le stesse di `salva_modello_pagamento` (migrazione 20291218120000):
 *  · le percentuali non superano mai 100;
 *  · di sole percentuali, fanno 100 (come prima);
 *  · con rate a misura o un saldo «il resto» e senza importi fissi, devono lasciare qualcosa (< 100);
 *  · «a misura» e «il resto» insieme no: chi prenderebbe il resto, il SAL o il saldo?
 * Con importi fissi il conto dipende dal totale della commessa: lo dice l'anteprima.
 */
export function controllaPiano(righe: ReadonlyArray<Pick<RataModello, "percent" | "base" | "importo">>): string | null {
  const somma = sommaPercentuali(righe);
  const testo = String(somma).replace(".", ",");
  const basi = righe.map((r) => baseRata(r.base));
  const misura = basi.includes("misura");
  const resto = basi.includes("resto");
  const importi = basi.includes("importo");
  if (misura && resto) return "Con rate a misura il saldo non può essere «il resto»: scrivi la sua percentuale o il suo importo.";
  if (somma - 100 > 0.01) return `Le percentuali fanno ${testo}: non possono superare 100.`;
  if (!misura && !resto && !importi && Math.abs(somma - 100) > 0.01) return `Le percentuali devono sommare 100: ora fanno ${testo}.`;
  if ((misura || resto) && !importi && 100 - somma <= 0.01) {
    return misura ? "Le rate fisse si prendono tutto: alle rate a misura non resta niente." : "Le altre rate fanno già 100%: al saldo non resta niente.";
  }
  return null;
}

export function validaBozzaPagamento(b: BozzaModelloPagamento): EsitoBozzaPagamento {
  const nome = b.nome.trim();
  if (!nome) return { ok: false, errore: "Dai un nome al modello." };
  if (nome.length > MAX_NOME_MODELLO_PAGAMENTO) return { ok: false, errore: `Il nome è troppo lungo (massimo ${MAX_NOME_MODELLO_PAGAMENTO} caratteri).` };
  if (b.righe.length === 0) return { ok: false, errore: "Un modello ha almeno una rata." };
  if (b.righe.length > MAX_RATE_MODELLO) return { ok: false, errore: `Troppe rate: al massimo ${MAX_RATE_MODELLO}.` };
  const righe = normalizzaTipi(b.righe).map((r): RataModello => {
    const base = baseRata(r.base);
    return {
      ...r, base, nome: r.nome.trim(),
      percent: base === "percentuale" ? arrotonda2(r.percent) : 0,
      importo: base === "importo" ? arrotonda2(Number(r.importo) || 0) : null,
      numero: r.evento === "sal_numero" ? r.numero : null,
      soglia: r.evento === "sal_percentuale" ? (r.soglia == null ? null : arrotonda2(r.soglia)) : null,
      fase: r.evento === "fase_completata" ? (r.fase ?? "").trim() || null : null,
    };
  });
  for (const [i, r] of righe.entries()) {
    const n = i + 1;
    if (!EVENTI_MODELLO.includes(r.evento)) return { ok: false, errore: `Scegli un evento supportato per la rata ${n}.` };
    if (!r.nome || r.nome.length > MAX_NOME_RATA) return { ok: false, errore: `Dai un nome alla rata ${n} (massimo ${MAX_NOME_RATA} caratteri).` };
    if (r.base === "percentuale" && !(r.percent > 0 && r.percent <= 100)) return { ok: false, errore: `La percentuale della rata ${n} va da 0 a 100.` };
    if (r.base === "importo" && !(r.importo! > 0 && r.importo! <= MAX_IMPORTO_RATA)) return { ok: false, errore: `Scrivi l'importo della rata ${n}, in euro.` };
    if (r.base === "misura" && !EVENTI_A_MISURA.includes(r.evento)) {
      return { ok: false, errore: `La rata ${n} è a misura: si paga a un SAL, al raggiungimento di una percentuale di lavori o a completamento di una fase.` };
    }
    if (!Number.isInteger(r.preavviso) || r.preavviso < 0 || r.preavviso > 90) return { ok: false, errore: `Il preavviso della rata ${n} va da 0 a 90 giorni.` };
    if (r.evento === "sal_numero" && !(r.numero && Number.isInteger(r.numero) && r.numero >= 1 && r.numero <= 99)) {
      return { ok: false, errore: `Scrivi quale SAL è la rata ${n} (da 1 a 99).` };
    }
    if (r.evento === "sal_percentuale" && !(r.soglia! > 0 && r.soglia! <= 100)) {
      return { ok: false, errore: `Scrivi a che percentuale di lavori scatta la rata ${n} (da 0 a 100).` };
    }
    if (r.evento === "fase_completata" && (!r.fase || r.fase.length > MAX_NOME_FASE_RATA)) {
      return { ok: false, errore: `Scrivi quale fase deve essere finita per la rata ${n}.` };
    }
  }
  const sal = righe.filter((r) => r.evento === "sal_numero").map((r) => r.numero);
  if (new Set(sal).size !== sal.length) return { ok: false, errore: "Due rate sono lo stesso SAL: ogni SAL ha la sua rata." };
  const errore = controllaPiano(righe);
  if (errore) return { ok: false, errore };
  return { ok: true, payload: { id: b.id, nome, descrizione: b.descrizione.trim() || null, righe } };
}

// ── dal modello alle rate ───────────────────────────────────────────────────
const centesimi = (euro: number): number => Math.round((Number.isFinite(euro) ? euro : 0) * 100);

/** La quota di un totale (in centesimi) per una percentuale con al massimo due decimali, in centesimi interi. */
function quotaCentesimi(totaleCentesimi: number, percent: number): number {
  return Math.round((totaleCentesimi * Math.round(percent * 100)) / 10000);
}

/** `n` parti quasi uguali di `totale` centesimi: le prime prendono il centesimo in più. */
function partiUguali(totale: number, n: number): number[] {
  if (n <= 0) return [];
  const t = Math.max(0, totale);
  const base = Math.floor(t / n);
  return Array.from({ length: n }, (_, i) => base + (i < t - base * n ? 1 : 0));
}

/**
 * Dal modello e dal totale IVA inclusa alle rate della commessa (stesso conto di `rate_da_modello`
 * in SQL, migrazione 20291218120000):
 *  · una rata in percentuale è la sua quota arrotondata al centesimo; un importo fisso è sé stesso;
 *  · le rate a misura si dividono in parti uguali quello che le rate fisse lasciano, e restano
 *    «da misurare»: è una previsione finché il verbale SAL non dice l'importo;
 *  · il saldo «il resto» — e, in un modello di sole percentuali, il saldo — prende quello che manca,
 *    così la somma torna al totale.
 * La percentuale resta sulla rata: serve al modulo di nuova commessa per ricalcolare se cambia il totale.
 */
export function rateDaModello(modello: Pick<ModelloPagamento, "righe">, totaleLordo: number): Installment[] {
  const totaleC = Math.max(0, centesimi(totaleLordo));
  const righe = modello.righe;
  const n = righe.length;
  const soloPerc = soloPercentuali(righe);
  const fisso = (r: RataModello): number =>
    baseRata(r.base) === "importo" ? Math.max(0, centesimi(Number(r.importo) || 0)) : quotaCentesimi(totaleC, r.percent);
  // Chi prende il resto: il saldo «il resto», o l'ultima rata di un modello di sole percentuali.
  const prendeIlResto = (i: number) => i === n - 1 && (baseRata(righe[i].base) === "resto" || soloPerc);
  const importiC = righe.map((r, i) => (prendeIlResto(i) || baseRata(r.base) === "misura" ? 0 : fisso(r)));
  const fissiC = importiC.reduce((s, c) => s + c, 0);
  const aMisura = righe.map((r, i) => (baseRata(r.base) === "misura" ? i : -1)).filter((i) => i >= 0);
  partiUguali(totaleC - fissiC, aMisura.length).forEach((c, k) => { importiC[aMisura[k]] = c; });
  if (n > 0 && prendeIlResto(n - 1)) importiC[n - 1] = Math.max(0, totaleC - importiC.slice(0, -1).reduce((s, c) => s + c, 0));
  return righe.map((r, i): Installment => {
    const base = baseRata(r.base);
    return {
      position: i,
      label: r.nome,
      type: r.tipo,
      amount: importiC[i] / 100,
      is_paid: false,
      trigger_evento: r.evento,
      trigger_numero: r.evento === "sal_numero" ? r.numero : null,
      trigger_soglia: r.evento === "sal_percentuale" ? r.soglia ?? null : null,
      trigger_fase: r.evento === "fase_completata" ? r.fase ?? null : null,
      importo_da_misurare: base === "misura",
      giorni_preavviso: r.preavviso,
      percent: base === "percentuale" ? r.percent : null,
    };
  });
}

/**
 * Cambia il totale: le rate che vengono da un modello in percentuale seguono. Quelle a importo fisso o
 * scritte a mano non si toccano, e il saldo lo ricalcola già il modulo (totale meno le altre). Le rate
 * a misura non ancora incassate si ridividono quello che le altre lasciano (il saldo in percentuale
 * conta la sua quota): sono una previsione, e la previsione segue il totale.
 */
export function ricalcolaRatePercentuali(rate: ReadonlyArray<Installment>, totaleLordo: number): Installment[] {
  const totaleC = Math.max(0, centesimi(totaleLordo));
  const nuove = rate.map((r) => {
    if (r.type === "balance" || r.percent == null || r.is_paid) return r;
    const amount = quotaCentesimi(totaleC, r.percent) / 100;
    return amount === r.amount ? r : { ...r, amount };
  });
  const daMisurare = nuove.map((r, i) => (r.importo_da_misurare && !r.is_paid && r.type !== "balance" ? i : -1)).filter((i) => i >= 0);
  const saldo = nuove.find((r) => r.type === "balance");
  // Il saldo conta la sua quota se è in percentuale, il suo importo se è fisso.
  if (!daMisurare.length || !saldo) return nuove;
  const altriC = nuove.reduce((s, r, i) => {
    if (daMisurare.includes(i)) return s;
    if (r === saldo && saldo.percent != null) return s + quotaCentesimi(totaleC, saldo.percent);
    return s + centesimi(Number(r.amount) || 0);
  }, 0);
  const parti = partiUguali(totaleC - altriC, daMisurare.length);
  return nuove.map((r, i) => {
    const k = daMisurare.indexOf(i);
    if (k < 0) return r;
    const amount = parti[k] / 100;
    return amount === r.amount ? r : { ...r, amount };
  });
}

// ── «Cambia il piano» dalla commessa ────────────────────────────────────────
export interface EsitoCambioPiano { ok: boolean; motivo: string | null }

/**
 * Il piano di una commessa si può rifare da un modello solo finché non ha incassi, fatture o SAL
 * legati alle rate: sostituirlo li perderebbe. (Per tutto il resto c'è «Modifica» sulla commessa.)
 */
export function puoCambiarePiano(
  rate: ReadonlyArray<Pick<Installment, "id" | "is_paid" | "documento_fiscale_id">>,
  rateConSal: ReadonlySet<string>,
): EsitoCambioPiano {
  if (rate.some((r) => r.is_paid)) return { ok: false, motivo: "Ci sono rate già incassate: il piano non si rifà." };
  if (rate.some((r) => r.documento_fiscale_id)) return { ok: false, motivo: "Una rata ha già la sua fattura: il piano non si rifà." };
  if (rate.some((r) => r.id && rateConSal.has(r.id))) return { ok: false, motivo: "Un SAL è già legato a una rata: il piano non si rifà." };
  return { ok: true, motivo: null };
}

export interface SaldoDaAllineare { id: string; label: string; salvato: number; calcolato: number }

/**
 * Il saldo mostrato è sempre «totale con IVA meno le altre rate» (e meno il costo della finanziaria),
 * ma nel database resta l'importo salvato: le previsioni di cassa e gli avvisi leggono quello. Se
 * non coincidono (62 commesse su 82 il 07/10/2026, quando questo piano è stato scritto), si propone di allinearlo.
 */
export function saldoDaAllineare(
  rate: ReadonlyArray<Installment>,
  totaleLordo: number,
  costoFinanziaria = 0,
): SaldoDaAllineare | null {
  const saldi = rate.filter((r) => r.type === "balance");
  if (saldi.length === 0 || totaleLordo <= 0) return null;
  const finale = saldi.reduce((a, b) => (b.position > a.position ? b : a));
  if (!finale.id || finale.is_paid) return null;
  const altre = rate.filter((r) => r !== finale).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const calcolato = Math.max(0, arrotonda2(totaleLordo - altre - costoFinanziaria));
  const salvato = arrotonda2(Number(finale.amount) || 0);
  if (Math.abs(salvato - calcolato) <= 1) return null;
  return { id: finale.id, label: finale.label, salvato, calcolato };
}

/** La rata nel formato di order_rate_sostituisci. */
export function rataPerServer(r: Installment): Record<string, unknown> {
  return {
    // Con l'id la rata esistente si aggiorna al suo posto e tiene i suoi legami (fattura, SAL); senza, il piano si riscrive.
    ...(r.id ? { id: r.id } : {}),
    position: r.position, label: r.label, type: r.type, amount: r.amount, is_paid: r.is_paid,
    paid_date: r.paid_date ?? null, expected_date: r.expected_date ?? null,
    trigger_evento: r.trigger_evento || "data_fissa", trigger_status_id: r.trigger_status_id ?? null,
    trigger_numero: r.trigger_numero ?? null, giorni_preavviso: r.giorni_preavviso ?? 7,
    // order_rate_sostituisci riscrive ogni campo: quelli che mancano tornano al default (15/11/2026).
    // Prima «Imposta la rata» e «Allinea il saldo» toglievano a tutte le rate termine di pagamento,
    // soglia «al X% dei lavori», fase e «a misura».
    trigger_soglia: r.trigger_soglia ?? null, trigger_fase: r.trigger_fase ?? null,
    termine_giorni: r.termine_giorni ?? 0, termine_fine_mese: r.termine_fine_mese ?? false,
    importo_da_misurare: r.importo_da_misurare ?? false,
  };
}
