/**
 * Il piano di pagamento del PREVENTIVO (26/10/2026).
 *
 * Fino a oggi, nei preventivatori edili, «come paga il cliente» era una frase scritta una volta sola nel modello
 * dell'azienda (`payment_terms_text`): uguale per tutti i preventivi, senza importi, e un'azienda che non l'aveva
 * scritta mandava preventivi senza pagamenti. Ora il piano si decide sul singolo preventivo, in due modi:
 *
 *   · «rate»: le rate ai momenti del lavoro (alla firma, all'inizio, a fine lavori…);
 *   · «sal»:  le rate agli stati avanzamento lavori (SAL 1, SAL 2…), come si usa nei lavori lunghi.
 *
 * Le righe sono le stesse dei modelli di pagamento delle commesse (lib/orders/modelliPagamento): un preventivo
 * accettato diventa una commessa con quelle rate, senza riscriverle. Il piano si salva COPIATO sul preventivo, non
 * come rimando al modello: il modello cambia, il preventivo già mandato al cliente no.
 *
 * Modulo puro: niente React, niente Supabase. Gli importi li calcola solo questa funzione, per schermate e PDF.
 */
import { EVENTI_RATA, type EventoRata } from "@/lib/orders/rateEventi";
import { testoTermine } from "@/lib/terminiPagamento";
import type { ModelloPagamento, RataModello } from "@/lib/orders/modelliPagamento";

export type ModoPagamento = "rate" | "sal";

/** Gli eventi che una rata di un preventivo può avere: quelli del cantiere, non lo stato di una commessa che non esiste ancora. */
export type EventoRataPreventivo = Exclude<EventoRata, "stato_commessa">;

export interface RataPreventivo {
  nome: string;
  /** Percentuale sul totale IVA inclusa: da 0 a 100, due decimali. Zero per una rata a misura. */
  percent: number;
  evento: EventoRataPreventivo;
  /** Solo per «al SAL numero…»: il numero del SAL. */
  numero: number | null;
  /**
   * Rata pagata sull'avanzamento misurato (11/11/2026): al preventivo l'importo non si conosce,
   * lo dirà il SAL. Il piano allora non fa 100% di rate fisse: quello che resta è la quota che
   * le rate a misura si divideranno.
   */
  aMisura?: boolean;
  /** Termine di pagamento: giorni data fattura, e se si va a fine mese. */
  termineGiorni?: number;
  termineFineMese?: boolean;
}

/**
 * La ritenuta di garanzia (15/11/2026): non è una rata, è una trattenuta sui pagamenti che torna allo svincolo.
 * Passa alla commessa (orders.ritenuta_garanzia) e da lì al certificato di ogni SAL.
 */
export interface RitenutaPiano {
  /** Percentuale sull'imponibile, da 0,01 a 100. */
  percentuale: number;
  svincolo: "collaudo" | "mesi";
  /** Mesi dopo la fine lavori, se lo svincolo non è al collaudo. */
  mesi: number;
}

export interface PianoPagamento {
  modo: ModoPagamento;
  righe: RataPreventivo[];
  /** Una frase in più sotto la tabella (bonifico, banca, tempi). */
  note: string | null;
  ritenuta?: RitenutaPiano | null;
}

/** La ritenuta del piano, se è scritta bene; altrimenti nessuna. */
export function leggiRitenutaPiano(raw: unknown): RitenutaPiano | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const pct = arrotonda2(Number(String(r.percentuale ?? "").replace(",", ".")));
  if (!(pct > 0) || pct > 100) return null;
  const mesi = Math.trunc(Number(r.mesi));
  return { percentuale: pct, svincolo: r.svincolo === "mesi" ? "mesi" : "collaudo", mesi: Number.isFinite(mesi) && mesi > 0 ? limita(mesi, 1, 60) : 12 };
}

