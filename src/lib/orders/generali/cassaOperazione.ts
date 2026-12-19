import { aggiungiMesi } from "./pianoCategorie";
import type { Movimento } from "./investitoriConti";
import type { ForecastMovement } from "@/lib/finance/forecastLedger";
import { movimentoPrevisto } from "./movimentiFonti";

export interface PagamentoEffettivo {
  id: string;
  entry_date: string;
  amount: number;
  direction: string;
  reversal_of: string | null;
  category: string;
  notes: string | null;
}
export interface MeseOperazione {
  mese: string;
  incassato: number;
  pagato: number;
  entrateAttese: number;
  usciteAttese: number;
  versato: number;
  rimborsato: number;
  oneriFinanziari: number;
  capitaleAtteso: number;
  rimborsiAttesi: number;
  finanziariAttesi: number;
}
/** Integer cents; dates are document/payment dates, never invoice issue dates used as payment dates. */
export function cassaOperazione(input: {
  oggi: string;
  registrati: PagamentoEffettivo[];
  previsti: ForecastMovement[];
  movimenti: Movimento[];
  ritardoMesi?: number;
}) {
  const mesi = new Map<string, MeseOperazione>();
  const mese = (data: string) => {
    const k = data.slice(0, 7);
    if (!mesi.has(k))
      mesi.set(k, {
        mese: k,
        incassato: 0,
        pagato: 0,
        entrateAttese: 0,
        usciteAttese: 0,
        versato: 0,
        rimborsato: 0,
        oneriFinanziari: 0,
        capitaleAtteso: 0,
        rimborsiAttesi: 0,
        finanziariAttesi: 0,
      });
    return mesi.get(k)!;
  };
  const annullati = new Set(input.registrati.map((r) => r.reversal_of).filter(Boolean));
  const registrati = [...new Map(input.registrati.map((r) => [r.id, r])).values()].filter(
    (r) => !r.reversal_of && !annullati.has(r.id) && r.entry_date <= input.oggi,
  );
  for (const r of registrati) {
    const m = mese(r.entry_date);
    if (["entrata", "in"].includes(r.direction)) m.incassato += Math.round(Number(r.amount) * 100);
    else m.pagato += Math.round(Number(r.amount) * 100);
  }
  let senzaData = 0,
    daRiconciliare = 0;
  for (const r of [...new Map(input.previsti.map((r) => [r.id, r])).values()]) {
    if (r.possibleDuplicate) {
      daRiconciliare++;
      continue;
    }
    if (!r.date) {
      senzaData++;
      continue;
    }
    const data = r.date < input.oggi ? input.oggi : r.date;
    const k =
      r.direction === "in" && input.ritardoMesi
        ? aggiungiMesi(data.slice(0, 7), input.ritardoMesi)
        : data.slice(0, 7);
    const m = mese(k);
    if (r.direction === "in") m.entrateAttese += r.cents;
    else m.usciteAttese += r.cents;
  }
  // Funding is shown in separate columns: it is never added to revenue or construction cost.
  for (const r of input.movimenti) {
    const futuro = movimentoPrevisto(r, input.oggi);
    const m = mese(futuro && r.data < input.oggi ? input.oggi : r.data),
      n = Math.round(r.importo * 100);
    if (r.tipo === "versamento") {
      if (futuro) m.capitaleAtteso += n;
      else m.versato += n;
    } else if (r.tipo === "rimborso") {
      if (futuro) m.rimborsiAttesi += n;
      else m.rimborsato += n;
    } else if (["interessi", "spese", "distribuzione"].includes(r.tipo)) {
      if (futuro) m.finanziariAttesi += n;
      else m.oneriFinanziari += n;
    }
    // accollo transfers a liability; no money enters or leaves the company's cash.
  }
  const righe = [...mesi.values()].sort((a, b) => a.mese.localeCompare(b.mese));
  let flusso = 0,
    fabbisogno = 0;
  for (const m of righe.filter((m) => m.mese >= input.oggi.slice(0, 7))) {
    flusso += m.entrateAttese - m.usciteAttese;
    fabbisogno = Math.max(fabbisogno, -flusso);
  }
  return { righe, senzaData, daRiconciliare, fabbisogno };
}

