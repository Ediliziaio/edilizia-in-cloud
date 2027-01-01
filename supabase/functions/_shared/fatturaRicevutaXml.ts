import { leggiImportiFsm10 } from "./fatturapaReader.ts";
/**
 * Lettura di una fattura RICEVUTA (passiva) per la tabella fatture_ricevute.
 *
 * Stava dentro ricevi-sdi. Dal 24/09/2026 la usano in due: ricevi-sdi (il
 * caricamento a mano e il webhook) e openapi-fatture-ricevute (l'importazione
 * automatica). Il parser XML lo passa chi chiama, come in fatturapaReader.ts:
 * deno_dom sul server, il DOM di jsdom nei test — così quello che gira e
 * quello che si prova sono la stessa funzione.
 *
 * Due correzioni rispetto alla versione che stava in ricevi-sdi:
 *   · l'imponibile si prende dai DatiRiepilogo, come l'imposta: è il numero
 *     che va nel registro IVA. La somma delle righe può differire di qualche
 *     centesimo per gli arrotondamenti (lo SDI tollera fino a un euro).
 *   · un file con più fatture (un «lotto») si legge per la PRIMA: prima si
 *     prendevano numero e data della prima e si sommavano righe e riepiloghi
 *     di tutte, e ne usciva una fattura che non esiste.
 */
import type { DocumentoXml, ElementoXml, LettoreXml } from "./fatturapaReader.ts";
import { tipoRigaFattura } from "./tipoRigaFattura.ts";

export interface FatturaRicevutaLetta {
  cedente_regime_fiscale?: string;
  cedente_piva: string;
  cedente_cf: string;
  cedente_ragione_sociale: string;
  cedente_paese: string;
  cedente_indirizzo: string;
  cedente_cap: string;
  cedente_comune: string;
  cedente_provincia: string;
  /** Chi riceve: serve al webhook per trovare l'azienda. */
  cessionario_piva: string;
  cessionario_cf: string;
  tipo_documento: string;
  numero_fattura: string;
  data_fattura: string;
  imponibile_totale: number;
  iva_totale: number;
  totale_documento: number;
  righe: Array<Record<string, unknown>>;
  riepilogo_iva: Array<Record<string, unknown>>;
  sdi_id_trasmissione: string;
  sdi_progressivo: string;
  /** Fatture nel file: più di una è un lotto, e qui c'è solo la prima. */
  fatture_nel_file: number;
  /** DatiFattureCollegate: le fatture che il documento dichiara di rettificare (nota di credito). */
  fatture_collegate: RiferimentoFattura[];
  /** Avviso per chi apre la fattura: dati presi alla meglio, da controllare sul file. */
  note_import?: string;
}

export interface RiferimentoFattura {
  numero: string;
  data: string | null;
}

type Nodo = ElementoXml | DocumentoXml;

function primo(el: Nodo | null | undefined, tag: string): ElementoXml | null {
  if (!el) return null;
  const trovati = el.getElementsByTagName(tag);
  return trovati.length > 0 ? trovati[0] : null;
}

function testo(el: Nodo | null | undefined, tag: string): string {
  return primo(el, tag)?.textContent?.trim() ?? "";
}

function numero(el: Nodo | null | undefined, tag: string): number {
  const v = testo(el, tag).replace(",", ".");
  const n = v ? parseFloat(v) : 0;
  return Number.isFinite(n) ? n : 0;
}

// Uno zero dichiarato è diverso da un campo assente.
function totaleDichiarato(testo: string): number | null {
  const valore = testo.trim().replace(",", ".");
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(valore)) return null;
  const n = Number(valore);
  return Number.isFinite(n) ? n : null;
}