/** La frase per il PDF del preventivo: le rate sono al netto della ritenuta, che torna allo svincolo. */
export function testoRitenutaPiano(r: RitenutaPiano | null | undefined): string | null {
  if (!r) return null;
  const pct = r.percentuale.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  const quando = r.svincolo === "mesi" ? `${r.mesi} mesi dopo la fine dei lavori` : "al collaudo";
  return `Su ogni SAL si trattiene il ${pct}% dell'imponibile a garanzia, restituito ${quando}.`;
}

export const MAX_RATE_PIANO = 12;
export const MAX_NOME_RATA_PIANO = 80;
const EVENTI_VALIDI = new Set<string>(EVENTI_RATA.map((e) => e.value).filter((v) => v !== "stato_commessa"));

const arrotonda2 = (n: number) => Math.round(n * 100) / 100;
const limita = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

/** Il piano com'è salvato sul preventivo. Difensivo: dal database può arrivare qualunque cosa. */
export function leggiPianoPagamento(raw: unknown): PianoPagamento | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.righe)) return null;
  const modo: ModoPagamento = r.modo === "sal" ? "sal" : "rate";
  const righe = r.righe
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .slice(0, MAX_RATE_PIANO)
    .map((x): RataPreventivo => {
      const evento = typeof x.evento === "string" && EVENTI_VALIDI.has(x.evento) ? (x.evento as EventoRataPreventivo) : "data_fissa";
      const numero = Number(x.numero);
      const giorni = Math.trunc(Number(x.termineGiorni));
      return {
        nome: String(x.nome ?? "").trim().slice(0, MAX_NOME_RATA_PIANO) || "Rata",
        percent: arrotonda2(limita(Number(x.percent) || 0, 0, 100)),
        evento,
        numero: evento === "sal_numero" && Number.isFinite(numero) && numero > 0 ? Math.round(numero) : null,
        ...(x.aMisura === true ? { aMisura: true } : {}),
        ...(Number.isFinite(giorni) && giorni > 0 ? { termineGiorni: limita(giorni, 0, 365) } : {}),
        ...(x.termineFineMese === true ? { termineFineMese: true } : {}),
      };
    });
  if (righe.length === 0) return null;
  const note = typeof r.note === "string" && r.note.trim() ? r.note.trim() : null;
  const ritenuta = leggiRitenutaPiano(r.ritenuta);
  return { modo, righe, note, ...(ritenuta ? { ritenuta } : {}) };
}

/** La somma delle percentuali, arrotondata: un piano vale solo se fa 100. */
export function totalePercentuali(righe: readonly RataPreventivo[]): number {
  return arrotonda2(righe.reduce((s, r) => s + (Number(r.percent) || 0), 0));
}

/** La quota del prezzo che resta alle rate a misura: 100 meno le percentuali fisse. */
export function quotaAMisura(piano: PianoPagamento | null | undefined): number {
  if (!piano) return 0;
  return piano.righe.some((r) => r.aMisura) ? arrotonda2(Math.max(0, 100 - totalePercentuali(piano.righe))) : 0;
}

/**
 * Un piano vale se copre tutto il prezzo. Con le rate a misura (11/11/2026) le percentuali fisse
 * non devono fare 100: devono stare sotto, e quello che resta è la quota che i SAL si dividono.
 */
export function pianoCompleto(piano: PianoPagamento | null | undefined): boolean {
  if (!piano || piano.righe.length === 0) return false;
  const somma = totalePercentuali(piano.righe);
  if (piano.righe.some((r) => r.aMisura)) return somma <= 100.005 && 100 - somma > 0.005;
  return Math.abs(somma - 100) < 0.005;
}

export interface RataConImporto extends RataPreventivo {
  importo: number;
  /** Per una rata a misura: l'importo è la quota che le toccherebbe, non una cifra del contratto. */
  previsione?: boolean;
}

/**
 * Le rate con gli importi sul totale IVA inclusa. L'ultima assorbe l'arrotondamento, così la somma delle rate fa
 * esattamente il totale: al cliente non torna mai un centesimo in meno o in più del prezzo scritto sopra.
 */
