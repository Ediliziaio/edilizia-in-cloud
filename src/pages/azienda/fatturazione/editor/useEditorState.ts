import { causaliAllaData } from "@/lib/fatturazione/causaliAllaData";
import { normalizzaSede } from "../../../../../supabase/functions/_shared/sedeFiscale";
import { normalizzaCliente } from "@/lib/fatturazione/clienteSnapshot";
import { useCallback, useMemo, useReducer, useEffect, useRef, useState } from "react";
import { bozzaSenzaContenuto } from "@/lib/fatturazione/bozzaVuota";
import type {
  DocumentoFiscale,
  RigaDocumento,
  ClienteSnapshot,
  ScadenzaPagamento,
  CoordinateAddebitoCliente,
} from "@/types/fatturazione";
import { eAddebitoSulCliente } from "@/lib/fatturazione/addebitoCliente";
import { useUpdateDocumento } from "@/hooks/useDocumentiFiscali";
import { ConflittoDocumento, eConflittoDocumento } from "@/lib/fatturazione/salvataggioVersionato";
import { calcolaRiga, calcolaTotaliDocumento } from "@/lib/fatturazione/calcoli";
import { emessaMaiUscita } from "@/lib/fatturazione/correggibile";
import { faseSdi } from "@/lib/fatturazione/sdiCassetto";
import { numeriIlleggibili, senzaIlleggibili } from "@/lib/fatturazione/numeriIlleggibili";
import { primaScadenzaPiano, riallineaScadenzeAlTotale } from "@/lib/fatturazione/scadenzeFattura";
import type { UfficioPaFattura } from "@/types/fatturazione";
import {
  allineaRighe, cigValido, colonneCompatibili, cupValido, normalizzaRiferimenti, proponiDallaCommessa,
  type RiferimentoPaFattura,
} from "../../../../../supabase/functions/_shared/riferimentiPaFattura";

// ─── State & Actions ─────────────────────────────────────────

export type EditorState = Partial<DocumentoFiscale> & {
  _initialized?: boolean;
  _precompilaCoordinateAddebito?: boolean;
  /** Il bollo l'ha tolto la persona: quello automatico non lo rimette. Non si salva. */
  _bolloToltoAMano?: boolean;
  /** Il piano delle rate com'è stato scelto, col totale di allora: da qui si rifanno quando il totale cambia. */
  _pianoRate?: { totale?: number; importi: number[] };
};

export type Action =
  | { type: "INIT"; payload: DocumentoFiscale }
  | { type: "VERSIONE_SALVATA"; version: number }
  | { type: "SET_FATTURA_RIFERIMENTO"; riferimento: DocumentoFiscale["fattura_riferimento"] }
  | { type: "SET_FIELD"; field: string; value: unknown }
  | { type: "SET_CLIENTE"; anagrafica_id: string; snapshot: ClienteSnapshot }
  | { type: "CLEAR_CLIENTE" }
  | { type: "ADD_RIGA"; riga: RigaDocumento }
  | { type: "UPDATE_RIGA"; index: number; riga: Partial<RigaDocumento> }
  | { type: "REMOVE_RIGA"; index: number }
  | { type: "DUPLICATE_RIGA"; index: number }
  | { type: "REORDER_RIGHE"; righe: RigaDocumento[] }
  | { type: "SET_PAGAMENTO"; fields: Record<string, unknown> }
  | {
    type: "SET_METODO_PAGAMENTO";
    metodo: ScadenzaPagamento["metodo_pagamento"];
    conto?: Pick<EditorState, "iban_pagamento" | "bic_pagamento" | "nome_banca" | "intestatario_conto">;
  }
  | { type: "SET_COORDINATE_ADDEBITO"; clienteId?: string; coordinate: CoordinateAddebitoCliente; automatico?: boolean }
  | { type: "ADD_SCADENZA"; scadenza: ScadenzaPagamento }
  | { type: "UPDATE_SCADENZA"; index: number; scadenza: Partial<ScadenzaPagamento> }
  | { type: "REMOVE_SCADENZA"; index: number }
  | { type: "SET_SCADENZE"; scadenze: ScadenzaPagamento[] }
  /** Riferimenti PA della fattura (lotto 4): contratto, ordine, convenzione, CIG, CUP, righe. */
  | { type: "SET_RIFERIMENTI_PA"; riferimenti: RiferimentoPaFattura[] }
  /** Ufficio PA destinatario: il suo codice diventa il CodiceDestinatario. */
  | { type: "SET_UFFICIO_PA"; ufficio: UfficioPaFattura | null }
  /** Commessa principale della fattura (ordine_id): i riferimenti li sistema chi la cambia. */
  | { type: "SET_COMMESSA"; ordine_id: string | null; riferimenti: RiferimentoPaFattura[] };