const due = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Legge la fattura. Ritorna null se il file non è una fattura elettronica
 * leggibile (manca l'intestazione, il corpo o il fornitore): mai un oggetto a
 * metà, che diventerebbe un costo sbagliato in contabilità.
 */
/**
 * Toglie i prefissi di namespace dai nomi degli elementi (`p:Numero`,
 * `ns3:Data` → `Numero`, `Data`). Nello schema FatturaPA i figli non hanno
 * prefisso e basta il nome, ma alcuni programmi di fatturazione lo scrivono su
 * ogni elemento: con `getElementsByTagName("Numero")` quei file risultavano
 * senza numero, data e fornitore. Gli attributi (xmlns:p, xsi:…) non si toccano.
 */
export function senzaPrefissi(xml: string): string {
  return xml.replace(/<(\/?)[A-Za-z_][\w.-]*:(?=[A-Za-z_])/g, "<$1");
}

/**
 * Perché un file non è una fattura leggibile, in una riga per il registro degli
 * errori (sdi_log): il messaggio generico non dice quale pezzo manca.
 */
export function motivoNonLeggibile(xml: string, parser: LettoreXml): string {
  const pulito = senzaPrefissi(xml);
  let doc: DocumentoXml | null;
  try {
    doc = parser.parseFromString(pulito, "text/xml");
  } catch (e) {
    return `XML non interpretabile (${e instanceof Error ? e.message : "errore"})`;
  }
  if (!doc) return "XML vuoto";
  if (doc.getElementsByTagName("parsererror").length > 0) return "XML malformato";
  const inizio = pulito.replace(/<\?xml[^>]*\?>/i, "").trim().slice(0, 80).replace(/\s+/g, " ");
  if (doc.getElementsByTagName("FatturaElettronicaHeader").length === 0) return `manca FatturaElettronicaHeader (il file inizia con: ${inizio})`;
  const corpi = doc.getElementsByTagName("FatturaElettronicaBody");
  if (corpi.length === 0) return "manca FatturaElettronicaBody";
  if (doc.getElementsByTagName("CedentePrestatore").length === 0) return "manca CedentePrestatore";
  const dgd = primo(corpi[0], "DatiGeneraliDocumento");
  if (!dgd) return "manca DatiGeneraliDocumento";
  if (!testo(dgd, "Numero")) return "manca il Numero della fattura";
  return `data non valida: «${testo(dgd, "Data")}»`;
}

export function leggiFatturaRicevuta(xml: string, parser: LettoreXml, indiceCorpo = 0): FatturaRicevutaLetta | null {
  xml = senzaPrefissi(xml);
  let doc: DocumentoXml | null;
  try {
    doc = parser.parseFromString(xml, "text/xml");
  } catch {
    return null;
  }
  if (!doc || doc.getElementsByTagName("parsererror").length > 0) return null;

  const header = primo(doc, "FatturaElettronicaHeader");
  const corpi = doc.getElementsByTagName("FatturaElettronicaBody");
  const body = corpi.length > indiceCorpo ? corpi[indiceCorpo] : null;
  if (!header || !body) return null;

  const ced = primo(header, "CedentePrestatore");
  if (!ced) return null;
  const idCed = primo(ced, "IdFiscaleIVA");
  let ragioneSociale = testo(ced, "Denominazione");
  if (!ragioneSociale) ragioneSociale = [testo(ced, "Nome"), testo(ced, "Cognome")].filter(Boolean).join(" ");
  const sede = primo(ced, "Sede");

  const ces = primo(header, "CessionarioCommittente");
  const dgd = primo(body, "DatiGeneraliDocumento");
  // Numero e data sono la chiave della fattura (e la data è obbligatoria in
  // tabella): senza, non è una fattura da registrare.
  if (!testo(dgd, "Numero") || !/^\d{4}-\d{2}-\d{2}$/.test(testo(dgd, "Data"))) return null;

  // Righe e riepiloghi del PRIMO corpo soltanto.
  const righe: Array<Record<string, unknown>> = [];
  let sommaRighe = 0;
  // Una fattura che cita le bolle (DatiDDT) è una fattura di merce consegnata: le sue righe con
  // quantità e unità sono materiale anche senza codice articolo.
  const citaDdt = body.getElementsByTagName("DatiDDT").length > 0;
  Array.from(body.getElementsByTagName("DettaglioLinee")).forEach((r, i) => {
    const prezzoTotale = numero(r, "PrezzoTotale");
    const codici = Array.from(r.getElementsByTagName("CodiceArticolo"))
      .map(c => ({ tipo: testo(c, "CodiceTipo"), valore: testo(c, "CodiceValore") }))
      .filter(c => c.valore);
    sommaRighe += prezzoTotale;
    // La quantità è facoltativa nell'XML (un servizio a corpo spesso non l'ha). «quantita» resta 1
    // per chi la usa nei conti, ma «quantita_assente» dice che quell'1 non viene dal fornitore:
    // non va confrontato con una bolla né caricato in giacenza.
    const quantitaScritta = testo(r, "Quantita") ? numero(r, "Quantita") : null;
    const unita = testo(r, "UnitaMisura");
    const tipoCessione = testo(r, "TipoCessionePrestazione");
    const descrizione = testo(r, "Descrizione");
    const prezzoUnitario = numero(r, "PrezzoUnitario");
    const tipo = tipoRigaFattura({
      descrizione, quantita: quantitaScritta, unita_misura: unita, prezzo_unitario: prezzoUnitario,
      imponibile: prezzoTotale, codice_articolo: codici[0]?.valore ?? null, tipo_cessione: tipoCessione,
    }, citaDdt);
    righe.push({
      numero_linea: i + 1,
      descrizione,
      quantita: quantitaScritta || 1,
      ...(quantitaScritta ? {} : { quantita_assente: true }),
      prezzo_unitario: prezzoUnitario,
      imponibile: prezzoTotale,
      aliquota_iva: String(numero(r, "AliquotaIVA")),
      natura_iva: testo(r, "Natura") || null,
      ...(unita ? { unita_misura: unita } : {}),
      ...(codici.length ? { codice_articolo: codici[0].valore, codici_articolo: codici } : {}),
      ...(tipoCessione ? { tipo_cessione: tipoCessione } : {}),
      tipo_riga: tipo.tipo,
      tipo_riga_motivo: tipo.motivo,
    });
  });

  const riepilogo: Array<Record<string, unknown>> = [];
  let imponibile = 0;
  let imposta = 0;
  for (const r of Array.from(body.getElementsByTagName("DatiRiepilogo"))) {
    const imp = numero(r, "ImponibileImporto");
    const iva = numero(r, "Imposta");
    imponibile += imp;
    imposta += iva;
    riepilogo.push({
      aliquota: String(numero(r, "AliquotaIVA")),
      natura: testo(r, "Natura") || null,
      imponibile: imp,
      imposta: iva,
      esigibilita: testo(r, "EsigibilitaIVA") || "I",
    });
  }
  if (testo(header, "FormatoTrasmissione") === "FSM10") {
    const semplici = leggiImportiFsm10(body);
    if (!semplici || righe.length || riepilogo.length) return null;
    for (const { descrizione, ...r } of semplici) {
      imponibile += r.imponibile;
      imposta += r.imposta;
      riepilogo.push(r);
      righe.push({ numero_linea: righe.length + 1, descrizione, quantita: 1, quantita_assente: true,
        prezzo_unitario: r.imponibile, imponibile: r.imponibile, aliquota_iva: r.aliquota, natura_iva: r.natura });
    }
  }
  // Senza riepilogo (file malformato) resta la somma delle righe.
  const imponibileTotale = due(riepilogo.length > 0 ? imponibile : sommaRighe);
  const ivaTotale = due(imposta);

  return {
    cedente_regime_fiscale: testo(ced, "RegimeFiscale") || undefined,
    cedente_piva: testo(idCed, "IdCodice"),
    cedente_cf: testo(ced, "CodiceFiscale"),
    cedente_ragione_sociale: ragioneSociale || "Fornitore sconosciuto",
    cedente_paese: testo(idCed, "IdPaese") || "IT",
    cedente_indirizzo: testo(sede, "Indirizzo"),
    cedente_cap: testo(sede, "CAP"),
    cedente_comune: testo(sede, "Comune"),
    cedente_provincia: testo(sede, "Provincia"),
    cessionario_piva: testo(primo(ces, "IdFiscaleIVA"), "IdCodice"),
    cessionario_cf: testo(ces, "CodiceFiscale"),
    tipo_documento: testo(dgd, "TipoDocumento") || "TD01",
    numero_fattura: testo(dgd, "Numero"),
    data_fattura: testo(dgd, "Data"),
    imponibile_totale: imponibileTotale,
    iva_totale: ivaTotale,
    totale_documento: totaleDichiarato(testo(dgd, "ImportoTotaleDocumento")) ?? due(imponibileTotale + ivaTotale),
    righe,
    riepilogo_iva: riepilogo,
    sdi_id_trasmissione: testo(doc, "IdentificativoSdI"),
    sdi_progressivo: testo(primo(header, "DatiTrasmissione"), "ProgressivoInvio"),
    fatture_nel_file: corpi.length,
    fatture_collegate: fattureCollegate(body),
  };
}

/**
 * I riferimenti alle fatture che il corpo rettifica. Dove sono: DatiGenerali/DatiFattureCollegate, uno per
 * fattura; la data è facoltativa. Lo stesso numero ripetuto vale una volta, e un riferimento senza numero non
 * serve a niente.
 */
function fattureCollegate(body: ElementoXml): RiferimentoFattura[] {
  const visti = new Set<string>();
  const out: RiferimentoFattura[] = [];
  for (const r of ["DatiFattureCollegate", "DatiFatturaRettificata"].flatMap(tag => Array.from(body.getElementsByTagName(tag)))) {
    const numero = testo(r, "IdDocumento") || testo(r, "NumeroFR");
    if (!numero || visti.has(numero)) continue;
    visti.add(numero);
    const data = testo(r, "Data") || testo(r, "DataFR");
    out.push({ numero, data: /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : null });
  }
  return out;
}

/**
 * Una fattura che non si riesce a leggere per intero entra lo stesso, coi dati
 * che si trovano, e dice di essere da controllare: meglio una riga incompleta
 * che una fattura di un fornitore che non arriva mai in contabilità. Si cerca
 * col testo, senza interpretare lo schema: funziona anche su file strani.
 * L'originale resta nello storage, quindi niente si perde.
 */
export function lettaDiRiserva(
  xml: string | null,
  contesto: { nomeFile?: string | null; idOpenapi: string; ricevutaIl?: string | null; motivo: string },
): FatturaRicevutaLetta {
  const t = xml ? senzaPrefissi(xml) : "";
  const blocco = (nome: string, dentro = t): string => {
    const m = dentro.match(new RegExp(`<${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</${nome}>`));
    return m ? m[1] : "";
  };
  const campo = (nome: string, dentro = t): string => {
    const m = dentro.match(new RegExp(`<${nome}(?:\\s[^>]*)?>\\s*([^<]*?)\\s*</${nome}>`));
    return (m ? m[1] : "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
  };
  const importo = (nome: string, dentro = t) => {
    const n = parseFloat(campo(nome, dentro).replace(",", "."));
    return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
  };

  const ced = blocco("CedentePrestatore");
  const idIva = blocco("IdFiscaleIVA", ced);
  const sede = blocco("Sede", ced);
  const generali = blocco("DatiGeneraliDocumento", blocco("FatturaElettronicaBody"));
  let ragione = campo("Denominazione", ced);
  if (!ragione) ragione = [campo("Nome", ced), campo("Cognome", ced)].filter(Boolean).join(" ");

  const data = campo("Data", generali);
  const dataValida = /^\d{4}-\d{2}-\d{2}$/.test(data)
    ? data
    : (contesto.ricevutaIl && /^\d{4}-\d{2}-\d{2}/.test(contesto.ricevutaIl) ? contesto.ricevutaIl.slice(0, 10) : new Date().toISOString().slice(0, 10));
  // Non sommare i riepiloghi di corpi diversi in una fattura di riserva.
  const primoCorpo = blocco("FatturaElettronicaBody") || t.split(/<FatturaElettronicaBody[\s>]/)[1] || t;
  const riepiloghi = Array.from(primoCorpo.matchAll(/<DatiRiepilogo(?:\s[^>]*)?>([\s\S]*?)<\/DatiRiepilogo>/g));
  const imponibile = due(riepiloghi.reduce((acc, r) => acc + importo("ImponibileImporto", r[1]), 0));
  const imposta = due(riepiloghi.reduce((acc, r) => acc + importo("Imposta", r[1]), 0));
  const totale = totaleDichiarato(campo("ImportoTotaleDocumento", generali)) ?? due(imponibile + imposta);

  return {
    cedente_regime_fiscale: campo("RegimeFiscale", ced) || undefined,
    cedente_piva: campo("IdCodice", idIva),
    cedente_cf: campo("CodiceFiscale", blocco("DatiAnagrafici", ced)),
    cedente_ragione_sociale: ragione || "Fornitore da identificare",
    cedente_paese: campo("IdPaese", idIva) || campo("Nazione", sede) || "IT",
    cedente_indirizzo: campo("Indirizzo", sede),
    cedente_cap: campo("CAP", sede),
    cedente_comune: campo("Comune", sede),
    cedente_provincia: campo("Provincia", sede),
    cessionario_piva: campo("IdCodice", blocco("IdFiscaleIVA", blocco("CessionarioCommittente"))),
    cessionario_cf: "",
    tipo_documento: campo("TipoDocumento", generali) || "TD01",
    numero_fattura: campo("Numero", generali) || contesto.nomeFile || `openapi-${contesto.idOpenapi.slice(-8)}`,
    data_fattura: dataValida,
    imponibile_totale: imponibile,
    iva_totale: imposta,
    totale_documento: totale,
    righe: [],
    riepilogo_iva: [],
    sdi_id_trasmissione: "",
    sdi_progressivo: campo("ProgressivoInvio"),
    fatture_nel_file: 1,
    fatture_collegate: [],
    note_import: `Dati incompleti (${contesto.motivo}): controlla fornitore, numero e importi sul file originale.`,
  };
}
