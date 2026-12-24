// Generato da node scripts/build-mcp-acquisti.mjs

// src/lib/orders/preparazioneForniture.ts
var cents = (n) => Math.round((n + Number.EPSILON) * 100);
function importi(prezzo, q, aliquota) {
  const netto = cents(prezzo * q);
  const iva = cents(prezzo * q * aliquota / 100);
  return { netto: netto / 100, iva: iva / 100, lordo: (netto + iva) / 100 };
}
function errorePrecisioneOda(prezzo, quantita, iva) {
  if (Math.abs(quantita * 1e3 - Math.round(quantita * 1e3)) > 1e-6) return "La quantit\xE0 richiede pi\xF9 dei tre decimali previsti dall\u2019ODA attuale: verifica la quantit\xE0 prima di creare l\u2019ordine.";
  if (Math.abs(iva * 100 - Math.round(iva * 100)) > 1e-6) return "L\u2019aliquota richiede pi\xF9 dei due decimali previsti dall\u2019ODA attuale: verifica l\u2019IVA prima di creare l\u2019ordine.";
  const salvato = Math.round(prezzo * 1e4) / 1e4;
  const a = importi(prezzo, quantita, iva), b = importi(salvato, quantita, iva);
  return a.netto !== b.netto || a.iva !== b.iva ? "Il prezzo richiede pi\xF9 dei quattro decimali previsti dall\u2019ODA attuale: verifica la valorizzazione prima di creare l\u2019ordine." : null;
}

// src/lib/odaStatus.ts
var ODA_STATI_EMESSI = ["inviato", "confermato", "parziale", "ricevuto"];

// src/lib/surveys/misureRilievo.ts
function valoreAsse(m, asse) {
  if (!m) return null;
  const v = m[asse] ?? m[asse.replace(/_mm$/, "")] ?? (asse === "quantita" ? m.mq ?? m.ml : void 0);
  return v == null ? null : Number(v);
}

