/**
 * Il PDF firmato di una richiesta di firma elettronica (FEA).
 *
 * Fino al 05/10/2026 «firmato» era solo una riga nel database: il PDF restava
 * quello inviato, senza traccia di chi l'aveva firmato né di quando. Ora, a
 * firma completata:
 *  - se il documento è un PDF, ogni pagina porta in basso il timbro «Firmato
 *    elettronicamente da … il … · codice …· pag. x/N»;
 *  - in coda c'è la pagina del certificato di firma: chi, quando, da dove,
 *    come è stato verificato (codice monouso via email), l'impronta SHA-256
 *    del documento, le clausole approvate a parte (art. 1341 c.c.) e il codice
 *    di verifica;
 *  - i vecchi preventivi FV congelati in HTML vengono stampati integralmente,
 *    conservando l'HTML e la sua impronta originali come prova della firma.
 * Il file sta in `quote-pdfs/<azienda>/firmati/<richiesta>.pdf`.
 *
 * `assicuraPdfFirmato` è idempotente: se il file c'è già lo restituisce.
 */
import { clausoleDellaFirma } from "./clausoleFirma.ts";
import { mascheraTelefono } from "./telefonoE164.ts";
import { fotovoltaicoPdfOriginale } from "./fotovoltaicoPdfOriginale.ts";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "https://esm.sh/pdf-lib@1.17.1";

const BUCKET = "quote-pdfs";
const MAX_ORIGINALE = 25 * 1024 * 1024;

export interface PdfFirmatoEsito {
  path: string;
  codiceVerifica: string;
  hash: string;
  creato: boolean;
}

export interface DatiCertificato {
  azienda: string;
  documento: string;
  firmatario: string;
  email: string;
  tipoFirmatario: string;
  firmatoIl: string;
  ip: string | null;
  userAgent: string | null;
  hashDocumento: string | null;
  richiestaId: string;
  codiceVerifica: string;
  clausole: string[];
  recessoAccettato: boolean;
  conTimbro: boolean;
  impronteDiverse: boolean;
  /** Il codice è arrivato anche via SMS a questo numero (già mascherato). */
  telefonoSms?: string | null;
  /** Livello fissato all'invio: il certificato dice solo quello che è. */
  livello?: "avanzata" | "semplice";
  /** Identificazione con documento di riconoscimento (FEA), già mascherata. */
  identita?: string | null;
  /** Dichiarazione di accettazione delle condizioni del servizio (FEA). */
  dichiarazione?: string | null;
}

