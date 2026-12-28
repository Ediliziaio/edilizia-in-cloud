/**
 * I preventivi fatti col computo, nella scheda del cliente, del committente e del contatto (28/12/2026).
 *
 * Il computo si salva in `computo_preventivo_drafts` col cliente scelto dentro la bozza (`clienteAnagraficaId`,
 * oppure `clienteId` se è un contatto del CRM). Diventa una riga di `quotes` solo quando parte il documento di
 * firma: finché non si manda, la scheda, che legge `quotes` e i moduli, diceva «Nessun preventivo a questo cliente».
 *
 * Numero, stato e importo sono quelli dell'elenco Preventivi: dal documento di firma quando c'è, se no dalla bozza.
 */
import { supabase } from "@/integrations/supabase/client";
import { TITOLO_COMPUTO } from "./linkPreventivo";

export interface ComputoCliente {
  id: string;
  quote_number: string | null;
  title: string;
  total: number | null;
  status: string;
  created_at: string;
  expires_at: string | null;
  /** Il documento di firma in `quotes`, se è già stato preparato. */
  firmaId: string | null;
}

interface RigaBozza { id: string; title: string | null; total: number | null; updated_at: string; numero: string | null }
interface RigaFirma { id: string; source: string; quote_number: string | null; status: string | null; total: number | null; updated_at: string | null; expires_at?: string | null }

export function righeComputi(bozze: RigaBozza[], firme: RigaFirma[]): ComputoCliente[] {
  const firmaDi = new Map(firme.map((f) => [f.source, f]));
  return bozze.map((b) => {
    const firma = firmaDi.get(`modulo:computo:${b.id}`);
    const totale = firma?.total ?? b.total;
    return {
      id: b.id,
      quote_number: [firma?.quote_number || b.numero?.trim(), b.title?.trim()].filter(Boolean).join(" · ") || null,
      title: TITOLO_COMPUTO,
      total: totale == null ? null : Number(totale),
      status: firma?.status ?? "bozza",
      created_at: firma?.updated_at ?? b.updated_at,
      expires_at: firma?.expires_at ?? null,
      firmaId: firma?.id ?? null,
    };
  });
}

/** Se il documento di firma è già in elenco, il computo è lo stesso preventivo: non si conta due volte. */
export function computiNonInElenco(computi: ComputoCliente[], elenco: Array<{ id: string }>): ComputoCliente[] {
  const visti = new Set(elenco.map((p) => p.id));
  return computi.filter((c) => !c.firmaId || !visti.has(c.firmaId));
}

/** Legge coi permessi di chi guarda: chi non vede i preventivi riceve zero righe. */
export async function leggiComputiDelCliente(companyId: string, clienteId: string | null, contattoId?: string | null): Promise<ComputoCliente[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const base = db.from("computo_preventivo_drafts")
    .select("id, title, total, updated_at, numero:payload->>numero").eq("company_id", companyId);
  if (!clienteId && !contattoId) return [];
  const filtrata = clienteId && contattoId
    ? base.or(`payload->>clienteAnagraficaId.eq.${clienteId},payload->>clienteId.eq.${contattoId}`)
    : clienteId ? base.eq("payload->>clienteAnagraficaId", clienteId) : base.eq("payload->>clienteId", contattoId);
  const { data, error } = await filtrata.order("updated_at", { ascending: false }).limit(100);
  if (error) throw error;
  const bozze = (data ?? []) as RigaBozza[];
  if (bozze.length === 0) return [];
  const { data: firme, error: erroreFirme } = await db.from("quotes")
    .select("id, source, quote_number, status, total, updated_at, expires_at").eq("company_id", companyId)
    .is("deleted_at", null).in("source", bozze.map((b) => `modulo:computo:${b.id}`));
  if (erroreFirme) throw erroreFirme;
  return righeComputi(bozze, (firme ?? []) as RigaFirma[]);
}