// ─── Campi persistiti ────────────────────────────────────────
//
// UNICA fonte di verità per: change-detection dell'autosave, isDirty e
// payload di salvataggio. Prima esistevano tre copie manuali divergenti:
// sconto_globale_valore era nel detection ma non nel payload (sconto a
// valore fisso perso al reload) e cassa_imponibile/cassa_aliquota_iva
// non erano salvati affatto pur essendo usati nei calcoli.

const TRACKED_FIELDS = [
  "righe",
  "cliente_snapshot",
  "anagrafica_id",
  "note_documento",
  "note_interne",
  "documento_correlato_id",
  "motivo_storno",
  "fattura_riferimento",
  "data_emissione",
  "data_scadenza",
  "metodo_pagamento_codice",
  "iban_pagamento",
  "bic_pagamento",
  "nome_banca",
  "intestatario_conto",
  "sconto_globale_percentuale",
  "sconto_globale_valore",
  "bollo_virtuale",
  "bollo_importo",
  "ritenuta_acconto",
  "ritenuta_aliquota",
  "ritenuta_tipo",
  "ritenuta_causale",
  "cassa_previdenziale",
  "cassa_tipo",
  "cassa_aliquota",
  "cassa_imponibile",
  "cassa_aliquota_iva",
  "cassa_ritenuta",
  "rivalsa_inps",
  "rivalsa_tipo",
  "rivalsa_aliquota",
  "altra_ritenuta",
  "altra_ritenuta_tipo",
  "altra_ritenuta_aliquota",
  "altra_ritenuta_causale",
  "scadenze_pagamento",
  "serie",
  "causale",
  "cig",
  "cup",
  "arrotondamento",
  "data_validita",
  "probabilita_chiusura",
  "testo_intro",
  "testo_conclusivo",
  "esigibilita_iva",
  "allega_pdf_sdi",
  "emesso_in_seguito_a",
  "codice_commessa_convenzione",
  "riferimenti_pa",
  "ufficio_pa_id",
  "ordine_id",
  "ddt_causale_trasporto",
  "ddt_numero_colli",
  "ddt_peso",
  "ddt_aspetto_beni",
  "ddt_porto",
  "ddt_mezzo_trasporto",
  "ddt_data_ora_consegna",
  "ddt_indirizzo_consegna",
  "ddt_vettore",
] as const;

/** Estrae i soli campi utente persistiti (per serializzazione/confronto). */
function pickTracked(state: EditorState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of TRACKED_FIELDS) {
    out[f] = state[f as keyof EditorState];
  }
  return out;
}

/** Bozza o documento ancora correggibile nel suo stato attuale. */
function inCorrezione(state: EditorState): boolean {
  if (state.stato === "bozza" || emessaMaiUscita(state)) return true;
  return state.stato !== "stornata" && faseSdi(state)?.fase === "scartata";
}

// Colonne che a database sono uuid, date, timestamp o numeri: una stringa vuota non
// è un valore valido (22P02) e fa rifiutare TUTTO il salvataggio. Il 01/10/2026, a
// Renova, un cliente creato dal modulo portava anagrafica_id = "": da quel momento
// ogni salvataggio della bozza falliva con 400, il lavoro non si salvava e uscendo
// la fattura «spariva». Vuoto = nessun valore (null).
const VUOTO_E_NULL = [
  "anagrafica_id", "data_scadenza", "data_validita", "ddt_data_ora_consegna", "ddt_numero_colli", "probabilita_chiusura",
  "sconto_globale_percentuale", "sconto_globale_valore", "bollo_importo", "ritenuta_aliquota", "cassa_aliquota", "cassa_imponibile",
  "rivalsa_aliquota", "altra_ritenuta_aliquota", "arrotondamento", "ddt_porto",
  "ufficio_pa_id", "ordine_id", "documento_correlato_id", "motivo_storno",
] as const;

