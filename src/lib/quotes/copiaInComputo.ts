import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import {
  bozzaVuota,
  voceVuota,
  leggiBozzaComputo,
  arrotondaDecimale,
  calcolaVoce,
} from "@/lib/computo/editorNativo";
import { totaleElencoComputo } from "@/lib/computo/economiaComputo";
import { salvaComputoCloud } from "@/lib/computo/cloudComputo";
import { percorsoComputoNativo } from "@/lib/computo/percorsiComputo";

type Testata = Pick<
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
type Riga = Pick<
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
function incompatibile(): never {
  throw new Error(
    "Copia interrotta. Le condizioni o gli importi non sono riproducibili nel computo. L'originale resta invariato.",
  );
}

export function daStorico(q: Testata, righe: Riga[]) {
  const iva = righe[0]?.vat_rate;
  if (
    !righe.length ||
    (q.prezzo_manuale != null &&
      q.prezzo_manuale !==
        arrotondaDecimale((q.total ?? 0) - (q.vat_amount ?? 0))) ||
    iva == null ||
    iva < 0 ||
    iva > 100 ||
    q.total == null ||
    q.vat_amount == null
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
  b.ivaModalita = "applicata";
  b.ivaAliquota = String(iva);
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
  b.voci = righe.map((r) => {
    const sconto = r.discount_percent ?? 0;
    if (
      r.company_id !== q.company_id ||
      r.quote_id !== q.id ||
      r.mostra_nel_pdf === false ||
      r.vat_rate !== iva ||
      !r.quantity ||
      !r.unit_price ||
      !r.unit_of_measure ||
      sconto < 0 ||
      sconto >= 100
    )
      incompatibile();
    const v = {
      ...voceVuota(),
      descrizione: [r.name, r.description].filter(Boolean).join("\n"),
      unita: r.unit_of_measure,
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
  const bozza = leggiBozzaComputo(JSON.stringify(b));
  const totale = totaleElencoComputo(bozza);
  if (
    totale !== arrotondaDecimale(q.total) ||
    arrotondaDecimale(((totale - q.vat_amount) * iva) / 100) !==
      arrotondaDecimale(q.vat_amount)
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
      "id,company_id,title,client_name,client_company,client_email,client_phone,indirizzo_lavori,contact_id,customer_id,client_tipo,client_fiscal_code,client_vat_number,terms_and_conditions,discount_percent,discount_amount,prezzo_manuale,total,vat_amount,quote_number,quote_items(company_id,quote_id,name,description,quantity,unit_price,unit_of_measure,discount_percent,vat_rate,is_optional,mostra_nel_pdf,line_total),conteggio:quote_items(count)",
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
