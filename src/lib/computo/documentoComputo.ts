/**
 * Il documento del computo (PDF) da bozza + dati dell'azienda, senza React (07/12/2026).
 *
 * Fino a oggi la testata del PDF si costruiva dentro ComputoNativoEditor: il PDF poteva
 * nascere solo nel browser. Il bot WhatsApp crea computi e deve mandarne il PDF identico a
 * quello dell'app, quindi la costruzione vive qui e la usano entrambi: l'editor
 * (`intestazioneDocumentoComputo`) e la stampa lato server (scripts/computo-render).
 *
 * Gli helper `vociDelDocumento`, `opzionaliDelDocumento`, `pianoDelDocumento` sono spostati
 * dall'editor senza cambiamenti.
 */
import { calcolaVoce, datiFiscaliBozza, vociDaBozza, type BozzaComputo } from "./editorNativo";
import { analizzaEconomia, eventoPerCommessa, testoQuando, testoTermine } from "./economiaComputo";
import { calcolaSconto } from "./scontoComputo";
import { calcolaIvaComputo, quoteIvaComputo } from "./ivaComputo";
import { calcolaDetrazione } from "./detrazioneComputo";
import { nomeCointestatario } from "@/lib/preventivatore/cointestatario";
import { rigaDatiFiscali } from "@/lib/preventivatore/datiFiscaliCliente";
import type { IntestazioneComputo } from "./esportaComputo";
import type { VesteComputo } from "./modelloComputo";

export function vociDelDocumento(bozza: BozzaComputo) {
  return bozza.voci.filter(v => !bozza.capitoliEsclusiPdf.includes(v.capitolo.trim() || "Opere edili"));
}

export function opzionaliDelDocumento(bozza: BozzaComputo, senzaPrezzi: boolean) {
  return vociDelDocumento(bozza).filter(v => v.opzionale).map(v => {
    const c = calcolaVoce(v, senzaPrezzi);
    return { descrizione: v.descrizione.trim() || "Voce opzionale", unita: v.unita, quantita: c.quantita, prezzo: c.prezzo, importo: c.importo };
  });
}

export function pianoDelDocumento(bozza: BozzaComputo) {
  const a = analizzaEconomia(bozza);
  const rate = a.rate.map(r => r.rata);
  const quanteAMisura = a.rate.filter(r => r.rata.base === "avanzamento").length;
  const r0 = bozza.pianoPagamenti.ritenuta;
  return {
    pianoErrore: a.errorePiano,
    ritenutaPdf: a.ritenuta ? { percentuale: a.ritenuta.percentuale, totale: a.ritenuta.totale,
      svincolo: r0.svincolo === "collaudo" ? "al collaudo" : `${r0.mesi} mesi dopo la fine dei lavori` } : null,
    pianoPdf: a.rate.map(r => ({
      descrizione: r.rata.descrizione.trim() || "Rata",
      quando: testoQuando(r.rata, rate),
      percentuale: r.percentuale, importo: r.importo, importoConcordato: r.rata.base === "importo",
      imponibile: r.rata.base === "avanzamento" ? null : r.importoNetto,
      termine: r.rata.termineGiorni || r.rata.termineFineMese ? testoTermine(r.rata.termineGiorni, r.rata.termineFineMese) : "",
      aMisura: r.rata.base === "avanzamento",
      quotaIndicativa: r.rata.base === "avanzamento" && quanteAMisura ? Math.round(a.quotaAMisura / quanteAMisura * 100) / 100 : null,
    })),
    // Una rata a misura arriva nella commessa con il suo evento e con la previsione di cassa.
    rateCommessa: a.rate.map(r => ({
      descrizione: [r.rata.descrizione.trim() || "Rata", r.rata.evento === "accordo" ? testoQuando(r.rata, rate) : ""].filter(Boolean).join(" — "),
      percentuale: r.percentuale, importo: r.importo ?? r.stima, aMisura: r.rata.base === "avanzamento",
      termineGiorni: r.rata.termineGiorni, termineFineMese: r.rata.termineFineMese,
      ...eventoPerCommessa(r.rata, rate),
    })),
    netto: a.netto, totaleCliente: a.totaleCliente,
  };
}