/** I totali derivati sono NOT NULL: un NaN (campo numerico svuotato) diventa 0, non null. */
const finito = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Payload completo per l'update: campi utente + totali derivati ricalcolati. */
export function buildSavePayload(state: EditorState) {
  const campi = pickTracked(state);
  // Il cliente rimosso va scritto come oggetto vuoto: la colonna è NOT NULL
  // e il valore undefined verrebbe omesso dall'update, lasciando il vecchio cliente.
  campi.cliente_snapshot = state.stato === "bozza" ? normalizzaSede(state.cliente_snapshot ?? {}) : state.cliente_snapshot ?? {};
  for (const k of VUOTO_E_NULL) {
    const v = campi[k];
    if (v === "" || v === undefined || (typeof v === "number" && Number.isNaN(v))) campi[k] = null;
  }
  // Riferimenti PA: righe riallineate agli id delle righe, e le colonne vecchie (cig, cup,
  // codice commessa/convenzione) uguali al primo valore, per elenchi e PDF. L'XML legge
  // riferimenti_pa. Un documento senza riferimenti_pa tiene le colonne vecchie com'erano.
  const riferimenti = allineaRighe(normalizzaRiferimenti(state.riferimenti_pa), (state.righe ?? []) as never);
  campi.riferimenti_pa = riferimenti;
  if (riferimenti.length) Object.assign(campi, colonneCompatibili(riferimenti));
  return {
    id: state.id!,
    ...campi,
    riepilogo_iva: state.riepilogo_iva,
    subtotale: finito(state.subtotale),
    imponibile_totale: finito(state.imponibile_totale),
    iva_totale: finito(state.iva_totale),
    totale_documento: finito(state.totale_documento),
    totale_da_pagare: finito(state.totale_da_pagare),
    ritenuta_importo: finito(state.ritenuta_importo),
    cassa_importo: finito(state.cassa_importo),
    rivalsa_importo: finito(state.rivalsa_importo),
    altra_ritenuta_importo: finito(state.altra_ritenuta_importo),
  } as unknown as Partial<DocumentoFiscale> & { id: string };
}

// ─── Recalculate ─────────────────────────────────────────────

function recalculate(state: EditorState): EditorState {
  // Un numero che non si legge non entra nei conti, ma resta nel suo campo da correggere.
  const leggibile = senzaIlleggibili(state);
  const daCorreggere = numeriIlleggibili(state).length > 0;
  const calcolate = (leggibile.righe ?? []).map(calcolaRiga);
  const righe = leggibile.righe === state.righe ? calcolate : calcolate.map((riga, i) => {
    const { quantita, prezzo_unitario, sconto_percentuale } = state.righe![i];
    return { ...riga, quantita, prezzo_unitario, sconto_percentuale };
  });

  // Determine split payment: true if esigibilita_iva is 'S' OR if client is PA with split payment
  const splitPayment = state.esigibilita_iva === "S";

  const totali = calcolaTotaliDocumento(calcolate, {
    scontoGlobalePerc: leggibile.sconto_globale_percentuale,
    scontoGlobaleValore: state.sconto_globale_valore,
    bolloVirtuale: state.bollo_virtuale,
    bolloImporto: leggibile.bollo_importo,
    ritenutaAcconto: state.ritenuta_acconto,
    ritenutaAliquota: leggibile.ritenuta_aliquota,
    cassaPrevidenziale: state.cassa_previdenziale,
    cassaAliquota: leggibile.cassa_aliquota,
    cassaImponibile: state.cassa_imponibile,
    cassaAliquotaIva: state.cassa_aliquota_iva,
    cassaRitenuta: state.cassa_ritenuta,
    rivalsaInps: state.rivalsa_inps,
    rivalsaAliquota: leggibile.rivalsa_aliquota,
    altraRitenuta: state.altra_ritenuta,
    altraRitenutaAliquota: leggibile.altra_ritenuta_aliquota,
    arrotondamento: leggibile.arrotondamento,
    esigibilitaDefault: state.esigibilita_iva as "I" | "D" | "S" | undefined,
    splitPayment: splitPayment,
  });

  // Finché un numero non si legge il totale è parziale, o zero: vale quello su cui sono fatte le rate.
  const rate = state.scadenze_pagamento ?? [];
  const piano = state._pianoRate ?? { totale: state.totale_da_pagare, importi: rate.map((r) => r.importo) };

  // L’acquisto resta sulla passiva. Una bozza integrativa senza debito
  // non deve rigenerare un importo da pagare quando si riapre l’editor.
  if (state.fattura_ricevuta_id && piano.totale === 0 &&
      ["integrazione_servizi_estero", "integrazione_beni_ue", "integrazione_beni_extra_ue"].includes(state.tipo ?? "")) {
    totali.totale_da_pagare = 0;
  }

  // Le scadenze erano scelte su un totale che può essere cambiato dopo (un articolo
  // aggiunto o modificato dopo aver premuto un preset, o scelto prima che ci fosse un
  // totale): si riallineano da sole, a meno che l'utente non le abbia già scostate a mano.
  // Si parte dal piano, non dalle rate del tasto prima: riscrivendo una quantità il totale passa
  // da zero, e un 30/30/40 tornava in parti uguali. Un numero che non si legge le lascia ferme.
  const scadenze_pagamento = daCorreggere ? rate : riallineaScadenzeAlTotale(
    rate.map((r, i) => ({ ...r, importo: piano.importi[i] })),
    piano.totale ?? 0,
    totali.totale_da_pagare,
  );
  const inPari = Math.abs(piano.importi.reduce((somma, n) => somma + (n ?? 0), 0) - (piano.totale ?? 0)) <= 0.01;

  return {
    ...state,
    // Rate scostate a mano: non è un piano da seguire, si riguarda al prossimo totale.
    _pianoRate: inPari || daCorreggere ? piano : undefined,
    righe,
    scadenze_pagamento,
    data_scadenza: scadenze_pagamento.length ? primaScadenzaPiano(scadenze_pagamento) : state.data_scadenza,
    subtotale: totali.subtotale,
    sconto_globale_valore: totali.scontoGlobaleValore,
    imponibile_totale: totali.imponibile_totale,
    riepilogo_iva: totali.riepilogo_iva,
    iva_totale: totali.iva_totale,
    totale_documento: totali.totale_documento,
    ritenuta_importo: totali.ritenuta_importo,
    cassa_importo: totali.cassa_importo,
    rivalsa_importo: totali.rivalsa_importo,
    altra_ritenuta_importo: totali.altra_ritenuta_importo,
    totale_da_pagare: totali.totale_da_pagare,
  };
}

