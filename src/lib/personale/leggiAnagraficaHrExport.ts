import { supabase } from "@/integrations/supabase/client";
import type { AnagraficaHrExport, DestinatarioHrExport } from "./hrExportModel";

const CAMPI_CANTIERE = "id,company_id,nome,cognome,employee_id,mansione,reparto,sede_id,attivo";
const CAMPI_COMPLETI = "id,company_id,nome,cognome,employee_id,mansione,reparto,sede_id,attivo,codice_fiscale,matricola,tipo_contratto,data_assunzione,data_cessazione,ore_settimanali,ore_giornaliere,ccnl,livello_ccnl";
const DIMENSIONE_LOTTO = 100;

export async function leggiAnagraficaHrExport(
  companyId: string,
  ids: string[],
  recipient: DestinatarioHrExport,
  signal: AbortSignal,
): Promise<AnagraficaHrExport[]> {
  const campiCompleti = recipient !== "cantiere";
  const profili = new Map<string, AnagraficaHrExport>();
  const selezione = [...new Set(ids)];
  for (let offset = 0; offset < selezione.length; offset += DIMENSIONE_LOTTO) {
    signal.throwIfAborted();
    const lotto = selezione.slice(offset, offset + DIMENSIONE_LOTTO);
    const attesi = new Set(lotto);
    const profiliHr = supabase.from("hr_profili");
    const query = campiCompleti ? profiliHr.select(CAMPI_COMPLETI) : profiliHr.select(CAMPI_CANTIERE);
    const { data, error } = await query.eq("company_id", companyId).in("id", lotto).abortSignal(signal);
    signal.throwIfAborted();
    if (error || !data) throw new Error("Impossibile leggere l’anagrafica selezionata.");
    for (const raw of data) {
      // The response can contain either of the two projections.
      const r: Partial<AnagraficaHrExport> = raw;
      if (r.company_id !== companyId || !r.id || !attesi.delete(r.id) || typeof r.nome !== "string" || typeof r.cognome !== "string") {
        throw new Error("L’anagrafica ricevuta non corrisponde alla selezione. Ricarica il prospetto.");
      }
      profili.set(r.id, {
        id: r.id, company_id: companyId, nome: r.nome, cognome: r.cognome, employee_id: r.employee_id ?? null,
        mansione: r.mansione ?? null, reparto: r.reparto ?? null, sede_id: r.sede_id ?? null, attivo: r.attivo ?? null,
        codice_fiscale: campiCompleti ? r.codice_fiscale ?? null : null,
        matricola: campiCompleti ? r.matricola ?? null : null,
        tipo_contratto: campiCompleti ? r.tipo_contratto ?? null : null,
        data_assunzione: campiCompleti ? r.data_assunzione ?? null : null,
        data_cessazione: campiCompleti ? r.data_cessazione ?? null : null,
        ore_settimanali: campiCompleti ? r.ore_settimanali ?? null : null,
        ore_giornaliere: campiCompleti ? r.ore_giornaliere ?? null : null,
        ccnl: campiCompleti ? r.ccnl ?? null : null,
        livello_ccnl: campiCompleti ? r.livello_ccnl ?? null : null,
      });
    }
    if (attesi.size) throw new Error("Mancano alcune anagrafiche selezionate. Ricarica il prospetto e riprova.");
  }
  return selezione.map(id => profili.get(id)!);
}
