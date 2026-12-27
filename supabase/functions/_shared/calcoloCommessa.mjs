// Generato da node scripts/build-mcp-commessa.mjs. Modificare le funzioni del gestionale.

// src/lib/finanziamenti/costoFinanziaria.ts
function costoDaSottrarreAlSaldo(costo, modalita) {
  return modalita == null ? costo : 0;
}

// src/lib/orders/saldoFinale.ts
function indiceSaldoFinale(rate) {
  return rate.reduce((ultimo, r, i) => {
    if (r.type !== "balance") return ultimo;
    if (ultimo < 0) return i;
    const posQui = r.position ?? i;
    const posUltimo = rate[ultimo].position ?? ultimo;
    return posQui >= posUltimo ? i : ultimo;
  }, -1);
}
function sommaRateNonSaldo(rate) {
  const finale = indiceSaldoFinale(rate);
  return rate.reduce((somma, r, i) => i === finale ? somma : somma + (Number(r.amount) || 0), 0);
}
function importoSaldoFinale(rate, totaleLordo, costoFinanziaria = 0, modalita) {
  const lordo = Math.round((Number(totaleLordo) || 0) * 100) / 100;
  const residuo = lordo - sommaRateNonSaldo(rate) - costoDaSottrarreAlSaldo(Number(costoFinanziaria) || 0, modalita);
  return Math.max(0, Math.round(residuo * 100) / 100);
}

// supabase/functions/_shared/destinazioneVocePreventivo.ts
var servizi = /* @__PURE__ */ new Set(["posa", "trasporto", "smaltimento", "nolo", "tiro_piano", "pratica"]);
function destinazioneVoce(r) {
  if (r.is_optional === true || r.quantity != null && Number(r.quantity) === 0) return "esclusa";
  const categoria = String(r.item_category ?? "");
  if (["nota", "subtotale", "sconto"].includes(categoria)) return "esclusa";
  if (categoria === "prodotto") return "materiale";
  if (servizi.has(categoria)) return "lavorazione";
  if (!categoria && r.item_type === "service") return "lavorazione";
  if (!categoria && r.item_type === "product") return "materiale";
  return "da_verificare";
}
function separaVoci(righe) {
  return {
    materiali: righe.filter((r) => destinazioneVoce(r) === "materiale"),
    lavorazioni: righe.filter((r) => destinazioneVoce(r) === "lavorazione"),
    escluse: righe.filter((r) => destinazioneVoce(r) === "esclusa"),
    daVerificare: righe.filter((r) => destinazioneVoce(r) === "da_verificare")
  };
}
function contrattoPreventivo(q) {
  const round22 = (n) => Math.round(n * 100) / 100;
  const totaleIvato = round22(Number(q.total ?? 0));
  const conSubtotale = Number(q.subtotal ?? 0) > 0;
  const imponibile = conSubtotale ? round22(Number(q.subtotal) - Number(q.discount_amount ?? 0)) : totaleIvato;
  const aliquotaMedia = conSubtotale && imponibile > 0 ? round22(Number(q.vat_amount ?? 0) / imponibile * 100) : 0;
  return { imponibile, aliquotaMedia, totaleIvato };
}

// supabase/functions/_shared/statoPreventivo.ts
var MAPPA = {
  bozza: "bozza",
  draft: "bozza",
  inviata: "inviata",
  inviato: "inviata",
  sent: "inviata",
  sent_to_client: "inviata",
  pending: "inviata",
  aperto: "inviata",
  aperta: "inviata",
  visto: "inviata",
  vista: "inviata",
  viewed: "inviata",
  visualizzata: "inviata",
  visualizzato: "inviata",
  accettata: "accettata",
  accettato: "accettata",
  accepted: "accettata",
  firmata: "accettata",
  firmato: "accettata",
  signed: "accettata",
  approvata: "accettata",
  approvato: "accettata",
  approved: "accettata",
  vinta: "accettata",
  vinto: "accettata",
  won: "accettata",
  rifiutata: "rifiutata",
  rifiutato: "rifiutata",
  rejected: "rifiutata",
  refused: "rifiutata",
  declined: "rifiutata",
  persa: "rifiutata",
  perso: "rifiutata",
  lost: "rifiutata",
  scaduta: "scaduta",
  scaduto: "scaduta",
  expired: "scaduta",
  convertita: "convertita",
  convertito: "convertita",
  converted: "convertita",
  annullata: "annullata",
  annullato: "annullata",
  cancelled: "annullata",
  canceled: "annullata"
};
function normalizzaStatoPreventivo(stato) {
  const chiave = (stato ?? "").trim().toLowerCase();
  return MAPPA[chiave] ?? chiave;
}

