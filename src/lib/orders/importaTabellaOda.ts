import { numeroListino, tabellaDaFile } from "@/lib/subappaltatori/importaListinoDitta";
import { ACCEPT_DOCUMENTI_DDT, erroreDocumento } from "@/lib/ddt/preparaDocumento";
import { economiaOda } from "./economiaOda";
import { dataLetta } from "../../../supabase/functions/_shared/estrazioneOrdineFornitore";
import type { OrdineFornitoreLetto } from "./letturaOdaDocumento";

export const ACCEPT_DOCUMENTI_ODA = `${ACCEPT_DOCUMENTI_DDT},.xlsx,.xlsm,.csv,.tsv`;
export const tabellareOda = (file: Pick<File, "name">) => /\.(xlsx|xlsm|csv|tsv)$/i.test(file.name);
export function erroreDocumentoOda(file: File): string | null {
  if (!tabellareOda(file)) return /\.xls$/i.test(file.name) ? "Salva il file XLS come XLSX o CSV e riprova." : erroreDocumento(file);
  return !file.size ? "Il file è vuoto." : file.size > 18 * 1024 * 1024 ? "Il file supera 18 MB." : null;
}
const text = (x: unknown) => String(x ?? "").trim();
const key = (x: unknown) => text(x).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/**
 * Lo sconto come lo scrivono i fornitori: 10, «10%», «50+10», «50%+10%+5%» (uno dopo l'altro). `undefined` = c'è scritto
 * qualcosa che non si legge. Una cella Excel in formato percentuale arriva come 0,1: vale 10.
 */
