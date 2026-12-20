/**
 * A cosa è collegata una fattura ricevuta e se è stata verificata. Le quote stanno sul costo (company_costs.allocations):
 * è da lì che margine, esposizione e pagamenti le leggono già.
 */
export interface QuotaCommessa { order_id: string; importo: number; righe?: number[] }
export interface QuotaSalvata { order_id: string; pct: number; importo?: number; righe?: number[] }

const centesimi = (n: number) => Math.round(n * 100) / 100;

/** Chi ha scelto vince; finché nessuno sceglie, contabilizzata vale verificata. */
export function fatturaVerificata(f: { stato?: string | null; verifica_manuale?: string | null }): boolean {
  if (f.verifica_manuale === "verificata") return true;
  if (f.verifica_manuale === "da_verificare" || f.verifica_manuale === "da_rettificare") return false;
  return f.stato === "contabilizzata";
}

/** Le quote di un costo: dalla ripartizione, altrimenti tutta la commessa a cui è intestato. */
export function quoteDelCosto(costo: { order_id?: string | null; allocations?: unknown } | null | undefined): QuotaSalvata[] {
  if (!costo) return [];
  const voci = Array.isArray(costo.allocations) ? costo.allocations as Array<Record<string, unknown>> : [];
  const quote = voci.flatMap((v) => {
    const pct = Number(v?.pct);
    return typeof v?.order_id === "string" && Number.isFinite(pct)
      ? [{ order_id: v.order_id, pct, ...(v.importo != null ? { importo: Number(v.importo) } : {}), ...(Array.isArray(v.righe) ? { righe: v.righe.map(Number) } : {}) }]
      : [];
  });
  if (quote.length) return quote;
  return costo.order_id ? [{ order_id: costo.order_id, pct: 100 }] : [];
}

export interface RigaFatturaXml { numero: number; descrizione: string; imponibile: number }

/** Le voci del documento, numerate come nell'XML. Una voce senza importo non si può assegnare. */
export function vociFattura(righe: unknown): RigaFatturaXml[] {
  if (!Array.isArray(righe)) return [];
  return righe.flatMap((r, i) => {
    const x = (r ?? {}) as Record<string, unknown>;
    const imponibile = Number([x.imponibile, x.prezzo_totale, x.totale_riga, x.totale].find(v => v != null && v !== ""));
    if (!Number.isFinite(imponibile) || imponibile === 0) return [];
    return [{ numero: Number(x.numero_linea) || i + 1, descrizione: String(x.descrizione ?? `Voce ${i + 1}`), imponibile }];
  });
}

/** La destinazione «magazzino» di una voce: non è una commessa, quindi non è un uuid. */
export const DESTINAZIONE_MAGAZZINO = "magazzino";

/** Dalle voci assegnate alle quote per commessa. Una commessa col totale non positivo (solo anticipi) non è una quota. */
export function quoteDaVoci(voci: RigaFatturaXml[], scelte: Record<number, string | undefined>): QuotaCommessa[] {
  const perCommessa = new Map<string, { importo: number; righe: number[] }>();
  for (const v of voci) {
    const id = scelte[v.numero];
    if (!id || id === DESTINAZIONE_MAGAZZINO) continue;
    const q = perCommessa.get(id) ?? { importo: 0, righe: [] };
    q.importo = centesimi(q.importo + v.imponibile);
    q.righe.push(v.numero);
    perCommessa.set(id, q);
  }
  return [...perCommessa].map(([order_id, q]) => ({ order_id, ...q }));
}

/** Quanto delle voci è stato mandato a magazzino, sull'imponibile: le voci sono già nette. */
export function magazzinoDaVoci(voci: RigaFatturaXml[], scelte: Record<number, string | undefined>): number {
  return centesimi(voci.reduce((n, v) => (scelte[v.numero] === DESTINAZIONE_MAGAZZINO ? n + v.imponibile : n), 0));
}

/**
 * La merce che avanza e resta in magazzino è la terza destinazione di una fattura, accanto
 * alle commesse e alle spese generali: commesse + magazzino + spese generali = imponibile.
 * Non è costo di nessuna commessa finché la merce non esce, e non è nemmeno spesa generale:
 * è valore fermo in giacenza. Diventa costo all'uscita, quando lo scarico porta sulla
 * commessa il costo medio della scheda — così la stessa spesa non si conta due volte.
 */