// src/lib/preventivi/statoUnificato.ts
function mapClassicoStato(s) {
  switch (s) {
    case "bozza":
    case "draft":
      return "bozza";
    case "inviata":
    case "sent":
    case "viewed":
    case "visualizzata":
    case "pending":
      return "in_corso";
    case "accettata":
    case "accepted":
    case "firmata":
    case "signed":
    case "convertita":
      return "vinto";
    case "rifiutata":
    case "rejected":
    case "scaduta":
    case "expired":
      return "perso";
    default:
      return "altro";
  }
}

// src/lib/orders/rateEventi.ts
var EVENTI_RATA = [
  { value: "data_fissa", gruppo: "contratto", label: "A una data precisa", descrizione: "La data la scegli tu e resta quella." },
  { value: "firma_contratto", gruppo: "contratto", label: "Alla firma del contratto", descrizione: "Dal giorno in cui hai aperto la commessa." },
  { value: "accettazione_preventivo", gruppo: "contratto", label: "All'accettazione del preventivo", descrizione: "Dal giorno in cui il cliente ha firmato il preventivo." },
  { value: "merce_magazzino", gruppo: "materiali", label: "All'arrivo della merce in magazzino", descrizione: "Segue la data di arrivo merce." },
  { value: "consegna_cantiere", gruppo: "materiali", label: "Alla consegna in cantiere", descrizione: "Dalla prima spedizione arrivata in cantiere." },
  { value: "inizio_lavori", gruppo: "lavori", label: "Prima dell'inizio lavori", descrizione: "Segue la data di inizio lavori: se la sposti, si sposta." },
  { value: "data_posa", gruppo: "lavori", label: "Alla posa", descrizione: "Segue la data di posa prevista." },
  { value: "sal_numero", gruppo: "lavori", label: "Al SAL numero\u2026", descrizione: "Quando matura lo stato avanzamento lavori che indichi: appena lo emetti, o quando il cliente lo approva (lo sceglie l'azienda nelle Impostazioni)." },
  { value: "sal_percentuale", gruppo: "lavori", label: "Al raggiungimento di una percentuale di lavori", descrizione: "Quando i SAL maturati arrivano alla percentuale che indichi: \xE8 il modo in cui si scrive nei contratti (\xABal 30% dei lavori\xBB)." },
  { value: "fase_completata", gruppo: "lavori", label: "A completamento di una fase", descrizione: "Quando la fase di cantiere che indichi risulta finita." },
  { value: "fine_lavori", gruppo: "lavori", label: "A fine lavori", descrizione: "Segue la data di fine lavori." },
  { value: "collaudo", gruppo: "lavori", label: "Al collaudo / consegna", descrizione: "Segue la fine dei lavori finch\xE9 il collaudo non ha una data sua." },
  { value: "fattura_acconto", gruppo: "fatture", label: "Alla fattura di acconto", descrizione: "Dalla prima fattura emessa sulla commessa." },
  { value: "fattura_saldo", gruppo: "fatture", label: "Alla fattura di saldo", descrizione: "Dall'ultima fattura emessa sulla commessa." },
  { value: "stato_commessa", gruppo: "avanzamento", label: "Quando la commessa arriva a\u2026", descrizione: "Scatta quando il cantiere raggiunge lo stato che scegli." }
];