export function rateConImporti(piano: PianoPagamento | null | undefined, totale: number): RataConImporto[] {
  if (!piano || piano.righe.length === 0) return [];
  const base = Math.max(0, Number(totale) || 0);
  // Le rate a misura si dividono quello che resta: è una previsione, non una cifra del contratto.
  const aMisura = piano.righe.filter((r) => r.aMisura).length;
  const quota = quotaAMisura(piano);
  const perAMisura = aMisura > 0 ? arrotonda2((base * quota) / 100 / aMisura) : 0;
  const righe: RataConImporto[] = piano.righe.map((r) => r.aMisura
    ? { ...r, importo: perAMisura, previsione: true }
    : { ...r, importo: arrotonda2((base * (Number(r.percent) || 0)) / 100) });
  if (base > 0 && !aMisura) {
    const somma = arrotonda2(righe.reduce((s, r) => s + r.importo, 0));
    const scarto = arrotonda2(base - somma);
    // Solo se il piano copre tutto il prezzo: un piano incompleto non si "aggiusta" di nascosto.
    if (scarto !== 0 && pianoCompleto(piano)) {
      const ultima = righe[righe.length - 1];
      righe[righe.length - 1] = { ...ultima, importo: arrotonda2(ultima.importo + scarto) };
    }
  }
  return righe;
}

/** «Alla firma del contratto», «Al SAL 2»: come si legge la riga nel preventivo e nel PDF. */
export function quandoSiPaga(rata: Pick<RataPreventivo, "evento" | "numero">): string {
  if (rata.evento === "sal_numero") return rata.numero ? `Al SAL ${rata.numero}` : "Al SAL";
  return EVENTI_RATA.find((e) => e.value === rata.evento)?.label ?? "A una data precisa";
}

/** «, pagamento a 60 giorni data fattura fine mese»: la coda della riga, vuota se è a vista. */
export function terminePiano(rata: Pick<RataPreventivo, "termineGiorni" | "termineFineMese">): string {
  const giorni = rata.termineGiorni ?? 0;
  if (!giorni && !rata.termineFineMese) return "";
  return testoTermine(giorni, rata.termineFineMese === true);
}

/**
 * Un modello di pagamento dell'azienda diventa il piano di questo preventivo (copiato, non collegato).
 * Dal 18/12/2026 il modello ha anche importi fissi, rate a misura e il saldo «il resto». Questo piano
 * ragiona in percentuali: un importo fisso diventa la sua percentuale del totale del preventivo (se il
 * totale si sa), una rata a misura resta a misura, «il resto» è quello che manca a 100.
 */
export function pianoDaModello(modello: Pick<ModelloPagamento, "righe">, totale = 0): PianoPagamento {
  const scelte = modello.righe.slice(0, MAX_RATE_PIANO);
  const base = Math.max(0, Number(totale) || 0);
  const percentuale = (r: RataModello): number => {
    if (r.base === "importo") return base > 0 ? arrotonda2(limita(((Number(r.importo) || 0) / base) * 100, 0, 100)) : 0;
    if (r.base === "misura" || r.base === "resto") return 0;
    return arrotonda2(limita(Number(r.percent) || 0, 0, 100));
  };
  const fisse = arrotonda2(scelte.reduce((s, r) => s + percentuale(r), 0));
  const righe: RataPreventivo[] = scelte.map((r: RataModello) => ({
    nome: r.nome,
    percent: r.base === "resto" ? arrotonda2(Math.max(0, 100 - fisse)) : percentuale(r),
    evento: (EVENTI_VALIDI.has(r.evento) ? r.evento : "data_fissa") as EventoRataPreventivo,
    numero: r.evento === "sal_numero" ? (r.numero ?? 1) : null,
    ...(r.base === "misura" ? { aMisura: true } : {}),
  }));
  const modo: ModoPagamento = righe.some((r) => r.evento === "sal_numero") ? "sal" : "rate";
  return { modo, righe, note: null };
}

