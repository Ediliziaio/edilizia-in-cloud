// La vista «Con IVA» del piano economico: l'interruttore ricordato per utente, la lettura
// dell'IVA del fatturato (solo a interruttore acceso) e il piano rifatto in lordo.
// Il conto sta in lib/orders/generali/pianoIva.ts; qui si legge e si ricorda.
import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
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

/**
 * «Senza IVA / Con IVA», ricordato per utente in questo browser. Spento di partenza: per chi non
 * lo tocca la scheda resta com'era. Se il browser non lascia scrivere vale per questa visita.
 */
function leggiRicordato(nome: string): boolean {
  try {
    return localStorage.getItem(nome) === "1";
  } catch {
    return false;
  }
}

export function useConIvaRicordato(): [boolean, (v: boolean) => void] {
  const { user } = useAuth();
  const nome = `piano-economico-con-iva:${user?.id ?? "anonimo"}`;
  // La scelta fatta in questa visita vale per l'utente che l'ha fatta; per gli altri (o prima
  // che l'utente sia noto) si legge quella ricordata, senza effetti che riscrivono lo stato.
  const [scelta, setScelta] = useState<{ nome: string; valore: boolean } | null>(null);
  const conIva = scelta?.nome === nome ? scelta.valore : leggiRicordato(nome);
  const cambia = useCallback(
    (v: boolean) => {
      setScelta({ nome, valore: v });
      try {
        localStorage.setItem(nome, v ? "1" : "0");
      } catch {
        /* la scelta resta per questa visita */
      }
    },
    [nome],
  );
  return [conIva, cambia];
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