/** Formato senza prezzi: «senza-prezzi», o riepilogo/prezzi unitari spenti con gli importi spenti. */
export const computoSenzaPrezzi = (bozza: BozzaComputo) =>
  bozza.formatoPdf === "senza-prezzi" || ((bozza.formatoPdf === "riepilogo" || bozza.mostraPrezziUnitariPdf === false) && bozza.mostraImportiPdf === false);

/** Il documento senza i capitoli spenti e senza le voci opzionali: totali, piano e detrazione stanno su questo. */
export const bozzaDelDocumento = (bozza: BozzaComputo): BozzaComputo => bozza.capitoliEsclusiPdf.length || bozza.voci.some(r => r.opzionale)
  ? { ...bozza, voci: vociDelDocumento(bozza).filter(v => !v.opzionale) } : bozza;

export interface ContestoDocumentoComputo {
  companyId?: string;
  azienda?: string;
  dettagliAzienda?: string;
  datiAzienda?: IntestazioneComputo["datiAzienda"];
  /** Il colore già scelto: quello del modello, altrimenti quello del marchio. */
  colore?: string;
  /** Il secondo colore dell'azienda: vale se la veste del modello non ne sceglie uno. */
  coloreSecondario?: string | null;
  veste?: VesteComputo;
  /** La foto di copertina già pronta per il PDF (null = nessuna). */
  fotoCopertina?: IntestazioneComputo["immagineCopertina"];
}

