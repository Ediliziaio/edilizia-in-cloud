/** La scheda fiscale del cliente per i documenti: una lettura sola, e la scelta quando le schede dicono cose diverse. */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiSchedeFiscali, risolviSchedaFiscale, type EsitoSchedaFiscale, type SchedaFiscale } from "../../supabase/functions/_shared/schedaFiscale";

export interface StatoSchedaFiscale extends EsitoSchedaFiscale {
  inLettura: boolean;
  errore: boolean;
  /** Finché è vero il documento non si crea: la scheda si sta leggendo, non si è letta o va scelta. */
  ferma: boolean;
  scegli: (id: string) => void;
  riprova: () => void;
}

export function useSchedaFiscaleCliente(companyId: string | null | undefined, clienteId: string | null | undefined, serve = true): StatoSchedaFiscale {
  const [scelta, setScelta] = useState<{ clienteId: string; id: string } | null>(null);
  const attiva = serve && !!companyId && !!clienteId;
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["schede-fiscali-cliente", clienteId, companyId],
    enabled: attiva,
    queryFn: (): Promise<SchedaFiscale[]> => leggiSchedeFiscali(supabase, companyId!, clienteId!),
  });
  const esito = useMemo(
    () => risolviSchedaFiscale(data ?? [], scelta && scelta.clienteId === clienteId ? scelta.id : null),
    [data, scelta, clienteId],
  );
  const inLettura = !!clienteId && isPending;
  return {
    ...esito,
    inLettura,
    errore: isError,
    ferma: !!clienteId && (inLettura || isError || esito.daScegliere),
    scegli: (id) => { if (clienteId) setScelta({ clienteId, id }); },
    riprova: () => { void refetch(); },
  };
}
