import { leggiJsonDalModello } from "./rispostaModello.ts";
import { controllaDocumento, num } from "./controlliDocumento.ts";
import { normalizzaEvidenze } from "../../../shared/documenti/evidenze.ts";
import { AiTurnControl } from "./aiTurnControl.ts";
import { numeroDocumento } from "../../../shared/documenti/numeri.ts";
import { problemiIntegritaDdt, richiedeVerificaUmanaDdt } from "../../../shared/documenti/integritaDdt.ts";

type Dati = Record<string, unknown>;
export interface RispostaDocumento {
  content: unknown;
  rawResponse?: { choices?: Array<{ finish_reason?: string }> };
  ledgerId?: string | null;
  rimborsato?: boolean;
}
export interface ProblemaLettura { codice: string; campo: string; messaggio: string }
export interface PassoLettura {
  tentativo: 0 | 1;
  modalita: "completa" | "campi";
  problemi: ProblemaLettura[];
  pagine: number[];
  precedente: Dati | null;
  timeoutMs: number;
  controlloTempo: AiTurnControl;
}
export class LetturaDocumentoIncompleta extends Error {
  constructor() { super("La lettura non è completa. Dividi il documento oppure verifica l’originale prima di riprovare."); }
}
const oggetto = (v: unknown): Dati => v && typeof v === "object" && !Array.isArray(v) ? v as Dati : {};
const valore = (d: Dati, path: string): unknown => path.split(".").reduce<unknown>((o, k) => o && typeof o === "object" ? (o as Dati)[k] : undefined, d);
const presente = (v: unknown) => v !== null && v !== undefined && v !== "";
export const rispostaTroncata = (r: RispostaDocumento) => ["length", "max_tokens"].includes(r.rawResponse?.choices?.[0]?.finish_reason ?? "");

