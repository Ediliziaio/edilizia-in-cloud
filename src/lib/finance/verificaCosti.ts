import type { ForecastMovement } from "./forecastLedger";
import { partiPerCategoria } from "@/lib/costi/partiPerCategoria";
import { destinazioneCosto } from "@/lib/controlloGestione/strutturaCommessa";

export type DocumentoCosto = {
  data_fattura: string | null;
  iva_totale: number | string | null;
  imponibile_totale: number | string | null;
  detraibilita_percentuale: number | string | null;
  totale_documento: number | string | null;
};
export type CostoVerifica = {
  fattura?: DocumentoCosto | null;
  id: string;
  name: string;
  amount: number | string;
  vat_rate?: number | string | null;
  category?: string | null;
  documento_data?: string | null;
  mese_competenza?: string | null;
  due_date?: string | null;
  paid_date?: string | null;
  is_paid?: boolean | null;
  order_id?: string | null;
  allocations?: unknown;
  quota_magazzino?: number | string | null;
  ripartizione_categorie?: unknown;
  annullato_il?: string | null;
  mezzo_id?: string | null;
  purchase_order_id?: string | null;
  cost_type?: string | null;
  order?: { order_code?: string | null } | null;
};
export type MeseCE = {
  ricavi: number;
  costi_var: number;
  costi_fissi: number;
  /** Parte dei fissi che non ha ancora una voce: conta come fissa, ma la copertura è una stima. */
  da_classificare?: number;
};
export const cent = (n: unknown) => Math.round(Number(n) * 100);
export function copertura(m: MeseCE, percentuale: number) {
  const ricavi = cent(m.ricavi),
    variabili = cent(m.costi_var),
    fissi = cent(m.costi_fissi);
  const margine = ricavi - variabili;
  const assorbito = Math.round((Math.max(0, ricavi) * percentuale) / 100);
  return {
    ricavi,
    margine,
    fissi,
    assorbito,
    differenza: fissi - assorbito,
    dopoStandard: margine - assorbito,
    risultato: margine - fissi,
    percentuale: fissi > 0 ? (100 * margine) / fissi : null,
  };
}

// Non ricostruire il dovuto dall'imponibile. Rate e piano condividono la fonte di Tesoreria.
export function residuiPerCosto(movimenti: ForecastMovement[]) {
  const result = new Map<
    string,
    { cents: number; stima: boolean; rate: number }
  >();
  const seen = new Set<string>();
  for (const m of movimenti) {
    if (!m.costId || m.direction !== "out" || seen.has(m.id)) continue;
    seen.add(m.id);
    const r = result.get(m.costId) ?? { cents: 0, stima: false, rate: 0 };
    if (m.possibleDuplicate || m.estimated || !m.date || m.cents < 0)
      r.stima = true;
    if (!m.possibleDuplicate) {
      r.cents += m.cents;
      r.rate++;
    }
    result.set(m.costId, r);
  }
  return result;
}

