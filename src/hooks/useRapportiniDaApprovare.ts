import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { leggiParametriCosto } from "@/hooks/useParametriCostoPersonale";
import { supabase } from "@/integrations/supabase/client";
import type { LaborEmployee, LaborReport } from "@/lib/campo/laborCostReview";
import type { ContestoSettimane, RapportinoInAttesa } from "@/lib/campo/rapportiniSettimana";
import type { ParametriCostoAzienda } from "@/lib/costoPersonale";
import type { Holiday } from "@/lib/personale/calendarioLavorativo";
import { readAllPages } from "@/lib/personale/readAllPages";

const RAPPORTINO = "id, company_id, order_id, user_id, data_lavoro, stato, approvato, updated_at, ore_lavorate, ore_straordinario, presenze, ufficio_employee_id";
const COMMESSA = "order:orders!inner(order_code, client_name, description, deleted_at)";
const PERSONA = "id, user_id, first_name, last_name";
const COSTI = ", costo_orario, gross_salary, monthly_hours, inps_rate, profilo_costo, role_type, qualifica, area";
/** Chi quel giorno è via tutto il giorno. Permessi e ROL sono a ore: possono stare insieme a un rapportino. */
const VIA = ["assente", "ferie", "malattia", "infortunio", "maternita", "paternita", "lutto"];
const GIORNI_INSIEME = 50;

export type RapportiniDaApprovare = { inAttesa: RapportinoInAttesa[]; contesto: Omit<ContestoSettimane, "puoDecidereSu"> };

/**
 * Tutti i rapportini da approvare dell'azienda con quello che serve a controllarli, in una lettura sola. Il popup del
 * singolo rapportino rilegge ogni volta la giornata intera: su cinquanta sarebbero centinaia di richieste.
 */
export function useRapportiniDaApprovare({ costi, personale }: { costi: boolean; personale: boolean }) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["rapportini-da-approvare", companyId, costi, personale],
    enabled: !!companyId,
    queryFn: async ({ signal }): Promise<RapportiniDaApprovare> => {
      const inAttesa = await readAllPages<RapportinoInAttesa>((da, a) => supabase.from("campo_rapportini").select(`${RAPPORTINO}, ${COMMESSA}`)
        .eq("company_id", companyId!).eq("stato", "inviato").is("annullato_at", null).is("order.deleted_at", null)
        .order("data_lavoro").order("id").range(da, a).abortSignal(signal) as never);
      const giorni = [...new Set(inAttesa.map((r) => r.data_lavoro))];
      const blocchi = Array.from({ length: Math.ceil(giorni.length / GIORNI_INSIEME) }, (_, i) => giorni.slice(i * GIORNI_INSIEME, (i + 1) * GIORNI_INSIEME));
      const perGiorni = async <T,>(leggi: (giorni: string[], da: number, a: number) => unknown) =>
        (await Promise.all(blocchi.map((b) => readAllPages<T>((da, a) => leggi(b, da, a) as never)))).flat();
      const [giornate, dipendenti, parametri, festivita, schede, vie] = await Promise.all([
        perGiorni<LaborReport>((b, da, a) => supabase.from("campo_rapportini").select(RAPPORTINO).eq("company_id", companyId!)
          .in("stato", ["inviato", "approvato"]).is("annullato_at", null).in("data_lavoro", b).order("id").range(da, a).abortSignal(signal)),
        !giorni.length ? [] : readAllPages<LaborEmployee>((da, a) => supabase.from("employees").select(PERSONA + (costi ? COSTI : ""))
          .eq("company_id", companyId!).order("id").range(da, a).abortSignal(signal) as never),
        costi && giorni.length ? leggiParametriCosto(companyId!) : null as ParametriCostoAzienda | null,
        !giorni.length ? [] : readAllPages<Holiday>((da, a) => supabase.from("hr_festivita").select("data, ricorrente, descrizione")
          .eq("company_id", companyId!).order("data").range(da, a).abortSignal(signal) as never),
        !giorni.length || !personale ? [] : readAllPages<{ id: string; employee_id: string | null }>((da, a) => supabase.from("hr_profili").select("id, employee_id")
          .eq("company_id", companyId!).not("employee_id", "is", null).order("id").range(da, a).abortSignal(signal)),
        !personale ? [] : perGiorni<{ profilo_id: string; data: string; stato: string }>((b, da, a) => supabase.from("hr_giornate").select("profilo_id, data, stato")
          .eq("company_id", companyId!).in("stato", VIA).in("data", b).order("id").range(da, a).abortSignal(signal)),
      ]);
      const dipendenteDi = new Map(schede.map((s) => [s.id, s.employee_id]));
      const assenze = new Map(vie.flatMap((g) => { const d = dipendenteDi.get(g.profilo_id); return d ? [[`${d}|${g.data}`, g.stato] as const] : []; }));
      return { inAttesa, contesto: { giornate, dipendenti, mostraCosti: costi, parametri, festivita, assenze } };
    },
  });
}
