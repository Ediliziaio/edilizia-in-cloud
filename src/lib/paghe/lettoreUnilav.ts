/**
 * Lettura deterministica (niente AI) di due documenti che il consulente manda per ogni assunto:
 *  - la ricevuta UniLav (comunicazione obbligatoria online): le righe sono «Etichetta | valore»;
 *  - l'«ELENCO DIPENDENTI» in Excel: nome, qualifica, mansione, data assunzione, scadenza.
 * E il confronto con la scheda del dipendente: le differenze si SEGNALANO, non si correggono.
 */

export type TipoComunicazione = "assunzione" | "trasformazione" | "proroga" | "cessazione" | "altro";
export type TipoRapporto = "indeterminato" | "determinato" | "apprendistato" | "altro";

export interface DatiUnilav {
  protocollo: string | null;
  dataInvio: string | null;
  codiceFiscale: string | null;
  cognome: string | null;
  nome: string | null;
  comunicazione: TipoComunicazione;
  tipoRapporto: TipoRapporto;
  tipologiaTesto: string | null;
  dataInizio: string | null;
  /** Fine del tempo determinato o del periodo formativo dell'apprendistato. */
  dataFine: string | null;
  dataTrasformazione: string | null;
  ccnl: string | null;
  livello: string | null;
  qualifica: string | null;
  tipoOrario: string | null;
  retribuzione: number | null;
}

const dataIT = (s: string | undefined): string | null => {
  const m = s?.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

const dopoIlCodice = (s: string): string => s.replace(/^[A-Z0-9.]+\s+-\s+/, "").trim();

function tipoRapporto(testo: string | null): TipoRapporto {
  const t = (testo ?? "").toUpperCase();
  if (/APPRENDISTATO/.test(t)) return "apprendistato";
  if (/INDETERMINATO/.test(t)) return "indeterminato";
  if (/DETERMINATO/.test(t)) return "determinato";
  return "altro";
}

export function leggiUnilav(righe: string[]): DatiUnilav {
  const out: DatiUnilav = {
    protocollo: null, dataInvio: null, codiceFiscale: null, cognome: null, nome: null,
    comunicazione: "assunzione", tipoRapporto: "altro", tipologiaTesto: null,
    dataInizio: null, dataFine: null, dataTrasformazione: null,
    ccnl: null, livello: null, qualifica: null, tipoOrario: null, retribuzione: null,
  };
  let sezione = "";
  for (const riga of righe) {
    const sez = riga.match(/^Sezione\s+([\d.]+)\s*-\s*(.*)$/i);
    if (sez) {
      sezione = sez[1];
      if (/^6/.test(sezione)) out.comunicazione = "trasformazione";
      else if (/^5/.test(sezione)) out.comunicazione = "proroga";
      else if (/^7/.test(sezione)) out.comunicazione = "cessazione";
      continue;
    }
    const i = riga.indexOf(" | ");
    if (i < 0) continue;
    const chiave = riga.slice(0, i).trim();
    const valore = riga.slice(i + 3).trim();
    if (!valore) continue;
    if (chiave === "Numero Protocollo") out.protocollo = valore;
    else if (chiave === "Data invio" && !out.dataInvio) out.dataInvio = dataIT(valore);
    // Nella sezione 2 stanno i dati del lavoratore; il datore (sezione 1) ha «Codice Fiscale» con la F maiuscola.
    else if (sezione === "2" && chiave === "Codice fiscale") out.codiceFiscale = valore.toUpperCase();
    else if (sezione === "2" && chiave === "Cognome") out.cognome = valore;
    else if (sezione === "2" && chiave === "Nome") out.nome = valore;
    else if (chiave === "Data trasformazione") out.dataTrasformazione = dataIT(valore);
    else if (chiave === "Data inizio") out.dataInizio = dataIT(valore);
    else if (chiave === "Data fine" || chiave === "Data fine periodo formativo") out.dataFine = dataIT(valore);
    else if (chiave === "Tipologia contrattuale") { out.tipologiaTesto = dopoIlCodice(valore); out.tipoRapporto = tipoRapporto(valore); }
    else if (chiave === "CCNL") out.ccnl = dopoIlCodice(valore);
    else if (chiave === "Livello Inquadramento") out.livello = valore.match(/(\d+)\s*$/)?.[1] ?? null;
    else if (chiave === "Qualifica professionale") out.qualifica = dopoIlCodice(valore);
    else if (chiave === "Tipo orario") out.tipoOrario = dopoIlCodice(valore);
    else if (chiave === "Retribuzione") { const n = Number(valore.replace(/\./g, "").replace(",", ".")); out.retribuzione = Number.isFinite(n) ? n : null; }
  }
  return out;
}

// ─── Elenco dipendenti (Excel) ──────────────────────────────────────────────

export interface RigaElenco {
  nome: string;
  qualifica: string | null;
  mansione: string | null;
  dataAssunzione: string | null;
  /** Data di fine, oppure null se a tempo indeterminato o se non c'è. */
  scadenza: string | null;
  indeterminato: boolean;
}

function comeData(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  if (typeof v === "string") {
    const it = dataIT(v);
    if (it) return it;
    if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  }
  return null;
}
const testo = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v == null ? "" : String(v).trim();
  return s || null;
};