/** Regole verificabili: il punteggio dichiarato dal modello non certifica la lettura. */
export function problemiLetturaDocumento(tipo: string, d: Dati, pagineAttese?: number | null): ProblemaLettura[] {
  const problemi: ProblemaLettura[] = [];
  const aggiungi = (codice: string, campo: string, messaggio: string) => problemi.push({ codice, campo, messaggio });
  const ddt = tipo === "ddt";
  if (ddt) problemi.push(...problemiIntegritaDdt(d, pagineAttese));
  const confidenza = numeroDocumento(d.confidence);
  if (confidenza !== null && confidenza >= 0 && confidenza < .6) aggiungi("confidenza_bassa", "confidence", "Il lettore segnala una lettura incerta: confronta i dati con l’originale.");
  const tabella = ddt ? "righe_merce" : "righe";
  const righe = Array.isArray(d[tabella]) ? d[tabella] as unknown[] : [];
  if (!righe.length) aggiungi("righe_assenti", tabella, "Nessuna riga riconosciuta.");
  const numero = ddt ? "intestazione.numero_ddt" : tipo === "fattura" ? "numero_fattura" : "numero_documento";
  if (!presente(valore(d, numero))) aggiungi("numero_assente", numero, "Numero del documento non leggibile.");
  const data = ddt ? "intestazione.data_ddt" : tipo === "fattura" ? "data_fattura" : "data_documento";
  if (!presente(valore(d, data))) aggiungi("data_assente", data, "Data del documento non leggibile: verifica prima di usare la data di oggi.");
  righe.forEach((r, i) => {
    const row = oggetto(r);
    if (numeroDocumento(row.quantita) === null) aggiungi("quantita_assente", `${tabella}.${i}.quantita`, `Quantità da verificare alla riga ${i + 1}.`);
    const um = ddt ? "unita_misura" : tipo === "fattura" ? "um" : "unita";
    if (!presente(row[um])) aggiungi("unita_assente", `${tabella}.${i}.${um}`, `Unità da verificare alla riga ${i + 1}: non dedurre pezzi da confezioni o peso.`);
    if (!String(row.descrizione ?? "").trim()) aggiungi("descrizione_assente", `${tabella}.${i}.descrizione`, `Descrizione non leggibile alla riga ${i + 1}.`);
  });
  const lettura = oggetto(d.lettura);
  const dichiarate = num(lettura.righe_rilevate);
  if (dichiarate !== null && dichiarate > righe.length) aggiungi("righe_mancanti", tabella, `Il lettore vede ${dichiarate} righe ma ne ha trascritte ${righe.length}.`);
  if (dichiarate !== null && dichiarate >= 0 && dichiarate < righe.length) aggiungi("righe_eccedenti", tabella, `Il lettore dichiara ${dichiarate} righe ma ne ha trascritte ${righe.length}: verifica note o righe aggiunte.`);
  if (lettura.completa === false) aggiungi("copertura_incompleta", "lettura", "Il lettore segnala parti del documento non lette.");
  if (Array.isArray(lettura.problemi) && lettura.problemi.some(p => typeof p === "string" && p.trim())) aggiungi("parti_da_controllare", "lettura", "Il lettore segnala parti da controllare sull’originale.");
  const pagineStampate = numeroDocumento(lettura.pagine_totali_dichiarate);
  if (pagineAttese && pagineStampate !== null && pagineStampate > pagineAttese) aggiungi("pagine_mancanti", "lettura", `Il documento indica ${pagineStampate} pagine, ma ne sono state caricate ${pagineAttese}.`);
  const pagine = Array.isArray(lettura.pagine_lette) ? new Set(lettura.pagine_lette.filter(p => Number.isInteger(p) && Number(p) > 0)) : null;
  if (pagineAttese && !pagine) aggiungi("pagine_mancanti", "lettura", "Il lettore non ha indicato quali pagine sono state lette.");
  if (pagineAttese && pagine && Array.from({ length: pagineAttese }, (_, i) => i + 1).some(p => !pagine.has(p))) {
    aggiungi("pagine_mancanti", "lettura", "Non tutte le pagine risultano lette.");
  }
  for (const w of controllaDocumento(ddt ? "ddt" : tipo === "fattura" ? "fattura" : "ordine_acquisto", d).warnings) {
    if (/mismatch|invalid_piva|data_non_valida/.test(w.code)) {
      const alias: Record<string, string> = ddt ? { mittente: "mittente.partita_iva", destinatario: "destinatario.partita_iva", data_ddt: "intestazione.data_ddt" }
        : tipo === "fattura" ? { piva_cedente: "cedente.piva", piva_cessionario: "cessionario.piva", totale: "totale_documento" } : {};
      const campo = w.field ?? "totali";
      aggiungi(w.code, alias[campo] ?? campo, w.message);
    }
  }
  // Per gli ordini e i DDT valorizzati verifica anche le singole righe, senza calcolare prezzi mancanti.
  righe.forEach((r, i) => {
    const row = oggetto(r), q = numeroDocumento(row.quantita), prezzo = num(row[ddt ? "prezzo_unitario_eur" : tipo === "fattura" ? "prezzo_unit" : "prezzo_unitario"]);
    const importo = num(row[ddt ? "importo_eur" : tipo === "fattura" ? "totale_riga" : "importo"]);
    const sconto = num(row.sconto_percentuale);
    if (q !== null && prezzo !== null && importo !== null && !sconto && Math.abs(q * prezzo - importo) > .05) {
      aggiungi("importo_riga_non_coerente", `${tabella}.${i}.${ddt ? "importo_eur" : tipo === "fattura" ? "totale_riga" : "importo"}`, `Quantità × prezzo e importo non coincidono alla riga ${i + 1}; controlla anche gli sconti.`);
    }
  });
  return problemi;
}

