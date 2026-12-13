/**
 * Le voci di un preventivo preparato dal bot WhatsApp diventano un computo metrico nativo
 * (07/12/2026): lo stesso documento dell'editor «Preventivo con computo», col modello
 * dell'azienda (formato, condizioni, sezioni del PDF) già applicato come fa l'app per un
 * computo nuovo (`bozzaDalModello`). Funzione pura, usata dall'edge del bot; i test la
 * confrontano con lo schema e col totale dell'app.
 *
 * Il payload ha solo i campi che servono: quelli mancanti prendono i valori di serie
 * quando l'editor lo apre (`leggiBozzaComputo`).
 */

export interface VocePreventivo {
  name?: unknown;
  description?: unknown;
  quantity?: unknown;
  unit_of_measure?: unknown;
  unit_price?: unknown;
  vat_rate?: unknown;
  item_type?: unknown;
}

export interface DatiPreventivo {
  client_name?: unknown;
  client_email?: unknown;
  client_phone?: unknown;
  client_address?: unknown;
  title?: unknown;
  description?: unknown;
  indirizzo_lavori?: unknown;
  default_vat_rate?: unknown;
  items?: unknown;
}

/** I campi del modello dell'azienda (computo_modelli.impostazioni) che un computo nuovo eredita. */
export interface ModelloAzienda {
  formatoPredefinito?: unknown;
  condizioni?: unknown; inclusioni?: unknown; esclusioni?: unknown; tempi?: unknown; pagamenti?: unknown;
  riferimentoPrezzi?: unknown; condizioniContrattuali?: unknown; contrattoOrigine?: unknown;
  sezioni?: unknown; mostraFirma?: unknown;
}

const FORMATI = new Set(["cliente", "tecnico", "senza-prezzi", "riepilogo", "elenco-prezzi"]);
const SEZIONI = ["copertina", "premessa", "indice", "lavorazioni", "riepilogo", "cronoprogramma", "pagamenti", "detrazione", "contrattuali", "firme"] as const;

const testo = (v: unknown, max: number) => (typeof v === "string" ? v.trim() : "").slice(0, max);
const numero = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
};
/** Numero come lo scrive l'editor: virgola decimale, senza separatore delle migliaia. */
const italiano = (n: number) => String(Math.round(n * 10000) / 10000).replace(".", ",");
const arrotonda = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Unità «a corpo»: la voce vale una volta sola, come nell'editor. */
const A_CORPO = /^(?:a\s*)?corpo$|^fisso$|^forfait$|^forfettario$/i;

export function unitaComputo(u: unknown): { unita: string; corpo: boolean } {
  const t = testo(u, 30);
  if (!t) return { unita: "cad", corpo: false };
  if (A_CORPO.test(t)) return { unita: "a corpo", corpo: true };
  return { unita: t, corpo: false };
}

/** L'aliquota del computo è una sola: quella confermata, altrimenti la più usata dalle voci. */
export function aliquotaComputo(dati: DatiPreventivo, voci: VocePreventivo[]): number | null {
  const confermata = numero(dati.default_vat_rate);
  if (confermata !== null) return confermata;
  const conteggio = new Map<number, number>();
  for (const v of voci) {
    const a = numero(v.vat_rate);
    if (a !== null) conteggio.set(a, (conteggio.get(a) ?? 0) + 1);
  }
  let migliore: number | null = null;
  for (const [a, n] of conteggio) if (migliore === null || n > (conteggio.get(migliore) ?? 0)) migliore = a;
  return migliore;
}

export interface ComputoCostruito {
  payload: Record<string, unknown>;
  imponibile: number;
  iva: number;
  totale: number;
  aliquota: number;
  voci: number;
  titolo: string;
}

