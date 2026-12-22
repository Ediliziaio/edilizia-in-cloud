/**
 * Il PDF del documento fiscale, generato sul server (30/11/2026).
 *
 * Nasce perché l'email al cliente partiva senza allegato. Il titolare, vedendo la prima
 * versione: «devi mandare esattamente il PDF che si scarica, non un altro». Quindi qui
 * non c'è una seconda grafica: c'è lo stesso documento della copia di cortesia
 * (`generate-native-pdf/documentoHtml.ts`), disegnato con pdf-lib — stessa testata col
 * totale in evidenza, stessi riquadri di destinatario e riferimenti, stessa tabella,
 * stesso riepilogo IVA, stessi totali col netto a pagare evidenziato, stesse clausole,
 * note fiscali, avviso di cortesia e piè. Dati ed etichette arrivano dagli stessi moduli
 * condivisi (`documentoFiscaleVista.ts`), così le due rese non possono divergere.
 *
 * Due strade entrano, una esce:
 *   - `datiPdfDaDocumento`        → documenti_fiscali (fatture create in EiC)
 *   - `datiPdfDaFatturaImportata` → invoices + invoice_lines (fatture importate)
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "https://esm.sh/pdf-lib@1.17.1";
import { righeTrasportoDdt } from "../../../shared/ddtTrasportoStampa.ts";
import { iscrizioneRea } from "./datiSocietari.ts";
import { eAddebitoSulCliente, mostraCoordinateBeneficiario, pianoStampa } from "./addebitoCliente.ts";
import { nativePdfSnapshot } from "./nativePdfSnapshot.ts";
import { normalizzaAllineamentoLogo, normalizzaScalaLogo } from "./dimensioniLogo.ts";
// Clausole e note fiscali sono le stesse della copia di cortesia: si leggono da lì
// invece di riscriverle, così una regola nuova vale per tutti e due i documenti.
import { TIPI_FISCALI, clausoleDocumento, noteFiscali } from "../generate-native-pdf/documentoHtml.ts";
import {
  dataBreve,
  etichettaTipoDocumento,
  euro,
  euroConSegno,
  formaGiuridicaDaMostrare,
  ibanLeggibile,
  importoInEvidenza,
  importoRiga,
  indirizzoInRiga,
  nomeDestinatario,
  nomeModalitaPagamento,
  quantitaLeggibile,
  temaFattura,
  vociRiferimenti,
  vociTotali,
  type VoceTotale,
} from "./documentoFiscaleVista.ts";
import { pagina as PG } from "./stileDocumenti.ts";

// ─── Testo ──────────────────────────────────────────────────────────────────

/** Helvetica scrive in WinAnsi: quello che c'è dentro resta (trattini lunghi, apici,
 *  euro), il resto diventa «?» — meglio di un PDF che non si genera. */
export function stampabile(valore: unknown): string {
  return String(valore ?? "")
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    // Il meno tipografico di `euroConSegno` (U+2212) e le spaziature strette non stanno
    // in WinAnsi: diventavano «?129,40 €» al posto di «-129,40 €».
    .replace(/\u2212/g, "-")
    .replace(/[\u00A0\u202F\u2009\u2007]/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF\n–—‘’“”•…€]/gu, "?");
}

/** Il testo spezzato nelle righe che stanno in `larghezza`. */
export function aCapo(valore: unknown, font: PDFFont, corpo: number, larghezza: number): string[] {
  const righe: string[] = [];
  for (const paragrafo of stampabile(valore).split("\n")) {
    if (!paragrafo.trim()) { righe.push(""); continue; }
    let riga = "";
    for (const parola of paragrafo.trim().split(/\s+/)) {
      const prova = riga ? `${riga} ${parola}` : parola;
      if (font.widthOfTextAtSize(prova, corpo) <= larghezza) { riga = prova; continue; }
      if (riga) righe.push(riga);
      riga = "";
      for (const lettera of parola) {
        if (riga && font.widthOfTextAtSize(riga + lettera, corpo) > larghezza) { righe.push(riga); riga = ""; }
        riga += lettera;
      }
    }
    if (riga) righe.push(riga);
  }
  return righe.length > 0 ? righe : [""];
}

// ─── I dati del documento ───────────────────────────────────────────────────

export interface RigaFatturaPdf {
  descrizione: string;
  quantita: string;
  unita: string;
  prezzo: string;
  sconto: string;
  iva: string;
  importo: string;
}

export interface RataFatturaPdf {
  etichetta: string;
  scadenza: string;
  importo: string;
}