/** Il piano di partenza quando non c'è niente: acconto alla firma e saldo a fine lavori. */
export function pianoRateDiPartenza(): PianoPagamento {
  return {
    modo: "rate",
    righe: [
      { nome: "Acconto alla firma", percent: 30, evento: "firma_contratto", numero: null },
      { nome: "Saldo a fine lavori", percent: 70, evento: "fine_lavori", numero: null },
    ],
    note: null,
  };
}

/**
 * Un piano a SAL con l'acconto e il saldo: l'acconto alla firma, i SAL in parti uguali, il saldo a fine lavori.
 * I decimali vanno sull'ultimo SAL, così la somma fa 100 esatto.
 */
export function pianoSalDiPartenza(quantiSal = 3, accontoPct = 20, saldoPct = 10): PianoPagamento {
  const sal = limita(Math.round(quantiSal) || 1, 1, MAX_RATE_PIANO - 2);
  const acconto = arrotonda2(limita(accontoPct, 0, 100));
  const saldo = arrotonda2(limita(saldoPct, 0, 100 - acconto));
  const perSal = arrotonda2((100 - acconto - saldo) / sal);
  const righe: RataPreventivo[] = [
    { nome: "Acconto alla firma", percent: acconto, evento: "firma_contratto", numero: null },
    ...Array.from({ length: sal }, (_, i) => ({
      nome: `SAL ${i + 1}`, percent: perSal, evento: "sal_numero" as const, numero: i + 1,
    })),
    { nome: "Saldo a fine lavori", percent: saldo, evento: "fine_lavori" as const, numero: null },
  ];
  const scarto = arrotonda2(100 - totalePercentuali(righe));
  if (scarto !== 0) righe[sal].percent = arrotonda2(righe[sal].percent + scarto);
  return { modo: "sal", righe, note: null };
}

/** Un punto di partenza pronto: come si paga di solito quel tipo di lavoro. */
export interface PianoDiPartenza { chiave: string; nome: string; descrizione: string; piano: PianoPagamento }

const rata = (nome: string, percent: number, evento: EventoRataPreventivo, numero: number | null = null): RataPreventivo =>
  ({ nome, percent, evento, numero });

/**
 * I modi di pagare che si usano davvero in cantiere. Non sono regole: sono il punto da cui partire, poi si cambiano
 * nomi, percentuali e momenti. L'ordine in cui si offrono lo decide il mestiere (vedi `partenzeDelModulo`).
 */
export const PIANI_DI_PARTENZA: readonly PianoDiPartenza[] = [
  {
    chiave: "acconto-saldo", nome: "Acconto e saldo", descrizione: "30% alla firma, il resto a fine lavori.",
    piano: { modo: "rate", righe: [rata("Acconto alla firma", 30, "firma_contratto"), rata("Saldo a fine lavori", 70, "fine_lavori")], note: null },
  },
  {
    chiave: "firma-merce-saldo", nome: "Firma, merce e saldo", descrizione: "Per i lavori con materiale da ordinare: 30% alla firma, 40% all'arrivo della merce, saldo a fine lavori.",
    piano: { modo: "rate", righe: [
      rata("Acconto alla firma", 30, "firma_contratto"),
      rata("All'arrivo della merce", 40, "merce_magazzino"),
      rata("Saldo a fine lavori", 30, "fine_lavori"),
    ], note: null },
  },
  {
    chiave: "firma-inizio-merce-saldo", nome: "Firma, inizio, merce e saldo", descrizione: "Quattro passaggi: firma, partenza del cantiere, arrivo della merce e saldo.",
    piano: { modo: "rate", righe: [
      rata("Acconto alla firma", 20, "firma_contratto"),
      rata("All'inizio dei lavori", 30, "inizio_lavori"),
      rata("All'arrivo della merce", 30, "merce_magazzino"),
      rata("Saldo a fine lavori", 20, "fine_lavori"),
    ], note: null },
  },
  {
    chiave: "acconto-sal-saldo", nome: "Acconto e SAL", descrizione: "Per i lavori lunghi: acconto alla firma, tre stati avanzamento, saldo a fine lavori.",
    piano: pianoSalDiPartenza(3, 20, 10),
  },
];