/** La testata del PDF, identica a quella che l'editor costruisce. */
export function intestazioneDocumentoComputo(bozza: BozzaComputo, c: ContestoDocumentoComputo) {
  const senzaPrezzi = computoSenzaPrezzi(bozza);
  const presentazione = bozza.formatoPdf === "cliente" || !bozza.formatoPdf ? "preventivo" as const : "tecnico" as const;
  const bozzaPdf = bozzaDelDocumento(bozza);
  const vociOpzionali = opzionaliDelDocumento(bozza, senzaPrezzi);
  const lordoDocumento = bozzaPdf.voci.reduce((t, r) => t + (calcolaVoce(r, senzaPrezzi).importo ?? 0), 0);
  const sicurezzaDocumento = bozzaPdf.voci.reduce((s, r) => s + (r.sicurezza ? calcolaVoce(r, senzaPrezzi).importo ?? 0 : 0), 0);
  const sconto = calcolaSconto(lordoDocumento, senzaPrezzi ? undefined : bozza.sconto, sicurezzaDocumento);
  const fiscaleDocumento = calcolaIvaComputo(lordoDocumento - sconto.importo, bozza);
  const spesaCliente = fiscaleDocumento.totale ?? fiscaleDocumento.imponibile ?? 0;
  const { pianoPdf, pianoErrore, ritenutaPdf } = pianoDelDocumento(bozzaPdf);
  const veste = c.veste;
  const senzaNote = bozza.mostraCondizioni === false || bozza.sezioniPdf.note === false;
  return { companyId: c.companyId, titolo: bozza.titolo, committente: bozza.mostraDatiCliente === false ? null : [bozza.committente.trim(), nomeCointestatario(bozza)].filter(Boolean).join(" e "), oggetto: bozza.oggetto,
    datiFiscaliCommittente: bozza.mostraDatiCliente === false ? null : rigaDatiFiscali(datiFiscaliBozza(bozza)),
    stato: "Bozza - non ancora inviata", senzaPrezzi, presentazione, azienda: c.azienda, dettagliAzienda: c.dettagliAzienda, datiAzienda: c.datiAzienda, colore: c.colore, coloreSecondario: c.coloreSecondario,
    datiCliente: { codiceFiscale: bozza.clienteCodiceFiscale, partitaIva: bozza.clientePartitaIva, email: bozza.clienteEmail, telefono: bozza.clienteTelefono, indirizzo: bozza.indirizzo, sdi: bozza.clienteSdi },
    numero: bozza.numero, ivaModalita: bozza.ivaModalita, ivaAliquota: bozza.ivaAliquota, ivaNota: bozza.ivaNota, ivaQuote: quoteIvaComputo(bozza),
    indirizzoIntervento: bozza.mostraDatiCliente === false ? "" : bozza.indirizzo,
    nascondiCliente: bozza.mostraDatiCliente === false, condizioni: senzaNote ? "" : bozza.condizioni,
    // Fino al 29/10/2026 era sempre «editoriale»: scegliere «Computo dettagliato» dava lo stesso documento del preventivo cliente.
    impaginazione: bozza.formatoPdf === "elenco-prezzi" ? "elenco-prezzi" as const : bozza.formatoPdf === "tecnico" || bozza.formatoPdf === "senza-prezzi" ? "primus" as const : "editoriale" as const,
    dettaglioMisure: bozza.mostraMisurePdf, accorpaPerLavorazione: !!bozza.fontePlanimetria, dataDocumento: bozza.dataDocumento, revisione: bozza.revisione,
    tecnico: bozza.tecnico, riferimentoPrezzi: bozza.riferimentoPrezzi,
    mostraPrezziUnitari: bozza.mostraPrezziUnitariPdf, mostraImporti: bozza.mostraImportiPdf,
    mostraCodici: bozza.mostraCodiciPdf, mostraFonti: bozza.mostraFontiPdf, soloRiepilogo: bozza.formatoPdf === "riepilogo" || bozza.sezioniPdf.lavorazioni === false,
    inclusioni: senzaNote ? "" : bozza.inclusioni, esclusioni: senzaNote ? "" : bozza.esclusioni,
    tempi: senzaNote ? "" : bozza.tempi, pagamenti: senzaNote && bozza.sezioniPdf.pagamenti === false || bozza.mostraCondizioni === false ? "" : bozza.pagamenti,
    veste: veste && { ...veste, premessa: bozza.sezioniPdf.premessa === false ? "" : veste.premessa }, sezioni: bozza.sezioniPdf,
    contrattoOrigine: bozza.contrattoOrigine,
    cronoprogramma: bozza.mostraCronoprogrammaPdf === false || bozza.sezioniPdf.cronoprogramma === false ? null : bozza.cronoprogramma, sconto: bozza.sconto,
    ratePagamento: bozza.mostraCondizioni === false || bozza.sezioniPdf.pagamenti === false || pianoErrore ? [] : pianoPdf,
    ritenutaPagamenti: bozza.mostraCondizioni === false || bozza.sezioniPdf.pagamenti === false || pianoErrore ? null : ritenutaPdf,
    calcoloDetrazione: bozza.sezioniPdf.detrazione === false || senzaPrezzi ? null : calcolaDetrazione(bozza.detrazione, spesaCliente, fiscaleDocumento.totale != null),
    condizioniContrattuali: bozza.mostraCondizioni === false || bozza.sezioniPdf.contrattuali === false ? "" : bozza.condizioniContrattuali,
    firmaCommittente: bozza.committente.trim(), firmaCointestatario: nomeCointestatario(bozza) ?? "",
    immagineCopertina: c.fotoCopertina ?? null, vociOpzionali };
}

/**
 * Voci e testata del PDF definitivo, come «Scarica PDF» dell'editor (senza «Bozza» stampato sopra).
 * Errori di IVA o sconto fermano il documento, come nell'editor.
 */
export function documentoDefinitivoComputo(bozza: BozzaComputo, c: ContestoDocumentoComputo) {
  const senzaPrezzi = computoSenzaPrezzi(bozza);
  const bozzaPdf = bozzaDelDocumento(bozza);
  const lordo = bozzaPdf.voci.reduce((t, r) => t + (calcolaVoce(r, senzaPrezzi).importo ?? 0), 0);
  const sicurezza = bozzaPdf.voci.reduce((s, r) => s + (r.sicurezza ? calcolaVoce(r, senzaPrezzi).importo ?? 0 : 0), 0);
  const sconto = calcolaSconto(lordo, senzaPrezzi ? undefined : bozza.sconto, sicurezza);
  const erroreIva = bozza.formatoPdf !== "senza-prezzi" && bozza.mostraImportiPdf !== false ? calcolaIvaComputo(lordo - sconto.importo, bozza).errore : "";
  if (erroreIva || sconto.errore) throw new Error(erroreIva || sconto.errore);
  return { voci: vociDaBozza(bozzaPdf, senzaPrezzi), intestazione: { ...intestazioneDocumentoComputo(bozza, c), stato: "" } };
}
