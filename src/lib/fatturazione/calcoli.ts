import { erroriFatturaRiferimento } from "../../../supabase/functions/_shared/fatturaRiferimento";
// src/lib/fatturazione/calcoli.ts
// Centralized calculation engine for native billing documents

import { controlliFatturaSdi, naturaCassa, ivaRivalsa, type ContestoControlliPa } from "../../../supabase/functions/_shared/controlliFatturaSdi";
import { NATURE_IVA } from "@/types/fatturazione";
import { normaAllaData } from "../../../shared/fiscale/riferimentiNormativiIva";
import { arrotondaCentesimi } from "@/lib/numberUtils";
import { datiClienteMancanti, ePrivato, nomeCliente } from "@/lib/fatturazione/clienteSnapshot";
import type {
  RigaDocumento,
  RiepilogoIVA,
  DocumentoFiscale,
  ClienteSnapshot,
} from "@/types/fatturazione";

// ─── Helpers ─────────────────────────────────────────────────

const round2 = arrotondaCentesimi;

/**
 * L'imposta di una riga, calcolata in centesimi interi.
 *
 * È la regola fiscale: l'imposta si ottiene dall'imponibile espresso in
 * centesimi, non da un prodotto in virgola mobile arrotondato dopo. Il
 * risultato coincide con `round2` corretto, ma qui la regola è scritta invece
 * che ottenuta — e il controllo dello SdI, che verifica imposta = imponibile ×
 * aliquota, confronta esattamente questa.
 */
export function impostaSuImponibile(imponibile: number, aliquota: number): number {
  const centesimi = Math.round(imponibile * 100);
  const segno = centesimi < 0 ? -1 : 1;
  return (segno * Math.round(Math.abs(centesimi) * aliquota / 100)) / 100;
}

// ─── Single row calculation ──────────────────────────────────

export function calcolaRiga(r: RigaDocumento): RigaDocumento {
  const base = r.prezzo_unitario * r.quantita;
  const scontoVal = r.sconto_percentuale
    ? base * (r.sconto_percentuale / 100)
    : (r.sconto_valore ?? 0);
  const imponibile = round2(base - scontoVal);
  const aliquota = parseFloat(r.aliquota_iva) || 0;
  const imposta = r.natura_iva ? 0 : impostaSuImponibile(imponibile, aliquota);
  return {
    ...r,
    imponibile,
    imposta,
    totale_riga: round2(imponibile + imposta),
  };
}

// ─── IVA riepilogo ───────────────────────────────────────────

export interface RiepilogoIVAOptions {
  proportionalDiscount?: number;
  /** Split payment (scissione pagamenti) per PA: imposta EsigibilitaIVA = "S" */
  splitPayment?: boolean;
  /** Default esigibilita from document level */
  esigibilitaDefault?: "I" | "D" | "S";
}

export function calcolaRiepilogoIVA(
  righe: RigaDocumento[],
  proportionalDiscountOrOptions: number | RiepilogoIVAOptions = 0
): RiepilogoIVA[] {
  // Backwards-compatible: accept number or options object
  const options: RiepilogoIVAOptions =
    typeof proportionalDiscountOrOptions === "number"
      ? { proportionalDiscount: proportionalDiscountOrOptions }
      : proportionalDiscountOrOptions;

  const proportionalDiscount = options.proportionalDiscount ?? 0;
  const splitPayment = options.splitPayment ?? false;
  const esigibilitaDefault = options.esigibilitaDefault ?? "I";

  const ivaMap = new Map<string, RiepilogoIVA>();

  for (const r of righe) {
    const key = `${r.aliquota_iva}|${r.natura_iva ?? ""}`;
    const existing = ivaMap.get(key);
    if (existing) {
      existing.imponibile += r.imponibile;
      existing.imposta += r.imposta;
    } else {
      ivaMap.set(key, {
        aliquota: r.aliquota_iva,
        natura: r.natura_iva,
        imponibile: r.imponibile,
        imposta: r.imposta,
        esigibilita: esigibilitaDefault,
      });
    }
  }

  return Array.from(ivaMap.values()).map((r) => {
    // Apply proportional global discount
    const discountedImponibile = round2(
      r.imponibile - r.imponibile * proportionalDiscount
    );
    const aliquota = parseFloat(r.aliquota) || 0;
    const discountedImposta = r.natura
      ? 0
      : impostaSuImponibile(discountedImponibile, aliquota);

    // Split payment: EsigibilitaIVA = "S" per righe con IVA effettiva (non esente/natura)
    // IVA per cassa (D): vale solo per le righe con IVA; esenti, non imponibili
    // e reverse charge restano a esigibilità immediata.
    const esigibilita: "I" | "D" | "S" =
      splitPayment && !r.natura && aliquota > 0
        ? "S"
        : r.natura && r.esigibilita === "D"
          ? "I"
          : r.esigibilita;

    return {
      ...r,
      imponibile: discountedImponibile,
      imposta: discountedImposta,
      esigibilita,
    };
  });
}