export function controlloCosto(c: CostoVerifica, oggi: string) {
  const netto = cent(c.amount);
  const avvisi: string[] = [];
  const magazzino = cent(c.quota_magazzino ?? 0);
  const quote = Array.isArray(c.allocations) ? c.allocations : [];
  const esplicite =
    quote.length > 0 &&
    quote.every(
      (q) => q?.importo != null && Number.isFinite(Number(q.importo)),
    );
  const pct = quote.reduce((s, q) => s + Number(q?.pct ?? 0), 0);
  const daPercentuali = Math.round((netto * pct) / 100);
  const diretto = esplicite
    ? quote.reduce((s, q) => s + cent(q.importo), 0)
    : quote.length
      ? daPercentuali
      : c.order_id
        ? netto - magazzino
        : 0;
  if (esplicite && pct > 0 && Math.abs(daPercentuali - diretto) > 1)
    avvisi.push("Importi e percentuali discordanti");
  const invalida =
    !Number.isSafeInteger(diretto) ||
    !Number.isSafeInteger(magazzino) ||
    magazzino < 0 ||
    pct > 100.00001 ||
    quote.some((q) => !q?.order_id || q.pct < 0 || q.importo < 0) ||
    (netto >= 0 && (diretto < 0 || diretto + magazzino > netto));
  if (invalida) avvisi.push("Riparto da correggere");
  const parti = partiPerCategoria({ ...c, amount: netto / 100 });
  if (parti.length > 1 && (quote.length || magazzino))
    avvisi.push("Verifica conti per destinazione");
  const data =
    c.mese_competenza ||
    c.documento_data ||
    c.fattura?.data_fattura ||
    c.due_date;
  const dataStimata =
    !c.mese_competenza && !c.documento_data && !c.fattura?.data_fattura;
  if (dataStimata) avvisi.push("Competenza stimata dalla scadenza");
  if (!c.due_date || c.due_date === "9999-12-31")
    avvisi.push("Scadenza assente");
  else if (+c.due_date.slice(0, 4) > +oggi.slice(0, 4) + 10)
    avvisi.push("Anno scadenza da verificare");
  if (c.is_paid && !c.paid_date) avvisi.push("Saldo senza data");
  const iva =
    c.vat_rate == null ||
    c.vat_rate === "" ||
    !Number.isFinite(Number(c.vat_rate))
      ? null
      : Math.round((netto * Number(c.vat_rate)) / 100);
  const imposta = c.fattura?.iva_totale;
  const ivaDocumento = imposta == null ? null : cent(imposta);
  if (ivaDocumento == null && iva === null) avvisi.push("IVA da verificare");
  if (ivaDocumento != null && iva != null && ivaDocumento !== iva)
    avvisi.push("IVA documento diversa dalla stima");
  const detraibilita = c.fattura?.detraibilita_percentuale;
  const nonRecuperabile =
    detraibilita == null || ivaDocumento == null
      ? null
      : Math.round((ivaDocumento * (100 - Number(detraibilita))) / 100);
  if (nonRecuperabile) avvisi.push("Verifica IVA non recuperabile");
  if (!c.category && !parti.some((p) => p.categoria))
    avvisi.push("Conto mancante");
  const residuo = invalida ? netto : netto - diretto - magazzino;
  const tipo = destinazioneCosto(c);
  const struttura =
    tipo === "struttura" &&
    c.cost_type === "fixed" &&
    !!c.category &&
    parti.length === 1
      ? residuo
      : 0;
  const altre = tipo === "gia_contato" ? residuo : 0;
  const daAttribuire = residuo - struttura - altre;
  if (daAttribuire) avvisi.push("Destinazione da verificare");
  return {
    c,
    netto,
    iva: ivaDocumento ?? iva,
    ivaDocumento,
    nonRecuperabile,
    parti,
    data,
    dataStimata,
    avvisi,
    diretto: invalida ? 0 : diretto,
    magazzino: invalida ? 0 : magazzino,
    struttura,
    altre,
    daAttribuire,
  };
}

export function avvisiCassa(
  saldo: number | null,
  minimo: number | null,
  giorno: string | null,
  scaduti: number,
  senzaData: number,
) {
  const a: string[] = [];
  if (saldo == null)
    a.push("Saldo iniziale assente. Verifica i conti in Tesoreria.");
  if (minimo != null && minimo < 0)
    a.push(
      "Liquidità negativa prevista il " +
        (giorno?.split("-").reverse().join("/") ?? "giorno da verificare") +
        ". Controlla le uscite e le date di incasso.",
    );
  if (scaduti)
    a.push(
      scaduti +
        " uscite scadute. Verifica prima gli addebiti già presenti in banca.",
    );
  if (senzaData)
    a.push(senzaData + " movimenti senza data esclusi dalla curva.");
  return a;
}