/**
 * I punti di partenza nell'ordine giusto per il mestiere: dove si ordina materiale si parte dalla merce, nei lavori
 * lunghi dai SAL. Il primo è quello consigliato; ci sono tutti, perché il modo lo decide chi vende.
 */
export function partenzeDelModulo(modulo: string | null | undefined): PianoDiPartenza[] {
  const ordine: Record<string, readonly string[]> = {
    ristrutturazione: ["acconto-sal-saldo", "firma-merce-saldo", "acconto-saldo", "firma-inizio-merce-saldo"],
    piscine: ["acconto-sal-saldo", "firma-inizio-merce-saldo", "firma-merce-saldo", "acconto-saldo"],
    tetti: ["acconto-sal-saldo", "firma-merce-saldo", "acconto-saldo", "firma-inizio-merce-saldo"],
    bagni: ["firma-merce-saldo", "acconto-saldo", "acconto-sal-saldo", "firma-inizio-merce-saldo"],
    climatizzazione: ["firma-merce-saldo", "acconto-saldo", "firma-inizio-merce-saldo", "acconto-sal-saldo"],
    elettrico: ["firma-merce-saldo", "acconto-saldo", "firma-inizio-merce-saldo", "acconto-sal-saldo"],
    termoidraulico: ["firma-merce-saldo", "acconto-saldo", "firma-inizio-merce-saldo", "acconto-sal-saldo"],
    pavimenti: ["firma-merce-saldo", "acconto-saldo", "firma-inizio-merce-saldo", "acconto-sal-saldo"],
  };
  const chiavi = ordine[String(modulo ?? "")] ?? PIANI_DI_PARTENZA.map((p) => p.chiave);
  const perChiave = new Map(PIANI_DI_PARTENZA.map((p) => [p.chiave, p]));
  const scelti = chiavi.flatMap((c) => { const p = perChiave.get(c); return p ? [p] : []; });
  return [...scelti, ...PIANI_DI_PARTENZA.filter((p) => !chiavi.includes(p.chiave))];
}

/**
 * Il piano quando si cambia modo: le rate dell'altro modo non si buttano via a caso. Da «rate» a «sal» si tiene
 * l'acconto e il saldo e si mettono i SAL in mezzo; da «sal» a «rate» restano acconto e saldo.
 */
export function cambiaModo(piano: PianoPagamento, modo: ModoPagamento): PianoPagamento {
  if (piano.modo === modo) return piano;
  if (modo === "sal") {
    const acconto = arrotonda2(limita(piano.righe.find((r) => r.evento === "firma_contratto")?.percent ?? 20, 0, 90));
    const saldoScelto = arrotonda2(piano.righe.find((r) => r.evento === "fine_lavori")?.percent ?? 10);
    // Senza spazio per i SAL (acconto e saldo si prendono tutto) il saldo lascia metà del resto ai SAL:
    // l'acconto resta quello scelto dal venditore, che è la cifra che ha davvero in mano.
    const saldo = arrotonda2(100 - acconto - saldoScelto) > 0 ? saldoScelto : arrotonda2((100 - acconto) / 2);
    return { ...pianoSalDiPartenza(3, acconto, saldo), note: piano.note };
  }
  const acconto = piano.righe.find((r) => r.evento === "firma_contratto");
  const base = pianoRateDiPartenza();
  const primo = acconto ? arrotonda2(limita(acconto.percent, 0, 100)) : base.righe[0].percent;
  return {
    modo: "rate",
    righe: [
      { ...base.righe[0], nome: acconto?.nome ?? base.righe[0].nome, percent: primo },
      { ...base.righe[1], percent: arrotonda2(100 - primo) },
    ],
    note: piano.note,
  };
}