export interface FatturaPdfDati {
  /** «FATTURA», «NOTA DI CREDITO»: come in testata. */
  titolo: string;
  senzaPrezzi?: boolean;
  trasporto?: string[];
  numero: string;
  data: string;
  scadenza: string;
  /** La cifra in evidenza accanto agli estremi: «Totale da pagare 3.105,60 €». */
  evidenza: { etichetta: string; importo: string };
  emittente: { nome: string; forma: string; righe: string[] };
  destinatario: { nome: string; righe: string[] };
  riferimenti: Array<{ etichetta: string; valore: string }>;
  righe: RigaFatturaPdf[];
  conSconto: boolean;
  riepilogoIva: Array<{ aliquota: string; imponibile: string; imposta: string }>;
  totali: VoceTotale[];
  pagamento: { metodo: string; righe: string[]; rate: RataFatturaPdf[] } | null;
  note: string[];
  clausole: string[];
  noteFiscali: string[];
  /** «Copia di cortesia…» oppure «Bozza da verificare». */
  avviso: string;
  piede: string;
  tema: { accento: string; accentoTesto: string; evidenza: string; evidenzaTesto: string; tinta: string; tintaBordo: string };
  logoScala: number;
  logoAllineamento: "left" | "center" | "right";
  nomeFile: string;
}

const pulito = (v: unknown): string => String(v ?? "").trim();

/** «22%», «0% (N6.3)». Nel database la natura ha il trattino basso, nel documento il punto. */
function aliquotaLeggibile(aliquota: unknown, natura: unknown): string {
  const n = pulito(natura).replace(/_/g, ".");
  return `${pulito(aliquota) || "0"}%${n ? ` (${n})` : ""}`;
}

/** «bank_transfer» non dice niente al cliente: i codici delle importate in parole. */
const PAGAMENTO_IMPORTATE: Record<string, string> = {
  bank_transfer: "Bonifico bancario",
  cash: "Contanti",
  check: "Assegno",
  credit_card: "Carta di credito",
  direct_debit: "Addebito diretto (SDD)",
  riba: "RiBa",
  rid: "RID",
  paypal: "PayPal",
  cash_on_delivery: "Contrassegno",
};

function pagamentoLeggibile(valore: unknown): string {
  const v = pulito(valore);
  return v ? (PAGAMENTO_IMPORTATE[v.toLowerCase()] ?? v) : "";
}

/**
 * Un documento dello storico non ha righe: è stato ricostruito in migrazione dal
 * movimento contabile del gestionale di prima (Impresa Vulcano: 275 fatture del 2025
 * «ricostruite dalla prima nota MEXAL», col solo totale). Il totale diventa una riga
 * sola con la causale conservata, e il documento lo dichiara.
 */
function righeDiCortesia(descrizione: string, totale: number): RigaFatturaPdf[] {
  return [{
    descrizione: descrizione || "Prestazioni come da documento originale",
    quantita: "1",
    unita: "",
    prezzo: euro(totale),
    sconto: "",
    iva: "",
    importo: euro(totale),
  }];
}

const AVVISO_STORICO =
  "Documento dello storico: ricostruito dalla contabilità del gestionale precedente. "
  + "Il dettaglio delle righe è quello del documento originale emesso allora.";

/** «Ricostruita dalla prima nota MEXAL: MAZZOLARI 1° ACC SOLAIO» → la sola causale. */
function causaleStorica(nota: unknown): string {
  const testo = pulito(nota);
  const dopoDuePunti = /ricostruit[ao][^:]*:\s*(.+)$/i.exec(testo);
  if (dopoDuePunti) return dopoDuePunti[1].trim();
  return /^(importata|ricostruit)/i.test(testo) ? "" : testo;
}

function nomeFileDa(titolo: string, numero: string): string {
  const base = `${titolo} ${numero || ""}`.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ");
  return base.replace(/\s/g, "_").slice(0, 80) || "Documento";
}

