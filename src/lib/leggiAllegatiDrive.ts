import { supabase } from "@/integrations/supabase/client";
import { leggiPagineDrive } from "@/lib/leggiPagineDrive";

/** Keep the database cursor verbatim: timestamps can contain sub-millisecond precision. */
export function leggiAllegatiDrive(companyId: string, completa: boolean, signal: AbortSignal, dopo?: {id:string;created_at:string}) {
  let ultima = dopo;
  const limite = dopo ? 500 : 80;
  return leggiPagineDrive(async (da,a) => {
    const risposta = await supabase.rpc("drive_allegati_commesse_pagina", {
      p_company_id: companyId, p_limit: a-da+1,
      p_prima_data: ultima?.created_at ?? null, p_dopo_id: ultima?.id ?? null,
    }).abortSignal(signal);
    const fine = risposta.data?.at(-1);
    if (!risposta.error && fine) {
      if (ultima && fine.id === ultima.id && fine.created_at === ultima.created_at) {
        return { data: [], error: { message: "La lettura dei documenti non è avanzata. Riprova." } };
      }
      ultima = { id: fine.id, created_at: fine.created_at };
    }
    return risposta;
  }, limite, completa, signal);
}