/** pdf-lib con i font standard scrive solo WinAnsi: tutto il resto diventa un carattere sicuro. */
export function perPdf(testo: unknown): string {
  return String(testo ?? "")
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[−–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[   ]/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^ -~¡-ÿ€]/gu, "?");
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Codice breve che lega richiesta, documento e istante di firma: XXXX-XXXX-XXXX. */
export async function codiceDiVerifica(richiestaId: string, hashDocumento: string | null, firmatoIl: string): Promise<string> {
  const h = await sha256Hex(new TextEncoder().encode(`${richiestaId}|${hashDocumento ?? ""}|${firmatoIl}`));
  const c = h.slice(0, 12).toUpperCase();
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`;
}

export function dataItaliana(iso: string): string {
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).format(new Date(iso));
}

/** Va a capo per larghezza (in punti) con il font dato. */
export function aCapo(testo: string, font: PDFFont, size: number, larghezza: number): string[] {
  const righe: string[] = [];
  let corrente = "";
  for (const parola of perPdf(testo).split(" ")) {
    const prova = corrente ? `${corrente} ${parola}` : parola;
    if (corrente && font.widthOfTextAtSize(prova, size) > larghezza) {
      righe.push(corrente);
      corrente = parola;
    } else {
      corrente = prova;
    }
  }
  if (corrente) righe.push(corrente);
  return righe;
}

/**
 * Timbro in basso su ogni pagina del documento originale. Con più firmatari
 * (preventivo cointestato) ognuno ha la sua riga, una sopra l'altra.
 */
function timbra(pagine: PDFPage[], font: PDFFont, d: DatiCertificato, riga = 0) {
  const totale = pagine.length;
  const base = 5 + riga * 12;
  pagine.forEach((p, i) => {
    const { width } = p.getSize();
    const testo = perPdf(`Firmato elettronicamente da ${d.firmatario} il ${d.firmatoIl} - Cod. verifica ${d.codiceVerifica} - pag. ${i + 1}/${totale}`);
    const size = 6.5;
    const w = font.widthOfTextAtSize(testo, size);
    const x = Math.max(8, (width - w) / 2);
    p.drawRectangle({ x: x - 4, y: base, width: Math.min(w + 8, width - 8), height: 11, color: rgb(1, 1, 1), opacity: 0.85 });
    p.drawText(testo, { x, y: base + 3, size, font, color: rgb(0.25, 0.25, 0.3) });
  });
}

/** Pagina finale: il certificato di firma. */
function aggiungiCertificato(pdf: PDFDocument, regular: PDFFont, bold: PDFFont, d: DatiCertificato) {
  const M = 48;
  let page = pdf.addPage([595.28, 841.89]);
  let y = 841.89 - M;
  const W = 595.28 - M * 2;

  const nuovaPagina = () => { page = pdf.addPage([595.28, 841.89]); y = 841.89 - M; };
  const spazio = (h: number) => { if (y - h < M) nuovaPagina(); };
  const testo = (t: string, o: { size?: number; font?: PDFFont; colore?: [number, number, number]; rientro?: number; dopo?: number } = {}) => {
    const size = o.size ?? 9.5;
    const font = o.font ?? regular;
    const rientro = o.rientro ?? 0;
    for (const r of aCapo(t, font, size, W - rientro)) {
      spazio(size + 3);
      page.drawText(r, { x: M + rientro, y: y - size, size, font, color: rgb(...(o.colore ?? [0.1, 0.1, 0.15])) });
      y -= size + 3.5;
    }
    y -= o.dopo ?? 0;
  };
  const campo = (etichetta: string, valore: string) => {
    spazio(26);
    page.drawText(perPdf(etichetta).toUpperCase(), { x: M, y: y - 7, size: 7, font: bold, color: rgb(0.45, 0.45, 0.5) });
    y -= 11;
    testo(valore, { size: 10, dopo: 5 });
  };

  page.drawRectangle({ x: 0, y: 841.89 - 74, width: 595.28, height: 74, color: rgb(0.12, 0.23, 0.37) });
  const intestazione = d.livello === "avanzata" ? "Certificato di firma elettronica avanzata"
    : d.livello === "semplice" ? "Certificato di firma elettronica semplice" : "Certificato di firma elettronica";
  page.drawText(intestazione, { x: M, y: 841.89 - 40, size: 18, font: bold, color: rgb(1, 1, 1) });
  page.drawText(perPdf(d.azienda), { x: M, y: 841.89 - 58, size: 9.5, font: regular, color: rgb(0.85, 0.89, 0.95) });
  y = 841.89 - 74 - 22;

  campo("Documento firmato", d.documento);
  campo("Firmatario", `${d.firmatario} (${d.tipoFirmatario === "b2c" ? "privato" : "azienda"}) - ${d.email}`);
  campo("Data e ora della firma", `${d.firmatoIl} (ora italiana)`);
  if (d.identita) campo("Identificazione del firmatario", d.identita);
  if (d.dichiarazione) campo("Condizioni del servizio", d.dichiarazione);
  campo("Verifica dell'identità", d.telefonoSms ? `Codice monouso a 6 cifre inviato all'indirizzo email del firmatario e via SMS al numero ${d.telefonoSms}, e inserito prima della firma.` : "Codice monouso a 6 cifre inviato all'indirizzo email del firmatario e inserito prima della firma.");
  campo("Provenienza", `Indirizzo IP ${d.ip ?? "non rilevato"}${d.userAgent ? ` - ${d.userAgent.slice(0, 140)}` : ""}`);
  campo("Impronta SHA-256 del documento", d.hashDocumento ?? "non disponibile");
  if (d.impronteDiverse) {
    testo("Attenzione: l'impronta del file al momento della firma è diversa da quella registrata all'invio.", { size: 9, font: bold, colore: [0.7, 0.1, 0.1], dopo: 5 });
  }
  if (d.tipoFirmatario === "b2c") {
    campo("Diritto di recesso", d.recessoAccettato ? "Informativa letta e accettata dal firmatario." : "Non registrato.");
  }

  if (d.clausole.length) {
    spazio(40);
    testo("Clausole approvate specificamente (artt. 1341 e 1342 c.c.)", { size: 10, font: bold, dopo: 2 });
    d.clausole.forEach((c, i) => testo(`${i + 1}. ${c}`, { size: 9, rientro: 8, dopo: 1 }));
    y -= 6;
  }

  spazio(70);
  page.drawRectangle({ x: M, y: y - 44, width: W, height: 44, color: rgb(0.94, 0.96, 0.98), borderColor: rgb(0.75, 0.8, 0.88), borderWidth: 0.8 });
  page.drawText("CODICE DI VERIFICA", { x: M + 12, y: y - 17, size: 7, font: bold, color: rgb(0.45, 0.45, 0.5) });
  page.drawText(perPdf(d.codiceVerifica), { x: M + 12, y: y - 36, size: 15, font: bold, color: rgb(0.12, 0.23, 0.37) });
  const idr = perPdf(`Richiesta ${d.richiestaId}`);
  page.drawText(idr, { x: M + W - 12 - regular.widthOfTextAtSize(idr, 7), y: y - 36, size: 7, font: regular, color: rgb(0.45, 0.45, 0.5) });
  y -= 60;

  testo(
    d.conTimbro
      ? "Ogni pagina del documento porta il timbro di firma. Il codice di verifica e l'impronta legano questo certificato al documento firmato e all'istante della firma; gli eventi (apertura del link, codice, firma) sono conservati dal sistema in un registro non modificabile."
      : "Il documento firmato non è un PDF: questo certificato ne riporta l'impronta SHA-256. Il codice di verifica lega il certificato al documento e all'istante della firma; gli eventi (apertura del link, codice, firma) sono conservati dal sistema in un registro non modificabile.",
    { size: 8, colore: [0.4, 0.4, 0.45] },
  );
}