// src/lib/orders/copertoSenzaOrdine.ts
var positiva = (valore) => {
  const n = Number(valore);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
function copertoSenzaOrdine(riga, ricevutoDagliOrdini, unitaDiverse) {
  return {
    arrivato: unitaDiverse ? 0 : Math.round(Math.max(0, positiva(riga.quantity_received) - ricevutoDagliOrdini) * 1e6) / 1e6,
    daScorta: riga.stock_item_id ? positiva(riga.warehouse_supply_quantity) : 0
  };
}

// src/lib/orders/materialProcurement.ts
var CAMPI_MATERIALE_ODA = "id, name, quantity, quantity_received, purchase_price, prezzo_da_definire, prezzo_fonte, vat_rate, supplier_id, stock_item_id, warehouse_supply_quantity, status, posizioni, unita_misura, origini, product_code, riferimento, specifiche, measure_status, misure_preventivo, misure_da_ordinare, axis_selections, orders!inner(company_id)";
var daListinoFornitoreSuMisura = (item) => item.axis_selections?._fornitura_su_misura === "listino_fornitore";
function chiaveMisureAcquisto(misure) {
  const l = valoreAsse(misure, "larghezza_mm");
  const h = valoreAsse(misure, "altezza_mm");
  return l != null && h != null && positive(l) && positive(h) ? `${l}\xD7${h}` : null;
}
function fornituraDaVerificare(item) {
  if (!daListinoFornitoreSuMisura(item) || item.measure_status !== "confermato") return false;
  const chiave = chiaveMisureAcquisto(item.misure_da_ordinare);
  const verificata = item.axis_selections?._misure_listino_verificate ?? chiaveMisureAcquisto(item.misure_preventivo);
  return chiave != null && chiave !== verificata;
}
function ivaAcquistoMateriale(item) {
  const listino = item.axis_selections?._iva_acquisto_listino;
  return Number(daListinoFornitoreSuMisura(item) && listino != null ? listino : item.vat_rate ?? 22);
}
function unitaMateriale(item) {
  return (item.unita_misura ?? "").trim().toLowerCase() || "pz";
}
var roundQty = (value) => Math.round(value * 1e6) / 1e6;
var positive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
function distintaIncoerente(item) {
  return item.posizioni?.length && (item.posizioni.some((p) => !positive(p.quantita)) || Math.abs(item.posizioni.reduce((n, p) => n + Number(p.quantita), 0) - Number(item.quantity)) > 1e-6);
}
function planMaterial(item, rows) {
  const active = rows.filter((r) => r.order_item_id === item.id && r.purchase_orders.status !== "annullato");
  const drafted = roundQty(active.filter((r) => r.purchase_orders.status === "bozza").reduce((n, r) => n + Number(r.quantity), 0));
  const issued = roundQty(active.filter((r) => ODA_STATI_EMESSI.includes(r.purchase_orders.status)).reduce((n, r) => n + Number(r.quantity), 0));
  const received = roundQty(active.filter((r) => ODA_STATI_EMESSI.includes(r.purchase_orders.status)).reduce((n, r) => n + Number(r.quantity_received), 0));
  const covered = roundQty(active.reduce((n, r) => n + Number(r.quantity), 0));
  const required = Number(item.quantity);
  const unitaScritta = (item.unita_misura ?? "").trim().toLowerCase();
  const unitaOrdine = active.map((r) => (r.unit_of_measure ?? "").trim().toLowerCase()).find((u) => u && u !== unitaMateriale(item));
  const { arrivato: senzaOrdine, daScorta } = copertoSenzaOrdine(item, received, !!unitaOrdine);
  const remaining = positive(required) ? roundQty(Math.max(0, required - covered - daScorta - senzaOrdine)) : 0;
  const arrivata = roundQty(received + senzaOrdine + daScorta);
  const ordini = [...new Map(active.map((r) => [r.purchase_orders.id, { id: r.purchase_orders.id, oda_number: r.purchase_orders.oda_number }])).values()];
  let review = null;
  if (!positive(required)) review = "Quantit\xE0 prevista non valida";
  else if (daListinoFornitoreSuMisura(item) && (item.measure_status !== "confermato" || !chiaveMisureAcquisto(item.misure_da_ordinare))) {
    review = "Conferma le misure del serramento prima di ordinare";
  } else if (fornituraDaVerificare(item)) {
    review = "Misure cambiate: verifica il prezzo e il codice con il fornitore";
  } else if (unitaOrdine && (unitaScritta || remaining > 0)) {
    review = `Unit\xE0 di misura diversa: ordine in \xAB${unitaOrdine}\xBB, articolo in \xAB${unitaScritta || "pz"}\xBB`;
  } else if (distintaIncoerente(item)) {
    review = "La distinta non coincide con la quantit\xE0 prevista";
  } else if (item.posizioni?.length && (covered > 0 || daScorta > 0 || senzaOrdine > 0) && remaining > 0) {
    review = "Distinta parzialmente coperta: verifica le posizioni nell\u2019OdA";
  } else if ((!item.stock_item_id || daScorta > 0) && remaining > 0 && item.status && item.status !== "da_ordinare" && covered === 0) {
    review = "Stato avanzato senza OdA collegato: verifica prima di riordinare";
  }
  return {
    item,
    drafted,
    issued,
    received,
    covered,
    daScorta,
    remaining,
    review,
    ordini,
    /** Arrivato senza un ordine, e in tutto quanto ce n'è (ordini, bolle senza ordine, scorta). */
    senzaOrdine,
    arrivata,
    ricevuto: positive(required) && arrivata >= required,
    overOrdered: positive(required) && roundQty(covered + daScorta) > roundQty(required),
    canOrder: !!item.id && (!item.stock_item_id || daScorta > 0) && remaining > 0 && !review
  };
}
function prezzoAcquistoDaDefinire(item) {
  return item.prezzo_da_definire === true || !(Number(item.purchase_price) > 0) && !item.prezzo_fonte;
}
function procurementLines(items) {
  return items.flatMap((item) => {
    if (!item.id || !positive(item.quantity)) throw new Error("Articolo non salvato o quantit\xE0 non valida");
    if (distintaIncoerente(item)) throw new Error("La distinta non coincide con la quantit\xE0 da ordinare");
    const price = Number(item.purchase_price ?? 0);
    const vat = Number(item.vat_rate ?? 22);
    const vatAcquisto = ivaAcquistoMateriale(item);
    const precisione = errorePrecisioneOda(price, item.quantity, vat);
    if (precisione) throw new Error(`${item.name}: ${precisione}`);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(vat) || vat < 0 || vat > 100) throw new Error("Costo o IVA non validi");
    return (item.posizioni?.length ? item.posizioni.map((p) => ({
      description: `${item.name} \u2014 ${p.descrizione}${p.misure ? ` ${p.misure}` : ""}`,
      quantity: p.quantita
    })) : [{ description: item.name, quantity: item.quantity }]).map((row) => {
      const errore = errorePrecisioneOda(price, row.quantity, vatAcquisto);
      if (errore) throw new Error(`${row.description}: ${errore}`);
      return {
        ...row,
        order_item_id: item.id,
        unit_price: price,
        vat_rate: vat,
        price_pending: prezzoAcquistoDaDefinire(item),
        discount_percent: 0,
        unit_of_measure: unitaMateriale(item)
      };
    });
  });
}

