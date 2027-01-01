import type { SupabaseClient } from "@supabase/supabase-js";
import type { PreventivoTipo } from "@/components/marketing/preventivi/UnifiedPreventiviList";
import { supabase } from "@/integrations/supabase/client";
import { pagineArchivio } from "@/lib/computo/pagineArchivio";

/** Il motivo è quello delle trattative (`motiviPerdita.ts`): standard, o il nome di un motivo dell'azienda. */
export type Perdita = { motivo: string; dettaglio?: string | null };

/** La colonna di `preventivi_fasi` e la chiave del modulo nella `source` del suo documento. */
export const CHIAVE_MODULO: Partial<Record<PreventivoTipo, string>> = {
  serramenti: "sr", fotovoltaico: "fv", ristrutturazione: "rst", bagni: "bagni", tetti: "tetti", climatizzazione: "clm",
  elettrico: "ele", termoidraulico: "idr", pavimenti: "pav", piscine: "pis", computo: "computo",
};

type Riga = { documento_id: string; motivo_perdita: string | null; dettaglio_perdita: string | null };
type Db = { public: { Tables: { preventivi_fasi: { Row: Riga & { company_id: string }; Insert: Record<string, unknown>; Update: Record<string, unknown>; Relationships: [] } };
  Views: Record<never, never>; Functions: Record<never, never> } };
const tabella = () => (supabase as unknown as SupabaseClient<Db>).from("preventivi_fasi");

/** Scrive il motivo accanto alla fase del preventivo, che resta com'è. Lo stato «perso» lo salva chi chiama, prima. */
export async function salvaMotivoPerdita(companyId: string, doc: { tipo: PreventivoTipo; id: string }, { motivo, dettaglio }: Perdita) {
  const valori = { motivo_perdita: motivo, dettaglio_perdita: dettaglio?.trim() || null };
  const { data, error } = await tabella().update(valori).eq("company_id", companyId).eq("documento_id", doc.id).select("documento_id");
  if (error) throw new Error(error.message);
  if (data?.length) return;
  const modulo = CHIAVE_MODULO[doc.tipo];
  const { error: nuovo } = await tabella()
    .insert({ company_id: companyId, [modulo ? `${modulo}_id` : "quote_id"]: doc.id, fase: "automatico", ...valori }).select("documento_id").single();
  if (nuovo) throw new Error(nuovo.message);
}

/** I motivi scritti dall'ufficio, per documento. Da soli non dicono che è perso: uno riaperto tiene il suo. */
export async function leggiMotiviPerdita(companyId: string, documentoId?: string): Promise<Map<string, Perdita>> {
  const righe = await pagineArchivio<Riga>((da, a) => {
    let q = tabella().select("documento_id,motivo_perdita,dettaglio_perdita").eq("company_id", companyId).not("motivo_perdita", "is", null);
    if (documentoId) q = q.eq("documento_id", documentoId);
    return q.order("documento_id").range(da, a);
  });
  return new Map(righe.map((r) => [r.documento_id, { motivo: r.motivo_perdita!, dettaglio: r.dettaglio_perdita }]));
}