// ─── Document totals ─────────────────────────────────────────

export interface TotaliOptions {
  scontoGlobalePerc?: number;
  scontoGlobaleValore?: number;
  bolloVirtuale?: boolean;
  bolloImporto?: number;
  ritenutaAcconto?: boolean;
  ritenutaAliquota?: number;
  cassaPrevidenziale?: boolean;
  cassaAliquota?: number;
  cassaImponibile?: number;
  /** Aliquota IVA applicata al contributo cassa previdenziale (default 22).
   *  Il contributo integrativo cassa è parte della base imponibile IVA. */
  cassaAliquotaIva?: string | number;
  /** Cassa soggetta a ritenuta d'acconto (flag <Ritenuta>SI</Ritenuta> nell'XML):
   *  se true, la base della ritenuta include anche il contributo cassa. */
  cassaRitenuta?: boolean;
  rivalsaInps?: boolean;
  rivalsaAliquota?: number;
  altraRitenuta?: boolean;
  altraRitenutaAliquota?: number;
  arrotondamento?: number;
  /** Split payment per PA: IVA pagata direttamente dall'ente, sottratta dal totale_da_pagare */
  splitPayment?: boolean;
  /** Default esigibilita from document level */
  esigibilitaDefault?: "I" | "D" | "S";
}

export interface TotaliDocumento {
  subtotale: number;
  scontoGlobaleValore: number;
  imponibile_totale: number;
  riepilogo_iva: RiepilogoIVA[];
  iva_totale: number;
  totale_documento: number;
  ritenuta_importo: number;
  cassa_importo: number;
  rivalsa_importo: number;
  altra_ritenuta_importo: number;
  totale_da_pagare: number;
}

