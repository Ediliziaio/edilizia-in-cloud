import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import {
  bozzaVuota,
  voceVuota,
  leggiBozzaComputo,
  arrotondaDecimale,
  calcolaVoce,
  type VoceEditor,
} from "@/lib/computo/editorNativo";
import { totaleElencoComputo } from "@/lib/computo/economiaComputo";
import { calcolaIvaComputo } from "@/lib/computo/ivaComputo";
import { salvaComputoCloud } from "@/lib/computo/cloudComputo";
import { percorsoComputoNativo } from "@/lib/computo/percorsiComputo";

export type TestataStorica = Pick<
  Tables<"quotes">,
  | "id"
  | "company_id"
  | "title"
  | "client_name"
  | "client_company"
  | "client_email"
  | "client_phone"
  | "indirizzo_lavori"
  | "contact_id"
  | "customer_id"
  | "client_tipo"
  | "client_fiscal_code"
  | "client_vat_number"
  | "terms_and_conditions"
  | "discount_percent"
  | "discount_amount"
  | "prezzo_manuale"
  | "total"
  | "vat_amount"
  | "quote_number"
>;
export type RigaStorica = Pick<
  Tables<"quote_items">,
  | "company_id"
  | "quote_id"
  | "name"
  | "description"
  | "quantity"
  | "unit_price"
  | "unit_of_measure"
  | "discount_percent"
  | "vat_rate"
  | "is_optional"
  | "mostra_nel_pdf"
  | "line_total"
>;
export const CAMPI_STORICO =
  "id,company_id,title,client_name,client_company,client_email,client_phone,indirizzo_lavori,contact_id,customer_id,client_tipo,client_fiscal_code,client_vat_number,terms_and_conditions,discount_percent,discount_amount,prezzo_manuale,total,vat_amount,quote_number,quote_items(company_id,quote_id,name,description,quantity,unit_price,unit_of_measure,discount_percent,vat_rate,is_optional,mostra_nel_pdf,line_total),conteggio:quote_items(count)";

export class ImportiNonRiproducibili extends Error {
  constructor() {
    super(
    "Copia interrotta. Le condizioni o gli importi non sono riproducibili nel computo. L'originale resta invariato.",
    );
  }
}
function incompatibile(): never {
  throw new ImportiNonRiproducibili();
}

/** Importato o scritto senza voci: una voce a corpo con l'importo, se l'aliquota si ricava dal totale. */
function righeDalTotale(q: TestataStorica): RigaStorica[] {
  const netto = arrotondaDecimale((q.total ?? 0) - (q.vat_amount ?? 0));
  if (!q.total) return [];
  const iva = [22, 10, 4, 5, 0].find((a) => arrotondaDecimale((netto * a) / 100) === arrotondaDecimale(q.vat_amount ?? 0));
  if (iva == null || netto <= 0) incompatibile();
  // Il netto è già scontato: lo sconto della testata non si applica due volte.
  const pieno = q.discount_percent && !q.prezzo_manuale ? netto / (1 - q.discount_percent / 100) : netto + (q.prezzo_manuale ? 0 : q.discount_amount ?? 0);
  return [{
    company_id: q.company_id, quote_id: q.id, name: q.title?.trim() || "Lavori come da preventivo", description: null,
    quantity: 1, unit_price: arrotondaDecimale(pieno), unit_of_measure: "a corpo", discount_percent: 0, vat_rate: iva,
    is_optional: false, mostra_nel_pdf: true, line_total: arrotondaDecimale(pieno),
  }];
}

