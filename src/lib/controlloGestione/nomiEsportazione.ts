/**
 * Nomi e valori leggibili per i file scaricati dal Controllo di gestione (25/12/2026).
 * Prima uscivano le chiavi del database («Has cedolini», «sc_oltre», «Due date»). `null` = non si
 * scrive: è un dato di servizio. Una chiave che manca qui esce col suo nome sistemato alla meglio.
 */
export type Nomi = Record<string, string | null>;

export const NOMI: Record<string, Nomi> = {
  ce: {
    anno: "Anno", mese_da: "Mese da", mese_a: "Mese a", modalita: null, criterio_imposte: null,
    has_cedolini: "Cedolini caricati", aliquota_imposte_pct: "Aliquota delle imposte %", costi_non_classificati: "Costi da classificare (€)",
  },
  imposte: {
    "meta.anno": "Anno", "totali.utile_ante": "Utile prima delle imposte (€)", "totali.imposte_totali": "Imposte stimate (€)",
    "totali.utile_post": "Utile dopo le imposte (€)", "totali.tax_rate_eff_pct": "Peso delle imposte sull'utile %",
    "ires.base_imponibile": "Base IRES (€)", "ires.aliquota": "Aliquota IRES %", "ires.imposta": "IRES (€)",
    "irap.base_imponibile": "Base IRAP (€)", "irap.aliquota": "Aliquota IRAP %", "irap.imposta": "IRAP (€)",
    "addizionale.base_imponibile": null, "addizionale.aliquota": "Aliquota addizionale IRES %", "addizionale.imposta": "Addizionale IRES (€)",
    "aliquote.irap_pct": null, "aliquote.ires_pct": null, "aliquote.addizionale_ires_pct": null,
    "aliquote.base_irap_include_personale": "Il personale entra nella base IRAP",
  },
  lavori_in_corso: {
    anno: "Anno", maturato: "Lavori fatti (€)", fatturato: "Già fatturati (€)", anticipi: "Fatturati in anticipo (€)", lavori_in_corso: "Fatti e non ancora fatturati (€)",
    variazione_nel_ce: "Variazione nel conto economico (€)", rimanenza_iniziale: "Rimanenza iniziale (€)", rimanenza_registrata: "Rimanenza registrata (€)",
    commesse_misurate: "Commesse con avanzamento", commesse_senza_avanzamento: "Commesse senza avanzamento", valore_senza_avanzamento: "Valore delle commesse senza avanzamento (€)",
  },
  ricavi: {
    anno: "Anno", mese_da: "Mese da", mese_a: "Mese a", fatture_righe: "Fatture emesse", fatture_imponibile: "Imponibile delle fatture (€)",
    commesse_righe: "Commesse dell'anno", commesse_valore: "Valore delle commesse (€)", costi_da_registrare_righe: "Fatture ricevute da registrare",
    costi_da_registrare_imponibile: "Imponibile da registrare (€)", fatture_senza_imponibile_righe: "Fatture emesse senza imponibile", fatture_senza_imponibile_totale: "Totale delle fatture senza imponibile (€)",
  },
  sp: {
    "quadratura.quadrato": "Attivo e passivo coincidono", "quadratura.differenza": "Differenza tra attivo e passivo (€)", "meta.anno": "Anno", "meta.data_riferimento": "Situazione al",
    "meta.iva.debito": "IVA a debito (€)", "meta.iva.credito": "IVA a credito (€)", "meta.iva.calcolata": "IVA calcolata dai registri", "meta.iva.periodicita": "Liquidazione IVA",
    "meta.iva.credito_anno_precedente_indicato": "Credito IVA dell'anno prima indicato",
    "meta.patrimonio.esercizio_base": "Anno dei dati di partenza", "meta.patrimonio.utili_riportati": "Utili degli anni passati (€)",
    "meta.patrimonio.tfr_iniziale": "TFR iniziale (€)", "meta.patrimonio.tfr_maturato": "TFR maturato (€)", "meta.patrimonio.tfr_liquidato": "TFR liquidato (€)",
    "meta.patrimonio.tfr_ai_fondi": "TFR versato ai fondi (€)", "meta.patrimonio.tfr_da_versare_ai_fondi": "TFR da versare ai fondi (€)",
    "meta.patrimonio.tfr_rivalutazione_anno": "Rivalutazione del TFR (€)", "meta.patrimonio.tfr_rivalutazione_netta": null,
    "meta.patrimonio.tfr_coefficiente_pct": "Coefficiente di rivalutazione del TFR %", "meta.patrimonio.tfr_coefficiente_stimato": "Coefficiente stimato",
    "meta.patrimonio.tfr_imposta_sostitutiva_da_versare": "Imposta sostitutiva sul TFR da versare (€)",
    "meta.imposte_esercizio": "Imposte dell'anno (€)", "meta.imposte_acconti_in_banca": "Acconti già usciti dalla banca (€)", "meta.imposte_anno_prima_da_versare": "Imposte dell'anno prima da versare (€)",
  },
  pfn: {
    pfn: "Posizione finanziaria netta (€)", "meta.anno": "Anno", "meta.mutui_di_oggi": null, "meta.data_riferimento": "Situazione al",
    "componenti.cassa": "Cassa (€)", "componenti.banche_positive": "Conti in attivo (€)", "componenti.banche_negative": "Conti in rosso (€)",
    "componenti.mutui_breve": "Mutui entro 12 mesi (€)", "componenti.mutui_mlt": "Mutui oltre 12 mesi (€)", "componenti.mutui_oltre": null,
    serie: "storia", "serie.label": "Data", "serie.pfn": "Posizione finanziaria netta (€)",
  },
  aging: {
    direction: null, totale: "Totale aperto (€)", totale_scaduto: "Totale scaduto (€)", n_aperte: "Scadenze aperte", n_scadute: "Scadenze passate",
    "fasce.a_scadere": "A scadere (€)", "fasce.sc_30": "Scaduto da 1 a 30 giorni (€)", "fasce.sc_60": "Scaduto da 31 a 60 giorni (€)", "fasce.sc_90": "Scaduto da 61 a 90 giorni (€)",
    "fasce.sc_oltre": "Scaduto da oltre 90 giorni (€)", "fasce.senza_data": "Senza data (€)", righe: "elenco",
    "righe.fascia": "Fascia", "righe.residuo": "Da saldare (€)", "righe.due_date": "Scadenza", "righe.controparte": "Cliente o fornitore", "righe.descrizione": "Descrizione",
  },
  indici: {
    "meta.anno": "Anno", "meta.giorni_periodo": "Giorni considerati", attendibile: "Indici attendibili", motivi: "Perché sono provvisori",
    "dscr.valore": "DSCR: incassi operativi su rate", "dscr.classe": "DSCR: giudizio", "dscr.ebitda": "EBITDA (€)", "dscr.flusso_disponibile": "Flusso per pagare le rate (€)",
    "dscr.servizio_debito": "Rate e interessi da pagare (€)", "dscr.rate_anno": "Rate dell'anno (€)", "dscr.interessi_anno": "Interessi dell'anno (€)", "dscr.imposte_ce": "Imposte stimate (€)",
    "dscr.rate_periodo": null, "dscr.giorni_periodo": null, "dscr.provvisorio": null,
    "altman.z_score": "Z-score di Altman", "altman.classe": "Z-score: giudizio", "altman.descrizione": "Z-score: cosa vuol dire", "altman.provvisorio": null,
    "altman.componenti.x1": "Z-score, X1: capitale circolante sull'attivo", "altman.componenti.x2": "Z-score, X2: utili accumulati sull'attivo", "altman.componenti.x3": "Z-score, X3: EBIT sull'attivo",
    "altman.componenti.x4": "Z-score, X4: mezzi propri sui debiti", "altman.componenti.x5": "Z-score, X5: ricavi sull'attivo",
    "rotazione.dso_giorni": "Giorni per incassare dai clienti (DSO)", "rotazione.dpo_giorni": "Giorni per pagare i fornitori (DPO)", "rotazione.dsi_giorni": "Giorni di merce in magazzino (DSI)",
    "rotazione.ccc_giorni": "Giorni di cassa anticipata (CCC)", "rotazione.ricavi": "Ricavi (€)", "rotazione.acquisti": "Acquisti (€)", "rotazione.costo_venduto": "Costo del venduto (€)",
    "rotazione.rimanenze": "Rimanenze (€)", "rotazione.crediti_clienti": "Crediti verso clienti (€)", "rotazione.debiti_fornitori": "Debiti verso fornitori (€)",
    "rotazione.ricavi_iva_compresa": "Ricavi IVA compresa (€)", "rotazione.acquisti_iva_compresa": "Acquisti IVA compresa (€)", "rotazione.giorni_periodo": null, "rotazione.debiti_fornitori_fonte": null,
  },
  rating: {
    anno: "Anno", score: "Punteggio su 100", classe: "Classe", livello: "Rischio", attendibile: "Rating attendibile", motivi: "Perché è provvisorio", giorni_periodo: "Giorni considerati",
    indicatori: "indicatori", "indicatori.label": "Indicatore", "indicatori.codice": null, "indicatori.valore": "Valore", "indicatori.punteggio": "Punti",
    "indicatori.soglia_top": "Soglia per il massimo", "indicatori.calcolabile": "Calcolabile",
  },
  versamenti: {
    anno: "Anno", conti_bancari: "Conti bancari collegati", imposte_anno_prima: "Imposte dell'anno prima (€)", f24_non_classificati: "F24 da classificare",
    acconti_anno_prima_in_banca: "Acconti dell'anno prima usciti dalla banca (€)",
  },
  controllo_dati: {
    "meta.anno": "Anno", "meta.mesi_attesi": "Mesi da controllare", score: "Punti", max_score: "Punti possibili", percentuale: "Completezza %", report_ready: "Dati pronti per la banca",
    checks: "elenco", "checks.label": "Controllo", "checks.status": "Esito", "checks.target": "Atteso", "checks.valore": "Trovato", "checks.descrizione": "Perché conta",
    "checks.unita": null, "checks.codice": null, "checks.azione_url": null,
  },
  riconciliazione: {
    "meta.anno": "Anno", "sistema.ricavi": "Ricavi nel gestionale (€)", "sistema.utile": "Utile nel gestionale (€)", "sistema.imposte": "Imposte nel gestionale (€)",
    "sistema.patrimonio_netto": "Patrimonio netto nel gestionale (€)", dichiarato: "Bilancio del commercialista", discrepanze: "Differenze",
    "dichiarato.ricavi": "Ricavi nel bilancio (€)", "dichiarato.utile": "Utile nel bilancio (€)", "dichiarato.imposte": "Imposte nel bilancio (€)", "dichiarato.patrimonio_netto": "Patrimonio netto nel bilancio (€)",
  },
  piano: {
    scenario: "Scenario", anno_base: "Anno base", orizzonte: "Anni di previsione", giorni_base: "Giorni dell'anno base", base_stimata_fine_anno: "Anno base stimato a fine anno",
    irap_pct: "IRAP %", aliquota_imposte_pct: "Aliquota delle imposte %", tasso_debito_pct: "Tasso sui nuovi debiti %",
    sp_base_quadrato: "Lo stato patrimoniale di partenza quadra", sp_base_differenza: "Differenza nello stato patrimoniale di partenza (€)",
  },
};

const VALORI: Record<string, string> = {
  na: "Non calcolabile", safe: "Area di sicurezza", grey: "Area grigia", distress: "Area di rischio",
  eccellente: "Eccellente", buono: "Buono", critico: "Critico", insufficiente: "Insufficiente",
  molto_basso: "Molto basso", basso: "Basso", medio_basso: "Medio basso", medio: "Medio", medio_alto: "Medio alto", alto: "Alto", molto_alto: "Molto alto",
  ok: "A posto", warn: "Da controllare", warning: "Da controllare", critical: "Da sistemare",
  a_scadere: "A scadere", sc_30: "Scaduto 1-30 giorni", sc_60: "Scaduto 31-60 giorni", sc_90: "Scaduto 61-90 giorni", sc_oltre: "Scaduto oltre 90 giorni", senza_data: "Senza data",
  trimestrale: "Trimestrale", mensile: "Mensile", prudente: "Prudente", base: "Base", aggressivo: "Aggressivo",
};

/** Una sigla del database in parole; un testo qualunque resta com'è. */
export const valoreLeggibile = (v: string): string => VALORI[v] ?? v;