export function calcolaTotaliDocumento(
  righe: RigaDocumento[],
  options: TotaliOptions = {}
): TotaliDocumento {
  const computed = righe.map(calcolaRiga);

  const subtotale = computed.reduce((s, r) => s + r.imponibile, 0);

  const scontoGlobaleValore = options.scontoGlobalePerc
    ? round2(subtotale * (options.scontoGlobalePerc / 100))
    : (options.scontoGlobaleValore ?? 0);

  const imponibile_totale = round2(subtotale - scontoGlobaleValore);

  // Proportional discount ratio for IVA riepilogo
  const discountRatio = subtotale > 0 ? scontoGlobaleValore / subtotale : 0;
  const riepilogo_iva = calcolaRiepilogoIVA(computed, {
    proportionalDiscount: discountRatio,
    splitPayment: options.splitPayment,
    esigibilitaDefault: options.esigibilitaDefault,
  });

  // Con più aliquote ogni riepilogo si arrotonda per conto suo e la somma può scostarsi di un centesimo
  // dall'imponibile: il controllo prima dell'invio blocca la fattura. Lo scarto va sulla base più grande.
  const scarto = round2(imponibile_totale - riepilogo_iva.reduce((s, r) => s + r.imponibile, 0));
  if (scontoGlobaleValore && scarto !== 0 && riepilogo_iva.length > 1) {
    const grande = riepilogo_iva.reduce((a, b) => (Math.abs(b.imponibile) > Math.abs(a.imponibile) ? b : a));
    grande.imponibile = round2(grande.imponibile + scarto);
    grande.imposta = grande.natura ? 0 : impostaSuImponibile(grande.imponibile, parseFloat(grande.aliquota) || 0);
  }

  const rivalsa_importo = options.rivalsaInps && options.rivalsaAliquota ? round2(imponibile_totale * (options.rivalsaAliquota / 100)) : 0;
  const ivaDellaRivalsa = ivaRivalsa(computed);
  if (rivalsa_importo > 0 && ivaDellaRivalsa) {
    const bucket = riepilogo_iva.find(r => Number(r.aliquota) === ivaDellaRivalsa.aliquota && (r.natura ?? "").replace(/\./g,"_") === (ivaDellaRivalsa.natura ?? ""));
    if (bucket) { bucket.imponibile = round2(bucket.imponibile + rivalsa_importo); bucket.imposta = impostaSuImponibile(bucket.imponibile, ivaDellaRivalsa.aliquota); }
  }

  // ── Contributo cassa previdenziale (contributo integrativo) ──
  // Calcolato sull'imponibile delle righe (o su cassaImponibile se fornito).
  // NB: il contributo NON è incluso in imponibile_totale né nelle righe.
  const cassa_importo =
    options.cassaPrevidenziale && options.cassaAliquota
      ? round2(
          (options.cassaImponibile ?? imponibile_totale) *
            (options.cassaAliquota / 100)
        )
      : 0;

  // FIX #1 — Il contributo cassa è parte della base imponibile IVA.
  // Va aggiunto al riepilogo IVA nell'aliquota propria della cassa (cassaAliquotaIva,
  // default 22% — coerente con generateXML.ts che usa doc.cassa_aliquota_iva || "22").
  // Così l'IVA sul contributo confluisce in iva_totale (= Σ riepilogo.imposta) e il
  // <DatiRiepilogo> dell'XML resta coerente con il <DatiCassaPrevidenziale>
  // (controlli SDI 00421 Imposta=Imponibile×Aliquota e 00423 coerenza imponibile).
  const cassaIvaRaw = options.cassaAliquotaIva;
  const cassaAliquotaIvaNum =
    cassaIvaRaw == null || cassaIvaRaw === ""
      ? 22
      : typeof cassaIvaRaw === "number"
        ? cassaIvaRaw
        : parseFloat(cassaIvaRaw) || 0;
  if (cassa_importo > 0 && cassaAliquotaIvaNum > 0) {
    const bucket = riepilogo_iva.find(
      (r) => !r.natura && (parseFloat(r.aliquota) || 0) === cassaAliquotaIvaNum
    );
    if (bucket) {
      bucket.imponibile = round2(bucket.imponibile + cassa_importo);
      bucket.imposta = impostaSuImponibile(bucket.imponibile, cassaAliquotaIvaNum);
    } else {
      riepilogo_iva.push({
        aliquota:
          typeof cassaIvaRaw === "string" && cassaIvaRaw !== ""
            ? cassaIvaRaw
            : String(cassaAliquotaIvaNum),
        natura: undefined,
        imponibile: cassa_importo,
        imposta: impostaSuImponibile(cassa_importo, cassaAliquotaIvaNum),
        esigibilita: options.splitPayment ? "S" : (options.esigibilitaDefault ?? "I"),
      });
    }
  }

  if (cassa_importo > 0 && cassaAliquotaIvaNum === 0) {
    const nat = naturaCassa(cassaIvaRaw, riepilogo_iva);
    const bucket = riepilogo_iva.find(r => Number(r.aliquota) === 0 && (r.natura ?? "").replace(/\./g,"_") === nat);
    if (bucket && nat) bucket.imponibile = round2(bucket.imponibile + cassa_importo);
    else if (nat && Object.prototype.hasOwnProperty.call(NATURE_IVA, nat)) riepilogo_iva.push({ aliquota: "0", natura: nat as keyof typeof NATURE_IVA, imponibile: cassa_importo, imposta: 0, esigibilita: "I" });
  }

  // iva_totale ora include l'IVA sul contributo cassa (FIX #1).
  const iva_totale = round2(riepilogo_iva.reduce((s, r) => s + r.imposta, 0));

  const bollo = options.bolloVirtuale ? (options.bolloImporto ?? 2) : 0;

  // FIX #1 + FIX #3 — totale_documento (→ XML <ImportoTotaleDocumento>) comprende:
  //   imponibile righe + contributo cassa + IVA (righe + cassa) + bollo + arrotondamento.
  // Prima erano esclusi sia il contributo cassa con la sua IVA (FIX #1) sia il bollo (FIX #3),
  // quindi il totale documento trasmesso a SDI risultava SOTTOSTIMATO.
  const totale_documento = round2(
    imponibile_totale + cassa_importo + rivalsa_importo + iva_totale + bollo + (options.arrotondamento ?? 0)
  );

  // FIX #2 — Se la cassa è soggetta a ritenuta (cassa_ritenuta → <Ritenuta>SI</Ritenuta>),
  // la base della ritenuta d'acconto include anche il contributo cassa (imponibile + cassa).
  // Se qualche riga è segnata «Applica ritenuta» (come nell'XML: Ritenuta SI), la base
  // è solo la loro parte (con lo sconto globale in proporzione); senza righe segnate, tutto.
  const righeSegnate = computed.filter((r) => r.ritenuta === true);
  const baseRighe = righeSegnate.length > 0
    ? round2(righeSegnate.reduce((s, r) => s + r.imponibile, 0) * (1 - discountRatio))
    : imponibile_totale;
  const ritenutaBase =
    baseRighe + rivalsa_importo + (options.cassaRitenuta ? cassa_importo : 0);
  const ritenuta_importo =
    options.ritenutaAcconto && options.ritenutaAliquota
      ? round2(ritenutaBase * (options.ritenutaAliquota / 100))
      : 0;

  const altra_ritenuta_importo =
    options.altraRitenuta && options.altraRitenutaAliquota
      ? round2(imponibile_totale * (options.altraRitenutaAliquota / 100))
      : 0;

  // Split payment PA: l'IVA è versata direttamente dall'ente PA allo Stato,
  // quindi il fornitore incassa solo imponibile (senza IVA).
  const splitPaymentIva = options.splitPayment ? iva_totale : 0;

  // FIX #3 — bollo e contributo cassa sono già dentro totale_documento:
  // qui NON vanno più ri-sommati (evita il doppio conteggio).
  const totale_da_pagare = round2(
    totale_documento - ritenuta_importo - altra_ritenuta_importo - splitPaymentIva
  );

  return {
    subtotale,
    scontoGlobaleValore,
    imponibile_totale,
    riepilogo_iva,
    iva_totale,
    totale_documento,
    ritenuta_importo,
    cassa_importo,
    rivalsa_importo,
    altra_ritenuta_importo,
    totale_da_pagare,
  };
}