export function daStorico(q: TestataStorica, righe: RigaStorica[]) {
  if (q.total == null || q.vat_amount == null) incompatibile();
  const senzaVoci = !righe.length;
  if (senzaVoci) righe = righeDalTotale(q);
  // Decidono le voci che costano: titoli e voci a zero non dicono l'IVA del preventivo.
  const conPrezzo = righe.filter((r) => r.line_total);
  const iva = (conPrezzo[0] ?? righe[0])?.vat_rate ?? 22;
  const netto = arrotondaDecimale(q.total - q.vat_amount);
  if (
    q.prezzo_manuale &&
    q.prezzo_manuale !== netto &&
    arrotondaDecimale(q.prezzo_manuale * (1 - (q.discount_percent ?? 0) / 100)) !== netto
  )
    incompatibile();
  const b = bozzaVuota();
  b.titolo = (q.title || "Preventivo").slice(0, 152) + " (copia)";
  b.committente = q.client_company || q.client_name || "";
  b.clienteId = q.contact_id ?? "";
  b.clienteAnagraficaId = q.customer_id ?? "";
  b.clienteEmail = q.client_email ?? "";
  b.clienteTelefono = q.client_phone ?? "";
  b.clienteTipo =
    q.client_tipo === "azienda" || q.client_tipo === "pa"
      ? q.client_tipo
      : "privato";
  b.clienteCodiceFiscale = q.client_fiscal_code ?? "";
  b.clientePartitaIva = q.client_vat_number ?? "";
  b.indirizzo = q.indirizzo_lavori ?? "";
  b.condizioni = q.terms_and_conditions ?? "";
  // Una stima senza voci e senza IVA (Silvio, importati) non vuol dire «IVA 0%»: la sceglie chi la completa.
  b.ivaModalita = senzaVoci && !q.vat_amount ? "da-definire" : "applicata";
  b.ivaAliquota = String(senzaVoci && !q.vat_amount ? 22 : iva);
  if (q.discount_percent)
    b.sconto = {
      tipo: "percentuale",
      valore: String(q.discount_percent),
      descrizione: "",
    };
  else if (q.discount_amount)
    b.sconto = {
      tipo: "importo",
      valore: String(q.discount_amount),
      descrizione: "",
    };
  b.voci = righe.map((r): VoceEditor => {
    const sconto = r.discount_percent ?? 0;
    if (
      r.company_id !== q.company_id ||
      r.quote_id !== q.id ||
      r.mostra_nel_pdf === false ||
      r.quantity == null ||
      r.unit_price == null ||
      (r.vat_rate ?? iva) < 0 ||
      (r.vat_rate ?? iva) > 100 ||
      sconto < 0 ||
      sconto > 100
    )
      incompatibile();
    const v = {
      ...voceVuota(),
      descrizione: [r.name, r.description].filter(Boolean).join("\n"),
      unita: r.unit_of_measure || "cad",
      iva: r.line_total && r.vat_rate != null && r.vat_rate !== iva ? String(r.vat_rate) : undefined,
      quantita: String(Math.abs(r.quantity)),
      prezzo: String(
        Number((Math.abs(r.unit_price) * (1 - sconto / 100)).toFixed(6)),
      ),
      detrazione: r.quantity * r.unit_price < 0,
      opzionale: !!r.is_optional,
      fonte: "Preventivo " + q.quote_number,
    };
    const c = calcolaVoce(v);
    if (
      c.errori.length ||
      c.importo == null ||
      r.line_total == null ||
      c.importo !== arrotondaDecimale(r.line_total)
    )
      incompatibile();
    return v;
  });
  // Prezzo scritto a mano: le voci restano ai loro prezzi e la differenza si legge.
  if (q.prezzo_manuale) {
    const somma = arrotondaDecimale(b.voci.reduce((s, v) => s + (v.opzionale ? 0 : calcolaVoce(v).importo ?? 0), 0));
    const differenza = arrotondaDecimale(somma - netto);
    b.sconto = differenza > 0
      ? { tipo: "importo", valore: String(differenza), descrizione: "Prezzo concordato" }
      : { tipo: "nessuno", valore: "", descrizione: "" };
    if (differenza < 0)
      b.voci.push({ ...voceVuota(), descrizione: "Adeguamento al prezzo concordato", unita: "a corpo", quantita: "1", prezzo: String(-differenza) });
  }
  else if (q.discount_percent) {
    // Il preventivo arrotonda il netto, il computo lo sconto: sul mezzo centesimo differiscono. Vince il preventivo.
    const somma = arrotondaDecimale(b.voci.reduce((s, v) => s + (v.opzionale ? 0 : calcolaVoce(v).importo ?? 0), 0));
    const sconto = arrotondaDecimale(somma - netto);
    if (sconto !== arrotondaDecimale((somma * q.discount_percent) / 100) && Math.abs(sconto - (somma * q.discount_percent) / 100) < 0.011)
      b.sconto = { tipo: "importo", valore: String(sconto), descrizione: "" };
  }
  const bozza = leggiBozzaComputo(JSON.stringify(b));
  // Un preventivo ancora vuoto si apre vuoto.
  if (!bozza.voci.length && !q.total) return bozza;
  // A zero euro ogni voce è in omaggio: il totale resta zero.
  const totale = totaleElencoComputo(bozza);
  if (
    totale !== arrotondaDecimale(q.total) ||
    (calcolaIvaComputo(netto, bozza).iva ?? 0) !== arrotondaDecimale(q.vat_amount)
  )
    incompatibile();
  return bozza;
}

const inCorso = new Map<string, Promise<string>>();
export async function copiaInComputo(id: string, azienda: string) {
  const key = azienda + "/" + id;
  const attiva = inCorso.get(key);
  if (attiva) return attiva;
  if (
    !window.confirm(
      "Creare un computo con cliente, voci, prezzi netti e sconto? Allegati, analisi costi e piano di pagamento restano sul preventivo storico. Verifica le condizioni prima di inviare.",
    )
  )
    return null;
  const richiesta = converti(id, azienda).finally(() => inCorso.delete(key));
  inCorso.set(key, richiesta);
  return richiesta;
}
async function converti(id: string, azienda: string) {
  const { data: q, error } = await supabase
    .from("quotes")
    .select(
      CAMPI_STORICO,
    )
    .eq("company_id", azienda)
    .eq("id", id)
    .is("deleted_at", null)
    .order("sort_order", { referencedTable: "quote_items" })
    .single();
  if (
    error ||
    !q ||
    q.company_id !== azienda ||
    q.id !== id ||
    q.conteggio[0]?.count !== q.quote_items.length
  )
    throw new Error("Impossibile leggere il preventivo completo.");
  const bozza = daStorico(q, q.quote_items);
  const copia = await salvaComputoCloud(
    azienda,
    crypto.randomUUID(),
    "",
    bozza,
    0,
  );
  return percorsoComputoNativo(copia.id);
}
