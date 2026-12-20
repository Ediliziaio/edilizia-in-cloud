import { supabase } from "@/integrations/supabase/client";
import { raccogliALotti } from "@/lib/lottiDiId";

// Circa 4 KB per richiesta anche con UUID codificati. Le letture rimangono
// sequenziali e usano la sessione corrente e le normali policy di user_roles.
export function ruoliPerProfili(ids: readonly string[], signal?: AbortSignal) {
  return raccogliALotti<string, { user_id: string; role: string }>(
    [...new Set(ids)],
    async lotto => {
      signal?.throwIfAborted();
      const query = supabase.from("user_roles").select("user_id, role").in("user_id", lotto);
      const { data, error } = await (signal ? query.abortSignal(signal) : query);
      if (error) throw error;
      return data ?? [];
    },
    100,
  );
}
