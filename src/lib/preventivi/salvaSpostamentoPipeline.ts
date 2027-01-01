import { supabase } from "@/integrations/supabase/client";
import type { UnifiedRow, UnifiedStato } from "@/components/marketing/preventivi/UnifiedPreventiviList";
import { salvaMotivoPerdita, type Perdita } from "./motivoPerdita";
import { pianoSpostamentoPreventivo, type SpostamentoPreventivo } from "./spostamentoPipeline";

/** Aggiorna soltanto la riga dell'azienda se ha ancora lo stato osservato.
 *  Torna false se lo stato è cambiato ma il motivo della perdita non si è salvato: il preventivo è perso lo stesso. */
export async function salvaSpostamentoPreventivo(companyId: string, riga: UnifiedRow, destinazione: UnifiedStato, piano: SpostamentoPreventivo | null = pianoSpostamentoPreventivo(riga, destinazione), perdita?: Perdita | null): Promise<boolean> {
  if (!companyId || !piano) throw new Error("Spostamento non disponibile");
  // Le tabelle dei moduli hanno generazioni di tipi diverse.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).from(piano.tabella).update({ [piano.colonna]: piano.a })
    .eq("company_id", companyId).eq("id", riga.id).eq(piano.colonna, piano.da).is("deleted_at", null).select("id");
  if (error) throw new Error(error.message);
  if (data?.length !== 1) throw new Error("Lo stato è cambiato o non hai i permessi. Aggiorna l’elenco.");
  if (destinazione !== "perso" || !perdita) return true;
  try { await salvaMotivoPerdita(companyId, riga, perdita); return true; } catch { return false; }
}
