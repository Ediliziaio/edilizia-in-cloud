import { errResult, okResult, type ToolCtx, type ToolDef } from "../shared/types.ts";

export const apriFattureClienteDef: Omit<ToolDef, "handler"> = {
  name: "apri_fatture_cliente",
  description: "Cerca fatture emesse per nome cliente o numero e restituisce i link al dettaglio riservato nell’app. Usa quando chi scrive chiede di vedere, aprire o ricevere le fatture di un cliente. Riporta i link del risultato, senza crearne altri. Non invia nulla al cliente.",
  parameters: {
    type: "object",
    properties: { ricerca: { type: "string", maxLength: 100, description: "Nome del cliente o numero della fattura." } },
    required: ["ricerca"],
    additionalProperties: false,
  },
  requires_grants: ["fatture.read"],
};

type InvoiceReaderContext=Pick<ToolCtx,"user_id"|"kind"|"company_id">&{supabase:{rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>}};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const nullableText=(v:unknown):v is string|null=>typeof v==="string"||v===null;
export async function apriFattureCliente(ctx: InvoiceReaderContext, args: Record<string, unknown>) {
  if (!ctx.user_id || !["admin", "ufficio"].includes(ctx.kind)) {
    return errResult("fatture_non_autorizzate", "Può vedere le fatture chi ha accesso ai Documenti fiscali.");
  }
  const ricerca = typeof args.ricerca === "string" ? args.ricerca.replace(/[%,()*"\\]/g, " ").replace(/\s+/g, " ").trim() : "";
  if (ricerca.length < 2 || ricerca.length > 100) return errResult("fattura_da_identificare", "Scrivimi il nome del cliente o il numero della fattura.");
  const { data, error } = await ctx.supabase.rpc("authorization_billing_whatsapp_invoices",{
    _company:ctx.company_id,_actor:ctx.user_id,_search:ricerca,
  });
  if (error || !record(data) || data.actor!==ctx.user_id || data.company!==ctx.company_id || !Array.isArray(data.invoices)||data.invoices.length>6) return errResult("fatture_non_leggibili", "Non riesco a leggere le fatture ora. Le trovi in Documenti fiscali.");
  const base = (Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com").replace(/\/$/, "");
  interface InvoiceLink {id:string;origine:string;numero:string|null;elenco_cliente:string|null;data_emissione:string|null;stato:string|null}
  const righe:InvoiceLink[]=[];
  const ids=new Set<string>();
  for(const row of data.invoices){
    if(!record(row)||typeof row.id!=="string"||ids.has(row.id)||!['nativa','importata'].includes(String(row.origine))||!nullableText(row.numero)||!nullableText(row.elenco_cliente)||!nullableText(row.data_emissione)||!nullableText(row.stato)) return errResult("fatture_non_leggibili", "Non riesco a leggere le fatture ora. Le trovi in Documenti fiscali.");
    ids.add(row.id);righe.push({id:row.id,origine:String(row.origine),numero:row.numero,elenco_cliente:row.elenco_cliente,data_emissione:row.data_emissione,stato:row.stato});
  }
  const fatture = righe.slice(0, 5).map(f => ({
    numero: f.numero, cliente: f.elenco_cliente, data: f.data_emissione, stato: f.stato,
    link: base + (f.origine === "importata" ? `/azienda/documenti/importata/${f.id}` : `/azienda/documenti/${f.id}/dettaglio`),
  }));
  return okResult({ fatture, altri_risultati: righe.length > 5 },
    fatture.length ? "I link si aprono con l’accesso al gestionale." : "Non ho trovato fatture emesse per questa ricerca.");
}
