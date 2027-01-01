/**
 * Lettore FatturaPA — puro, senza dipendenze da Deno né dal browser.
 *
 * Il parser XML viene INIETTATO dal chiamante: in produzione arriva da
 * deno_dom, nei test dal DOM di jsdom. Cosi' quello che gira sul server e
 * quello che viene verificato dai test sono la stessa identica funzione,
 * invece di due copie destinate a divergere.
 *
 * Le regole contabili che vivono qui, e il perche':
 *
 *   - imponibile e imposta si prendono dai DatiRiepilogo, NON sommando le
 *     righe: con sconti e arrotondamenti i due totali divergono di qualche
 *     centesimo ed e' il riepilogo a fare fede per il registro IVA.
 *   - il totale e' ImportoTotaleDocumento quando c'e'. E' l'unico campo che
 *     tiene conto di bollo, cassa previdenziale e ritenute; ricalcolarlo da
 *     imponibile + imposta darebbe un numero diverso da quello che il
 *     cliente vede sulla fattura.
 *   - le partite IVA si leggono navigando il PERCORSO esatto, mai col primo
 *     IdCodice che si incontra: nell'intestazione ce ne sono fino a quattro e
 *     la prima e' dell'intermediario che trasmette (TeamSystem, Aruba), non
 *     di chi ha emesso.
 *   - le rate sono TUTTE quelle dell'XML (`rate`), anche su piu' blocchi
 *     DatiPagamento. `scadenza`, `modalitaPagamento` e `iban` restano quelli della
 *     prima rata: su quei campi si confrontano le fatture gia' archiviate.
 */

// Interfacce minime: sia il DOM del browser sia deno_dom le soddisfano.
export interface ElementoXml {
  getElementsByTagName(nome: string): ArrayLike<ElementoXml>;
  textContent: string | null;
}
export interface DocumentoXml {
  getElementsByTagName(nome: string): ArrayLike<ElementoXml>;
}
export interface LettoreXml {
  parseFromString(xml: string, tipo: string): DocumentoXml | null;
}

export interface RigaFattura {
  description: string;
  product_code: string | null;
  unit: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  tax_rate: number;
  tax_nature: string | null;
  line_net: number;
  line_tax: number;
  line_gross: number;
  sort_order: number;
}

export interface AnagraficaFattura {
  nome: string;
  piva: string | null;
  cf: string | null;
  indirizzo: string | null;
  citta: string | null;
  cap: string | null;
  provincia: string | null;
  paese: string;
}

export interface RiepilogoIvaLetto { aliquota: string; natura: string | null; imponibile: number; imposta: number; esigibilita: string }

/** Una rata di DatiPagamento: quello che l'XML non dice resta null, mai inventato. */
export interface RataLetta {
  gruppoPagamento?: number;
  condizionePagamento?: string | null;
  scadenza: string | null;
  importo: number | null;
  /** Codice FatturaPA: MP12 = RiBa, MP05 = bonifico… */
  modalita: string | null;
  iban: string | null;
}

export interface FatturaLetta {
  cedenteRegimeFiscale?: string;
  cedentePiva: string;
  cedenteNome: string;
  cessionarioPiva: string | null;
  numero: string;
  data: string;
  documentType: "invoice" | "credit_note";
  cliente: AnagraficaFattura & { pec: string | null; sdi: string | null };
  imponibile: number;
  imposta: number;
  totale: number;
  bollo: number;
  scadenza: string | null;
  modalitaPagamento: string | null;
  iban: string | null;
  rate: RataLetta[];
  /** TP01 a rate, TP02 completo, TP03 anticipo. */
  condizioniPagamento: string | null;
  righe: RigaFattura[];
  riepilogoIva?: RiepilogoIvaLetto[];
  tipoDocumentoSdi?: string;
  /** Solo note di credito: le fatture che il file dice di stornare (DatiFattureCollegate). */
  fattureCollegate?: { numero: string; data: string | null }[];
}

function primo(el: ElementoXml | DocumentoXml | null | undefined, tag: string): ElementoXml | null {
  if (!el) return null;
  const trovati = el.getElementsByTagName(tag);
  return trovati.length > 0 ? trovati[0] : null;
}

