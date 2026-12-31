import { useEffect, useMemo } from "react";
import type { Contesto } from "./Contesto";
import { supabase } from "@/integrations/supabase/client";
export function useTracciaServizio(
  azienda: string,
  x: Contesto | null | undefined,
  idAperto?: string,
) {
  const traccia = useMemo(() => {
    if (!x || idAperto !== x.servizio) return;
    const visita = crypto.randomUUID();
    return async (pratica?: string) => {
      const { error } = await supabase.rpc(
        "servizi_apertura" as never,
        {
          azienda,
          origine: x.evento,
          fonte: x.fonte,
          visita,
          pratica: pratica ?? null,
        } as never,
      );
      if (error) console.warn("Statistiche servizi non disponibili");
    };
  }, [azienda, x, idAperto]);
  useEffect(() => {
    void traccia?.();
  }, [traccia]);
  return traccia;
}