// ─── Validation ──────────────────────────────────────────────

export interface ValidationError {
  field: string;
  message: string;
  /** error blocca l'invio (la bozza si salva sempre), warning è da controllare, info è da sapere. */
  severity: "error" | "warning" | "info";
}

export function validateDocumento(
  doc: Partial<DocumentoFiscale> & { regime_fiscale?: string; _regimeFiscale?: string },
  contestoPa: ContestoControlliPa = {},
): ValidationError[] {
  const errors: ValidationError[] = [];
  const tipo = doc.tipo ?? "fattura";
  const isNC = tipo === "nota_credito";
  // Le note storiche hanno {} dopo la migrazione: il collegamento esistente
  // viene risolto e verificato dal server prima di generare l'XML.
  if (isNC && (Object.keys(doc.fattura_riferimento ?? {}).length > 0 || !doc.documento_correlato_id)) {
    for (const message of erroriFatturaRiferimento(doc.fattura_riferimento, doc.data_emissione)) errors.push({ field: "fattura_riferimento", message, severity: "error" });
  }

  // Cliente required (except proforma/preventivo)
  if (!["proforma", "preventivo"].includes(tipo)) {
    const snap = doc.cliente_snapshot as ClienteSnapshot | undefined;
    if (!nomeCliente(snap)) {
      errors.push({
        field: "cliente",
        message: ePrivato(snap) ? "Cliente privato: servono nome e cognome" : "Il cliente è obbligatorio",
        severity: "error",
      });
    } else if (ePrivato(snap)) {
      // Un privato si identifica con nome, cognome, codice fiscale e indirizzo.
      for (const m of datiClienteMancanti(snap)) {
        errors.push({ field: "cliente", message: `Cliente privato: manca ${m}`, severity: "error" });
      }
    }
  }

  // Data emissione
  if (!doc.data_emissione) {
    errors.push({
      field: "data_emissione",
      message: "La data di emissione è obbligatoria",
      severity: "error",
    });
  }

  // At least 1 riga
  const righe = doc.righe ?? [];
  if (righe.length === 0) {
    errors.push({
      field: "righe",
      message: "Il documento deve avere almeno una riga",
      severity: "error",
    });
  }

  errors.push(...controlliFatturaSdi(doc, {}, contestoPa));

  // Each riga validation
  righe.forEach((r, i) => {
    if (!r.descrizione?.trim()) {
      errors.push({
        field: `righe[${i}].descrizione`,
        message: `Riga ${i + 1}: nome prodotto mancante`,
        severity: "error",
      });
    }
    // Una voce senza importo (riga descrittiva: quantità 0, prezzo 0) è ammessa; con un prezzo serve la quantità.
    // Nelle note la quantità può essere negativa, mai zero: l'XML scriverebbe 1 × prezzo con totale 0.
    if ((isNC ? Number(r.quantita) === 0 : r.quantita <= 0) && (Number(r.prezzo_unitario) || 0) !== 0) {
      errors.push({
        field: `righe[${i}].quantita`,
        message: isNC ? `Riga ${i + 1}: quantità 0 con un prezzo. Togli la riga o azzera il prezzo` : `Riga ${i + 1}: quantità deve essere > 0`,
        severity: "error",
      });
    }
    // IVA 0% without natura — only trigger when aliquota is explicitly "0"
    // (parseFloat(undefined) = NaN which incorrectly matches 0 via the || operator)
    if (
      r.aliquota_iva !== undefined &&
      r.aliquota_iva !== null &&
      r.aliquota_iva !== "" &&
      Number(r.aliquota_iva) === 0 &&
      !r.natura_iva
    ) {
      errors.push({
        field: `righe[${i}].natura_iva`,
        message: `Riga ${i + 1}: natura IVA obbligatoria con aliquota 0%`,
        severity: "error",
      });
    }
  });

  // PA: CIG, codice ufficio, riferimenti e coerenza con commessa e ufficio stanno in
  // controlliRiferimentiPa (dentro controlliFatturaSdi), gli stessi che usa invia-sdi.
  const snap = doc.cliente_snapshot as ClienteSnapshot | undefined;

  // Fattura immediata: va trasmessa entro 12 giorni dall'operazione (art. 21
  // c. 4 DPR 633/72). Una bozza con la data di settimane fa, emessa oggi, è in
  // ritardo; spesso la data è solo quella di quando la bozza è nata. La
  // differita (riepilogativa) ha il suo termine, il 15 del mese dopo.
  if ((doc.stato ?? "bozza") === "bozza" && ["fattura", "fattura_pa", "nota_debito"].includes(tipo) && doc.data_emissione) {
    const oggi = new Date();
    const oggiIso = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}-${String(oggi.getDate()).padStart(2, "0")}`;
    const giorni = Math.round((Date.parse(oggiIso) - Date.parse(doc.data_emissione)) / 86_400_000);
    if (giorni > 12) {
      errors.push({
        field: "data_emissione",
        // La norma di oggi: è oggi che la fattura parte (dal 2027 art. 72 c. 4 D.Lgs. 10/2026).
        message: `La data è di ${giorni} giorni fa: la fattura immediata va trasmessa entro 12 giorni dall'operazione${(() => { const n = normaAllaData("termine_emissione_fattura", oggiIso, "breve"); return n ? ` (${n})` : ""; })()}. Se la emetti oggi, usa la data di oggi.`,
        severity: "warning",
      });
    }
  }

  // IVA per cassa: non si applica a chi non ha partita IVA (art. 32-bis c. 1
  // DL 83/2012: solo operazioni verso soggetti che agiscono nell'esercizio di
  // impresa, arte o professione).
  if (doc.esigibilita_iva === "D" && snap && !String(snap.partita_iva ?? "").trim()) {
    errors.push({
      field: "esigibilita_iva",
      message: "IVA per cassa: con un cliente privato l'IVA è a esigibilità immediata. Scegli «IVA ad esigibilità immediata».",
      severity: "warning",
    });
  }

  // RF19 forfettario: all righe must have natura_iva and aliquota 0
  // (This is a soft warning — the XML generator enforces it via Causale)
  if (doc.regime_fiscale === "RF19" || doc._regimeFiscale === "RF19") {
    righe.forEach((r, i) => {
      if (Number(r.aliquota_iva) > 0) {
        errors.push({
          field: `righe[${i}].aliquota_iva`,
          message: `Riga ${i + 1}: regime forfettario RF19 — IVA deve essere 0% con natura N2.2`,
          severity: "warning",
        });
      }
    });
  }

  // Scadenze mismatch
  const scadenze = doc.scadenze_pagamento ?? [];
  if (scadenze.length > 0) {
    const sumScadenze = round2(
      scadenze.reduce((s, sc) => s + (sc.importo ?? 0), 0)
    );
    if (Math.abs(sumScadenze - (doc.totale_da_pagare ?? 0)) > 0.01) {
      errors.push({
        field: "scadenze",
        message: `La somma delle scadenze (€${sumScadenze.toFixed(2)}) non corrisponde al totale da pagare`,
        severity: "warning",
      });
    }
  }

  // Bollo virtuale obbligatorio: operazioni esenti/escluse/non soggette
  // sopra €77,47 richiedono l'imposta di bollo da €2 (DPR 642/72).
  if (
    !doc.bollo_virtuale &&
    !isNC &&
    !["preventivo", "proforma", "ddt"].includes(tipo) &&
    shouldSuggestBollo(righe, doc.totale_documento ?? 0)
  ) {
    errors.push({
      field: "bollo_virtuale",
      message:
        "Operazioni esenti/escluse sopra €77,47: l'imposta di bollo da €2 è obbligatoria (attivala in Opzioni avanzate)",
      severity: "warning",
    });
  }

  // Sconto globale: percentuale e valore fisso insieme sono ambigui
  // (il calcolo usa la percentuale e ignora il valore).
  if ((doc.sconto_globale_percentuale ?? 0) > 0 && (doc.sconto_globale_valore ?? 0) > 0) {
    const valoreDaPerc = round2(
      (doc.subtotale ?? 0) * ((doc.sconto_globale_percentuale ?? 0) / 100)
    );
    if (Math.abs(valoreDaPerc - (doc.sconto_globale_valore ?? 0)) > 0.01) {
      errors.push({
        field: "sconto_globale",
        message:
          "Indica lo sconto globale come percentuale O come valore fisso, non entrambi (viene applicata la percentuale)",
        severity: "warning",
      });
    }
  }

  return errors;
}