/** I dati del PDF da un documento fiscale di EiC (documenti_fiscali + anagrafica_azienda). */
export function datiPdfDaDocumento(documento: Record<string, any>, azienda: Record<string, any>): FatturaPdfDati {
  const doc = nativePdfSnapshot(documento);
  const isDdt = doc.tipo === "ddt";
  const righe: Array<Record<string, any>> = Array.isArray(doc.righe) ? doc.righe : [];
  const riepilogo: Array<Record<string, any>> = Array.isArray(doc.riepilogo_iva) ? doc.riepilogo_iva : [];
  const snap: Record<string, any> = doc.cliente_snapshot || {};
  const scadenze: Array<Record<string, any>> = Array.isArray(doc.scadenze_pagamento) ? doc.scadenze_pagamento : [];
  const piano = pianoStampa(doc.metodo_pagamento_codice, scadenze);
  const beneficiario = (piano.usaBase || doc.origine === "importata") && mostraCoordinateBeneficiario(doc.metodo_pagamento_codice, doc.origine);
  const addebito = piano.usaBase && doc.origine !== "importata" && eAddebitoSulCliente(doc.metodo_pagamento_codice) ? snap.coordinate_addebito : undefined;
  const titolo = etichettaTipoDocumento(doc.tipo);
  const numero = pulito(doc.numero);
  const fiscale = TIPI_FISCALI.includes(String(doc.tipo));
  const privato = !pulito(snap.partita_iva);
  const evidenza = importoInEvidenza(doc);

  const rea = iscrizioneRea(azienda as never);
  const piva = pulito(azienda.partita_iva);
  const cf = pulito(azienda.codice_fiscale);
  const emittente = {
    nome: pulito(azienda.ragione_sociale) || pulito(azienda.nome_commerciale) || "Azienda",
    forma: formaGiuridicaDaMostrare(azienda.ragione_sociale, azienda.forma_giuridica),
    righe: [
      indirizzoInRiga(azienda),
      [piva && `P.IVA ${piva}`, cf && cf !== piva ? `C.F. ${cf}` : ""].filter(Boolean).join(" · "),
      rea
        ? [`REA ${rea.ufficio}-${rea.numero}`,
           rea.capitale !== null ? `Capitale sociale versato ${euro(rea.capitale)}` : "",
           rea.socioUnico === "SU" ? "Socio unico" : "",
           rea.stato === "LS" ? "In liquidazione" : ""].filter(Boolean).join(" · ")
        : "",
      [pulito(azienda.pec) && `PEC ${pulito(azienda.pec)}`, pulito(azienda.telefono) && `Tel. ${pulito(azienda.telefono)}`]
        .filter(Boolean).join(" · "),
      [pulito(azienda.email), pulito(azienda.sito_web)].filter(Boolean).join(" · "),
    ].filter(Boolean),
  };

  const pivaCliente = pulito(snap.partita_iva);
  const cfCliente = pulito(snap.codice_fiscale);
  const destinatario = {
    nome: nomeDestinatario(snap) || "Cliente",
    righe: [
      indirizzoInRiga(snap),
      [pivaCliente && `P.IVA ${pivaCliente}`, cfCliente && cfCliente !== pivaCliente ? `C.F. ${cfCliente}` : ""]
        .filter(Boolean).join(" · "),
      [pulito(snap.codice_sdi) && `Codice SDI ${pulito(snap.codice_sdi)}`, pulito(snap.pec) && `PEC ${pulito(snap.pec)}`]
        .filter(Boolean).join(" · "),
    ].filter(Boolean),
  };

  const pagamento = (doc.metodo_pagamento_codice || piano.diversi)
    ? {
      metodo: piano.diversi ? "Metodi per rata" : nomeModalitaPagamento(doc.metodo_pagamento_codice, doc.metodo_pagamento_nome),
      righe: [
        beneficiario && pulito(doc.iban_pagamento) && `IBAN del beneficiario ${ibanLeggibile(doc.iban_pagamento)}`,
        beneficiario && pulito(doc.intestatario_conto) && `Intestatario: ${pulito(doc.intestatario_conto)}`,
        beneficiario && pulito(doc.nome_banca) && `Banca: ${pulito(doc.nome_banca)}`,
        beneficiario && pulito(doc.bic_pagamento) && `BIC: ${pulito(doc.bic_pagamento)}`,
        pulito(addebito?.iban) && `IBAN di addebito ${ibanLeggibile(addebito.iban)}`,
        pulito(addebito?.iban) && pulito(addebito.bic) && `BIC di addebito: ${pulito(addebito.bic)}`,
      ].filter(Boolean) as string[],
      rate: scadenze.map((s) => ({
        etichetta: `Rata ${pulito(s.numero_rata) || "—"}${piano.dettaglio(s)}${s.pagato ? " · pagata" : ""}`,
        scadenza: dataBreve(s.data_scadenza),
        importo: euro(s.importo),
      })),
    }
    : null;

  const forfettario = azienda.regime_fiscale === "RF19"
    ? ["Operazione effettuata ai sensi dell'art. 1, commi da 54 a 89, L. n. 190/2014. Non soggetta a ritenuta d'acconto ai sensi del comma 67, L. n. 190/2014."]
    : [];

  return {
    titolo,
    senzaPrezzi: isDdt,
    trasporto: isDdt ? righeTrasportoDdt(doc) : [],
    numero,
    data: dataBreve(doc.data_emissione),
    scadenza: !isDdt && doc.data_scadenza ? dataBreve(doc.data_scadenza) : "",
    evidenza: { etichetta: evidenza.etichetta, importo: euro(evidenza.importo) },
    emittente,
    destinatario,
    riferimenti: vociRiferimenti(doc),
    righe: righe.map((r) => ({
      descrizione: [pulito(r.descrizione) || "—",
                    pulito(r.codice_articolo) && `Cod. ${pulito(r.codice_articolo)}`,
                    pulito(r.note_riga)].filter(Boolean).join("\n"),
      quantita: quantitaLeggibile(r.quantita),
      unita: pulito(r.unita_misura),
      prezzo: r.prezzo_da_definire ? "Da definire" : euro(r.prezzo_unitario),
      sconto: Number(r.sconto_percentuale) > 0 ? `${quantitaLeggibile(r.sconto_percentuale)}%` : "",
      iva: aliquotaLeggibile(r.aliquota_iva, r.natura_iva),
      importo: r.prezzo_da_definire ? "—" : euro(importoRiga(r)),
    })),
    conSconto: !isDdt && righe.some((r) => (Number(r.sconto_percentuale) || 0) > 0),
    riepilogoIva: (isDdt ? [] : riepilogo).map((r) => ({
      aliquota: aliquotaLeggibile(r.aliquota, r.natura),
      imponibile: euro(r.imponibile),
      imposta: euro(r.imposta),
    })),
    totali: isDdt ? [] : vociTotali(doc),
    pagamento: isDdt ? null : pagamento,
    note: [pulito(doc.note_documento)].filter(Boolean),
    clausole: clausoleDocumento(doc),
    noteFiscali: isDdt ? [] : fiscale ? [...noteFiscali(doc), ...forfettario] : forfettario,
    avviso: !fiscale
      ? ""
      : doc.stato === "bozza"
        ? "Bozza da verificare. Documento non ancora emesso."
        : `Copia di cortesia. La fattura con valore fiscale è il file XML trasmesso al Sistema di Interscambio (SdI).${
          privato ? " L'originale è disponibile nella tua area riservata del sito dell'Agenzia delle Entrate (Fatture e Corrispettivi)." : ""
        }`,
    piede: `${emittente.nome}${piva ? ` — P.IVA ${piva}` : ""}`,
    tema: temaFattura(azienda.colore_primario, azienda),
    logoScala: normalizzaScalaLogo(azienda.scala_logo),
    logoAllineamento: normalizzaAllineamentoLogo(azienda.allineamento_logo),
    nomeFile: nomeFileDa(titolo, numero),
  };
}

