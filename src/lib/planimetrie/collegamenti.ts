import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { filtriRicercaParole } from "@/lib/ricerca/ricercaContatti";
import type { RigaPlanimetria } from "./archivio";
import type { Permissions } from "@/hooks/usePermissions";
import type { FiltroCollegamento, SceltePianta } from "./coerenzaCollegamenti";
import { percorsoComputoCommessa } from "@/lib/computo/percorsiComputo";

export const TIPI_COLLEGAMENTO = ["contatto", "cliente", "preventivo", "commessa", "computo"] as const;
export type TipoCollegamento = typeof TIPI_COLLEGAMENTO[number];
export interface SceltaCollegamento { id: string; nome: string; titolo?: string; sottotitolo?: string; percorso?: string; riferimenti?: { clienteId?: string; contattoId?: string; preventivoId?: string; commessaId?: string; computoId?: string } }
export type MappaCollegamenti = Record<TipoCollegamento, Record<string, SceltaCollegamento>>;
export const DEFINIZIONI_COLLEGAMENTI = {
  contatto: { titolo: "Contatto CRM", colonna: "contact_id", campo: "contactId", tabella: "marketing_contacts", colonne: "id,first_name,last_name,company_name,email", cerca: ["first_name", "last_name", "company_name", "email"], base: "/azienda/marketing/contatti" },
  cliente: { titolo: "Cliente", colonna: "customer_id", campo: "customerId", tabella: "profiles", colonne: "id,first_name,last_name,business_name,email,marketing_contact_id", cerca: ["first_name", "last_name", "business_name"], base: "/azienda/clienti" },
  preventivo: { titolo: "Preventivo", colonna: "quote_id", campo: "quoteId", tabella: "quotes", colonne: "id,quote_number,title,contact_id,computo_upload_id", cerca: ["quote_number", "title"], base: "/azienda/marketing/preventivi" },
  commessa: { titolo: "Commessa", colonna: "order_id", campo: "orderId", tabella: "orders", colonne: "id,order_code,description,customer_id,quote_id", cerca: ["order_code", "description"], base: "/azienda/ordini" },
  computo: { titolo: "Computo metrico", colonna: "computo_upload_id", campo: "computoUploadId", tabella: "computo_uploads", colonne: "id,titolo,file_name,order_id,quote_id", cerca: ["titolo", "file_name"], base: "" },
} as const;

export function accessiCollegamenti(p: Pick<Permissions, "canViewMarketingContacts" | "canViewCustomers" | "canViewPreventivi" | "canViewOrders">): Record<TipoCollegamento, boolean> {
  return { contatto: p.canViewMarketingContacts, cliente: p.canViewCustomers, preventivo: p.canViewPreventivi, commessa: p.canViewOrders, computo: p.canViewOrders || p.canViewPreventivi };
}

export function sceltaDaRiga(tipo: TipoCollegamento, row: Record<string, unknown>): SceltaCollegamento {
  const testo = (key: string) => typeof row[key] === "string" ? (row[key] as string).trim() : "";
  const nomePersona = [testo("first_name"), testo("last_name")].filter(Boolean).join(" ");
  const nome = tipo === "preventivo" ? [testo("quote_number"), testo("title")].filter(Boolean).join(" · ")
    : tipo === "commessa" ? [testo("order_code"), testo("description")].filter(Boolean).join(" · ")
      : tipo === "computo" ? testo("titolo") || testo("file_name")
      : testo("business_name") || testo("company_name") || nomePersona;
  const titolo = tipo === "preventivo" ? testo("quote_number") : tipo === "commessa" ? testo("order_code") : "";
  const sottotitolo = tipo === "preventivo" ? testo("title") : tipo === "commessa" ? testo("description")
    : tipo === "computo" ? testo("titolo") && testo("file_name") !== testo("titolo") ? testo("file_name") : "" : testo("email");
  const riferimenti = Object.fromEntries(Object.entries({ clienteId: testo("customer_id"), contattoId: testo(tipo === "cliente" ? "marketing_contact_id" : "contact_id"), preventivoId: testo("quote_id"), commessaId: testo("order_id"), computoId: testo("computo_upload_id") }).filter(([, id]) => !!id));
  return {
    id: String(row.id), nome: nome || DEFINIZIONI_COLLEGAMENTI[tipo].titolo,
    ...(titolo ? { titolo } : {}), ...(sottotitolo ? { sottotitolo } : {}),
    ...(Object.keys(riferimenti).length ? { riferimenti } : {}),
    ...(tipo === "computo" ? testo("order_id") ? { percorso: percorsoComputoCommessa(testo("order_id"), String(row.id)) } : {} : { percorso: `${DEFINIZIONI_COLLEGAMENTI[tipo].base}/${row.id}` }),
  };
}

export const haCollegamenti = (riga: RigaPlanimetria) => TIPI_COLLEGAMENTO.some((tipo) => Boolean(riga[DEFINIZIONI_COLLEGAMENTI[tipo].colonna]));