export async function costruisciPdfFirmato(originale: Uint8Array | null, dati: DatiCertificato | DatiCertificato[]): Promise<Uint8Array> {
  // Più firmatari dello stesso documento (preventivo cointestato): un timbro e un certificato ciascuno.
  const firme = Array.isArray(dati) ? dati : [dati];
  const d = firme[0];
  let pdf: PDFDocument;
  let conTimbro = false;
  if (originale) {
    try {
      pdf = await PDFDocument.load(originale, { ignoreEncryption: true });
      conTimbro = true;
    } catch (e) {
      console.warn("PDF originale non leggibile, resta il solo certificato:", e instanceof Error ? e.message : e);
      pdf = await PDFDocument.create();
    }
  } else {
    pdf = await PDFDocument.create();
  }
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pagineDocumento = pdf.getPages();
  firme.forEach((f, i) => {
    const conIlTimbro = { ...f, conTimbro };
    if (conTimbro) timbra(pagineDocumento, regular, conIlTimbro, i);
  });
  for (const f of firme) aggiungiCertificato(pdf, regular, bold, { ...f, conTimbro });
  pdf.setTitle(perPdf(`${d.documento} - firmato`));
  pdf.setProducer("Edilizia in Cloud");
  return await pdf.save();
}

/** Il file del documento firmato, se è nello storage: i byte, oppure null. */
// deno-lint-ignore no-explicit-any
async function scaricaOriginale(sb: any, r: { tipo_documento: string | null; quote_id: string | null; fv_progetto_id: string | null; sessione_id: string | null; contratto_subappalto_id?: string | null; order_id?: string | null; categoria?: string | null; documento_path?: string | null }): Promise<{ bytes: Uint8Array | null; titolo: string }> {
  let bucket: string | null = null;
  let path: string | null = null;
  let titolo = "Documento";
  // Dal 22/10/2026 il documento firmato è la copia congelata all'invio: il
  // titolo viene dalla fonte, i byte sempre dalla copia.
  if (r.documento_path) {
    titolo = await titoloDelDocumento(sb, r);
    bucket = BUCKET; path = r.documento_path;
  } else if (r.tipo_documento === "quote" && r.quote_id) {
    const { data } = await sb.from("quotes").select("quote_number, pdf_storage_path").eq("id", r.quote_id).maybeSingle();
    titolo = data?.quote_number ? `Preventivo ${data.quote_number}` : "Preventivo";
    bucket = BUCKET; path = data?.pdf_storage_path ?? null;
  } else if (r.tipo_documento === "subappalto" && r.contratto_subappalto_id) {
    const { data } = await sb.from("contratti_subappalto").select("numero_contratto, pdf_path").eq("id", r.contratto_subappalto_id).maybeSingle();
    titolo = `Contratto di subappalto${data?.numero_contratto ? ` ${data.numero_contratto}` : ""}`;
    bucket = BUCKET; path = data?.pdf_path ?? null;
  } else if (r.tipo_documento === "fv" && r.fv_progetto_id) {
    const { data } = await sb.from("fv_progetti").select("numero, pdf_vendita_url").eq("id", r.fv_progetto_id).maybeSingle();
    titolo = `Preventivo fotovoltaico ${data?.numero ?? ""}`.trim();
    bucket = "fv-progetti"; path = data?.pdf_vendita_url ?? null;
  } else if (r.tipo_documento === "sessione" && r.sessione_id) {
    const { data } = await sb.from("documento_sessioni").select("nome, pdf_url").eq("id", r.sessione_id).maybeSingle();
    titolo = data?.nome ?? titolo;
    // pdf_url è un indirizzo: si scarica da lì.
    if (data?.pdf_url) {
      try {
        const res = await fetch(data.pdf_url, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) throw new Error("Documento originale non disponibile. Riprova più tardi.");
        const b = new Uint8Array(await res.arrayBuffer());
        if (b.length > MAX_ORIGINALE) throw new Error("Documento originale troppo grande.");
        return { bytes: b, titolo };
      } catch { throw new Error("Documento originale non scaricabile: la copia firmata non è stata generata. Riprova più tardi."); }
    }
    return { bytes: null, titolo };
  }
  if (!bucket || !path) return { bytes: null, titolo };
  const { data: file, error } = await sb.storage.from(bucket).download(path);
  if (error || !file) throw new Error("Documento originale non disponibile: riprova il download della copia firmata più tardi.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > MAX_ORIGINALE) throw new Error("Documento originale troppo grande.");
  return { bytes, titolo };
}

// deno-lint-ignore no-explicit-any
export async function titoloDelDocumento(sb: any, r: { tipo_documento: string | null; quote_id: string | null; fv_progetto_id: string | null; sessione_id: string | null; appalto_sal_id?: string | null; sal_id?: string | null; contratto_subappalto_id?: string | null; order_id?: string | null; odv_id?: string | null; categoria?: string | null }): Promise<string> {
  if (r.tipo_documento === "quote" && r.quote_id) {
    const { data } = await sb.from("quotes").select("quote_number").eq("id", r.quote_id).maybeSingle();
    return data?.quote_number ? `Preventivo ${data.quote_number}` : "Preventivo";
  }
  if (r.tipo_documento === "subappalto" && r.contratto_subappalto_id) {
    const { data } = await sb.from("contratti_subappalto").select("numero_contratto").eq("id", r.contratto_subappalto_id).maybeSingle();
    return `Contratto di subappalto${data?.numero_contratto ? ` ${data.numero_contratto}` : ""}`;
  }
  if (r.tipo_documento === "rendiconto" && (r as { appalto_sal_id?: string | null }).appalto_sal_id) {
    const { data } = await sb.from("appalto_sal").select("numero").eq("id", (r as { appalto_sal_id?: string | null }).appalto_sal_id).maybeSingle();
    return data?.numero ? `Rendiconto n. ${data.numero}` : "Rendiconto";
  }
  if (r.tipo_documento === "sal" && (r as { sal_id?: string | null }).sal_id) {
    const { data } = await sb.from("sal_records").select("numero_sal").eq("id", (r as { sal_id?: string | null }).sal_id).maybeSingle();
    return data?.numero_sal ? `Verbale SAL n. ${data.numero_sal}` : "Verbale SAL";
  }
  if (r.tipo_documento === "fv" && r.fv_progetto_id) {
    const { data } = await sb.from("fv_progetti").select("numero").eq("id", r.fv_progetto_id).maybeSingle();
    return `Preventivo fotovoltaico ${data?.numero ?? ""}`.trim();
  }
  if (r.tipo_documento === "sessione" && r.sessione_id) {
    const { data } = await sb.from("documento_sessioni").select("nome").eq("id", r.sessione_id).maybeSingle();
    return data?.nome ?? "Documento";
  }
  if (r.tipo_documento === "odv" && r.odv_id) {
    const { data } = await sb.from("ordini_variazione").select("numero_odv, titolo").eq("id", r.odv_id).maybeSingle();
    return data?.numero_odv ? `Lavori extra n. ${data.numero_odv}${data.titolo ? ` - ${data.titolo}` : ""}` : "Lavori extra";
  }
  if (r.tipo_documento === "order" && r.order_id) {
    const { data } = await sb.from("orders").select("order_code").eq("id", r.order_id).maybeSingle();
    const tipi: Record<string, string> = { verbale_sopralluogo: "Verbale di sopralluogo", presa_misure: "Presa misure", verbale_consegna: "Verbale di consegna", collaudo_finale: "Collaudo fine lavori", accettazione_lavori: "Accettazione lavori" };
    return `${tipi[String(r.categoria)] ?? "Documento"}${data?.order_code ? ` - commessa ${data.order_code}` : ""}`;
  }
  return "Documento";
}

const eUnPdf = (b: Uint8Array) => b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF

/**
 * Costruisce (una volta) il PDF firmato della richiesta e lo salva. Chiamarla
 * quando la richiesta è `signed`. Se il file c'è già, lo restituisce.
 */
// deno-lint-ignore no-explicit-any
const COLONNE_RICHIESTA = "id, company_id, status, tipo_documento, appalto_sal_id, sal_id, tipo_firmatario, signer_name, signer_email, signed_at, firma_ip, firma_user_agent, documento_hash, quote_id, fv_progetto_id, sessione_id, contratto_subappalto_id, odv_id, order_id, categoria, documento_path, livello_firma, firmatario_id, b2c_recesso, clausole_approvate, signer_phone, otp_canale, signed_pdf_path, signed_pdf_hash, codice_verifica, gruppo_firma_id, ordine_firmatario, firmatari_richiesti";

/** I dati del certificato di UNA firma (firmatario, codice, clausole, identificazione). */
// deno-lint-ignore no-explicit-any
async function datiDellaFirma(sb: any, r: any, aziendaNome: string, titolo: string, hashDocumento: string | null, conTimbro: boolean): Promise<DatiCertificato> {
  const codiceVerifica = await codiceDiVerifica(r.id, hashDocumento, r.signed_at);

  // Il testo delle clausole approvate: gli id sono quelli di clausoleFirma.ts.
  const attese = await clausoleDellaFirma(sb, r);
  const approvate = new Set<string>(Array.isArray(r.clausole_approvate) ? r.clausole_approvate : []);
  const clausole = attese.filter((c) => approvate.has(c.id)).map((c) => c.testo);

  // Identificazione e dichiarazione, solo per la firma avanzata.
  let identita: string | null = null;
  let dichiarazione: string | null = null;
  if (r.livello_firma === "avanzata" && r.firmatario_id) {
    const { data: f } = await sb.from("fea_firmatari")
      .select("nome, cognome, codice_fiscale, documento_tipo, documento_numero, documento_scadenza, modalita, dichiarazione_versione, dichiarazione_hash, dichiarazione_accettata_at")
      .eq("id", r.firmatario_id).maybeSingle();
    if (f) {
      const tipi: Record<string, string> = { carta_identita: "carta d'identità", passaporto: "passaporto", patente: "patente di guida" };
      const num = String(f.documento_numero ?? "").replace(/\s+/g, "");
      const numMasch = num.length <= 3 ? "***" : `${"*".repeat(Math.min(6, num.length - 3))}${num.slice(-3)}`;
      const scad = String(f.documento_scadenza ?? "").split("-").reverse().join("/");
      identita = `${f.nome} ${f.cognome}${f.codice_fiscale ? `, C.F. ${String(f.codice_fiscale).slice(0, 6)}**********` : ""} - identificato ${f.modalita === "azienda" ? "dall'azienda, che ha visto il documento," : "con il documento caricato dal firmatario,"} ${tipi[f.documento_tipo] ?? "documento"} n. ${numMasch}, valido fino al ${scad}, di cui è conservata copia.`;
      if (f.dichiarazione_accettata_at) dichiarazione = `Dichiarazione di accettazione (versione ${f.dichiarazione_versione}) accettata il ${dataItaliana(f.dichiarazione_accettata_at)}; impronta SHA-256 ${f.dichiarazione_hash}.`;
    }
  }

  return {
    azienda: aziendaNome,
    documento: titolo,
    firmatario: r.signer_name ?? "Firmatario",
    email: r.signer_email ?? "",
    tipoFirmatario: r.tipo_firmatario ?? "b2b",
    firmatoIl: dataItaliana(r.signed_at),
    ip: r.firma_ip ?? null,
    userAgent: r.firma_user_agent ?? null,
    hashDocumento,
    richiestaId: r.id,
    codiceVerifica,
    clausole,
    recessoAccettato: !!r.b2c_recesso,
    conTimbro,
    impronteDiverse: false,
    telefonoSms: r.otp_canale === "sms" ? mascheraTelefono(r.signer_phone) : null,
    livello: r.livello_firma === "avanzata" && identita ? "avanzata" : "semplice",
    identita,
    dichiarazione,
  };
}

/**
 * Il PDF firmato della richiesta: il documento congelato con il timbro su ogni pagina e il
 * certificato. Per un preventivo cointestato, quando hanno firmato tutti, è UN documento con
 * il timbro e il certificato di ciascun firmatario, e vale per tutte le richieste del gruppo;
 * finché ne manca uno, chi ha firmato ha il suo PDF con la sua sola firma.
 */
export async function assicuraPdfFirmato(sb: any, richiestaId: string): Promise<PdfFirmatoEsito> {
  const { data: r, error } = await sb
    .from("signature_requests")
    .select(COLONNE_RICHIESTA)
    .eq("id", richiestaId)
    .maybeSingle();
  if (error || !r) throw new Error("Richiesta di firma non trovata");
  if (r.status !== "signed" || !r.signed_at) throw new Error("La richiesta non e ancora firmata");

  // Preventivo cointestato completo: il documento di tutti.
  // deno-lint-ignore no-explicit-any
  let firme: any[] = [r];
  let path = `${r.company_id}/firmati/${r.id}.pdf`;
  if (r.gruppo_firma_id && Number(r.firmatari_richiesti) > 1) {
    const { data: gruppo } = await sb.from("signature_requests").select(COLONNE_RICHIESTA)
      .eq("gruppo_firma_id", r.gruppo_firma_id).order("ordine_firmatario");
    // deno-lint-ignore no-explicit-any
    const firmate = (gruppo ?? []).filter((g: any) => g.status === "signed" && g.signed_at);
    if (firmate.length >= Number(r.firmatari_richiesti)) {
      firme = firmate;
      path = `${r.company_id}/firmati/gruppo-${r.gruppo_firma_id}.pdf`;
    }
  }
  // Do not reuse a historical FV file containing only its certificate. Keep it
  // untouched and save the complete representation at a versioned path instead.
  if (r.tipo_documento === "fv") path = path.replace(/\.pdf$/, "-completo.pdf");
  if (r.signed_pdf_path === path && r.codice_verifica) {
    return { path: r.signed_pdf_path, codiceVerifica: r.codice_verifica, hash: r.signed_pdf_hash ?? "", creato: false };
  }

  const { data: azienda } = await sb.from("companies").select("name").eq("id", r.company_id).maybeSingle();
  const { bytes, titolo } = await scaricaOriginale(sb, r);
  const hashDocumento = bytes ? await sha256Hex(bytes) : (r.documento_hash ?? null);
  const impronteDiverse = !!(bytes && r.documento_hash && r.documento_hash !== hashDocumento);
  if (impronteDiverse) throw new Error("Il documento originale è cambiato rispetto a quello inviato per la firma. La copia firmata non viene generata su un documento diverso.");
  let originale = bytes && eUnPdf(bytes) ? bytes : null;
  if (r.tipo_documento === "fv") {
    // Legacy requests signed the frozen HTML. Preserve its hash and source;
    // only produce the complete printable representation from those same bytes.
    if (!originale && bytes && new TextDecoder().decode(bytes.subarray(0, 512)).replace(/^\uFEFF/, "").trimStart().startsWith("<")) {
      originale = await fotovoltaicoPdfOriginale(bytes);
    }
    if (!originale) throw new Error("Manca il PDF completo del fotovoltaico. Prepara il documento completo prima di richiedere la firma.");
    const documento = await PDFDocument.load(originale);
    if (!documento.getPageCount()) throw new Error("Il PDF del fotovoltaico non contiene pagine.");
  }

  const aziendaNome = azienda?.name ?? "Edilizia in Cloud";
  const dati: DatiCertificato[] = [];
  for (const f of firme) dati.push(await datiDellaFirma(sb, f, aziendaNome, titolo, hashDocumento, !!originale));
  const out = await costruisciPdfFirmato(originale, dati);

  const { error: upErr } = await sb.storage.from(BUCKET).upload(path, out, { contentType: "application/pdf", upsert: true });
  if (upErr) throw new Error(`Salvataggio del PDF firmato non riuscito: ${upErr.message}`);

  const hash = await sha256Hex(out);
  // Ogni firma ha il suo codice di verifica; il file firmato è lo stesso per tutto il gruppo.
  for (const [i, f] of firme.entries()) {
    const { error: updErr } = await sb
      .from("signature_requests")
      .update({ signed_pdf_path: path, signed_pdf_hash: hash, codice_verifica: dati[i].codiceVerifica, ...(f.documento_hash || !hashDocumento ? {} : { documento_hash: hashDocumento }) })
      .eq("id", f.id);
    if (updErr) throw new Error(`Registrazione del PDF firmato non riuscita: ${updErr.message}`);
    await sb.from("fea_audit_log").insert({
      request_id: f.id,
      company_id: r.company_id,
      evento: "certificato_generato",
      metadati: { path, hash, codice_verifica: dati[i].codiceVerifica, con_timbro: !!originale, impronte_diverse: false, firmatari: firme.length },
    });
  }
  const codiceVerifica = dati[firme.findIndex((f) => f.id === r.id)]?.codiceVerifica ?? dati[0].codiceVerifica;
  return { path, codiceVerifica, hash, creato: true };
}