/** I dati del PDF da una fattura importata da un altro gestionale (invoices + invoice_lines). */
export function datiPdfDaFatturaImportata(
  fattura: Record<string, any>,
  righe: Array<Record<string, any>>,
  azienda: Record<string, any>,
): FatturaPdfDati {
  const titolo = fattura.document_type === "credit_note"
    ? "NOTA DI CREDITO"
    : fattura.document_type === "proforma" ? "PROFORMA" : "FATTURA";
  const numero = pulito(fattura.invoice_number);
  const imponibile = Number(fattura.subtotal) || 0;
  const iva = Number(fattura.tax_amount) || 0;
  const totale = Number(fattura.total) || 0;
  // Imponibile e IVA a zero con un totale pieno sono il segno del documento ricostruito
  // dalla prima nota: le due voci non si stampano, perché direbbero una cosa falsa.
  const soloTotale = imponibile === 0 && iva === 0 && totale !== 0;
  const totali: VoceTotale[] = soloTotale
    ? [{ voce: "Totale", importo: totale, tipo: "finale" }]
    : [
      { voce: "Imponibile", importo: imponibile },
      { voce: "IVA", importo: iva },
      { voce: "Totale", importo: totale, tipo: "finale" },
    ];

  const piva = pulito(azienda.partita_iva) || pulito(azienda.vat_number);
  const nomeAzienda = pulito(azienda.ragione_sociale) || pulito(azienda.name) || "Azienda";

  return {
    titolo,
    numero,
    data: dataBreve(fattura.issue_date),
    scadenza: fattura.due_date ? dataBreve(fattura.due_date) : "",
    evidenza: { etichetta: "Totale da pagare", importo: euro(totale) },
    emittente: {
      nome: nomeAzienda,
      forma: formaGiuridicaDaMostrare(nomeAzienda, azienda.forma_giuridica),
      righe: [
        indirizzoInRiga(azienda)
          || [pulito(azienda.address), pulito(azienda.zip), pulito(azienda.city)].filter(Boolean).join(", "),
        piva ? `P.IVA ${piva}` : "",
        [pulito(azienda.telefono) || pulito(azienda.phone), pulito(azienda.email)].filter(Boolean).join(" · "),
      ].filter(Boolean),
    },
    destinatario: {
      nome: pulito(fattura.client_company_name) || "Cliente",
      righe: [
        [pulito(fattura.client_address), pulito(fattura.client_zip), pulito(fattura.client_city)].filter(Boolean).join(", "),
        pulito(fattura.client_vat_number) && `P.IVA ${pulito(fattura.client_vat_number)}`,
      ].filter(Boolean) as string[],
    },
    riferimenti: [],
    righe: righe.length > 0
      ? [...righe]
        .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))
        .map((r) => ({
          descrizione: pulito(r.description) || "—",
          quantita: quantitaLeggibile(r.quantity),
          unita: pulito(r.unit),
          prezzo: euro(r.unit_price),
          sconto: Number(r.discount_percent) > 0 ? `${quantitaLeggibile(r.discount_percent)}%` : "",
          iva: `${pulito(r.tax_rate) || "0"}%`,
          importo: euro(r.line_gross ?? r.line_total ?? 0),
        }))
      : righeDiCortesia(causaleStorica(fattura.notes), totale),
    conSconto: righe.some((r) => (Number(r.discount_percent) || 0) > 0),
    riepilogoIva: [],
    totali,
    pagamento: (fattura.payment_terms || fattura.payment_method || fattura.bank_iban)
      ? {
        metodo: pagamentoLeggibile(fattura.payment_terms) || pagamentoLeggibile(fattura.payment_method),
        righe: [pulito(fattura.bank_iban) && `IBAN ${ibanLeggibile(fattura.bank_iban)}`].filter(Boolean) as string[],
        rate: [],
      }
      : null,
    note: [pulito(fattura.footer_text)].filter(Boolean),
    clausole: [],
    noteFiscali: righe.length === 0 ? [AVVISO_STORICO] : [],
    avviso: "",
    piede: `${nomeAzienda}${piva ? ` — P.IVA ${piva}` : ""}`,
    tema: temaFattura(azienda.colore_primario, azienda),
    logoScala: normalizzaScalaLogo(azienda.scala_logo),
    logoAllineamento: normalizzaAllineamentoLogo(azienda.allineamento_logo),
    nomeFile: nomeFileDa(titolo, numero),
  };
}