/** Soltanto i nomi dei riferimenti presenti nell'elenco; nessun caricamento dell'intero CRM. */
export function useCollegamentiPiante(companyId: string | undefined, righe: RigaPlanimetria[], accessi: Record<TipoCollegamento, boolean>) {
  const ids = Object.fromEntries(TIPI_COLLEGAMENTO.map((tipo) => [tipo, accessi[tipo]
    ? [...new Set(righe.map((r) => r[DEFINIZIONI_COLLEGAMENTI[tipo].colonna]).filter((id): id is string => !!id))].sort() : []])) as Record<TipoCollegamento, string[]>;
  return useQuery({
    queryKey: ["planimetrie-collegamenti", companyId, ids],
    enabled: !!companyId,
    staleTime: 30_000,
    queryFn: async (): Promise<MappaCollegamenti> => {
      const result: MappaCollegamenti = { contatto: {}, cliente: {}, preventivo: {}, commessa: {}, computo: {} };
      await Promise.all(TIPI_COLLEGAMENTO.map(async (tipo) => {
        const def = DEFINIZIONI_COLLEGAMENTI[tipo];
        for (let i = 0; i < ids[tipo].length; i += 100) {
          const { data, error } = await supabase.from(def.tabella as never).select(def.colonne)
            .eq("company_id", companyId!).in("id", ids[tipo].slice(i, i + 100));
          if (error) throw error;
          for (const row of (data ?? []) as unknown as Array<Record<string, unknown>>) {
            const scelta = sceltaDaRiga(tipo, row);
            result[tipo][scelta.id] = scelta;
          }
        }
      }));
      return result;
    },
  });
}

/** Ricerca limitata e filtrata per azienda, attivata solo aprendo un selettore. */
export async function cercaCollegamentiPianta(companyId: string, tipo: TipoCollegamento, testo: string, filtro?: FiltroCollegamento): Promise<SceltaCollegamento[]> {
  if (tipo === "cliente" && !filtro) {
    const { data, error } = await supabase.rpc("get_customers_paginated" as never, {
      p_company_id: companyId, p_search: testo.trim() || null, p_limit: 20, p_offset: 0,
      p_sort_field: "name", p_sort_dir: "asc",
    } as never);
    if (error) throw error;
    const result = data as unknown as { rows?: Array<Record<string, unknown>> } | null;
    return (result?.rows ?? []).map((row) => sceltaDaRiga(tipo, row));
  }
  const def = DEFINIZIONI_COLLEGAMENTI[tipo];
  let query = supabase.from(def.tabella as never).select(def.colonne).eq("company_id", companyId).limit(20);
  if (filtro) query = query.eq(filtro.colonna, filtro.id);
  if (tipo !== "cliente") query = tipo === "computo" ? query.neq("stato", "archiviato") : query.is("deleted_at", null);
  for (const filtro of filtriRicercaParole(testo, def.cerca)) query = query.or(filtro);
  const { data, error } = await query.order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => sceltaDaRiga(tipo, row));
}

export async function caricaContestoCollegamenti(companyId: string, scelte: SceltePianta, accessi: Record<TipoCollegamento, boolean>): Promise<MappaCollegamenti> {
  const result: MappaCollegamenti = { cliente: {}, contatto: {}, preventivo: {}, commessa: {}, computo: {} };
  await Promise.all(TIPI_COLLEGAMENTO.map(async (tipo) => {
    const id = accessi[tipo] ? scelte[tipo]?.id : null;
    if (!id) return;
    const def = DEFINIZIONI_COLLEGAMENTI[tipo];
    const { data, error } = await supabase.from(def.tabella as never).select(def.colonne).eq("company_id", companyId).eq("id", id).maybeSingle();
    if (error) throw new Error("Non riesco a verificare i riferimenti selezionati.");
    if (data) result[tipo][id] = sceltaDaRiga(tipo, data);
  }));
  return result;
}

/**
 * Committente e indirizzo del cantiere per il cartiglio del fascicolo, presi dalle
 * schede collegate alla planimetria (23/11/2026): prima si riscrivevano a mano
 * anche quando la pianta era già collegata a cliente e commessa. Cliente prima del
 * contatto; indirizzo dalla commessa. Quello che le regole di accesso non fanno
 * leggere resta vuoto, senza errori.
 */
export async function datiCartiglioDaCollegamenti(companyId: string, planimetriaId: string): Promise<{ committente?: string; cantiere?: string }> {
  const { data: p } = await supabase.from("planimetrie").select("customer_id,contact_id,order_id")
    .eq("company_id", companyId).eq("id", planimetriaId).maybeSingle();
  if (!p) return {};
  const nome = (r: Record<string, unknown> | null) => {
    if (!r) return "";
    const t = (k: string) => typeof r[k] === "string" ? (r[k] as string).trim() : "";
    return t("business_name") || t("company_name") || [t("first_name"), t("last_name")].filter(Boolean).join(" ");
  };
  const [cliente, contatto, commessa] = await Promise.all([
    p.customer_id ? supabase.from("profiles").select("first_name,last_name,business_name").eq("company_id", companyId).eq("id", p.customer_id).maybeSingle().then(r => r.data) : null,
    p.contact_id ? supabase.from("marketing_contacts").select("first_name,last_name,company_name").eq("company_id", companyId).eq("id", p.contact_id).maybeSingle().then(r => r.data) : null,
    p.order_id ? supabase.from("orders").select("work_address").eq("company_id", companyId).eq("id", p.order_id).maybeSingle().then(r => r.data) : null,
  ]);
  const committente = nome(cliente as Record<string, unknown> | null) || nome(contatto as Record<string, unknown> | null);
  const cantiere = typeof commessa?.work_address === "string" ? commessa.work_address.trim() : "";
  return { ...(committente ? { committente } : {}), ...(cantiere ? { cantiere } : {}) };
}
