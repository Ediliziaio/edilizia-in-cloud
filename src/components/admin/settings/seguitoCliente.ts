/** Scrive lo storico di solleciti e promesse di un cliente (aedix_service_followups). */
import { supabase } from "@/integrations/supabase/client";
import type { EventoCliente } from "./contiServizi";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tabella = () => (supabase as any).from("aedix_service_followups");

/** Aggiunge un evento, o corregge quello indicato. Restituisce il suo id. */
export async function salvaEvento(campi: Omit<EventoCliente, "id" | "created_at">, id?: string | null): Promise<string> {
  const { data, error } = await (id ? tabella().update(campi).eq("id", id) : tabella().insert(campi)).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Non c'è più: ricarica la pagina.");
  return (data as { id: string }).id;
}

export async function togliEvento(id: string): Promise<void> {
  const { error } = await tabella().delete().eq("id", id);
  if (error) throw error;
}