// ─── Il logo ────────────────────────────────────────────────────────────────

/**
 * I byte del logo aziendale. Si scarica solo dallo storage pubblico del progetto e dai
 * domini dell'applicazione: l'indirizzo lo scrive l'azienda e qui gira il service role,
 * che non deve andare a prendere pagine altrui.
 */
const DOMINI_LOGO = ["app.ediliziaincloud.com", "ediliziaincloud.com", "www.ediliziaincloud.com"];

export async function leggiLogoDocumento(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  logo: unknown,
  supabaseUrl: string,
): Promise<Uint8Array | null> {
  const indirizzo = pulito(logo);
  if (!indirizzo) return null;
  try {
    if (/^https?:\/\//i.test(indirizzo)) {
      const url = new URL(indirizzo);
      const pubblico = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/`;
      if (!indirizzo.startsWith(pubblico) && !DOMINI_LOGO.includes(url.hostname)) return null;
      const risposta = await fetch(indirizzo);
      if (!risposta.ok) return null;
      return new Uint8Array(await risposta.arrayBuffer());
    }
    for (const bucket of ["company-logos", "company-assets", "modelli-pdf"]) {
      const { data } = await supabaseAdmin.storage.from(bucket).download(indirizzo).catch((): { data: Blob | null } => ({ data: null }));
      if (data) return new Uint8Array(await data.arrayBuffer());
    }
  } catch {
    return null; // un logo che non si scarica non deve fermare la fattura
  }
  return null;
}

/** PNG o JPEG dai primi byte: pdf-lib incorpora solo questi due. */
function formatoLogo(byte: Uint8Array): "png" | "jpg" | null {
  if (byte.length >= 8 && byte[0] === 0x89 && byte[1] === 0x50 && byte[2] === 0x4e && byte[3] === 0x47) return "png";
  if (byte.length >= 3 && byte[0] === 0xff && byte[1] === 0xd8 && byte[2] === 0xff) return "jpg";
  return null;
}

// ─── Il foglio ──────────────────────────────────────────────────────────────

const A4 = { larghezza: 595.28, altezza: 841.89 };
const MM = 72 / 25.4;

function daHex(hex: string) {
  const esadecimale = /^#?[0-9a-fA-F]{6}$/.test(hex.trim()) ? hex.trim().replace("#", "") : "1E293B";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(esadecimale.slice(i, i + 2), 16) / 255);
  return rgb(r, g, b);
}

/**
 * Il documento come PDF A4, impaginato come la copia di cortesia che si scarica
 * dall'app. Va a capo da solo quando le righe non stanno in pagina e ripete
 * l'intestazione della tabella sui fogli successivi.
 */
export async function rendiFatturaPdf(d: FatturaPdfDati, logo?: Uint8Array | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const testo = await pdf.embedFont(StandardFonts.Helvetica);
  const forte = await pdf.embedFont(StandardFonts.HelveticaBold);

  const M = 14 * MM;              // gli stessi margini del foglio HTML (14 mm ai lati)
  const CW = A4.larghezza - M * 2;
  const inchiostro = daHex("#1E293B");
  const scuro = daHex("#0F172A");
  const grigio = daHex("#475569");
  const tenue = daHex("#64748B");
  const linea = daHex("#E2E8F0");
  const evidenza = daHex(d.tema.evidenza);
  const evidenzaTesto = daHex(d.tema.evidenzaTesto);
  const accentoTesto = daHex(d.tema.accentoTesto);
  const tinta = daHex(d.tema.tinta);
  const tintaBordo = daHex(d.tema.tintaBordo);
  const bianco = rgb(1, 1, 1);

  let pagina: PDFPage = pdf.addPage([A4.larghezza, A4.altezza]);
  const ALTO = A4.altezza - 12 * MM;
  let y = ALTO;

  pdf.setTitle(`${d.titolo} ${d.numero}`.trim());
  pdf.setCreator("Edilizia in Cloud");

  const scrivi = (t: string, x: number, yy: number, corpo: number, font = testo, colore = inchiostro) =>
    pagina.drawText(stampabile(t), { x, y: yy, size: corpo, font, color: colore });
  const scriviADestra = (t: string, destra: number, yy: number, corpo: number, font = testo, colore = inchiostro) =>
    scrivi(t, destra - font.widthOfTextAtSize(stampabile(t), corpo), yy, corpo, font, colore);
  const etichetta = (t: string, x: number, yy: number, colore = tenue) =>
    scrivi(t.toUpperCase(), x, yy, 7, forte, colore);

  const FONDO_PAGINA = 20 * MM;
  const nuovaPagina = () => { pagina = pdf.addPage([A4.larghezza, A4.altezza]); y = ALTO; };
  const serve = (altezza: number) => { if (y - altezza < FONDO_PAGINA) nuovaPagina(); };
  const riquadro = (x: number, larghezza: number, altezza: number, yy: number, colorato = false) =>
    pagina.drawRectangle({
      x, y: yy - altezza, width: larghezza, height: altezza,
      borderColor: colorato ? tintaBordo : linea, borderWidth: 0.75,
      color: colorato ? tinta : bianco,
    });

  // ── Testata ──
  let yTestata = y;
  let logoSeparato = false;
  if (logo) {
    const formato = formatoLogo(logo);
    if (formato) {
      try {
        const immagine = formato === "png" ? await pdf.embedPng(logo) : await pdf.embedJpg(logo);
        // Le misure sono quelle scelte dall'azienda (Impostazioni → Fatturazione): 22 mm
        // di altezza e 70 mm di larghezza di serie, moltiplicati per la sua scala.
        const scala = Math.max(10, d.logoScala) / 100;
        const fattore = Math.min((22 * MM * scala) / immagine.height, Math.min(CW, 70 * MM * scala) / immagine.width);
        const larghezza = immagine.width * fattore;
        const altezza = immagine.height * fattore;
        logoSeparato = d.logoAllineamento !== "left" || scala > 1;
        const x = d.logoAllineamento === "center"
          ? M + (CW - larghezza) / 2
          : d.logoAllineamento === "right" ? M + CW - larghezza : M;
        pagina.drawImage(immagine, { x, y: y - altezza, width: larghezza, height: altezza });
        yTestata = y - altezza - 3 * MM;
      } catch { /* un logo che pdf-lib non incorpora non ferma la fattura */ }
    }
  }

  // A sinistra chi emette: col logo grande la ragione sociale non si ripete grande.
  let ys = yTestata;
  const corpoRagione = logoSeparato ? 10 : 13;
  scrivi(d.emittente.nome, M, ys - corpoRagione, corpoRagione, forte, scuro);
  ys -= corpoRagione + 4;
  if (d.emittente.forma) { scrivi(d.emittente.forma, M, ys - 8, 8, testo, tenue); ys -= 11; }
  for (const riga of d.emittente.righe) {
    for (const spezzata of aCapo(riga, testo, 7.8, CW * 0.55)) {
      scrivi(spezzata, M, ys - 8, 7.8, testo, grigio);
      ys -= 10.5;
    }
  }

  // A destra il tipo di documento e gli estremi, col totale in evidenza.
  let yd = yTestata;
  scriviADestra(d.titolo, M + CW, yd - 19, 19, forte, accentoTesto);
  yd -= 19 + 10;
  const estremo = (voce: string, valore: string, corpo = 9, colore = scuro) => {
    scriviADestra(valore, M + CW, yd - corpo, corpo, forte, colore);
    scriviADestra(voce, M + CW - forte.widthOfTextAtSize(stampabile(valore), corpo) - 10, yd - corpo + (corpo - 9) / 2, 7.8, testo, tenue);
    yd -= corpo + 5;
  };
  estremo("Numero", d.numero || "BOZZA");
  estremo("Data", d.data);
  if (d.scadenza) estremo("Scadenza", d.scadenza);
  if (!d.senzaPrezzi) estremo(d.evidenza.etichetta, d.evidenza.importo, 13, evidenzaTesto);

  y = Math.min(ys, yd) - 8;
  pagina.drawRectangle({ x: M, y, width: CW, height: 1.5, color: evidenza });
  y -= 16;

  // ── Destinatario e riferimenti, affiancati ──
  const larghezzaSx = CW * 0.52;
  const larghezzaDx = CW - larghezzaSx - 10;
  const xDx = M + larghezzaSx + 10;
  const righeDest = d.destinatario.righe.flatMap((r) => aCapo(r, testo, 8, larghezzaSx - 20));
  const altezzaDest = 14 + 16 + righeDest.length * 10 + 12;
  const righeRifTotali = d.riferimenti.reduce((n, r) => {
    const largheggia = forte.widthOfTextAtSize(stampabile(r.etichetta), 8) + 6;
    return n + aCapo(r.valore, testo, 8, larghezzaDx - 20 - largheggia).length;
  }, 0);
  const altezzaRif = d.riferimenti.length > 0 ? 16 + righeRifTotali * 10 + d.riferimenti.length * 3 + 10 : 0;
  const altezzaFascia = Math.max(altezzaDest, altezzaRif);
  serve(altezzaFascia + 12);

  riquadro(M, larghezzaSx, altezzaFascia, y);
  etichetta("Destinatario", M + 10, y - 14);
  scrivi(d.destinatario.nome, M + 10, y - 30, 11, forte, scuro);
  let yDest = y - 42;
  for (const riga of righeDest) { scrivi(riga, M + 10, yDest, 8, testo, grigio); yDest -= 10; }

  if (d.riferimenti.length > 0) {
    riquadro(xDx, larghezzaDx, altezzaFascia, y, true);
    let yRif = y - 16;
    for (const r of d.riferimenti) {
      const largheggia = forte.widthOfTextAtSize(stampabile(r.etichetta), 8) + 6;
      const spezzate = aCapo(r.valore, testo, 8, larghezzaDx - 20 - largheggia);
      scrivi(r.etichetta, xDx + 10, yRif, 8, forte, accentoTesto);
      spezzate.forEach((s, i) => scrivi(s, xDx + 10 + largheggia, yRif - i * 10, 8, testo, inchiostro));
      yRif -= spezzate.length * 10 + 3;
    }
  }
  y -= altezzaFascia + 18;

  // ── Le righe del documento ──
  const colSconto = d.conSconto ? 40 : 0;
  const xNum = M + 4;
  const xDescrizione = M + 22;
  const rImporto = M + CW - 6;
  const rIva = rImporto - 78;
  const rSconto = d.conSconto ? rIva - 48 : 0;
  const rPrezzo = rIva - 48 - colSconto;
  const xUnita = d.senzaPrezzi ? M + CW - 35 : rPrezzo - 100;
  const rQta = xUnita - 8;
  const larghezzaDescrizione = rQta - 38 - xDescrizione;

  const intestazioneRighe = () => {
    serve(26);
    pagina.drawRectangle({ x: M, y: y - 16, width: CW, height: 18, color: tinta });
    const b = y - 11;
    scrivi("#", xNum, b, 7.5, forte, tenue);
    scrivi("DESCRIZIONE", xDescrizione, b, 7.5, forte, tenue);
    scriviADestra("Q.TÀ", rQta, b, 7.5, forte, tenue);
    scrivi("U.M.", xUnita, b, 7.5, forte, tenue);
    if (!d.senzaPrezzi) {
      scriviADestra("PREZZO", rPrezzo, b, 7.5, forte, tenue);
      if (d.conSconto) scriviADestra("SC.%", rSconto, b, 7.5, forte, tenue);
      scriviADestra("IVA", rIva, b, 7.5, forte, tenue);
      scriviADestra("IMPORTO", rImporto, b, 7.5, forte, tenue);
    }
    y -= 22;
  };

  if (d.righe.length > 0) {
    intestazioneRighe();
    d.righe.forEach((r, i) => {
      const spezzate = aCapo(r.descrizione, testo, 9, larghezzaDescrizione);
      const altezza = Math.max(20, spezzate.length * 11 + 8);
      if (y - altezza < FONDO_PAGINA) { nuovaPagina(); intestazioneRighe(); }
      const b = y - 10;
      scrivi(String(i + 1), xNum, b, 9, testo, tenue);
      spezzate.forEach((s, k) => scrivi(s, xDescrizione, b - k * 11, 9, testo, inchiostro));
      scriviADestra(r.quantita, rQta, b, 9, testo, inchiostro);
      scrivi(aCapo(r.unita, testo, 9, 36)[0], xUnita, b, 9, testo, tenue);
      if (!d.senzaPrezzi) {
        scriviADestra(r.prezzo, rPrezzo, b, 9, testo, inchiostro);
        if (d.conSconto && r.sconto) scriviADestra(r.sconto, rSconto, b, 9, testo, tenue);
        scriviADestra(r.iva, rIva, b, 9, testo, tenue);
        scriviADestra(r.importo, rImporto, b, 9, forte, inchiostro);
      }
      y -= altezza;
      pagina.drawLine({ start: { x: M, y: y + 2 }, end: { x: M + CW, y: y + 2 }, thickness: 0.5, color: linea });
    });
    y -= 16;
  }

  // ── I conti: a sinistra riepilogo IVA e pagamento, a destra totali e note ──
  const altezzaConti = (() => {
    const pag = d.pagamento ? 14 + 14 + (d.pagamento.righe.length + d.pagamento.rate.length) * 11 + 16 : 0;
    const iva = d.riepilogoIva.length > 0 ? 18 + d.riepilogoIva.length * 13 + 8 : 0;
    const tot = d.totali.reduce((n, v) => n + (v.tipo === "finale" ? 32 : 15), 0);
    const note = d.note.length > 0 ? 40 + d.note.length * 22 : 0;
    return Math.max(pag + iva, tot + note) + 10;
  })();
  serve(altezzaConti);

  const yConti = y;
  let ySx = yConti;

  if (d.riepilogoIva.length > 0) {
    etichetta("Aliquota IVA", M, ySx - 8);
    scriviADestra("IMPONIBILE", M + larghezzaSx - 92, ySx - 8, 7, forte, tenue);
    scriviADestra("IMPOSTA", M + larghezzaSx, ySx - 8, 7, forte, tenue);
    ySx -= 20;
    for (const r of d.riepilogoIva) {
      scrivi(r.aliquota, M, ySx, 9, testo, inchiostro);
      scriviADestra(r.imponibile, M + larghezzaSx - 92, ySx, 9, testo, inchiostro);
      scriviADestra(r.imposta, M + larghezzaSx, ySx, 9, testo, inchiostro);
      ySx -= 13;
    }
    ySx -= 8;
  }

  if (d.pagamento) {
    const righePag = [
      ...d.pagamento.righe,
      ...d.pagamento.rate.map((r) => `${r.etichetta} · ${r.scadenza} · ${r.importo}`),
    ].flatMap((r) => aCapo(r, testo, 8.5, larghezzaSx - 20));
    const altezzaPag = 14 + 16 + righePag.length * 11 + 12;
    riquadro(M, larghezzaSx, altezzaPag, ySx);
    etichetta("Pagamento", M + 10, ySx - 14);
    scrivi(d.pagamento.metodo, M + 10, ySx - 30, 9.5, forte, inchiostro);
    let yp = ySx - 42;
    for (const riga of righePag) { scrivi(riga, M + 10, yp, 8.5, testo, grigio); yp -= 11; }
    ySx -= altezzaPag + 12;
  }

  let yDx = yConti;
  for (const v of d.totali) {
    if (v.tipo === "finale") {
      pagina.drawRectangle({ x: xDx, y: yDx - 26, width: larghezzaDx, height: 28, color: tinta });
      scrivi(v.voce, xDx + 10, yDx - 18, 12, forte, evidenzaTesto);
      scriviADestra(euroConSegno(v.importo), xDx + larghezzaDx - 10, yDx - 18, 13, forte, evidenzaTesto);
      yDx -= 34;
      continue;
    }
    const totaleDoc = v.tipo === "totale";
    if (totaleDoc) {
      pagina.drawLine({ start: { x: xDx, y: yDx + 3 }, end: { x: xDx + larghezzaDx, y: yDx + 3 }, thickness: 1, color: inchiostro });
      yDx -= 5;
    }
    scrivi(v.voce, xDx + 10, yDx - 9, totaleDoc ? 10 : 9.5, totaleDoc ? forte : testo, totaleDoc ? inchiostro : grigio);
    scriviADestra(euroConSegno(v.importo), xDx + larghezzaDx - 10, yDx - 9, totaleDoc ? 10 : 9.5, totaleDoc ? forte : testo, inchiostro);
    yDx -= 15;
  }

  if (d.note.length > 0) {
    const righeNote = d.note.flatMap((n) => aCapo(n, testo, 8.5, larghezzaDx - 20));
    const altezzaNote = 14 + 16 + righeNote.length * 11 + 10;
    riquadro(xDx, larghezzaDx, altezzaNote, yDx - 6);
    etichetta("Note", xDx + 10, yDx - 20);
    let yn = yDx - 36;
    for (const riga of righeNote) { scrivi(riga, xDx + 10, yn, 8.5, testo, grigio); yn -= 11; }
    yDx -= altezzaNote + 12;
  }

  y = Math.min(ySx, yDx) - 12;

  // ── Clausole, note fiscali, avviso di cortesia ──
  const blocco = (titolo: string, righe: string[]) => {
    if (righe.length === 0) return;
    serve(24);
    etichetta(titolo, M, y - 8);
    y -= 18;
    for (const riga of righe) {
      for (const s of aCapo(riga, testo, 8, CW)) { serve(12); scrivi(s, M, y, 8, testo, grigio); y -= 10.5; }
    }
    y -= 6;
  };
  blocco("Trasporto", d.trasporto ?? []);
  blocco("Clausole", d.clausole);
  blocco("Note fiscali", d.noteFiscali);
  if (d.avviso) {
    serve(24);
    for (const s of aCapo(d.avviso, testo, 7.5, CW)) { scrivi(s, M, y, 7.5, testo, tenue); y -= 10; }
  }

  // ── Piè su ogni foglio ──
  const fogli = pdf.getPages();
  fogli.forEach((foglio, i) => {
    foglio.drawLine({
      start: { x: M, y: 12 * MM + 14 }, end: { x: M + CW, y: 12 * MM + 14 },
      thickness: 0.5, color: linea,
    });
    foglio.drawText(stampabile(d.piede), { x: M, y: 12 * MM, size: PG.nota, font: testo, color: tenue });
    const pagine = `Pagina ${i + 1} di ${fogli.length} · Documento generato da Edilizia in Cloud`;
    foglio.drawText(stampabile(pagine), {
      x: M + CW - testo.widthOfTextAtSize(stampabile(pagine), PG.nota),
      y: 12 * MM, size: PG.nota, font: testo, color: tenue,
    });
  });

  return await pdf.save();
}

/** Il PDF pronto da allegare: nome del file e contenuto in base64. */
export async function allegatoFatturaPdf(
  d: FatturaPdfDati,
  logo?: Uint8Array | null,
): Promise<{ filename: string; content: string; type: string }> {
  const byte = await rendiFatturaPdf(d, logo);
  let binario = "";
  for (let i = 0; i < byte.length; i += 0x8000) {
    binario += String.fromCharCode(...byte.subarray(i, i + 0x8000));
  }
  return { filename: `${d.nomeFile}.pdf`, content: btoa(binario), type: "application/pdf" };
}