// src/lib/preventivi/pianoPagamento.ts
var MAX_RATE_PIANO = 12;
var EVENTI_VALIDI = new Set(EVENTI_RATA.map((e) => e.value).filter((v) => v !== "stato_commessa"));
var arrotonda2 = (n) => Math.round(n * 100) / 100;
var limita = (n, min, max) => Math.min(Math.max(n, min), max);
function totalePercentuali(righe) {
  return arrotonda2(righe.reduce((s, r) => s + (Number(r.percent) || 0), 0));
}
function pianoSalDiPartenza(quantiSal = 3, accontoPct = 20, saldoPct = 10) {
  const sal = limita(Math.round(quantiSal) || 1, 1, MAX_RATE_PIANO - 2);
  const acconto = arrotonda2(limita(accontoPct, 0, 100));
  const saldo = arrotonda2(limita(saldoPct, 0, 100 - acconto));
  const perSal = arrotonda2((100 - acconto - saldo) / sal);
  const righe = [
    { nome: "Acconto alla firma", percent: acconto, evento: "firma_contratto", numero: null },
    ...Array.from({ length: sal }, (_, i) => ({
      nome: `SAL ${i + 1}`,
      percent: perSal,
      evento: "sal_numero",
      numero: i + 1
    })),
    { nome: "Saldo a fine lavori", percent: saldo, evento: "fine_lavori", numero: null }
  ];
  const scarto = arrotonda2(100 - totalePercentuali(righe));
  if (scarto !== 0) righe[sal].percent = arrotonda2(righe[sal].percent + scarto);
  return { modo: "sal", righe, note: null };
}
var rata = (nome, percent, evento, numero = null) => ({ nome, percent, evento, numero });
var PIANI_DI_PARTENZA = [
  {
    chiave: "acconto-saldo",
    nome: "Acconto e saldo",
    descrizione: "30% alla firma, il resto a fine lavori.",
    piano: { modo: "rate", righe: [rata("Acconto alla firma", 30, "firma_contratto"), rata("Saldo a fine lavori", 70, "fine_lavori")], note: null }
  },
  {
    chiave: "firma-merce-saldo",
    nome: "Firma, merce e saldo",
    descrizione: "Per i lavori con materiale da ordinare: 30% alla firma, 40% all'arrivo della merce, saldo a fine lavori.",
    piano: { modo: "rate", righe: [
      rata("Acconto alla firma", 30, "firma_contratto"),
      rata("All'arrivo della merce", 40, "merce_magazzino"),
      rata("Saldo a fine lavori", 30, "fine_lavori")
    ], note: null }
  },
  {
    chiave: "firma-inizio-merce-saldo",
    nome: "Firma, inizio, merce e saldo",
    descrizione: "Quattro passaggi: firma, partenza del cantiere, arrivo della merce e saldo.",
    piano: { modo: "rate", righe: [
      rata("Acconto alla firma", 20, "firma_contratto"),
      rata("All'inizio dei lavori", 30, "inizio_lavori"),
      rata("All'arrivo della merce", 30, "merce_magazzino"),
      rata("Saldo a fine lavori", 20, "fine_lavori")
    ], note: null }
  },
  {
    chiave: "acconto-sal-saldo",
    nome: "Acconto e SAL",
    descrizione: "Per i lavori lunghi: acconto alla firma, tre stati avanzamento, saldo a fine lavori.",
    piano: pianoSalDiPartenza(3, 20, 10)
  }
];

// src/lib/preventivi/paymentTerms.ts
var EVENTI_RATA_PREVENTIVO = new Set(
  EVENTI_RATA.map((e) => e.value).filter((v) => v !== "stato_commessa")
);
function parseQuotePaymentPhases(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x) => !!x && typeof x === "object").map((x) => {
    const t = String(x.type ?? "deposit");
    const evento = typeof x.evento === "string" && EVENTI_RATA_PREVENTIVO.has(x.evento) ? x.evento : "data_fissa";
    const numero = evento === "sal_numero" ? Math.trunc(Number(x.numero)) || null : null;
    const soglia = Number(x.soglia);
    const giorni = Math.trunc(Number(x.termine_giorni));
    return {
      ...x.a_misura === true ? { aMisura: true } : {},
      ...evento === "sal_percentuale" && Number.isFinite(soglia) && soglia > 0 ? { soglia } : {},
      ...evento === "fase_completata" && typeof x.fase === "string" && x.fase.trim() ? { fase: x.fase.trim() } : {},
      ...Number.isFinite(giorni) && giorni > 0 ? { termineGiorni: Math.min(365, giorni) } : {},
      ...x.termine_fine_mese === true ? { termineFineMese: true } : {},
      label: String(x.label ?? ""),
      type: t === "balance" || t === "financing" ? t : "deposit",
      percent: Number(x.percent) || 0,
      amount: Number(x.amount) || 0,
      evento,
      numero
    };
  });
}

// src/lib/numberUtils.ts
function arrotondaCentesimi(n) {
  const centesimi2 = n * 100;
  return Math.round(centesimi2 + (centesimi2 >= 0 ? 1e-9 : -1e-9)) / 100;
}