export function problemaRipartizione(quote: QuotaCommessa[], imponibile: number, magazzino = 0): string | null {
  if (quote.some((q) => !q.order_id)) return "Scegli la commessa di ogni riga.";
  if (quote.some((q) => !(q.importo > 0))) return "Ogni commessa ha bisogno di un importo maggiore di zero.";
  if (![magazzino, ...quote.map(q=>q.importo)].every(v => Number.isFinite(v) && centesimi(v) === v))
    return "Inserisci le quote con al massimo due decimali.";
  if (!Number.isFinite(imponibile)) return "Imponibile non valido.";
  if (new Set(quote.map((q) => q.order_id)).size !== quote.length) return "Una commessa compare due volte.";
  if (magazzino < 0) return "La quota a magazzino non può essere negativa.";
  const totale = quote.reduce((n, q) => n + q.importo, 0) + magazzino;
  if (centesimi(totale) > centesimi(Math.abs(imponibile))) {
    return magazzino > 0
      ? "Commesse e magazzino insieme superano l'imponibile della fattura."
      : "Le quote superano l'imponibile della fattura.";
  }
  return null;
}

export const residuoDaAssegnare = (quote: QuotaCommessa[], imponibile: number, magazzino = 0) =>
  centesimi(Math.abs(imponibile) - quote.reduce((n, q) => n + q.importo, 0) - magazzino);

/**
 * Chi collega ragiona col totale della fattura, IVA compresa; margine e quote ragionano sull'imponibile.
 * L'ultima quota prende il resto, così se tutto è assegnato i centesimi tornano esatti.
 */
export function quoteLordeInNette(quote: QuotaCommessa[], totale: number, imponibile: number, magazzinoLordo = 0): QuotaCommessa[] {
  const lordo = Math.abs(totale), netto = Math.abs(imponibile);
  if (!lordo || !netto) return quote;
  const magazzino = magazzinoLordo > 0 ? magazzinoLordo : 0;
  const somma = quote.reduce((n, q) => n + q.importo, 0) + magazzino;
  // Tutto assegnato: l'ultima quota prende il resto e i centesimi tornano esatti. Col
  // magazzino nel mezzo il resto è quello che avanza dopo aver messo via la sua parte.
  const tutto = centesimi(somma) === centesimi(lordo);
  let assegnato = magazzino > 0 ? centesimi((magazzino * netto) / lordo) : 0;
  return quote.map((q, i) => {
    const importo = tutto && i === quote.length - 1 ? centesimi(netto - assegnato) : centesimi((q.importo * netto) / lordo);
    assegnato = centesimi(assegnato + importo);
    return { ...q, importo };
  });
}

/** La quota a magazzino segue la stessa strada: dal lordo che si vede allo netto che si salva. */
export function magazzinoInNetto(magazzinoLordo: number, totale: number, imponibile: number): number {
  const lordo = Math.abs(totale), netto = Math.abs(imponibile);
  if (!(magazzinoLordo > 0) || !lordo || !netto) return 0;
  return centesimi((magazzinoLordo * netto) / lordo);
}

/** Quanto di questo costo è dichiarato fermo in magazzino. */
export function quotaMagazzinoDelCosto(costo: { quota_magazzino?: unknown } | null | undefined): number {
  const n = Number((costo ?? {}).quota_magazzino ?? 0);
  return Number.isFinite(n) && n > 0 ? centesimi(n) : 0;
}

/** Quali voci della fattura sono andate a magazzino, quando si è diviso voce per voce. */
export function righeMagazzinoDelCosto(costo: { quota_magazzino_righe?: unknown } | null | undefined): number[] {
  const righe = (costo ?? {}).quota_magazzino_righe;
  if (!Array.isArray(righe)) return [];
  return righe.map(Number).filter((n) => Number.isFinite(n));
}

/** Una bolla citata dalla fattura, con le voci che la fattura le attribuisce (RiferimentoNumeroLinea). */
export interface BollaDellaFattura {
  chiave: string;
  numero: string;
  data: string | null;
  voci: number[];
  imponibile: number;
  /** La bolla caricata in Edilizia in Cloud, se c'è, e la sua commessa: la proposta. */
  ddtId: string | null;
  commessaProposta: string | null;
}