export function scontoScritto(v: unknown): number | null | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? (v > 0 && v < 1 ? Math.round(v * 1e6) / 1e4 : v) : undefined;
  const scritto = text(v).replace(/\s/g, "");
  if (!scritto || scritto === "-") return null;
  const parti = scritto.split("+").map((p) => numeroListino(p.replace(/%$/, "")));
  if (parti.some((p) => p === null)) return undefined;
  if (parti.length === 1) return parti[0];
  if (parti.some((p) => p! < 0 || p! > 100)) return -1;
  return Math.round((1 - parti.reduce<number>((resto, p) => resto * (1 - p! / 100), 1)) * 1e6) / 1e4;
}
/** Tabella strutturata: nessuna chiamata AI, nessun prezzo ricavato da un totale ambiguo. */
export function ordineDaTabellaOda(table: unknown[][]): OrdineFornitoreLetto {
  let header = -1; let cols: Record<string, number> = {};
  for (let i = 0; i < Math.min(30, table.length); i++) {
    const cells = table[i].map(key);
    const find = (re: RegExp) => cells.findIndex(x => re.test(x));
    const candidate = { description: find(/descrizion|designaz|denominaz|^articolo$/), quantity: find(/quantit|^q\.?ta\.?$|^qty$/), price: find(/prezzo|unit price|costo unit/), amount: find(/^importo$|totale riga|line total/), unit: find(/^u\.?m\.?$|unita|^misura$/), code: find(/^codice$|^sku$|^cod\.?$/), vat: find(/^iva$|aliquota/), discount: find(/sconto.*%|^sconto$|discount percent/), fixed: find(/sconto.*(€|euro|fisso|importo)|discount amount/), supplier: find(/^fornitore$|ragione sociale/), vatid: find(/partita iva|p\.?iva/), number: find(/numero ordine|^ordine$|riferimento/), date: find(/^data$/), delivery: find(/consegna/), terms: find(/pagamento/)};
    if (candidate.description >= 0 && candidate.quantity >= 0 && (candidate.price >= 0 || candidate.amount >= 0)) { header = i; cols = candidate; break; }
  }
  if (header < 0) throw new Error("Servono colonne Descrizione, Quantità e Prezzo unitario (oppure Importo). Nessuna riga è stata importata.");
  const result: OrdineFornitoreLetto = { fornitore: { nome: null, partita_iva: null, codice_fiscale: null }, numero: null, data: null, consegna: null, pagamento: null, righe: [], imponibile: null, iva: null, totale: null, note: null, avvisi: [] };
  const metadata = new Map<string, Set<string>>();
  const skipped: number[] = [];
  for (let i = header + 1; i < table.length; i++) {
    const row = table[i]; const cell = (name: string) => cols[name] >= 0 ? row[cols[name]] : null;
    if (!row.some(x => text(x))) continue;
    const description = text(cell("description"));
    if (/^(totale|totale documento|totale ordine|imponibile|totale iva|iva)\s*:?$/i.test(description)) {
      const summary = numeroListino(cell("amount")) ?? numeroListino(cell("price"));
      const field = /imponibile/i.test(description) ? "imponibile" : /iva/i.test(description) ? "iva" : "totale";
      if (summary !== null && summary >= 0) {
        if (result[field] !== null && result[field] !== summary) throw new Error("Il file contiene riepiloghi economici diversi: separa gli ordini prima di importare.");
        result[field] = summary;
      } else skipped.push(i + 1);
      continue;
    }
    if (!description || /^sconto\s*:?$/i.test(description)) { skipped.push(i + 1); continue; }
    const fixedRead = numeroListino(cell("fixed"));
    const quantity = numeroListino(cell("quantity")); const amount = numeroListino(cell("amount"));
    let price = numeroListino(cell("price"));
    const letto = scontoScritto(cell("discount"));
    if (letto === undefined) result.avvisi.push(`Riga ${i + 1}: sconto «${text(cell("discount"))}» non letto, scrivilo a mano.`);
    const discount = letto ?? null;
    if (discount !== null && (discount < 0 || discount > 100) || fixedRead !== null && fixedRead < 0) throw new Error(`Sconto non valido alla riga ${i + 1}.`);
    let percent = discount ?? 0; let fixed = fixedRead ?? 0;
    if (price !== null && (percent > 0 || fixed > 0)) {
      const alreadyNet = /netto|scontato/.test(key(table[header][cols.price]));
      if (alreadyNet) { percent = 0; fixed = 0; }
    }
    if (price === null && amount !== null && quantity !== null && quantity > 0 && percent < 100) price = Math.round((amount + fixed) / (quantity * (1 - percent / 100)) * 10000) / 10000;
    if (quantity === null || quantity <= 0 || price === null || price < 0) result.avvisi.push(`Riga ${i + 1}: quantità o prezzo mancanti/non validi, verifica i campi.`);
    if (price !== null && quantity !== null && quantity > 0) {
      const net = economiaOda([{quantity,unit_price:price,vat_rate:0,discount_percent:percent,discount_fixed:fixed}]).imponibile;
      if (amount !== null && Math.abs(amount - net) > 0.02) result.avvisi.push(`Riga ${i + 1}: importo e quantità × prezzo meno sconti non coincidono.`);
    }
    const vat = numeroListino(cell("vat"));
    if (vat === null || vat < 0 || vat > 100) result.avvisi.push(`Riga ${i + 1}: aliquota IVA da verificare.`);
    result.righe.push({ descrizione: description, codice: text(cell("code")) || null, quantita: quantity !== null && quantity > 0 ? quantity : null, prezzo_unitario: price !== null && price >= 0 ? price : null, ...(cols.discount >= 0 ? {sconto_percentuale:percent} : {}), ...(cols.fixed >= 0 ? {sconto_fisso:fixed} : {}), unita: text(cell("unit")) || null, iva: vat !== null && vat >= 0 && vat <= 100 ? vat : null });
    for (const name of ["supplier", "vatid", "number", "date", "delivery", "terms"]) {
      const value = text(cell(name)); if (value) { if (!metadata.has(name)) metadata.set(name, new Set()); metadata.get(name)!.add(value); }
    }
  }
  if (!result.righe.length) throw new Error("Non sono state trovate righe d'ordine utilizzabili.");
  if (result.righe.length > 1000) throw new Error("Il documento supera 1.000 righe: dividilo in ordini distinti. Nessuna riga è stata importata.");
  for (const [name, values] of metadata) if (values.size > 1) throw new Error(`Il file contiene più valori per ${name}: separa gli ordini prima di importare.`);
  const single = (name: string) => [...(metadata.get(name) ?? [])][0] ?? null;
  result.fornitore.nome = single("supplier"); result.fornitore.partita_iva = single("vatid"); result.numero = single("number"); result.pagamento = single("terms");
  result.data = dataLetta(single("date")); result.consegna = dataLetta(single("delivery"));
  if (single("date") && !result.data || single("delivery") && !result.consegna) result.avvisi.push("Date non riconosciute: inseriscile nei campi prima di creare la bozza.");
  if (skipped.length) result.avvisi.push(`Righe riepilogative o senza descrizione escluse (${skipped.join(", ")}): verifica trasporto, sconti e totale sul file originale.`);
  return result;
}
export async function leggiTabellaOda(file: File): Promise<OrdineFornitoreLetto> {
  if (/\.(csv|tsv)$/i.test(file.name)) {
    const source = await file.text();
    const Papa=(await import('papaparse')).default;
    const parsed=Papa.parse<unknown[]>(source.replace(/^\uFEFF/,''),{skipEmptyLines:'greedy',...( /\.tsv$/i.test(file.name)?{delimiter:'\t'}:{} )});
    if(parsed.errors.length)throw new Error("CSV non valido: controlla delimitatori e virgolette. Nessuna riga è stata importata.");
    return ordineDaTabellaOda(parsed.data);

  }
  return ordineDaTabellaOda(await tabellaDaFile(file));
}