// supabase/functions/_shared/detrazioniEdilizie.ts
var BONIFICO = "Pagamento da effettuarsi con bonifico bancario/postale \u201Cparlante\u201D (causale, codice fiscale del beneficiario e P.IVA dell'impresa) ai fini della detrazione.";
var DETRAZIONI_EDILIZIE = [
  {
    id: "ristrutturazione_50",
    aliquotaNum: 50,
    tettoSpesa: 96e3,
    richiedeBonificoParlante: true,
    norma: "art. 16-bis DPR 917/1986",
    label: "Ristrutturazione edilizia (Bonus Casa)",
    aliquota: "50%",
    clausola: "Interventi di recupero del patrimonio edilizio agevolabili ai sensi dell'art. 16-bis del DPR 917/1986 (TUIR) \u2014 detrazione IRPEF. " + BONIFICO,
    manodoperaConsigliata: true
  },
  {
    id: "ecobonus",
    aliquotaNum: 50,
    tettoSpesa: 6e4,
    richiedeBonificoParlante: true,
    norma: "art. 14 D.L. 63/2013",
    label: "Ecobonus \u2014 riqualificazione energetica",
    aliquota: "50\u201365%",
    clausola: "Interventi di riqualificazione energetica agevolabili ai sensi dell'art. 14 del D.L. 63/2013 (Ecobonus). " + BONIFICO,
    manodoperaConsigliata: true
  },
  {
    id: "sismabonus",
    aliquotaNum: 50,
    tettoSpesa: 96e3,
    richiedeBonificoParlante: true,
    norma: "art. 16 D.L. 63/2013",
    label: "Sismabonus \u2014 interventi antisismici",
    aliquota: "fino a 85%",
    clausola: "Interventi antisismici agevolabili ai sensi dell'art. 16 del D.L. 63/2013 (Sismabonus). " + BONIFICO,
    manodoperaConsigliata: true
  },
  {
    id: "barriere_75",
    aliquotaNum: 75,
    tettoSpesa: 5e4,
    richiedeBonificoParlante: true,
    norma: "art. 119-ter D.L. 34/2020",
    label: "Eliminazione barriere architettoniche",
    aliquota: "75%",
    clausola: "Interventi per il superamento e l'eliminazione delle barriere architettoniche agevolabili ai sensi dell'art. 119-ter del D.L. 34/2020 (detrazione 75%). " + BONIFICO,
    manodoperaConsigliata: true
  },
  {
    id: "sicurezza_50",
    label: "Misure antintrusione / sicurezza",
    aliquota: "50%",
    aliquotaNum: 50,
    tettoSpesa: 96e3,
    richiedeBonificoParlante: true,
    norma: "art. 16-bis c.1 lett. f) DPR 917/1986",
    clausola: "Interventi finalizzati alla prevenzione del compimento di atti illeciti da parte di terzi (porte blindate, inferriate, serrature e infissi di sicurezza) agevolabili ai sensi dell'art. 16-bis, comma 1, lett. f) del DPR 917/1986 (TUIR). " + BONIFICO,
    manodoperaConsigliata: true
  },
  {
    id: "bonus_mobili",
    aliquotaNum: 50,
    tettoSpesa: 5e3,
    richiedeBonificoParlante: false,
    norma: "art. 16 c.2 D.L. 63/2013",
    label: "Bonus mobili ed elettrodomestici",
    aliquota: "50%",
    clausola: "Acquisto agevolabile ai sensi dell'art. 16, comma 2, del D.L. 63/2013 (Bonus mobili ed elettrodomestici), connesso a intervento di recupero del patrimonio edilizio."
  },
  {
    id: "bonus_verde",
    aliquotaNum: 36,
    tettoSpesa: 5e3,
    richiedeBonificoParlante: false,
    norma: "L. 205/2017 commi 12-15",
    label: "Bonus verde \u2014 sistemazione a verde",
    aliquota: "36%",
    clausola: "Interventi di sistemazione a verde agevolabili ai sensi dell'art. 1, commi 12-15, della L. 205/2017 (Bonus verde)."
  }
];

// src/lib/orders/bonusFiscali.ts
var round2 = arrotondaCentesimi;
var num = (v) => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(n) ? n : 0;
};
function parseBonusLines(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r) => !!r && typeof r === "object").map((r, i) => ({
    id: r.id ?? void 0,
    position: r.position ?? i,
    presetId: r.preset_id ?? null,
    label: r.label ?? "",
    imponibile: round2(num(r.imponibile)),
    aliquotaDetrazione: r.aliquota_detrazione != null ? num(r.aliquota_detrazione) : null,
    causale: r.causale ?? "",
    note: r.note ?? null
  })).sort((a, b) => a.position - b.position).map((r, i) => ({ ...r, position: i }));
}

// supabase/functions/_shared/righeCommessaDaPreventivo.ts
function righeCommessaDaPreventivo(righe) {
  return righe.filter((r) => destinazioneVoce(r) === "materiale").filter((r) => r.is_optional !== true).filter((r) => !(r.quantity != null && Number(r.quantity) === 0)).map((r) => {
    const suMisura = !!r.family_id;
    const mx = r.misura_x;
    const my = r.misura_y;
    const misurePreventivo = mx != null || my != null ? { ...mx != null ? { larghezza_mm: Number(mx) } : {}, ...my != null ? { altezza_mm: Number(my) } : {} } : null;
    const q = Math.round((Number(r.quantity) || 1) * 1e4) / 1e4;
    const unitario = r.unit_price != null ? Number(r.unit_price) : null;
    const costo = r.prezzo_acquisto != null ? Number(r.prezzo_acquisto) : 0;
    const um = typeof r.unit_of_measure === "string" ? r.unit_of_measure.trim() : "";
    return {
      name: String(r.name ?? ""),
      description: r.description ?? null,
      quantity: q,
      unita_misura: um || null,
      unit_price: unitario,
      purchase_price: costo,
      ...typeof r.id === "string" && r.id ? { origine_preventivo_id: r.id } : {},
      vat_rate: r.vat_rate != null ? Number(r.vat_rate) : null,
      discount_percent: r.discount_percent != null ? Number(r.discount_percent) : null,
      family_id: suMisura ? r.family_id : null,
      axis_selections: suMisura ? r.axis_selections ?? null : null,
      misure_preventivo: suMisura ? misurePreventivo : null,
      measure_status: suMisura ? "da_rilevare" : null
    };
  });
}