// src/lib/distinta/verificaAcquisto.ts
function verificaDaOrigini(origini) {
  const verifiche = (origini ?? []).flatMap((o) => {
    if (!o || typeof o !== "object") return [];
    const origine = o;
    const v = origine.verifica_acquisto;
    if (["riscontro_quantita", "riscontro_precedente"].includes(origine.ruolo ?? "") && v?.stato === "confermata") return [];
    if (v && ["da_verificare", "confermata"].includes(v.stato) && Array.isArray(v.motivi)) return [v];
    const mancanti = origine.dati_documentali?.dati_mancanti;
    if (Array.isArray(mancanti) && mancanti.some((m) => typeof m === "string" && m.trim())) {
      return [{ stato: "da_verificare", motivi: mancanti.filter((m) => typeof m === "string" && !!m.trim()), campi_mancanti: ["specifiche"] }];
    }
    if (origine.fonte === "proposta_ai") return [{ stato: "da_verificare", motivi: ["Proposta AI archiviata: completa e verifica quantit\xE0, resa e prodotto."], campi_mancanti: ["quantita", "unita", "specifiche"] }];
    return [];
  });
  if (!verifiche.length) return void 0;
  return {
    stato: verifiche.every((v) => v.stato === "confermata") ? "confermata" : "da_verificare",
    motivi: [...new Set(verifiche.flatMap((v) => v.motivi))],
    campi_mancanti: [...new Set(verifiche.flatMap((v) => v.campi_mancanti ?? []))]
  };
}
function verificaDelMateriale(m) {
  const salvata = verificaDaOrigini(m.origini);
  if (salvata || !m.origini?.length) return salvata;
  const standard = m.origini.some((o) => o.tipo === "computo" && o.fonte === "libreria_standard");
  const note = m.origini.flatMap((o) => o.tipo === "computo" ? o.note ?? [] : []);
  const descrizione = m.name ?? "";
  const incompleta = /^(?:pittura|idropittura|vernice|rasante|fondo impregnante|rivestimento acril)/i.test(descrizione) || standard && !/^(?:ventilconvettore|inverter|modulo fotovoltaico)/i.test(descrizione) || note.some((n) => /da (?:confermare|controllare|verificare|definire)|ipotesi|dati mancanti|resa /i.test(n));
  return incompleta ? {
    stato: "da_verificare",
    motivi: ["Quantit\xE0 o confezione proposte: confermale con il prodotto effettivo prima dell'acquisto."],
    campi_mancanti: ["quantita", "unita", "specifiche"]
  } : void 0;
}
export {
  CAMPI_MATERIALE_ODA,
  ivaAcquistoMateriale,
  planMaterial,
  prezzoAcquistoDaDefinire,
  procurementLines,
  unitaMateriale,
  verificaDelMateriale
};