/** Ogni uscita priva di riferimento copre al massimo una fattura. Un abbinamento per
 * importo e data è solo un indizio, da verificare in prima nota. */
export function pagamentiDaIntegrare(
  costi: readonly import("./costiOperazione").CostoOperazione[],
  righe: readonly (PagamentoEffettivo & { cost_id: string | null; order_id?: string | null })[],
  documentati: ReadonlyMap<string,number> = new Map(),
) {
  const uniche = [...new Map(righe.map(r => [r.id, r])).values()];
  const stornate = new Set(uniche.map(r => r.reversal_of).filter(Boolean));
  const collegate = new Set(uniche.map(r => r.cost_id).filter(Boolean));
  const libere = new Map<string, number>();
  const chiave = (id: string, data: string, cent: number) => JSON.stringify([id, data, cent]);
  for (const r of uniche) {
    if (!r.order_id || r.cost_id || r.reversal_of || stornate.has(r.id) || ["entrata", "in"].includes(r.direction)) continue;
    const k = chiave(r.order_id, r.entry_date, Math.round(Number(r.amount) * 100));
    libere.set(k, (libere.get(k) ?? 0) + 1);
  }
  let presunti = 0;
  const aggiunte: (PagamentoEffettivo & { cost_id: string })[] = [];
  for (const c of costi) {
    if (!c.is_paid || !c.paid_date || c.annullato_il || collegate.has(c.id) || !(Number(c.amount) > 0)) continue;
    const cent = documentati.get(c.id) ?? Math.round(Number(c.amount) * (1 + (Number(c.vat_rate) || 0) / 100) * 100);
    if (cent <= 0) continue;
    const k = chiave(c.order_id ?? "", c.paid_date, cent);
    const n = libere.get(k) ?? 0;
    if (n > 0) {
      libere.set(k, n - 1);
      presunti++;
    } else {
      aggiunte.push({ id: "costo-pagato:" + c.id, entry_date: c.paid_date, amount: cent / 100,
        direction: "uscita", reversal_of: null, category: "fattura_pagata", notes: null, cost_id: c.id });
    }
  }
  return { aggiunte, presunti };
}

export interface DocumentoCassa {
  company_cost_id: string;
  imponibile_totale: number | null;
  totale_documento: number | null;
  iva_totale?: number | null;
  netto_a_pagare: number | null;
  tipo_documento: string;
}

/** Solo fatture univoche e integrali. Il netto da versare al fornitore può
 * differire dal lordo anche quando l'aliquota media è corretta. */
export function importiDocumentati(costi: readonly import("./costiOperazione").CostoOperazione[], documenti: DocumentoCassa[]) {
  const indice = new Map<string,DocumentoCassa | null>();
  for (const f of documenti) indice.set(f.company_cost_id, indice.has(f.company_cost_id) ? null : f);
  const importi = new Map<string,number>();
  let incerti = 0;
  let iva = 0, ivaCompleta = true, aperti = 0, daPagare = 0;
  let trattenute = 0;
  for (const c of costi) {
    if (c.annullato_il || !indice.has(c.id)) continue;
    const f = indice.get(c.id);
    const netto = Number(f?.netto_a_pagare);
    if (!f || ["TD04","TD08"].includes(f.tipo_documento) || f.imponibile_totale == null ||
        f.netto_a_pagare == null || f.totale_documento == null || !Number.isFinite(netto) || netto < 0 ||
        !Number.isFinite(Number(f.totale_documento)) || netto > Number(f.totale_documento) ||
        Math.round(Number(c.amount)*100) !== Math.round(Number(f.imponibile_totale)*100)) {
      incerti++;
      continue;
    }
    if (f.iva_totale == null || !Number.isFinite(Number(f.iva_totale))) ivaCompleta = false;
    else iva += Math.round(Number(f.iva_totale)*100);
    if (c.is_paid === false) { aperti++; daPagare += Math.round(netto*100); }
    if (netto < Number(f.totale_documento)) trattenute++;
    importi.set(c.id, Math.round(netto*100));
  }
  return { importi, incerti, trattenute, riepilogo: { documenti: importi.size, iva: ivaCompleta ? iva/100 : null, aperti, daPagare: daPagare/100 } };
}