// src/lib/preventivi/prefillPreventivo.ts
function righePreventivoPerCommessa(rows) {
  return righeCommessaDaPreventivo(rows).map((r, idx) => ({
    name: r.name,
    description: r.description ?? void 0,
    quantity: r.quantity,
    unita_misura: r.unita_misura,
    status: "da_ordinare",
    position: idx,
    unit_price: r.unit_price ?? void 0,
    purchase_price: r.purchase_price,
    ...r.origine_preventivo_id ? { origine_preventivo_id: r.origine_preventivo_id } : {},
    vat_rate: r.vat_rate ?? void 0,
    discount_percent: r.discount_percent ?? void 0,
    // ── spina misure (solo prodotti su misura) ──
    family_id: r.family_id,
    axis_selections: r.axis_selections,
    misure_preventivo: r.misure_preventivo,
    measure_status: r.measure_status
  }));
}
function preventivoAperto(stato) {
  return ["bozza", "in_corso"].includes(mapClassicoStato(stato)) || normalizzaStatoPreventivo(stato) === "scaduta";
}
function diventaVintoConLaCommessa(stato, source) {
  const origine = String(source ?? "");
  if (origine.startsWith("modulo:") && !origine.startsWith("modulo:computo:")) return false;
  const s = String(stato ?? "");
  return preventivoAperto(s) || normalizzaStatoPreventivo(s) === "accettata" && s !== "accettata";
}
function prefillDaPreventivo(quote, rows) {
  const orderItems = righePreventivoPerCommessa(rows);
  const q = quote;
  const contratto = contrattoPreventivo(q);
  const installments = parseQuotePaymentPhases(q.payment_phases).map((p, idx) => ({
    position: idx,
    label: p.label,
    type: p.type,
    amount: p.amount,
    is_paid: false,
    percent: p.percent || void 0,
    trigger_evento: p.evento ?? "data_fissa",
    trigger_numero: p.evento === "sal_numero" ? p.numero ?? null : null,
    // La condizione scritta nel contratto arriva intera (12/11/2026): la soglia di avanzamento,
    // il nome della fase, il termine di pagamento.
    trigger_soglia: p.evento === "sal_percentuale" ? p.soglia ?? null : null,
    trigger_fase: p.evento === "fase_completata" ? p.fase ?? null : null,
    termine_giorni: p.termineGiorni ?? 0,
    termine_fine_mese: p.termineFineMese === true,
    // Una rata a misura arriva in commessa con la stima, ma lo dice (11/11/2026).
    importo_da_misurare: p.aMisura === true
  }));
  const paymentMethod = typeof q.payment_method === "string" ? q.payment_method : null;
  const hasFinancing = (Number(q.financing_amount) || 0) > 0 || q.financing_table_id != null;
  const bonusLines = parseBonusLines(q.bonus_lines);
  const quoteTyped = quote;
  return {
    description: quoteTyped.title || quoteTyped.description || quoteTyped.quote_number || "",
    totalAmount: contratto.imponibile,
    vatRate: contratto.aliquotaMedia,
    version: Number(q.version ?? 1),
    diventaVinto: diventaVintoConLaCommessa(q.status, q.source),
    stato: String(q.status ?? "bozza"),
    // Le righe di quote_items hanno almeno nome e quantità: le stesse che leggeva l'hook.
    workLines: separaVoci(rows).lavorazioni,
    fasiDalServer: String(q.source ?? "").startsWith("modulo:computo:") || separaVoci(rows).lavorazioni.length > 0,
    computoDraftId: /^modulo:computo:([0-9a-f-]{36})$/i.exec(String(q.source ?? ""))?.[1] ?? null,
    quoteNumber: quoteTyped.quote_number ?? null,
    orderItems,
    paymentMethod,
    installments,
    hasFinancing,
    bonusLines,
    client: {
      name: quoteTyped.client_name ?? "",
      email: quoteTyped.client_email ?? "",
      phone: quoteTyped.client_phone ?? "",
      company: quoteTyped.client_company ?? "",
      address: quoteTyped.client_address ?? "",
      fiscalCode: quoteTyped.client_fiscal_code ?? "",
      vatNumber: quoteTyped.client_vat_number ?? "",
      contactId: quoteTyped.contact_id ?? null,
      tipo: ["privato", "azienda", "pa"].find((t) => t === quoteTyped.client_tipo) ?? null
    }
  };
}

