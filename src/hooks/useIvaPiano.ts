// La vista «Con IVA» del piano economico: l'interruttore ricordato per utente, la lettura
// dell'IVA del fatturato (solo a interruttore acceso) e il piano rifatto in lordo.
// Il conto sta in lib/orders/generali/pianoIva.ts; qui si legge e si ricorda.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePreferenzeQuadro } from "./usePreferenzeQuadro";
import type { ModelloGenerale } from "@/lib/orders/commesseGenerali";
import { leggiIva } from "@/lib/orders/generali/pianoLettura";
import { confrontoConIva, type ConfrontoIva, type IvaRiga } from "@/lib/orders/generali/pianoIva";
import type { PianoCalcolato } from "@/lib/orders/generali/pianoConti";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- RPC nuova, non ancora nei tipi generati
const db = supabase as any;

export const chiaveIvaPiano = (generaleId: string | undefined) => ["generale-piano-iva", generaleId] as const;

/**
 * L'IVA vera del fatturato, riga per riga (`commessa_generale_piano_iva`). Si legge solo con
 * l'interruttore acceso: per chi non lo usa la scheda non fa nessuna chiamata in più.
 */
export function useIvaPiano(generaleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: chiaveIvaPiano(generaleId),
    enabled: !!generaleId && enabled,
    staleTime: 60_000,
    meta: { silent: true },
    queryFn: async (): Promise<IvaRiga[]> => {
      const { data, error } = await db.rpc("commessa_generale_piano_iva", { p_generale_id: generaleId });
      if (error) throw error;
      return leggiIva(data);
    },
  });
}

export function useConIvaRicordato(modello: ModelloGenerale, commessa?: string) {
  const preferenze = usePreferenzeQuadro(modello, commessa);
  return [preferenze.scelte.iva, (iva: boolean) => preferenze.cambia({ iva }), preferenze] as const;
}

export interface PianoInVista {
  /** Il piano da mostrare: in lordo se l'interruttore è acceso e l'IVA è arrivata. */
  piano: PianoCalcolato | null;
  /** Il confronto in lordo, con «di cui IVA»; null = si guarda senza IVA. */
  conIva: ConfrontoIva | null;
  caricamento: boolean;
  errore: boolean;
  riprova: () => void;
}

/** Il piano come si guarda: senza IVA, oppure rifatto con l'IVA dei documenti. */
export function usePianoInVista(piano: PianoCalcolato | null, generaleId: string | undefined, acceso: boolean): PianoInVista {
  const iva = useIvaPiano(generaleId, acceso && !!piano);
  const lordo = useMemo(
    () => (acceso && piano && Array.isArray(iva.data) ? confrontoConIva(piano.confronto, iva.data) : null),
    [acceso, piano, iva.data],
  );
  return {
    piano: piano && lordo ? { ...piano, confronto: lordo } : piano,
    conIva: lordo,
    caricamento: acceso && iva.isLoading,
    errore: acceso && iva.isError,
    riprova: () => void iva.refetch(),
  };
}