/** Il modello può correggere solo percorsi già richiesti; mai chiavi arbitrarie o prototipi. */
function applicaCorrezioni(base: Dati, raw: Dati, problemi: ProblemaLettura[], maxPagine: number): Dati {
  const risultato = JSON.parse(JSON.stringify(base)) as Dati;
  const consentiti = new Set(problemi.map(p => p.campo));
  const proposte: unknown[] = [];
  const evidenze = normalizzaEvidenze(base.evidenze);
  for (const c of Array.isArray(raw.correzioni) ? raw.correzioni : []) {
    const correzione = oggetto(c), campo = String(correzione.campo ?? "");
    if (!consentiti.has(campo) || !/^(?:intestazione\.(?:numero_ddt|data_ddt)|(?:mittente|destinatario|fornitore)\.partita_iva|(?:cedente|cessionario)\.piva|numero_documento|numero_fattura|data_fattura|data_scadenza|data_documento|data_consegna|totale_documento|imponibile_totale|iva_totale|totale|imponibile|iva|(?:righe_merce|righe)\.\d+\.(?:quantita|unita_misura|um|unita|descrizione|importo_eur|totale_riga|importo)|totali\.(?:imponibile_eur|iva_eur|totale_documento_eur))$/.test(campo)) continue;
    const nuovo = correzione.valore;
    if (!presente(nuovo) || (typeof nuovo !== "string" && typeof nuovo !== "number")) continue;
    const fonte = normalizzaEvidenze([{ ...oggetto(correzione.fonte), campo }], maxPagine)[0];
    // Nessuna sostituzione senza una citazione dall'originale.
    if (!fonte) continue;
    const prima = valore(base, campo);
    if (presente(prima) && String(prima) !== String(nuovo)) {
      proposte.push({ campo, prima, dopo: nuovo, fonte });
      continue;
    }
    const percorso = campo.split("."), ultima = percorso.pop()!;
    let genitore: unknown = risultato;
    for (const k of percorso) genitore = genitore && typeof genitore === "object" ? (genitore as Dati)[k] : undefined;
    if (!genitore || typeof genitore !== "object") continue;
    (genitore as Dati)[ultima] = nuovo;
    evidenze.push(fonte);
  }
  risultato.evidenze = normalizzaEvidenze(evidenze);
  risultato.revisione = { proposte };
  return risultato;
}

/** Una seconda lettura completa non può cambiare in silenzio dati già leggibili. */
function conservaPrimaLettura(tipo: string, base: Dati, nuova: Dati): Dati | null {
  const tabella = tipo === "ddt" ? "righe_merce" : "righe";
  const vecchie = Array.isArray(base[tabella]) ? base[tabella] as Dati[] : [];
  const righe = Array.isArray(nuova[tabella]) ? nuova[tabella] as Dati[] : [];
  const chiave = (r: Dati) => String(r.codice_articolo ?? r.codice ?? r.descrizione ?? "").trim().toLowerCase();
  const result = JSON.parse(JSON.stringify(nuova)) as Dati;
  // Una rilettura non risolve una continuazione semplicemente dimenticando
  // il numero di pagine/righe che la prima lettura aveva già individuato.
  const copertura = { ...oggetto(result.lettura) };
  for (const campo of ["righe_rilevate", "pagine_totali_dichiarate"]) {
    const prima = numeroDocumento(oggetto(base.lettura)[campo]), dopo = numeroDocumento(copertura[campo]);
    if (prima !== null && prima > (dopo ?? 0)) copertura[campo] = prima;
  }
  result.lettura = copertura;
  const proposte: unknown[] = [];
  const dubbi: ProblemaLettura[] = [];
  const evidenze = normalizzaEvidenze(nuova.evidenze);
  const conserva = (prima: Dati, dopo: Dati, percorso = "") => {
    for (const [k, v] of Object.entries(prima)) {
      if (["__proto__", "constructor", "prototype", "revisione", "lettura", "evidenze", "warnings", "confidence", "_indice_ocr"].includes(k) || Array.isArray(v)) continue;
      const campo = percorso ? `${percorso}.${k}` : k;
      // I metadati d'integrità possono soltanto aumentare la cautela. Non sono
      // quantità/codici commerciali da fissare alla prima ipotesi del modello.
      if (campo === "classificazione_documento") {
        if (!String(oggetto(dopo[k]).tipo ?? "").trim()) dopo[k] = v;
        continue;
      }
      if (k === "codice_incompleto" && typeof v === "boolean" && typeof dopo[k] === "boolean") {
        dopo[k] = v || dopo[k];
        continue;
      }
      if (v && typeof v === "object") {
        if (!dopo[k] || typeof dopo[k] !== "object" || Array.isArray(dopo[k])) dopo[k] = {};
        conserva(v as Dati, dopo[k] as Dati, campo);
      } else if (presente(v) && String(v) !== String(dopo[k] ?? "")) {
        const fonte = evidenze.find(e => e.campo === campo);
        if (fonte && presente(dopo[k])) proposte.push({ campo, prima: v, dopo: dopo[k], fonte });
        dubbi.push({ codice: "letture_discordanti", campo, messaggio: "Le due letture non coincidono: confronta il valore con l’originale." });
        dopo[k] = v;
      }
    }
  };
  conserva(base, result);
  for (const r of vecchie) {
    const id = chiave(oggetto(r));
    const candidati = righe.flatMap((n, i) => id && chiave(oggetto(n)) === id ? [i] : []);
    // Non associare per posizione una tabella che potrebbe contenere righe nuove in mezzo.
    if (candidati.length !== 1 || vecchie.filter(n => chiave(oggetto(n)) === id).length !== 1) return null;
    conserva(oggetto(r), (result[tabella] as Dati[])[candidati[0]], `${tabella}.${candidati[0]}`);
  }
  result.revisione = { proposte, dubbi };
  return result;
}