// src/lib/parseDecimalIT.ts
var PUNTO_MIGLIAIA = /^0*[1-9]\d{0,2}(\.\d{3})+$/;
function normalizeDecimalSeparators(sRaw) {
  let s = sRaw;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (lastComma > -1) {
    s = s.replace(",", ".");
  } else if (PUNTO_MIGLIAIA.test(s)) {
    s = s.replace(/\./g, "");
  }
  return s;
}
function parseDecimalIT(v) {
  if (typeof v === "number") {
    return Number.isFinite(v) ? v : 0;
  }
  if (v == null) return 0;
  let s = String(v).trim().replace(/[\s€$£]|EUR/gi, "");
  if (!s) return 0;
  const negative = s.startsWith("-");
  if (negative) s = s.slice(1);
  s = normalizeDecimalSeparators(s);
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return 0;
  return negative ? -n : n;
}
function parseDecimalITStrict(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : Number.NaN;
  const pulito = String(v ?? "").trim().replace(/[\s€$£]|EUR/gi, "");
  const segno = pulito.startsWith("-") ? -1 : 1;
  const senzaSegno = /^[+-]/.test(pulito) ? pulito.slice(1) : pulito;
  const normale = normalizeDecimalSeparators(senzaSegno);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normale)) return Number.NaN;
  const numero = segno * Number(normale);
  return Number.isFinite(numero) ? numero : Number.NaN;
}
function formatDecimalIT(v, { minDecimals = 2, maxDecimals = 2 } = {}) {
  if (v == null || !Number.isFinite(v)) return "";
  return v.toLocaleString("it-IT", {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
    useGrouping: true
  });
}

// src/lib/orders/ivaMista.ts
var IVA_MISTA = "mixed";
var euro = (cents2) => cents2 / 100;
var cents = (value) => Math.round((value + Number.EPSILON) * 100);
var quoteIvaVuote = (mode = "net") => ({ mode, amount10: "", amount22: "" });
function leggiImportoQuota(raw) {
  if (!raw.trim()) return { value: 0, error: "Inserisci entrambe le quote; usa 0 se un\u2019aliquota non si applica." };
  const value = parseDecimalITStrict(raw);
  if (!/^[\d\s.,]+$/.test(raw.trim()) || !/\d/.test(raw) || !Number.isFinite(value) || value < 0 || value > 9999999999e-2) return { value: 0, error: "Inserisci importi validi e non negativi." };
  if (Math.abs(value - euro(cents(value))) > 1e-6) return { value, error: "Gli importi possono avere al massimo due decimali." };
  return { value, error: null };
}
function calcolaQuoteIva(draft) {
  const amounts = [leggiImportoQuota(draft.amount10), leggiImportoQuota(draft.amount22)];
  const rows = [10, 22].map((rate, index) => {
    const entered = cents(amounts[index].value);
    const net2 = draft.mode === "gross" ? Math.round(entered * 100 / (100 + rate)) : entered;
    const vat2 = Math.round(net2 * rate / 100);
    const rounding2 = draft.mode === "gross" ? entered - net2 - vat2 : 0;
    return { rate, entered: euro(entered), net: euro(net2), vat: euro(vat2), rounding: euro(rounding2), gross: euro(net2 + vat2 + rounding2) };
  });
  const sum = (key) => euro(rows.reduce((total, row) => total + cents(row[key]), 0));
  const net = sum("net"), vat = sum("vat"), gross = sum("gross"), rounding = sum("rounding");
  const error = (draft.mode !== "net" && draft.mode !== "gross" ? "Scegli IVA esclusa o IVA inclusa." : null) ?? amounts.find((amount) => amount.error)?.error ?? (net <= 0 ? "La somma delle quote deve essere maggiore di zero." : net > 9999999999e-2 ? "L\u2019imponibile totale supera il limite del contratto." : null);
  return { rows, net, vat, gross, rounding, error, effectiveRate: net > 0 ? (gross - net) * 100 / net : 0 };
}
function calcolaIvaContratto(total, rate, draft) {
  const net = typeof total === "number" ? total : parseDecimalIT(total);
  if (String(rate) !== IVA_MISTA) {
    const percentage = typeof rate === "number" ? rate : parseDecimalIT(rate);
    const vat = euro(cents(net * percentage / 100));
    return { net, vat, gross: euro(cents(net) + cents(vat)), rounding: 0, effectiveRate: percentage, error: null, split: null };
  }
  const split = calcolaQuoteIva(draft ?? quoteIvaVuote());
  const difference = cents(net) - cents(split.net);
  const error = split.error ?? (difference !== 0 ? `La ripartizione non coincide con l\u2019imponibile del contratto: ${difference > 0 ? "restano da assegnare" : "hai assegnato in pi\xF9"} ${formatDecimalIT(Math.abs(euro(difference)))} \u20AC.` : null);
  return { net, vat: split.vat, gross: euro(cents(net) + cents(split.vat) + cents(split.rounding)), rounding: split.rounding, effectiveRate: split.effectiveRate, error, split };
}

