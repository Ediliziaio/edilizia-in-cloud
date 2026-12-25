import { supabase } from "@/integrations/supabase/client";
import type { Scadenza } from "@/hooks/useScadenzario";
import { quoteDelCosto } from "@/lib/fatturazione/ripartizioneFattura";
import { readAllPages } from "@/lib/personale/readAllPages";
import { notaLeggibile } from "./dettaglioScadenza";

export const commesseScadenza = (s: Pick<Scadenza, "commesse" | "orders">) =>
  s.commesse?.map(c => c.nome && c.nome !== c.codice ? `${c.nome} · ${c.codice}` : c.codice).join(" · ") || s.orders?.order_code || "";

/** Le commesse del costo valgono anche sulle rate che non hanno order_id. Mai una richiesta per riga. */
export async function completaCommesseScadenze(companyId: string, righe: Scadenza[], signal?: AbortSignal): Promise<Scadenza[]> {
  const nomi = new Map(righe.flatMap(s => s.order_id && s.orders
    ? [[s.order_id, s.orders.description?.trim() || s.orders.indirizzo_lavori?.trim() || null] as const] : []));
  const codici = new Map(righe.flatMap(s => s.order_id && s.orders?.order_code ? [[s.order_id, s.orders.order_code] as const] : []));
  const ids = (s: Scadenza) => {
    const quote = quoteDelCosto(s.company_costs);
    return [...new Set(quote.length ? quote.map(q => q.order_id) : s.order_id ? [s.order_id] : [])];
  };
  const mancanti = [...new Set(righe.flatMap(ids))].filter(id => !codici.has(id));
  for (let i = 0; i < mancanti.length; i += 100) {
    const ordini = await readAllPages((from, to) => {
      signal?.throwIfAborted();
      const page = supabase.from("orders").select("id, order_code, description, indirizzo_lavori")
      .eq("company_id", companyId).in("id", mancanti.slice(i, i + 100)).order("id").range(from, to);
      return signal ? page.abortSignal(signal) : page;
    });
    for (const o of ordini) {
      if (o.order_code) codici.set(o.id, o.order_code);
      nomi.set(o.id, o.description?.trim() || o.indirizzo_lavori?.trim() || null);
    }
  }
  return righe.map(s => ({ ...s, commesse: ids(s).map(id => ({ id, nome: nomi.get(id), codice: codici.get(id) || "Commessa non disponibile" })) }));
}

/** Note della scadenza, del costo e delle fatture ricevute, incluse le fatture che condividono il costo. */
export async function noteFattureScadenze(companyId: string, righe: Scadenza[]): Promise<Map<string, string>> {
  const costi = [...new Set(righe.map(s => s.cost_id).filter((id): id is string => !!id))];
  const perCosto = new Map<string, string[]>();
  for (let i = 0; i < costi.length; i += 100) {
    const ricevute = await readAllPages((from, to) => supabase.from("fatture_ricevute").select("id, company_cost_id, numero_fattura, note_interne")
      .eq("company_id", companyId).in("company_cost_id", costi.slice(i, i + 100)).order("id").range(from, to));
    for (const f of ricevute) {
      const nota = notaLeggibile(f.note_interne);
      if (f.company_cost_id && nota) perCosto.set(f.company_cost_id, [...(perCosto.get(f.company_cost_id) ?? []), `Fatt. ${f.numero_fattura || "senza numero"}: ${nota}`]);
    }
  }
  return new Map(righe.map(s => [s.id, [...new Set([notaLeggibile(s.notes), notaLeggibile(s.company_costs?.notes), ...(perCosto.get(s.cost_id ?? "") ?? [])].filter(Boolean))].join(" | ")]));
}

/**
 * Per l'esportazione (28/11/2026): numero della fattura ricevuta del costo e nome del cantiere di
 * ogni commessa. Il numero sta in fatture_ricevute per circa 3 costi su 4; documento_riferimento
 * del costo solo per 1 su 14. Tre letture a blocchi di 100, mai una per riga.
 */
export async function completaPerEsportazione(companyId: string, righe: Scadenza[]): Promise<Scadenza[]> {
  const costi = [...new Set(righe.map(s => s.cost_id).filter((id): id is string => !!id))];
  const numeri = new Map<string, string[]>();
  for (let i = 0; i < costi.length; i += 100) {
    const ricevute = await readAllPages((from, to) => supabase.from("fatture_ricevute").select("id, company_cost_id, numero_fattura")
      .eq("company_id", companyId).in("company_cost_id", costi.slice(i, i + 100)).order("id").range(from, to));
    for (const f of ricevute) {
      if (f.company_cost_id && f.numero_fattura) numeri.set(f.company_cost_id, [...new Set([...(numeri.get(f.company_cost_id) ?? []), f.numero_fattura])]);
    }
  }
  // Le fatture non ancora registrate non hanno un costo: numero e fornitore si leggono dalla fattura stessa (22/12/2026).
  const fatture = [...new Set(righe.map(s => s.cost_id ? null : s.fattura_ricevuta_id).filter((id): id is string => !!id))];
  const daFattura = new Map<string, { numero: string | null; fornitore: string | null }>();
  for (let i = 0; i < fatture.length; i += 100) {
    const ricevute = await readAllPages((from, to) => supabase.from("fatture_ricevute").select("id, numero_fattura, cedente_ragione_sociale")
      .eq("company_id", companyId).in("id", fatture.slice(i, i + 100)).order("id").range(from, to));
    for (const f of ricevute) daFattura.set(f.id, { numero: f.numero_fattura, fornitore: f.cedente_ragione_sociale });
  }
  const ordini = [...new Set(righe.flatMap(s => s.commesse?.filter(c => c.nome === undefined).map(c => c.id) ?? []))];
  const nomi = new Map<string, string>();
  for (let i = 0; i < ordini.length; i += 100) {
    const righeOrdini = await readAllPages((from, to) => supabase.from("orders").select("id, description, indirizzo_lavori")
      .eq("company_id", companyId).in("id", ordini.slice(i, i + 100)).order("id").range(from, to));
    for (const o of righeOrdini) { const nome = (o.description || o.indirizzo_lavori || "").trim(); if (nome) nomi.set(o.id, nome); }
  }
  return righe.map(s => ({
    ...s,
    commesse: s.commesse?.map(c => ({ ...c, nome: c.nome ?? nomi.get(c.id) ?? null })),
    numero_fattura_ricevuta: s.cost_id ? (numeri.get(s.cost_id) ?? []).join(", ") || null : daFattura.get(s.fattura_ricevuta_id ?? "")?.numero ?? null,
    fornitore_fattura: s.cost_id ? null : daFattura.get(s.fattura_ricevuta_id ?? "")?.fornitore ?? null,
  }));
}