/** Il piano rate e la data mostrata in testata devono descrivere lo stesso pagamento. */
function conScadenze(state: EditorState, scadenze: ScadenzaPagamento[]): EditorState {
  const prima = state.scadenze_pagamento ?? [];
  // Importi cambiati a mano: il piano da seguire adesso è questo.
  const altroPiano = scadenze.length !== prima.length || scadenze.some((r, i) => !Object.is(r.importo, prima[i].importo));
  return {
    ...state, scadenze_pagamento: scadenze, data_scadenza: primaScadenzaPiano(scadenze),
    _pianoRate: altroPiano ? undefined : state._pianoRate,
  };
}

// ─── Cambio cliente ──────────────────────────────────────────

const DICITURA_SPLIT = /scissione dei pagamenti|17-ter/i;
const pieno = (v: unknown) => typeof v === "string" ? v.trim() !== "" : v != null;

/**
 * I dati che sulla bozza vengono dal cliente e dal suo appalto: CIG, CUP,
 * codice commessa/convenzione, split payment. Cambiando cliente restavano
 * quelli del precedente (fino al 15/11/2026): la fattura al Comune B portava il
 * CIG del Comune A. Qui l'elenco, in parole, per l'avviso.
 */
export function riferimentiDelCliente(state: EditorState): string[] {
  const out: string[] = [];
  if (pieno(state.cig)) out.push("CIG");
  if (pieno(state.cup)) out.push("CUP");
  if (pieno(state.codice_commessa_convenzione)) out.push("codice commessa/convenzione");
  if (state.esigibilita_iva === "S") out.push("split payment");
  const dallAnagrafica = normalizzaRiferimenti(state.riferimenti_pa).filter((r) => r.origine === "anagrafica").length;
  if (dallAnagrafica) out.push(dallAnagrafica === 1 ? "il riferimento PA dell'anagrafica" : `${dallAnagrafica} riferimenti PA dell'anagrafica`);
  if (state.ufficio_pa_id || state.cliente_snapshot?.ufficio_pa) out.push("ufficio destinatario");
  return out;
}

/** Il cliente sulla bozza diventa un altro (non: lo stesso corretto a mano). */
function eAltroCliente(state: EditorState, anagraficaId: string | undefined): boolean {
  if (!state.cliente_snapshot) return false;
  // «Inserisci a mano» sgancia l'anagrafica ma tiene il cliente: non è un cambio.
  if (!anagraficaId) return false;
  return !!state.anagrafica_id && state.anagrafica_id !== anagraficaId;
}