// src/lib/orders/modelliPagamento.ts
var SOLO_COMMESSA = ["stato_commessa"];
var EVENTI_MODELLO = EVENTI_RATA.map((e) => e.value).filter((v) => !SOLO_COMMESSA.includes(v));
var BASI_RATA_MODELLO = ["percentuale", "importo", "misura", "resto"];
var rata2 = (nome, percent, tipo, evento, numero = null) => ({
  nome,
  percent,
  tipo,
  evento,
  numero,
  preavviso: 7
});
var MODELLI_PAGAMENTO_DI_PARTENZA = [
  {
    chiave: "acconto-saldo",
    nome: "Acconto e saldo (30/70)",
    descrizione: "30% alla firma, il resto a fine lavori.",
    righe: [rata2("Acconto alla firma", 30, "deposit", "firma_contratto"), rata2("Saldo a fine lavori", 70, "balance", "fine_lavori")]
  },
  {
    chiave: "meta-meta",
    nome: "Met\xE0 e met\xE0 (50/50)",
    descrizione: "Met\xE0 alla firma, met\xE0 a fine lavori.",
    righe: [rata2("Acconto alla firma", 50, "deposit", "firma_contratto"), rata2("Saldo a fine lavori", 50, "balance", "fine_lavori")]
  },
  {
    chiave: "tre-rate",
    nome: "Tre rate con un SAL (30/40/30)",
    descrizione: "Acconto alla firma, un SAL a met\xE0 lavori, saldo a fine lavori.",
    righe: [
      rata2("Acconto alla firma", 30, "deposit", "firma_contratto"),
      rata2("SAL 1", 40, "deposit", "sal_numero", 1),
      rata2("Saldo a fine lavori", 30, "balance", "fine_lavori")
    ]
  },
  {
    chiave: "ristrutturazione-sal",
    nome: "Ristrutturazione a SAL",
    descrizione: "20% alla firma, tre SAL, saldo a fine lavori.",
    righe: [
      rata2("Acconto alla firma", 20, "deposit", "firma_contratto"),
      rata2("SAL 1", 25, "deposit", "sal_numero", 1),
      rata2("SAL 2", 25, "deposit", "sal_numero", 2),
      rata2("SAL 3", 20, "deposit", "sal_numero", 3),
      rata2("Saldo a fine lavori", 10, "balance", "fine_lavori")
    ]
  },
  {
    chiave: "serramenti",
    nome: "Serramenti: ordine, merce, posa",
    descrizione: "40% all'ordine, 40% all'arrivo della merce, il resto alla posa.",
    righe: [
      rata2("Acconto all'ordine", 40, "deposit", "firma_contratto"),
      rata2("All'arrivo della merce", 40, "deposit", "merce_magazzino"),
      rata2("Saldo alla posa", 20, "balance", "data_posa")
    ]
  },
  {
    chiave: "tutto-a-fine-lavori",
    nome: "Tutto a fine lavori",
    descrizione: "Un'unica rata, a fine lavori.",
    righe: [rata2("Saldo a fine lavori", 100, "balance", "fine_lavori")]
  }
];
var baseRata = (v) => BASI_RATA_MODELLO.includes(v) ? v : "percentuale";
var arrotonda22 = (n) => Math.round(n * 100) / 100;
function normalizzaTipi(righe) {
  return righe.map((r, i) => {
    const ultima = i === righe.length - 1;
    return {
      ...r,
      tipo: ultima ? "balance" : "deposit",
      ...!ultima && r.base === "resto" ? { base: "percentuale", percent: 0 } : {}
    };
  });
}
function sommaPercentuali(righe) {
  return arrotonda22(righe.reduce((s, r) => s + (baseRata(r.base) === "percentuale" && Number.isFinite(r.percent) ? r.percent : 0), 0));
}
var soloPercentuali = (righe) => righe.every((r) => baseRata(r.base) === "percentuale");
function controllaPiano(righe) {
  const somma = sommaPercentuali(righe);
  const testo = String(somma).replace(".", ",");
  const basi = righe.map((r) => baseRata(r.base));
  const misura = basi.includes("misura");
  const resto = basi.includes("resto");
  const importi = basi.includes("importo");
  if (misura && resto) return "Con rate a misura il saldo non pu\xF2 essere \xABil resto\xBB: scrivi la sua percentuale o il suo importo.";
  if (somma - 100 > 0.01) return `Le percentuali fanno ${testo}: non possono superare 100.`;
  if (!misura && !resto && !importi && Math.abs(somma - 100) > 0.01) return `Le percentuali devono sommare 100: ora fanno ${testo}.`;
  if ((misura || resto) && !importi && 100 - somma <= 0.01) {
    return misura ? "Le rate fisse si prendono tutto: alle rate a misura non resta niente." : "Le altre rate fanno gi\xE0 100%: al saldo non resta niente.";
  }
  return null;
}
var centesimi = (euro2) => Math.round((Number.isFinite(euro2) ? euro2 : 0) * 100);
function quotaCentesimi(totaleCentesimi, percent) {
  return Math.round(totaleCentesimi * Math.round(percent * 100) / 1e4);
}
function partiUguali(totale, n) {
  if (n <= 0) return [];
  const t = Math.max(0, totale);
  const base = Math.floor(t / n);
  return Array.from({ length: n }, (_, i) => base + (i < t - base * n ? 1 : 0));
}
function rateDaModello(modello, totaleLordo) {
  const totaleC = Math.max(0, centesimi(totaleLordo));
  const righe = modello.righe;
  const n = righe.length;
  const soloPerc = soloPercentuali(righe);
  const fisso = (r) => baseRata(r.base) === "importo" ? Math.max(0, centesimi(Number(r.importo) || 0)) : quotaCentesimi(totaleC, r.percent);
  const prendeIlResto = (i) => i === n - 1 && (baseRata(righe[i].base) === "resto" || soloPerc);
  const importiC = righe.map((r, i) => prendeIlResto(i) || baseRata(r.base) === "misura" ? 0 : fisso(r));
  const fissiC = importiC.reduce((s, c) => s + c, 0);
  const aMisura = righe.map((r, i) => baseRata(r.base) === "misura" ? i : -1).filter((i) => i >= 0);
  partiUguali(totaleC - fissiC, aMisura.length).forEach((c, k) => {
    importiC[aMisura[k]] = c;
  });
  if (n > 0 && prendeIlResto(n - 1)) importiC[n - 1] = Math.max(0, totaleC - importiC.slice(0, -1).reduce((s, c) => s + c, 0));
  return righe.map((r, i) => {
    const base = baseRata(r.base);
    return {
      position: i,
      label: r.nome,
      type: r.tipo,
      amount: importiC[i] / 100,
      is_paid: false,
      trigger_evento: r.evento,
      trigger_numero: r.evento === "sal_numero" ? r.numero : null,
      trigger_soglia: r.evento === "sal_percentuale" ? r.soglia ?? null : null,
      trigger_fase: r.evento === "fase_completata" ? r.fase ?? null : null,
      importo_da_misurare: base === "misura",
      giorni_preavviso: r.preavviso,
      percent: base === "percentuale" ? r.percent : null
    };
  });
}