// ─── Bollo suggestion ────────────────────────────────────────

/**
 * Nature la cui parte di fattura paga il bollo da 2 euro (DPR 642/72: le
 * fatture per operazioni NON soggette a IVA). Fuori: esportazioni e cessioni
 * intracomunitarie (esenti da bollo, art. 15 tab. B e art. 66 DL 331/93), il
 * regime del margine e il reverse charge, che sono operazioni soggette a IVA.
 */
export const NATURE_CON_BOLLO = ["N1", "N2_1", "N2_2", "N3_5", "N4"] as const;

/** La parte della fattura senza IVA che conta per il bollo. */
export function importoSoggettoABollo(righe: RigaDocumento[]): number {
  return round2(
    righe
      .filter((r) => !!r.natura_iva && (NATURE_CON_BOLLO as readonly string[]).includes(r.natura_iva))
      .reduce((s, r) => s + (Number(r.imponibile) || 0), 0),
  );
}

/**
 * Il bollo è dovuto quando la parte SENZA IVA supera 77,47 euro, anche in una
 * fattura che ha altre righe con IVA. Fino al 24/09/2026 si guardava il totale
 * e solo se TUTTE le righe erano senza IVA: una fattura mista (lavori al 22% e
 * 500 euro esenti) usciva senza bollo, e le lettere d'intento (N3.5) non
 * c'erano.
 */
export function shouldSuggestBollo(
  righe: RigaDocumento[],
  _totale?: number
): boolean {
  return importoSoggettoABollo(righe) > 77.47;
}