/**
 * Le voci della fattura raggruppate per bolla, per dividerla bolla per bolla invece che a occhio
 * (23/11/2026: una fattura di calcestruzzo, 71 voci in 41 bolle, divisa al 56,69% su una commessa che ne aveva una sola da 468 €).
 * Una voce citata da due bolle non si sa di chi sia: resta fra le voci da scegliere una per una.
 * Senza righe per bolla nell'XML (DDT citati per tutta la fattura) non c'è niente da raggruppare.
 */
export function bolleDellaFattura(
  voci: RigaFatturaXml[],
  ddt: Array<{ testo: string; data: string | null; righe: number[] }>,
  legami: Array<{ numero_ddt: string; data_ddt: string | null; ddt_ricezione_id: string | null; order_id: string | null }> = [],
): { bolle: BollaDellaFattura[]; vociSenzaBolla: number[] } {
  const importi = new Map(voci.map((v) => [v.numero, v.imponibile]));
  const quante = new Map<number, number>();
  for (const d of ddt) for (const n of new Set(d.righe)) quante.set(n, (quante.get(n) ?? 0) + 1);
  const bolle: BollaDellaFattura[] = [];
  ddt.forEach((d, i) => {
    const sue = [...new Set(d.righe)].filter((n) => importi.has(n) && quante.get(n) === 1).sort((a, b) => a - b);
    if (sue.length === 0) return;
    const legame = legami.find((l) => l.numero_ddt === d.testo && (l.data_ddt ?? null) === (d.data ?? null))
      ?? legami.find((l) => l.numero_ddt === d.testo);
    bolle.push({
      chiave: `${i}|${d.testo}`,
      numero: d.testo,
      data: d.data,
      voci: sue,
      imponibile: centesimi(sue.reduce((s, n) => s + (importi.get(n) ?? 0), 0)),
      ddtId: legame?.ddt_ricezione_id ?? null,
      commessaProposta: legame?.ddt_ricezione_id ? legame.order_id : null,
    });
  });
  const inBolla = new Set(bolle.flatMap((b) => b.voci));
  return { bolle, vociSenzaBolla: voci.map((v) => v.numero).filter((n) => !inBolla.has(n)) };
}

/**
 * Chi apre la fattura dalla commessa (Fatture dei fornitori → «Collega fattura») la trova già impostata per lei
 * (piano docs/piano-collega-fatture-ricevute-da-commessa-20261124.md, lotto 3):
 * - la fattura è già divisa su altre commesse e non su questa → si aggiunge la sua riga, col residuo;
 * - le bolle di questa commessa coprono solo alcune voci → bolla per bolla, con le voci delle bolle caricate già
 *   assegnate alla loro commessa e il resto da scegliere;
 * - altrimenti (tutta sua, o niente bolle per capirlo) → come sempre, tutta la fattura sulla commessa.
 */
export type AperturaDallaCommessa =
  | { modo: "come_sempre" }
  | { modo: "aggiungi_riga" }
  | { modo: "per_bolla"; scelte: Record<number, string> };

export function aperturaDallaCommessa(
  commessa: string | null | undefined,
  gruppi: { bolle: BollaDellaFattura[]; vociSenzaBolla: number[] },
  salvate: QuotaSalvata[],
  voci: RigaFatturaXml[],
): AperturaDallaCommessa {
  if (!commessa) return { modo: "come_sempre" };
  if (salvate.length > 0) {
    return salvate.some((q) => q.order_id === commessa) ? { modo: "come_sempre" } : { modo: "aggiungi_riga" };
  }
  const sue = new Set(gruppi.bolle.filter((b) => b.commessaProposta === commessa).flatMap((b) => b.voci));
  if (sue.size === 0 || voci.every((v) => sue.has(v.numero))) return { modo: "come_sempre" };
  const scelte: Record<number, string> = {};
  for (const b of gruppi.bolle) if (b.commessaProposta) for (const n of b.voci) scelte[n] = b.commessaProposta;
  return { modo: "per_bolla", scelte };
}