function testo(el: ElementoXml | DocumentoXml | null | undefined, tag: string): string {
  return primo(el, tag)?.textContent?.trim() ?? "";
}

/** I decimali FatturaPA usano il punto, ma qualche gestionale manda la virgola. */
export function numeroXml(v: string): number {
  if (!v) return 0;
  const n = parseFloat(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function numero(el: ElementoXml | DocumentoXml | null | undefined, tag: string): number {
  return numeroXml(testo(el, tag));
}

function numeroPresenteValido(el: ElementoXml | null, tag: string, obbligatorio = true): boolean {
  const campo = primo(el, tag);
  if (!campo) return !obbligatorio;
  const valore = campo.textContent?.trim() ?? "";
  return /^[-+]?\d+(?:[.,]\d+)?$/.test(valore) && Number.isFinite(Number(valore.replace(",", ".")));
}

/** FSM10 non ha DettaglioLinee né DatiRiepilogo. Importo comprende l'imposta.
 * Se il documento non consente di ricostruire i valori, evitare una registrazione a zero. */
export function leggiImportiFsm10(body: ElementoXml) {
  const righe = [];
  for (const r of Array.from(body.getElementsByTagName("DatiBeniServizi"))) {
    const iva = primo(r, "DatiIVA");
    const natura = testo(r, "Natura") || null;
    if (!iva || !numeroPresenteValido(r, "Importo") || !numeroPresenteValido(iva, "Aliquota", false)
        || !numeroPresenteValido(iva, "Imposta", false)) return null;
    const lordo = numero(r, "Importo");
    const aliquota = numero(iva, "Aliquota");
    if (aliquota < 0 || (natura && (aliquota || numero(iva, "Imposta")))) return null;
    // Se manca l'aliquota ma è presente solo l'imposta, evitare di inventare una percentuale.
    if (!natura && !aliquota) return null;
    const imposta = primo(iva, "Imposta") ? numero(iva, "Imposta") : arrotonda(lordo * aliquota / (100 + aliquota));
    righe.push({ descrizione: testo(r, "Descrizione"), aliquota: String(aliquota), natura,
      imponibile: arrotonda(lordo - imposta), imposta, esigibilita: "I" });
  }
  return righe.length ? righe : null;
}

/** Due decimali, come su qualsiasi documento contabile. */
export function arrotonda(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function normalizzaPiva(v: string | null | undefined): string {
  return (v ?? "").replace(/\s+/g, "").toUpperCase().replace(/^IT/, "");
}

/**
 * Il progressivo di un numero «serie/numero» (1/216 è la fattura 216 della serie 1). Quando la parte dopo la
 * barra è l'anno della fattura (5/2026, 5/26) il numero è quello prima, e lo capisce già la vista dell'elenco:
 * qui si resta muti. «1/26» del 2026 resta ambiguo e vale come anno: non si indovina.
 */
export function progressivoSerieNumero(numero: string, data: string): number | null {
  const m = numero.trim().match(/^\d{1,6}\s*\/\s*(\d{1,9})$/);
  if (!m) return null;
  const anno = data.slice(0, 4);
  if (m[1] === anno || m[1] === anno.slice(2)) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n <= 2147483647 ? n : null;
}

/** TD04 e TD08 sono note di credito: trattarle come fatture gonfia i ricavi. */
export function tipoDocumento(td: string): "invoice" | "credit_note" {
  return td === "TD04" || td === "TD08" ? "credit_note" : "invoice";
}

function leggiAnagrafica(parte: ElementoXml | null): AnagraficaFattura {
  const datiAnagrafici = primo(parte, "DatiAnagrafici") ?? primo(parte, "IdentificativiFiscali") ?? parte;
  const anagrafica = primo(datiAnagrafici, "Anagrafica") ?? primo(parte, "AltriDatiIdentificativi") ?? datiAnagrafici;
  const sede = primo(parte, "Sede");

  // Le societa' hanno Denominazione, le persone fisiche Nome + Cognome.
  const nome = testo(anagrafica, "Denominazione") ||
    `${testo(anagrafica, "Nome")} ${testo(anagrafica, "Cognome")}`.trim();

  return {
    nome: nome || "Sconosciuto",
    piva: normalizzaPiva(testo(primo(datiAnagrafici, "IdFiscaleIVA"), "IdCodice")) || null,
    cf: testo(datiAnagrafici, "CodiceFiscale") || null,
    indirizzo: testo(sede, "Indirizzo") || null,
    citta: testo(sede, "Comune") || null,
    cap: testo(sede, "CAP") || null,
    provincia: testo(sede, "Provincia") || null,
    paese: testo(sede, "Nazione") || "IT",
  };
}

function dataVera(v: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

/** La data scritta, oppure data di riferimento + giorni: come rate_pagamento_da_xml nel database. */
function scadenzaRata(el: ElementoXml): string | null {
  const scritta = dataVera(testo(el, "DataScadenzaPagamento"));
  if (scritta) return scritta;
  const riferimento = dataVera(testo(el, "DataRiferimentoTerminiPagamento"));
  const giorni = testo(el, "GiorniTerminiPagamento");
  if (!riferimento) return null;
  // Senza giorni i termini sono zero: la data è quella di riferimento.
  if (giorni && !/^\d{1,3}$/.test(giorni)) return null;
  const d = new Date(`${riferimento}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Number(giorni || 0));
  return d.toISOString().slice(0, 10);
}

/** Numero così com'è scritto; una data impossibile resta null, non si indovina. I doppioni contano una volta. */
function leggiFattureCollegate(body: ElementoXml): { numero: string; data: string | null }[] {
  const trovate = new Map<string, { numero: string; data: string | null }>();
  for (const el of ["DatiFattureCollegate", "DatiFatturaRettificata"].flatMap(tag => Array.from(body.getElementsByTagName(tag)))) {
    const numero = testo(el, "IdDocumento") || testo(el, "NumeroFR");
    if (!numero) continue;
    const data = dataVera((testo(el, "Data") || testo(el, "DataFR")).slice(0, 10));
    trovate.set(`${numero}|${data ?? ""}`, { numero, data });
  }
  return [...trovate.values()];
}

function leggiRate(body: ElementoXml): RataLetta[] {
  const blocchi = Array.from(body.getElementsByTagName("DatiPagamento"));
  const gruppi = blocchi.length > 1 ? blocchi : [body];
  return gruppi.flatMap((blocco, indice) => Array.from(blocco.getElementsByTagName("DettaglioPagamento")).map((el) => {
    const importo = testo(el, "ImportoPagamento");
    return {
      ...(blocchi.length > 1 ? { gruppoPagamento: indice + 1, condizionePagamento: testo(blocco,"CondizioniPagamento") || null } : {}),
      scadenza: scadenzaRata(el),
      importo: importo ? arrotonda(numeroXml(importo)) : null,
      modalita: testo(el, "ModalitaPagamento") || null,
      iban: testo(el, "IBAN") || null,
    };
  }));
}

/** Differenza che si considera arrotondamento: la assorbe l'ultima rata. Stesso valore in rate_scadenze_fattura. */
export const TOLLERANZA_RATE = 0.02;

/**
 * Perché le rate dell'XML non possono diventare una scadenza ciascuna, o null se possono.
 * In quel caso resta una scadenza sola per il totale: un incasso non si perde mai, ma va detto.
 * Succede con lo split payment, dove le rate non comprendono l'IVA.
 */
export function avvisoRate(f: Pick<FatturaLetta, "rate" | "totale" | "documentType">): string | null {
  if (f.documentType !== "invoice" || f.rate.length === 0) return null;
  const euro = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;
  if (f.rate.every((r) => !r.scadenza)) {
    return "L'XML non dice quando si incassa: la fattura resta senza scadenza, da verificare.";
  }
  if (f.rate.some((r) => r.importo == null)) {
    return f.rate.length > 1 ? "Una rata dell'XML non ha l'importo: scadenza unica per il totale, da verificare." : null;
  }
  if (f.rate.length > 1 && f.rate.some((r) => (r.importo ?? 0) <= TOLLERANZA_RATE)) {
    return "Una rata dell'XML è di pochi centesimi: scadenza unica per il totale, da verificare.";
  }
  const somma = arrotonda(f.rate.reduce((s, r) => s + (r.importo ?? 0), 0));
  if (Math.abs(somma - f.totale) > TOLLERANZA_RATE) {
    return `Le rate dell'XML sommano ${euro(somma)}, il totale è ${euro(f.totale)}: scadenza unica per il totale, da verificare (split payment o ritenuta?).`;
  }
  if (f.rate.length > 1 && f.rate.some((r) => !r.scadenza)) {
    return "Una rata dell'XML non ha la data: scadenza unica per il totale, da verificare.";
  }
  return null;
}

/**
 * Legge una fattura elettronica. Ritorna null se il file non e' una fattura
 * leggibile: mai un oggetto a meta', che a valle diventerebbe una riga
 * contabile sbagliata.
 */
export function leggiFatturaPA(
  xml: string, parser: LettoreXml, indiceCorpo = 0, opzioni?: { convalidaDatiFiscali?: boolean },
): FatturaLetta | null {
  let doc: DocumentoXml | null;
  try {
    doc = parser.parseFromString(xml, "text/xml");
  } catch {
    return null;
  }
  if (!doc) return null;
  if (doc.getElementsByTagName("parsererror").length > 0) return null;

  const header = primo(doc, "FatturaElettronicaHeader");
  const body = doc.getElementsByTagName("FatturaElettronicaBody")[indiceCorpo] ?? null;
  if (!header || !body) return null;

  // PERCORSO esatto, non il primo IdCodice che capita.
  const cedente = primo(header, "CedentePrestatore");
  const cessionario = primo(header, "CessionarioCommittente");
  if (!cedente || !cessionario) return null;

  const anagCedente = leggiAnagrafica(cedente);
  const anagCliente = leggiAnagrafica(cessionario);
  if (!anagCedente.piva) return null;

  const dgd = primo(body, "DatiGeneraliDocumento");
  const numeroFattura = testo(dgd, "Numero");
  const data = testo(dgd, "Data");
  if (!numeroFattura || !data) return null;
  const tipoDocumentoSdi = testo(dgd, "TipoDocumento");
  const fsm = testo(header, "FormatoTrasmissione") === "FSM10";
  const semplici = fsm ? leggiImportiFsm10(body) : [];
  if (!semplici) return null;
  const riepiloghi = Array.from(body.getElementsByTagName("DatiRiepilogo"));
  const dettagli = Array.from(body.getElementsByTagName("DettaglioLinee"));
  if (fsm && (riepiloghi.length || dettagli.length)) return null;
  if (opzioni?.convalidaDatiFiscali) {
    if (!dataVera(data) || !/^TD\d{2}$/.test(tipoDocumentoSdi)
      || !numeroPresenteValido(dgd, "ImportoTotaleDocumento", false)
      || !numeroPresenteValido(primo(dgd, "DatiBollo"), "ImportoBollo", false)
      || (!fsm && riepiloghi.length === 0)
      || riepiloghi.some((r) =>
        !["AliquotaIVA", "ImponibileImporto", "Imposta"].every((tag) => numeroPresenteValido(r, tag))
        || (primo(r, "EsigibilitaIVA") !== null && !["I", "D", "S"].includes(testo(r, "EsigibilitaIVA"))))
      || dettagli.some((r) =>
        !["PrezzoUnitario", "PrezzoTotale", "AliquotaIVA"].every((tag) => numeroPresenteValido(r, tag))
        || !numeroPresenteValido(r, "Quantita", false))
      || Array.from(body.getElementsByTagName("DettaglioPagamento")).some((r) => !numeroPresenteValido(r, "ImportoPagamento", false))) {
      return null;
    }
  }

  // DatiTrasmissione vive nell'HEADER: cercarlo nel body lascerebbe vuoti
  // codice destinatario e PEC su ogni fattura, in silenzio.
  const trasmissione = primo(header, "DatiTrasmissione");

  let imponibile = 0;
  let imposta = 0;
  const riepilogoIva: RiepilogoIvaLetto[] = [];
  for (const r of riepiloghi) {
    imponibile += numero(r, "ImponibileImporto");
    imposta += numero(r, "Imposta");
    riepilogoIva.push({ aliquota: testo(r, "AliquotaIVA"), natura: testo(r, "Natura") || null, imponibile: numero(r, "ImponibileImporto"), imposta: numero(r, "Imposta"), esigibilita: testo(r, "EsigibilitaIVA") || "I" });
  }

  for (const { aliquota, natura, imponibile: base, imposta: iva, esigibilita } of semplici) {
    imponibile += base;
    imposta += iva;
    riepilogoIva.push({ aliquota, natura, imponibile: base, imposta: iva, esigibilita });
  }
  const totaleDichiarato = numero(dgd, "ImportoTotaleDocumento");
  const totale = numeroPresenteValido(dgd, "ImportoTotaleDocumento")
    ? totaleDichiarato
    : imponibile + imposta;
  const pagamento = primo(body, "DettaglioPagamento");
  const rate = leggiRate(body);

  const righe: RigaFattura[] = dettagli.map((el, i) => {
    const lineNet = numero(el, "PrezzoTotale");
    const aliquota = numero(el, "AliquotaIVA");
    const lineTax = arrotonda(lineNet * (aliquota / 100));
    return {
      description: testo(el, "Descrizione") || "Voce senza descrizione",
      product_code: testo(el, "CodiceValore") || null,
      unit: testo(el, "UnitaMisura") || "pz",
      quantity: opzioni?.convalidaDatiFiscali && primo(el, "Quantita") ? numero(el, "Quantita") : numero(el, "Quantita") || 1,
      unit_price: numero(el, "PrezzoUnitario"),
      discount_percent: 0,
      tax_rate: aliquota,
      tax_nature: testo(el, "Natura") || null,
      line_net: lineNet,
      line_tax: lineTax,
      line_gross: arrotonda(lineNet + lineTax),
      sort_order: i,
    };
  });

  for (const r of semplici) {
    righe.push({ description: r.descrizione, product_code: null, unit: "pz", quantity: 1,
      unit_price: r.imponibile, discount_percent: 0, tax_rate: Number(r.aliquota), tax_nature: r.natura,
      line_net: r.imponibile, line_tax: r.imposta, line_gross: arrotonda(r.imponibile + r.imposta), sort_order: righe.length });
  }

  const collegate = tipoDocumento(tipoDocumentoSdi) === "credit_note" ? leggiFattureCollegate(body) : [];

  return {
    cedenteRegimeFiscale: testo(cedente, "RegimeFiscale") || undefined,
    cedentePiva: anagCedente.piva,
    cedenteNome: anagCedente.nome,
    cessionarioPiva: anagCliente.piva,
    numero: numeroFattura,
    data,
    documentType: tipoDocumento(tipoDocumentoSdi),
    cliente: {
      ...anagCliente,
      pec: testo(trasmissione, "PECDestinatario") || null,
      sdi: testo(trasmissione, "CodiceDestinatario") || null,
    },
    imponibile: arrotonda(imponibile),
    imposta: arrotonda(imposta),
    totale: arrotonda(totale),
    bollo: numero(primo(dgd, "DatiBollo"), "ImportoBollo"),
    // La prima rata con una data vera: mai una data impossibile, che farebbe fallire l'import.
    scadenza: rate.find((r) => r.scadenza)?.scadenza ?? null,
    modalitaPagamento: testo(pagamento, "ModalitaPagamento") || null,
    iban: testo(pagamento, "IBAN") || null,
    rate,
    condizioniPagamento: testo(primo(body, "DatiPagamento"), "CondizioniPagamento") || null,
    righe, riepilogoIva, tipoDocumentoSdi,
    ...(collegate.length ? { fattureCollegate: collegate } : {}),
  };
}
