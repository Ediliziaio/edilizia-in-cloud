/**
 * Il collegamento fra un documento importato e l'ordine scelto (tabella `entity_attachments`).
 *
 * Fino al 24/12/2026 «Allega» non ha mai salvato niente: era un `upsert` con `onConflict` sulle colonne di
 * `uniq_entity_attachments_dedup`, che però vale solo per le righe vive (`where deleted_at is null`). PostgREST non sa
 * nominare un indice parziale e Postgres rifiutava ogni riga con 42P10. L'indice resta parziale apposta: è ciò che
 * lascia riallegare dopo un annullamento.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { SPIEGAZIONE_SENZA_IMPORTI } from "../../../shared/documenti/proposteOrdine";

type Riga = Database["public"]["Tables"]["entity_attachments"]["Insert"];

/**
 * Mancano apposta i dati letti dal documento (`ai_payload`) e la spiegazione dell'AI: questa riga la legge tutta
 * l'azienda, operai compresi, e lì dentro ci sono gli importi. La lettura completa resta nell'archivio delle analisi.
 */
export type NuovoCollegamento = Omit<Riga, "ai_payload" | "link_reasoning">;

/** Salva il collegamento e ne restituisce l'id. Se c'è già, restituisce quello che c'è. */
export async function collegaDocumento(nuovo: NuovoCollegamento): Promise<string> {
  const { data, error } = await supabase.from("entity_attachments")
    .insert({ ...nuovo, link_reasoning: SPIEGAZIONE_SENZA_IMPORTI }).select("id").single();
  if (!error) return data.id;
  if (error.code !== "23505") throw error;

  // Lo stesso file è già collegato allo stesso ordine: un secondo clic, o un nuovo tentativo dopo una risposta persa.
  const { data: esistente, error: erroreLettura } = await supabase.from("entity_attachments").select("id")
    .eq("company_id", nuovo.company_id).eq("entity_table", nuovo.entity_table).eq("entity_id", nuovo.entity_id)
    .eq("storage_path", nuovo.storage_path).is("deleted_at", null).maybeSingle();
  if (erroreLettura || !esistente) throw erroreLettura ?? error;
  return esistente.id;
}

/** Toglie il collegamento senza cancellare la riga. `false`: non è cambiato niente (le regole che negano una riga non danno errore, la saltano). */
export async function scollegaDocumento(id: string, utenteId: string | null): Promise<boolean> {
  const { data, error } = await supabase.from("entity_attachments")
    .update({ deleted_at: new Date().toISOString(), deleted_by: utenteId }).eq("id", id).select("id");
  if (error) throw error;
  return data.length > 0;
}