/**
 * L4b (07/12/2026): voce per voce, che fine fa la merce. Lo stato viene da `fattura_voci_merce`
 * (bolla della voce e sua consegna); qui si decide cosa dire accanto all'importo, secondo dove
 * la ripartizione manda la voce. Per la merce comanda la bolla (FR4): se la ripartizione dice
 * altro, lo si fa notare invece di tacere.
 */
export type StatoMerceVoce = "in_magazzino" | "in_cantiere" | "diviso" | "da_confermare" | "senza_bolla" | "bolla_non_attribuita" | "non_merce";
export interface MerceVoce {
  n: number; tipo: string | null; stato: StatoMerceVoce;
  bolla_id: string | null; bolla_numero: string | null; riga_bolla: boolean;
}
export interface AvvisoMerce { testo: string; valori?: Record<string, string>; tono: "ok" | "attesa" | "attenzione" | "neutro"; bollaId?: string | null }

/**
 * Le righe salvate prima della classificazione non hanno `tipo_riga`: il database le tratta da
 * merce. Qui si classificano al volo, e un trasporto o una spesa non legati a una riga di bolla
 * tornano «non è merce». `da_decidere` resta merce: non si indovina.
 */
export function vociMerce(
  righe: unknown,
  risposta: { voci?: MerceVoce[] } | null | undefined,
  classifica: (r: Record<string, unknown>) => { tipo: string } | null,
): Map<number, MerceVoce> {
  const grezze = new Map<number, Record<string, unknown>>();
  if (Array.isArray(righe)) righe.forEach((r, i) => {
    const x = (r ?? {}) as Record<string, unknown>;
    grezze.set(Number(x.numero_linea) || i + 1, x);
  });
  const esito = new Map<number, MerceVoce>();
  for (const m of risposta?.voci ?? []) {
    let voce = m;
    if (!m.tipo && !m.riga_bolla && m.stato !== "non_merce") {
      const tipo = classifica(grezze.get(m.n) ?? {})?.tipo;
      if (tipo && tipo !== "merce" && tipo !== "merce_probabile" && tipo !== "da_decidere") {
        voce = { ...m, tipo, stato: "non_merce", bolla_id: null, bolla_numero: null };
      }
    }
    esito.set(m.n, voce);
  }
  return esito;
}

export function avvisoMerceVoce(m: MerceVoce | undefined, aMagazzino: boolean): AvvisoMerce | null {
  if (!m) return null;
  const ddt = m.bolla_numero ?? "";
  switch (m.stato) {
    case "non_merce":
      return aMagazzino ? { tono: "attenzione", testo: "Non è merce: a magazzino va solo il costo" } : null;
    case "in_magazzino":
      return aMagazzino
        ? { tono: "ok", testo: "Entrata in magazzino · DDT {ddt}", valori: { ddt }, bollaId: m.bolla_id }
        : { tono: "attenzione", testo: "La bolla {ddt} l'ha messa in magazzino: il costo va alla commessa quando esce", valori: { ddt }, bollaId: m.bolla_id };
    case "in_cantiere":
      return aMagazzino
        ? { tono: "attenzione", testo: "La bolla {ddt} l'ha consegnata in cantiere: non entra in magazzino", valori: { ddt }, bollaId: m.bolla_id }
        : { tono: "ok", testo: "Consegnata in cantiere · DDT {ddt}", valori: { ddt }, bollaId: m.bolla_id };
    case "diviso":
      return { tono: "neutro", testo: "Parte in magazzino, parte in cantiere · DDT {ddt}", valori: { ddt }, bollaId: m.bolla_id };
    case "da_confermare":
      return aMagazzino
        ? { tono: "attesa", testo: "Entra in magazzino quando confermi la bolla {ddt}", valori: { ddt }, bollaId: m.bolla_id }
        : { tono: "attesa", testo: "Bolla {ddt} da confermare", valori: { ddt }, bollaId: m.bolla_id };
    case "senza_bolla":
      return aMagazzino ? { tono: "attenzione", testo: "Solo il costo: senza bolla la merce non entra" } : null;
    case "bolla_non_attribuita":
      return aMagazzino ? { tono: "neutro", testo: "Di quale bolla sia non si sa: la merce entra con la conferma della sua bolla" } : null;
  }
}
