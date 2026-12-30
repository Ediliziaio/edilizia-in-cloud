import { supabase } from "@/integrations/supabase/client";
import { filtroMetodo } from "./metodoScadenza";
import type { Scadenza, ScadenzarioFilters } from "@/hooks/useScadenzario";

export const scadenzaDaFonte = (s: Pick<Scadenza, "auto_source">) =>
  s.auto_source === "fonte_costo" || s.auto_source === "fonte_commessa" || s.auto_source === "fonte_fattura" || s.auto_source === "fonte_fattura_importata";

/** La riga viene da una fattura ricevuta che nessuno ha ancora registrato a costo (30/11/2026). */
export const scadenzaDaFatturaDaRegistrare = (s: Pick<Scadenza, "auto_source" | "fattura_ricevuta_id">) =>
  s.auto_source === "fonte_fattura" && !!s.fattura_ricevuta_id;

export function linkFonteScadenza(s: Pick<Scadenza, "auto_source" | "cost_id" | "order_id" | "fattura_ricevuta_id"> & Partial<Pick<Scadenza, "invoice_id">>) {
  if (s.auto_source === "fonte_fattura_importata" && s.invoice_id) return `/azienda/documenti/importata/${encodeURIComponent(s.invoice_id)}`;
  if (s.auto_source === "fonte_costo" && s.cost_id) return `/azienda/costi?costo=${encodeURIComponent(s.cost_id)}`;
  if (s.auto_source === "fonte_commessa" && s.order_id) return `/azienda/ordini/${s.order_id}`;
  if (scadenzaDaFatturaDaRegistrare(s)) {
    return `/azienda/documenti/fatture-ricevute?fattura=${encodeURIComponent(s.fattura_ricevuta_id!)}`;
  }
  return null;
}

/** La fattura emessa dal programma da cui nasce la scadenza: si incassa da lì, una volta sola. */
export const fatturaDellaScadenza = (s: Pick<Scadenza, "direction" | "notes">) =>
  s.direction === "entrata" ? s.notes?.match(/\[DOC:([0-9a-f-]{36})\]/i)?.[1] ?? null : null;

/** `conteggio: false` salta il count esatto: chi legge solo le righe non lo usa e ogni conteggio costa una lettura in più. */
export function queryFontiScadenzario(companyId: string, opzioni: { periodo?: Pick<ScadenzarioFilters, "dateFrom" | "dateTo" | "soloSenzaData" | "includiSenzaData">; search?: string | null; conteggio?: boolean; cartella?: string | null } = {}) {
  const cerca = opzioni.search?.trim();
  if (cerca) return supabase.rpc("scadenzario_ricerca_documenti", {
    p_company_id: companyId, p_cerca: cerca, ...(opzioni.cartella ? {p_cartella: opzioni.cartella} : {}),
  }, opzioni.conteggio === false ? undefined : { count: "exact" });
  if (opzioni.cartella) return supabase.rpc("scadenzario_fonti_cartella",
    { p_company_id: companyId, p_cartella: opzioni.cartella },
    opzioni.conteggio === false ? undefined : { count: "exact" });
  const periodo = opzioni.periodo;
  if (periodo?.dateFrom && periodo.dateTo && !periodo.soloSenzaData && !periodo.includiSenzaData) {
    return supabase.rpc("scadenzario_periodo",
      { p_company_id: companyId, p_dal: periodo.dateFrom, p_al: periodo.dateTo },
      opzioni.conteggio === false ? undefined : { count: "exact" });
  }
  return supabase.rpc("scadenzario_fonti", { p_company_id: companyId }, opzioni.conteggio === false ? undefined : { count: "exact" });
}

/** Tetto agli id esclusi nell'URL. */
export const MAX_ID_ESCLUSI = 200;