// src/lib/orders/colonneRate.ts
function installmentsToLegacyColumns(installments) {
  const deposits = installments.filter((i) => i.type === "deposit").sort((a, b) => a.position - b.position);
  const balance = installments[indiceSaldoFinale(installments)];
  const financing = installments.find((i) => i.type === "financing");
  return {
    deposit_amount: deposits[0]?.amount || 0,
    deposit_paid: deposits[0]?.is_paid || false,
    deposit_paid_date: deposits[0]?.paid_date || null,
    deposit_expected_date: deposits[0]?.expected_date || null,
    deposit_2_amount: deposits[1]?.amount || 0,
    deposit_2_paid: deposits[1]?.is_paid || false,
    deposit_2_paid_date: deposits[1]?.paid_date || null,
    deposit_2_expected_date: deposits[1]?.expected_date || null,
    balance_amount: balance?.amount || 0,
    balance_paid: balance?.is_paid || false,
    balance_paid_date: balance?.paid_date || null,
    balance_expected_date: balance?.expected_date || null,
    financing_amount: financing?.amount || 0,
    financing_paid: financing?.is_paid || false,
    financing_paid_date: financing?.paid_date || null,
    financing_expected_date: financing?.expected_date || null
  };
}
export {
  calcolaIvaContratto,
  controllaPiano,
  importoSaldoFinale,
  installmentsToLegacyColumns,
  normalizzaTipi,
  prefillDaPreventivo,
  rateDaModello
};
