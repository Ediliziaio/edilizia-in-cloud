import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Messaggio = Database["public"]["Tables"]["whatsapp_messages"]["Row"];

/** Le ultime cifre del telefono, su cui si riconosce una persona. Vuote se il numero è troppo corto. */
export function codaTelefono(telefono: string | null | undefined): string {
  const cifre = (telefono ?? "").replace(/\D/g, "");
  return cifre.length >= 8 ? cifre.slice(-9) : "";
}

/**
 * I messaggi WhatsApp di una persona, dai più recenti.
 *
 * Con `contattoId`: quelli legati al contatto e, tra i messaggi senza contatto, quelli del suo
 * numero nei due sensi. Senza: tutti quelli da o verso il numero.
 *
 * Passa da una funzione del database e non da un filtro `ilike` sulla tabella: con le regole di
 * accesso attive quel filtro si valuta per ultimo, su ogni messaggio dell'azienda (4 secondi su
 * novemila messaggi). Chi può vedere cosa lo decidono le stesse regole di prima.
 */
export async function messaggiWhatsAppContatto<K extends keyof Messaggio>(p: {
  companyId: string;
  contattoId?: string | null;
  telefono: string | null | undefined;
  colonne: readonly K[];
  limite: number;
}): Promise<Pick<Messaggio, K>[]> {
  const { data, error } = await supabase
    .rpc("whatsapp_messaggi_contatto" as never, {
      p_company_id: p.companyId,
      p_contatto: p.contattoId ?? null,
      p_coda: codaTelefono(p.telefono),
      p_limite: p.limite,
    } as never)
    .select(p.colonne.join(","));
  if (error) throw error;
  return (data ?? []) as unknown as Pick<Messaggio, K>[];
}