/** Una sola rilettura entro un budget complessivo. Il chiamante sceglie le pagine e il modello. */
export async function leggiDocumentoVerificato<T extends RispostaDocumento>(opzioni: {
  tipo: "ddt" | "fattura" | "ordine_acquisto";
  pagineAttese?: number | null;
  leggi: (passo: PassoLettura) => Promise<T>;
  rimborsa?: (r: T, motivo: string) => Promise<unknown>;
  ora?: () => number;
  scadenza?: number;
}): Promise<{ risposta: T; dati: Dati; tentativi: T[] }> {
  const ora = opzioni.ora ?? Date.now, scadenza = opzioni.scadenza ?? ora() + 135_000;
  if (scadenza <= ora()) throw new LetturaDocumentoIncompleta();
  // Il timeout HTTP da solo si ripeterebbe per ogni modello di fallback.
  // Il controllo condiviso limita anche i fallback dello stesso passo. Il
  // base64 non è testo da tokenizzare: i limiti economici reali restano nel router.
  const controllo = (durata: number) => new AiTurnControl({ durationMs: durata,
    maxEstimatedInputTokens: 100_000_000, maxReservedOutputTokens: 256_000, stopAfterObservedUsd: 100 }, ora);
  const timeoutPrimo = Math.max(1, Math.min(70_000, scadenza - ora()));
  let risposta = await opzioni.leggi({ tentativo: 0, modalita: "completa", problemi: [], pagine: [], precedente: null, timeoutMs: timeoutPrimo, controlloTempo: controllo(timeoutPrimo) });
  const tentativi = [risposta];
  const segnalazioniControllo: ProblemaLettura[] = [];
  let dati = leggiJsonDalModello(risposta.content);
  if (dati) delete dati.revisione; // Lo stato di controllo è calcolato dal programma, mai dall’AI.
  const nonUsabile = !dati || rispostaTroncata(risposta);
  const rimborsa = async (r: T, motivo: string) => {
    const esito = await opzioni.rimborsa?.(r, motivo);
    if (oggetto(esito).rimborsato === true) r.rimborsato = true;
  };
  if (nonUsabile) await rimborsa(risposta, "lettura JSON incompleta");
  const problemi = nonUsabile ? [{ codice: "risposta_incompleta", campo: "lettura", messaggio: "Risposta interrotta o illeggibile." }] : problemiLetturaDocumento(opzioni.tipo, dati!, opzioni.pagineAttese);
  let rilettura = false;
  const verificaUmana = opzioni.tipo === "ddt" && problemi.some(richiedeVerificaUmanaDdt);
  if (problemi.length && !verificaUmana && scadenza - ora() >= 25_000) {
    const completa = nonUsabile || problemi.some(p => ["righe_assenti", "righe_mancanti", "copertura_incompleta", "parti_da_controllare", "pagine_mancanti", "confidenza_bassa"].includes(p.codice) || ["totali", "righe", "righe_merce", "riepilogo_iva"].includes(p.campo));
    const evidenze = normalizzaEvidenze(dati?.evidenze);
    const pagine = completa ? [] : [...new Set(evidenze.filter(e => problemi.some(p => p.campo === e.campo)).map(e => e.pagina))];
    try {
      const timeoutSecondo = Math.min(100_000, scadenza - ora());
      const seconda = await opzioni.leggi({ tentativo: 1, modalita: completa ? "completa" : "campi", problemi, pagine, precedente: dati, timeoutMs: timeoutSecondo, controlloTempo: controllo(timeoutSecondo) });
      rilettura = true;
      tentativi.push(seconda);
      const letta = leggiJsonDalModello(seconda.content);
      if (letta) delete letta.revisione;
      if (!letta || rispostaTroncata(seconda)) {
        await rimborsa(seconda, "rilettura JSON incompleta");
      } else if (completa) {
        const chiave = opzioni.tipo === "ddt" ? "intestazione.numero_ddt" : opzioni.tipo === "fattura" ? "numero_fattura" : "numero_documento";
        const prima = dati && valore(dati, chiave), dopo = valore(letta, chiave);
        const righe = opzioni.tipo === "ddt" ? "righe_merce" : "righe";
        const numeroPrima = !nonUsabile && Array.isArray(dati?.[righe]) ? (dati![righe] as unknown[]).length : 0;
        const numeroDopo = Array.isArray(letta[righe]) ? (letta[righe] as unknown[]).length : 0;
        const identita = opzioni.tipo === "ddt" ? ["mittente.partita_iva", "destinatario.partita_iva"] : opzioni.tipo === "fattura" ? ["cedente.piva", "cessionario.piva"] : ["fornitore.partita_iva", "fornitore.piva"];
        const coerente = identita.every(k => !presente(dati && valore(dati, k)) || !presente(valore(letta, k)) || String(valore(dati!, k)).replace(/\W/g, "") === String(valore(letta, k)).replace(/\W/g, ""));
        if (opzioni.tipo === "ddt" && coerente && (nonUsabile || !presente(prima) || presente(dopo) && String(prima) === String(dopo))) {
          // Anche se la seconda tabella non è abbastanza buona da sostituire
          // la prima, una nuova anomalia sullo stesso documento resta visibile.
          segnalazioniControllo.push(...problemiIntegritaDdt(letta, opzioni.pagineAttese).filter(richiedeVerificaUmanaDdt));
        }
        if ((nonUsabile || !presente(prima) || (presente(dopo) && String(prima) === String(dopo))) && coerente && numeroDopo >= numeroPrima && (nonUsabile || problemiLetturaDocumento(opzioni.tipo, letta, opzioni.pagineAttese).length <= problemi.length)) {
          const unita = nonUsabile || !dati ? letta : conservaPrimaLettura(opzioni.tipo, dati, letta);
          if (unita) { dati = unita; risposta = seconda; }
        }
      } else if (dati) dati = applicaCorrezioni(dati, letta, problemi, opzioni.pagineAttese ?? 1000);
    } catch (e) {
      if (nonUsabile) throw e;
      // Il primo risultato resta da controllare; un errore nella rilettura non lo rende completo.
    }
  }
  if (!dati || (nonUsabile && risposta === tentativi[0])) throw new LetturaDocumentoIncompleta();
  const precedenti = oggetto(dati.revisione);
  const rimasti = [...problemiLetturaDocumento(opzioni.tipo, dati, opzioni.pagineAttese), ...(Array.isArray(precedenti.dubbi) ? precedenti.dubbi as ProblemaLettura[] : []), ...segnalazioniControllo]
    .filter((p, i, tutti) => tutti.findIndex(a => a.codice === p.codice && a.campo === p.campo) === i);
  const conProposte = Array.isArray(precedenti.proposte) && precedenti.proposte.length > 0;
  const modalita = opzioni.tipo === "ddt" && rimasti.some(richiedeVerificaUmanaDdt) ? "manuale" : rimasti.length || conProposte ? "assistita" : "verificata";
  return { risposta, tentativi, dati: { ...dati, revisione: { ...precedenti, rilettura, problemi: rimasti, completa: rimasti.length === 0 && !conProposte, modalita }, evidenze: normalizzaEvidenze(dati.evidenze, opzioni.pagineAttese ?? 1000) } };
}

export function istruzioniRilettura(passo: PassoLettura): string {
  if (!passo.tentativo) return "";
  const campi = [...new Set(passo.problemi.map(p => p.campo))];
  const dettaglio = passo.problemi.map(p => `${p.campo}: ${p.messaggio}`).join("\n");
  if (passo.modalita === "completa") return `Rilettura di controllo: verifica tutte le pagine e tutte le righe sull’originale. Problemi della prima lettura:\n${dettaglio}\nRestituisci lo schema completo, senza inventare dati mancanti.`;
  return `Rileggi SOLO questi campi sull’originale: ${campi.join(", ")}.\n${dettaglio}\nRestituisci SOLO {"correzioni":[{"campo":"percorso richiesto","valore":null,"fonte":{"pagina":1,"testo":"citazione esatta dell’originale"}}]}. Usa il numero reale della pagina originale. Non riportare campi diversi. Se non si legge, valore null. Non inventare citazioni o coordinate; aggiungi riquadro [x,y,larghezza,altezza] normalizzato 0..1 solo se puoi localizzarlo.`;
}
