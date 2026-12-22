import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getModuleQuote } from "@/lib/moduli/quoteBridge";
import { configStatoPreventivo } from "@/lib/quoteStatus";
import { mapClassicoStato, mapRistrutturazioneStato, statoConFirma } from "@/lib/preventivi/statoUnificato";
import { normalizzaStatoPreventivo } from "../../supabase/functions/_shared/statoPreventivo";

type Targhetta = { label: string; className: string };
type Progetto = { id: string; company_id: string; stato: string; updated_at?: string | null };

/**
 * La targhetta di stato nel preventivatore (18/12/2026): la stessa dell'elenco e della pagina del preventivo.
 * Comanda il documento mandato al cliente; senza documento, o con il progetto chiuso a mano, vale il progetto.
 */
export function useStatoPreventivoModulo(moduleKey: string, progetto: Progetto | null | undefined, delProgetto: Targhetta): Targhetta {
  const { data: firma, refetch } = useQuery({
    queryKey: ["module-quote", progetto?.company_id, moduleKey, progetto?.id],
    enabled: !!progetto?.company_id && !!progetto?.id,
    queryFn: () => getModuleQuote(progetto!.company_id, moduleKey, progetto!.id),
  });
  // Una modifica può riportare in bozza l'offerta già mandata: si rilegge a ogni salvataggio.
  const aggiornato = progetto?.updated_at;
  useEffect(() => { if (aggiornato) void refetch(); }, [aggiornato, refetch]);

  if (!progetto || !firma) return delProgetto;
  const suo = mapRistrutturazioneStato(progetto.stato);
  const stato = normalizzaStatoPreventivo(firma.status);
  const comandaLaFirma = statoConFirma(suo, firma) !== suo || (suo === "in_corso" && mapClassicoStato(stato) === "in_corso");
  return comandaLaFirma ? configStatoPreventivo(stato) : delProgetto;
}