/** `righe`: le celle di ogni riga del foglio, dalla prima colonna. */
export function leggiElencoDipendenti(righe: unknown[][]): RigaElenco[] {
  const intest = righe.findIndex((r) => r.some((c) => /^NOME$/i.test(testo(c) ?? "")));
  if (intest < 0) return [];
  const colonne = righe[intest].map((c) => (testo(c) ?? "").toUpperCase());
  const col = (re: RegExp) => colonne.findIndex((c) => re.test(c));
  const cNome = col(/^NOME$/), cQual = col(/^QUALIFICA/), cMans = col(/^MANSIONE/), cAss = col(/ASSUNZIONE/), cScad = col(/^SCADENZA/);
  const out: RigaElenco[] = [];
  for (const r of righe.slice(intest + 1)) {
    const nome = testo(r[cNome]);
    if (!nome) continue;
    const scad = cScad >= 0 ? r[cScad] : null;
    const scadTesto = testo(scad);
    out.push({
      nome,
      qualifica: cQual >= 0 ? testo(r[cQual]) : null,
      mansione: cMans >= 0 ? testo(r[cMans]) : null,
      dataAssunzione: cAss >= 0 ? comeData(r[cAss]) : null,
      scadenza: comeData(scad),
      indeterminato: /^INDETERMINATO/i.test(scadTesto ?? ""),
    });
  }
  return out;
}

// ─── Abbinamento e confronto con la scheda ─────────────────────────────────

export interface ProfiloPerContratti {
  id: string;
  nome: string | null;
  cognome: string | null;
  codice_fiscale: string | null;
  data_assunzione: string | null;
  data_cessazione: string | null;
  tipo_contratto: string | null;
  livello_ccnl: string | null;
  mansione: string | null;
}

const norma = (s: string | null | undefined) => (s ?? "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
const chiaveNome = (s: string) => norma(s).split(" ").filter(Boolean).sort().join(" ");

export function distanza(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

export interface Abbinamento { profilo: ProfiloPerContratti; per: "codice_fiscale" | "nome" | "nome_simile" }

/** Prima il codice fiscale; poi il nome uguale in qualunque ordine; poi un nome quasi uguale (un refuso), ma solo se è uno e uno solo. */
export function abbinaPersona(chi: { codiceFiscale?: string | null; nome: string }, profili: ProfiloPerContratti[]): Abbinamento | null {
  const cf = chi.codiceFiscale?.toUpperCase();
  if (cf) {
    const p = profili.find((x) => x.codice_fiscale?.toUpperCase() === cf);
    if (p) return { profilo: p, per: "codice_fiscale" };
  }
  const k = chiaveNome(chi.nome);
  const uguali = profili.filter((p) => chiaveNome(`${p.cognome ?? ""} ${p.nome ?? ""}`) === k);
  if (uguali.length === 1) return { profilo: uguali[0], per: "nome" };
  if (uguali.length > 1) return null;
  const vicini = profili.filter((p) => distanza(chiaveNome(`${p.cognome ?? ""} ${p.nome ?? ""}`), k) <= 2);
  return vicini.length === 1 ? { profilo: vicini[0], per: "nome_simile" } : null;
}

export interface Differenza { campo: string; scheda: string; documento: string }

const RAPPORTO_SCHEDA: Record<string, string> = { indeterminato: "indeterminato", determinato: "determinato", apprendistato: "apprendistato" };
const vuoto = "(vuoto)";

function confronta(out: Differenza[], campo: string, scheda: string | null | undefined, documento: string | null | undefined) {
  if (documento == null || documento === "") return;
  const a = (scheda ?? "").toString().trim();
  if (a.toLowerCase() === documento.toLowerCase()) return;
  out.push({ campo, scheda: a || vuoto, documento });
}

export function differenzeUnilav(u: DatiUnilav, p: ProfiloPerContratti): Differenza[] {
  const out: Differenza[] = [];
  confronta(out, "Data di assunzione", p.data_assunzione, u.dataInizio);
  if (u.tipoRapporto !== "altro") confronta(out, "Tipo di contratto", p.tipo_contratto, RAPPORTO_SCHEDA[u.tipoRapporto]);
  confronta(out, "Livello CCNL", p.livello_ccnl, u.livello);
  if (u.dataFine) confronta(out, u.tipoRapporto === "apprendistato" ? "Fine apprendistato" : "Fine contratto", p.data_cessazione, u.dataFine);
  else if (u.tipoRapporto === "indeterminato" && p.data_cessazione) out.push({ campo: "Fine contratto", scheda: p.data_cessazione, documento: "nessuna (tempo indeterminato)" });
  return out;
}

export function differenzeElenco(r: RigaElenco, p: ProfiloPerContratti): Differenza[] {
  const out: Differenza[] = [];
  confronta(out, "Data di assunzione", p.data_assunzione, r.dataAssunzione);
  confronta(out, "Mansione", p.mansione, r.mansione);
  if (r.scadenza) confronta(out, "Scadenza", p.data_cessazione, r.scadenza);
  else if (r.indeterminato && p.data_cessazione) out.push({ campo: "Scadenza", scheda: p.data_cessazione, documento: "indeterminato" });
  return out;
}

export const TITOLO_COMUNICAZIONE: Record<TipoComunicazione, string> = {
  assunzione: "Assunzione", trasformazione: "Trasformazione", proroga: "Proroga", cessazione: "Cessazione", altro: "Comunicazione",
};