export function computoDaVoci(
  dati: DatiPreventivo,
  modello: ModelloAzienda | null | undefined,
  nuovoId: () => string,
): ComputoCostruito {
  const elenco = (Array.isArray(dati.items) ? dati.items : []) as VocePreventivo[];
  if (!elenco.length) throw new Error("Nessuna voce da mettere nel computo.");
  const aliquota = aliquotaComputo(dati, elenco);
  if (aliquota === null || aliquota < 0 || aliquota > 100) throw new Error("Manca l'aliquota IVA del computo.");
  const aliquoteDiverse = new Set(elenco.map((v) => numero(v.vat_rate)).filter((a): a is number => a !== null));
  if (aliquoteDiverse.size > 1) throw new Error("Le voci hanno aliquote IVA diverse: il computo ne usa una sola. Indica quale applicare.");

  let imponibile = 0;
  const voci = elenco.map((v) => {
    const nome = testo(v.name, 300);
    const dettaglio = testo(v.description, 3000);
    if (!nome && !dettaglio) throw new Error("Una voce non ha descrizione.");
    const { unita, corpo } = unitaComputo(v.unit_of_measure);
    const q = corpo ? 1 : numero(v.quantity);
    const p = numero(v.unit_price);
    if (q === null || q <= 0) throw new Error(`Manca la quantità di «${nome || dettaglio}».`);
    if (p === null || p < 0) throw new Error(`Manca il prezzo di «${nome || dettaglio}».`);
    imponibile += arrotonda(q * p);
    const descrizione = dettaglio && dettaglio !== nome ? (nome ? `${nome} — ${dettaglio}` : dettaglio) : nome;
    return {
      id: nuovoId(), capitolo: "Opere edili", categoria: "", sottocategoria: "", tariffa: "",
      descrizione: descrizione.slice(0, 3000), unita, quantita: italiano(q), prezzo: italiano(p),
      sicurezza: false, detrazione: false, corpo, misure: [] as never[],
    };
  });
  imponibile = arrotonda(imponibile);
  const iva = arrotonda(imponibile * aliquota / 100);
  const committente = testo(dati.client_name, 160);
  if (committente.length < 2) throw new Error("Manca il cliente del computo.");
  const titolo = testo(dati.title, 160) || `Computo ${committente}`.slice(0, 160);

  const m = modello ?? {};
  const sezioniModello = (m.sezioni && typeof m.sezioni === "object" ? m.sezioni : {}) as Record<string, unknown>;
  const sezioniPdf = Object.fromEntries(SEZIONI.map((s) => [s, sezioniModello[s] !== false]));
  if (m.mostraFirma === false) sezioniPdf.firme = false;
  const formato = typeof m.formatoPredefinito === "string" && FORMATI.has(m.formatoPredefinito) ? m.formatoPredefinito : "cliente";
  const origine = m.contrattoOrigine && typeof m.contrattoOrigine === "object" ? m.contrattoOrigine : null;

  const payload: Record<string, unknown> = {
    versione: 1,
    titolo,
    committente,
    oggetto: testo(dati.description, 500),
    indirizzo: (testo(dati.indirizzo_lavori, 300) || testo(dati.client_address, 300)),
    clienteEmail: testo(dati.client_email, 200),
    clienteTelefono: testo(dati.client_phone, 60),
    ivaModalita: "applicata",
    ivaAliquota: italiano(aliquota),
    formatoPdf: formato,
    condizioni: testo(m.condizioni, 12000),
    inclusioni: testo(m.inclusioni, 6000),
    esclusioni: testo(m.esclusioni, 6000),
    tempi: testo(m.tempi, 3000),
    pagamenti: testo(m.pagamenti, 3000),
    riferimentoPrezzi: testo(m.riferimentoPrezzi, 2000),
    condizioniContrattuali: testo(m.condizioniContrattuali, 100000),
    contrattoOrigine: origine,
    sezioniPdf,
    // Come un computo nuovo dell'editor (bozzaVuota): misure, codici e fonti fuori dal PDF.
    mostraMisurePdf: false,
    mostraCodiciPdf: false,
    mostraFontiPdf: false,
    allegati: [],
    voci,
  };
  return { payload, imponibile, iva, totale: arrotonda(imponibile + iva), aliquota, voci: voci.length, titolo };
}