/** Lista e CSV devono applicare gli stessi filtri, anche alle fonti senza data. */
export function filtraScadenzario<Q>(query: Q, f: ScadenzarioFilters): Q {
  // Mantiene il tipo della select (che può includere relazioni diverse).
  interface Filtrabile {
    eq(k: string, v: string): Filtrabile; neq(k: string, v: string): Filtrabile;
    in(k: string, v: string[]): Filtrabile; is(k: string, v: null): Filtrabile;
    lt(k: string, v: string): Filtrabile; gte(k: string, v: number): Filtrabile; lte(k: string, v: number): Filtrabile; ilike(k: string, v: string): Filtrabile;
    or(v: string): Filtrabile; not(k: string, op: string, v: string): Filtrabile;
  }
  let q = query as unknown as Filtrabile;
  // La ricerca è già applicata alla fonte, inclusi i documenti collegati.
  if (f.direction) q = q.eq("direction", f.direction);
  q = f.status ? q.eq("status", f.status) : q.neq("status", "annullata");
  if (f.soloAperte || f.soloScadute || f.soloSenzaData) q = q.in("status", ["da_pagare", "parziale"]);
  if (f.soloSenzaData) q = q.is("due_date", null);
  else {
    const dates = [f.dateFrom ? `due_date.gte.${f.dateFrom}` : "", f.dateTo ? `due_date.lte.${f.dateTo}` : ""].filter(Boolean);
    const groups: string[] = [];
    if (dates.length) groups.push(f.includiSenzaData ? `or(and(${dates.join(",")}),due_date.is.null)` : `and(${dates.join(",")})`);
    if (f.metodo) groups.push(`or(${filtroMetodo(f.metodo)})`);
    if (groups.length) q = q.or(`and(${groups.join(",")})`);
  }
  if (f.soloSenzaData && f.metodo) q = q.or(filtroMetodo(f.metodo));
  if (f.soloScadute) q = q.lt("due_date", new Date().toLocaleDateString("en-CA"));
  // Coperte da assegni non ancora scaduti: oltre il tetto non si filtra (meglio una riga di troppo che un URL rotto).
  if (f.escludiIds?.length && f.escludiIds.length <= MAX_ID_ESCLUSI) q = q.not("id", "in", `(${f.escludiIds.map((id) => `"${id.replace(/"/g, "")}"`).join(",")})`);
  if (f.tipo) q = q.eq("tipo", f.tipo);
  if (f.importoMin != null && Number.isFinite(f.importoMin)) q = q.gte("amount", f.importoMin);
  if (f.importoMax != null && Number.isFinite(f.importoMax)) q = q.lte("amount", f.importoMax);
  if (f.soloConNote) q = q.neq("notes", "");
  if (f.soloConDocumento) q = q.or("invoice_id.not.is.null,cost_id.not.is.null");
  if (f.supplierId) q = q.eq("supplier_id", f.supplierId);
  if (f.orderId) q = f.orderCostIds?.length
    ? q.or(`order_id.eq.${f.orderId},cost_id.in.(${f.orderCostIds.join(",")})`)
    : q.eq("order_id", f.orderId);
  return q as unknown as Q;
}

/** Tetto agli id nell'URL: se i costi ripartiti sono di più si usano i primi 150 (per id) e l'interfaccia avvisa che l'elenco è parziale. */
export const MAX_COSTI_RIPARTITI = 150;

/** I costi ripartiti il cui piano (allocations) comprende la commessa: le loro rate non hanno order_id = commessa. */
export async function costiDellaCommessa(companyId: string, orderId: string): Promise<{ ids: string[]; troncato: boolean }> {
  const { data, error } = await supabase.from("company_costs").select("id").eq("company_id", companyId)
    .contains("allocations", JSON.stringify([{ order_id: orderId }]) as never).order("id").limit(MAX_COSTI_RIPARTITI + 1);
  if (error) throw error;
  const ids = (data ?? []).map(r => r.id);
  return { ids: ids.slice(0, MAX_COSTI_RIPARTITI), troncato: ids.length > MAX_COSTI_RIPARTITI };
}