/** Una coordinata bancaria resta legata agli identificativi fiscali già scelti. */
function eCambiataIdentitaFiscale(prima: ClienteSnapshot | undefined, dopo: ClienteSnapshot): boolean {
  const codice = (v?: string) => String(v ?? "").replace(/\s/g, "").toUpperCase();
  const identificativi = ["partita_iva", "codice_fiscale"] as const;
  if (identificativi.some((chiave) => {
    const precedente = codice(prima?.[chiave]);
    return !!precedente && precedente !== codice(dopo[chiave]);
  })) return true;
  if (!prima || identificativi.some((chiave) => !!codice(prima[chiave]))) return false;
  // Senza identificativi fiscali, il nominativo è l'unico legame con il conto.
  const primaNormalizzata = normalizzaCliente(prima);
  const dopoNormalizzata = normalizzaCliente(dopo);
  const nome = (v?: string) => String(v ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  return (["ragione_sociale", "nome", "cognome"] as const)
    .some((chiave) => nome(primaNormalizzata[chiave]) !== nome(dopoNormalizzata[chiave]));
}

/**
 * Toglie i riferimenti del cliente precedente. `null` e non `undefined`: il
 * salvataggio deve scriverli vuoti, non saltarli. L'esigibilità torna «da
 * decidere» e la propone di nuovo la sezione Fatturazione elettronica per il
 * cliente nuovo; con lo split se ne va anche la sua dicitura.
 */
export function senzaRiferimentiCliente(state: EditorState): EditorState {
  const causale = Array.isArray(state.causale)
    ? (state.causale as unknown[]).filter((c) => !DICITURA_SPLIT.test(String(c ?? "")))
    : state.causale;
  // Riferimenti venuti dall'anagrafica del cliente precedente: via. Quelli della commessa
  // restano (li controlla la coerenza cliente/commessa), quelli scritti qui pure.
  const riferimenti_pa = normalizzaRiferimenti(state.riferimenti_pa).filter((r) => r.origine !== "anagrafica");
  const conRiferimenti = riferimenti_pa.length > 0;
  return {
    ...state,
    // Con riferimenti_pa le colonne vecchie le riscrive il salvataggio; senza, si svuotano.
    cig: conRiferimenti ? state.cig : null, cup: conRiferimenti ? state.cup : null,
    codice_commessa_convenzione: conRiferimenti ? state.codice_commessa_convenzione : null,
    esigibilita_iva: null,
    causale,
    riferimenti_pa,
    ufficio_pa_id: null,
  } as unknown as EditorState;
}

/**
 * Cliente nuovo dall'anagrafica: se la fattura non ha riferimenti PA e l'anagrafica ha CIG/CUP
 * (vecchi campi del cliente), si propongono come riferimento «dall'anagrafica».
 */
function conRiferimentiAnagrafica(state: EditorState, anagraficaId: string | undefined, snap: ClienteSnapshot): EditorState {
  if (!anagraficaId) return state;
  const attuali = normalizzaRiferimenti(state.riferimenti_pa);
  if (attuali.length || !(cigValido(snap.cig) || cupValido(snap.cup))) return state;
  const proposti = proponiDallaCommessa({ id: "", codice: null }, [], [], { id: anagraficaId, cig: snap.cig, cup: snap.cup })
    .map((r): RiferimentoPaFattura => ({ ...r, order_id: null as string | null }));
  return { ...state, riferimenti_pa: proposti } as EditorState;
}

// ─── Reducer ─────────────────────────────────────────────────

/**
 * Una riga salvata senza `id` appariva sbiadita, come se la si stesse trascinando, e «Modifica la riga» le apriva
 * tutte insieme: a chi manca se ne dà uno, che resta in pagina. Si dà una volta sola, all'apertura (vedi `dispatch`):
 * dato di nuovo a ogni passaggio, il documento appena aperto risultava modificato e si salvava da solo.
 */
function conIdentitaRighe(doc: DocumentoFiscale): DocumentoFiscale {
  if (!doc.righe?.some((r) => !r.id)) return doc;
  return { ...doc, righe: doc.righe.map((r) => (r.id ? r : { ...r, id: crypto.randomUUID() })) };
}

export function editorReducer(state: EditorState, action: Action): EditorState {
  switch (action.type) {
    case "INIT": {
      const documento = action.payload;
      // Un documento emesso conserva i valori salvati. Aprire il calendario
      // non deve ricalcolare importi storici o cambiare i campi fiscali.
      return documento.stato === "bozza"
        ? recalculate({ ...documento, cliente_snapshot: documento.cliente_snapshot ? normalizzaSede(documento.cliente_snapshot) : documento.cliente_snapshot, _initialized: true })
        : { ...documento, _initialized: true };
    }
    case "VERSIONE_SALVATA":
      return { ...state, version: action.version };

    case "SET_FATTURA_RIFERIMENTO":
      return { ...state, fattura_riferimento: action.riferimento,
        documento_correlato_id: action.riferimento?.fonte === "native" ? action.riferimento.id : undefined };
    case "SET_FIELD":
      if (action.field === "data_scadenza") {
        const data = typeof action.value === "string" ? action.value : "";
        const rate = state.scadenze_pagamento ?? [];
        return rate.length === 1
          ? conScadenze(state, [{ ...rate[0], data_scadenza: data }])
          : { ...state, data_scadenza: data };
      }
      return recalculate({
        ...state,
        ...(action.field === "data_emissione" && typeof action.value === "string" && Array.isArray(state.causale)
          && (!state.stato || state.stato === "bozza")
          ? { causale: causaliAllaData(state.causale, state.data_emissione, action.value) }
          : {}),
        // Split tolto: la sua dicitura in causale non è più vera.
        ...(action.field === "esigibilita_iva" && action.value !== "S" && Array.isArray(state.causale)
          ? { causale: (state.causale as unknown[]).filter((c) => !DICITURA_SPLIT.test(String(c ?? ""))) as typeof state.causale }
          : {}),
        // Il valore calcolato dalla vecchia percentuale non è uno sconto
        // fisso: va scartato anche quando la percentuale torna a zero.
        ...(action.field === "sconto_globale_percentuale" ? { sconto_globale_valore: 0 } : {}),
        [action.field]: action.value,
      });

    case "SET_CLIENTE": {
      const altro = eAltroCliente(state, action.anagrafica_id || undefined);
      const nuovo = altro || (!state.anagrafica_id && !!action.anagrafica_id);
      const base = altro ? { ...senzaRiferimentiCliente(state), documento_correlato_id: undefined, fattura_riferimento: null } : state;
      // Lo stesso cliente corretto a mano tiene l'ufficio scelto sulla fattura.
      const ufficio = !altro ? state.cliente_snapshot?.ufficio_pa : undefined;
      const { coordinate_addebito: _coordinate, ...datiCliente } = normalizzaCliente(action.snapshot);
      const cambiaIdentita = eCambiataIdentitaFiscale(state.cliente_snapshot, datiCliente);
      const coordinate = nuovo || cambiaIdentita ? undefined : state.cliente_snapshot?.coordinate_addebito;
      const snap = coordinate ? { ...datiCliente, coordinate_addebito: coordinate } : datiCliente;
      return recalculate({
        ...(nuovo ? conRiferimentiAnagrafica(base, action.anagrafica_id || undefined, snap) : base),
        ...(nuovo || cambiaIdentita
          ? { _precompilaCoordinateAddebito: nuovo && eAddebitoSulCliente(state.metodo_pagamento_codice) }
          : {}),
        // Cliente nuovo (non ancora in anagrafica): nessun id, mai una stringa vuota.
        anagrafica_id: action.anagrafica_id || undefined,
        // Per un privato la ragione sociale è «Nome Cognome»: sempre allineata.
        cliente_snapshot: ufficio && !snap.ufficio_pa && snap.tipo_cliente === "PA" ? { ...snap, ufficio_pa: ufficio } : snap,
      });
    }

    case "SET_RIFERIMENTI_PA":
      return { ...state, riferimenti_pa: action.riferimenti };

    case "SET_UFFICIO_PA": {
      const snap = state.cliente_snapshot;
      if (!snap) return state;
      if (!action.ufficio) {
        const { ufficio_pa: _tolto, ...resto } = snap;
        return { ...state, ufficio_pa_id: null, cliente_snapshot: resto as ClienteSnapshot } as EditorState;
      }
      return {
        ...state,
        ufficio_pa_id: action.ufficio.id,
        cliente_snapshot: { ...snap, codice_sdi: action.ufficio.codice, ufficio_pa: action.ufficio },
      } as EditorState;
    }

    case "SET_COMMESSA":
      return { ...state, ordine_id: action.ordine_id ?? undefined, riferimenti_pa: action.riferimenti } as EditorState;

    case "CLEAR_CLIENTE":
      return recalculate({
        ...senzaRiferimentiCliente(state),
        documento_correlato_id: undefined, fattura_riferimento: null,
        anagrafica_id: undefined,
        cliente_snapshot: undefined as unknown as ClienteSnapshot,
        _precompilaCoordinateAddebito: false,
      });

    case "ADD_RIGA": {
      const righe = [...(state.righe ?? []), action.riga];
      return recalculate({ ...state, righe });
    }

    case "UPDATE_RIGA": {
      const righe = [...(state.righe ?? [])];
      righe[action.index] = { ...righe[action.index], ...action.riga };
      return recalculate({ ...state, righe });
    }

    case "REMOVE_RIGA": {
      const righe = (state.righe ?? []).filter((_, i) => i !== action.index);
      return recalculate({ ...state, righe });
    }

    case "DUPLICATE_RIGA": {
      const righe = [...(state.righe ?? [])];
      const original = righe[action.index];
      if (original) {
        const dup = { ...original, id: crypto.randomUUID(), numero_linea: righe.length + 1 };
        righe.splice(action.index + 1, 0, dup);
      }
      return recalculate({ ...state, righe });
    }

    case "REORDER_RIGHE":
      return recalculate({
        ...state,
        righe: action.righe.map((r, i) => ({ ...r, numero_linea: i + 1 })),
      });

    case "SET_PAGAMENTO":
      // recalculate: alcuni campi di pagamento influenzano i totali
      // (es. esigibilità/split payment) — prima i totali restavano stantii.
      return recalculate({ ...state, ...action.fields });

    case "SET_METODO_PAGAMENTO": {
      const precedente = state.metodo_pagamento_codice ?? "MP05";
      if (state.metodo_pagamento_codice === action.metodo) return state;
      const addebito = eAddebitoSulCliente(action.metodo);
      return recalculate({
        ...state,
        ...action.conto,
        metodo_pagamento_codice: action.metodo,
        _precompilaCoordinateAddebito: addebito && (state._precompilaCoordinateAddebito || !eAddebitoSulCliente(precedente)),
        scadenze_pagamento: state.scadenze_pagamento?.map((rata) =>
          !rata.metodo_pagamento || rata.metodo_pagamento === precedente
            ? { ...rata, metodo_pagamento: action.metodo, iban: undefined, istituto_finanziario: undefined }
            : rata),
      });
    }

    case "SET_COORDINATE_ADDEBITO": {
      const snap = state.cliente_snapshot;
      if (!snap || (action.clienteId ?? null) !== (state.anagrafica_id ?? null)
        || !eAddebitoSulCliente(state.metodo_pagamento_codice)
        || (action.automatico && !state._precompilaCoordinateAddebito)) return state;
      return {
        ...state,
        _precompilaCoordinateAddebito: false,
        cliente_snapshot: {
          ...snap,
          coordinate_addebito: { ...snap.coordinate_addebito, ...action.coordinate },
        },
      };
    }

    case "ADD_SCADENZA": {
      const scadenze = [...(state.scadenze_pagamento ?? []), action.scadenza];
      return conScadenze(state, scadenze);
    }

    case "UPDATE_SCADENZA": {
      const scadenze = [...(state.scadenze_pagamento ?? [])];
      scadenze[action.index] = { ...scadenze[action.index], ...action.scadenza };
      return conScadenze(state, scadenze);
    }

    case "REMOVE_SCADENZA": {
      const scadenze = (state.scadenze_pagamento ?? []).filter((_, i) => i !== action.index)
        .map((r, i) => ({ ...r, numero_rata: i + 1 }));
      return conScadenze(state, scadenze);
    }

    case "SET_SCADENZE":
      // Un piano scelto adesso, anche se a totale zero ha gli stessi importi di quello di prima.
      return { ...conScadenze(state, action.scadenze), _pianoRate: undefined };

    default:
      return state;
  }
}

// ─── Hook ────────────────────────────────────────────────────

export function useEditorState(initialDoc: DocumentoFiscale | undefined, editAllowed = true) {
  const [state, aggiorna] = useReducer(editorReducer, {} as EditorState);
  const { mutateAsync, isPending: isSaving } = useUpdateDocumento();
  const [confermato, setConfermato] = useState<{ contenuto: string; data: Date | null } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initializedRef = useRef(false);
  const versioneRef = useRef<number | undefined>(undefined);
  const persistitoRef = useRef<ReturnType<typeof buildSavePayload> | null>(null);
  const originaleRef = useRef<DocumentoFiscale | undefined>(undefined);
  const conflittoRef = useRef(false);
  const [conflitto, setConflitto] = useState(false);
  const letturaRef = useRef(0);
  const codaRef = useRef<{ contenuto: string; lettura: number; esito: Promise<void> } | null>(null);

  const annullaAutosave = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const dispatch = useCallback((ricevuta: Action) => {
    const azione: Action = ricevuta.type === "INIT" ? { ...ricevuta, payload: conIdentitaRighe(ricevuta.payload) } : ricevuta;
    if(azione.type==="VERSIONE_SALVATA")versioneRef.current=azione.version;
    if (azione.type === "INIT") {
      annullaAutosave();
      versioneRef.current = azione.payload.version;
      // Il confronto deve partire dai valori letti, prima della normalizzazione in bozza.
      persistitoRef.current = buildSavePayload(azione.payload);
      if (azione.payload.cliente_snapshot) persistitoRef.current.cliente_snapshot = azione.payload.cliente_snapshot;
      // Com'è nel database, senza gli id dati qui: serve a capire se qualcun altro ha davvero cambiato il documento.
      originaleRef.current = ricevuta.type === "INIT" ? ricevuta.payload : azione.payload;
      conflittoRef.current = false;
      setConflitto(false);
      letturaRef.current += 1;
      setConfermato({ contenuto: JSON.stringify(pickTracked(editorReducer({}, azione))), data: null });
    }
    aggiorna(azione);
  }, [annullaAutosave]);

  useEffect(() => {
    if (initialDoc && !initializedRef.current) {
      initializedRef.current = true;
      dispatch({ type: "INIT", payload: initialDoc });
    }
  }, [dispatch, initialDoc]);

  // Salvataggio esplicito e automatico usano la stessa coda. Un autosave lento
  // non può sovrascrivere una versione salvata subito dopo con il pulsante.
  const salva = useCallback((documento: EditorState, contenuto: string) => {
    const lettura = letturaRef.current;
    const precedente = codaRef.current;
    if (precedente?.lettura === lettura && precedente.contenuto === contenuto) return precedente.esito;
    const esito = (async () => {
      if (precedente) await precedente.esito.catch((): void => {});
      if (lettura !== letturaRef.current) throw new Error("Il documento è stato ricaricato. Riprova a salvare.");
      if (conflittoRef.current) throw new ConflittoDocumento();
      try {
        const completo = buildSavePayload(documento);
        // UPDATE OF attiva i trigger anche se il valore inviato è identico.
        // Per una scadenza non reinviamo totali/serie/righe non modificati.
        const prima = persistitoRef.current;
        const modifiche = Object.fromEntries(Object.entries(completo).filter(([campo, valore]) =>
          campo === "id" || !prima || JSON.stringify(valore) !== JSON.stringify(prima[campo as keyof typeof prima])));
        const salvato = await mutateAsync({ ...modifiche, id: documento.id!, version: versioneRef.current, originale: originaleRef.current });
        if (lettura === letturaRef.current) {
          persistitoRef.current = completo;
          if (salvato?.id) originaleRef.current = salvato;
          if (salvato?.version != null) {
            versioneRef.current = salvato.version;
            aggiorna({ type: "VERSIONE_SALVATA", version: salvato.version });
          }
          setConfermato({ contenuto, data: new Date() });
        }
      } catch (errore) {
        if (eConflittoDocumento(errore) && lettura === letturaRef.current) {
          conflittoRef.current = true;
          setConflitto(true);
        }
        throw errore;
      }
    })();
    const operazione = { contenuto, lettura, esito };
    codaRef.current = operazione;
    const termina = () => {
      if (codaRef.current === operazione) codaRef.current = null;
    };
    void esito.then(termina, termina);
    return esito;
  }, [mutateAsync]);

  const contenuto = JSON.stringify(pickTracked(state));
  // Qui sopra un numero che non si legge diventa «null»: su un campo già vuoto sembrerebbe
  // niente da salvare. Finché c'è, non si salva: a mano si dice perché, da solo si aspetta.
  const numeriDaCorreggere = useMemo(() => numeriIlleggibili(state), [state]);
  const illeggibile = numeriDaCorreggere[0]?.message;
  const isDirty = confermato !== null && (!!illeggibile || contenuto !== confermato.contenuto);
  const puoSalvare = editAllowed && !!state.id && inCorrezione(state);
  useEffect(() => {
    if (!isDirty || !puoSalvare || conflitto || illeggibile) return;
    // Difetto 48: aperta e non toccata, la bozza non si salva da sola. Un salvataggio la faceva
    // sembrare voluta, e uscendo restava tra le bozze. A mano si salva anche vuota.
    const nata = originaleRef.current;
    if (confermato?.data === null && state.stato === "bozza" && !!nata?.created_at && nata.updated_at === nata.created_at
      && bozzaSenzaContenuto(state)) return;
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void salva(state, contenuto).catch(() => { /* La mutation mostra l'errore. */ });
    }, 2000);
    return annullaAutosave;
  }, [annullaAutosave, confermato, contenuto, isDirty, puoSalvare, conflitto, illeggibile, salva, state]);

  const saveNow = useCallback(async () => {
    annullaAutosave();
    if (!puoSalvare) return;
    if (illeggibile) throw new Error(illeggibile);
    await salva(state, contenuto);
  }, [annullaAutosave, contenuto, illeggibile, puoSalvare, salva, state]);

  return { state, dispatch, isSaving, lastSaved: confermato?.data ?? null, isDirty, puoSalvare, conflitto, numeriDaCorreggere, saveNow };
}

export function createEmptyRiga(numero_linea: number, rf21Nazionale = false): RigaDocumento {
  return {
    id: crypto.randomUUID(),
    numero_linea,
    descrizione: "",
    quantita: 1,
    unita_misura: "pz",
    prezzo_unitario: 0,
    imponibile: 0,
    aliquota_iva: rf21Nazionale ? "0" : "22",
    ...(rf21Nazionale && { natura_iva: "N2_2" as const }),
    imposta: 0,
    totale_riga: 0,
  };
}
