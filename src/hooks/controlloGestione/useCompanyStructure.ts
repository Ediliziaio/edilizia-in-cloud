import { strutturaStorica } from "@/lib/controlloGestione/strutturaStorica";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { useQuery } from "@tanstack/react-query";
import { costoMensileVero, parametriDaRighe } from "@/lib/costoPersonale";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  calculateCompanyStructureSnapshot, spesaFissaMensile,
  isOperationalEmployee, personaleInterno,
  isOrderActiveForStructure,
  type CompanyStructureSnapshot,
  type StructureEmployee,
  type StructureFixedCost,
  statiCheChiudono,
  type StatoCommessa,
  type StructureOrder,
} from "@/lib/controlloGestione/strutturaCommessa";

export interface CompanyStructureResult extends CompanyStructureSnapshot {
  today: string;
  speseFisse?: import("@/lib/controlloGestione/strutturaStorica").SpesaMensile[];
  ruoliInterni?: Record<string, 'ufficio'|'operativo'>;
  fissiInPartenza?: number;
  activeOrderIds: string[];
  nomiAttivi?: Record<string, string>;
  storico: ReturnType<typeof strutturaStorica>;
  /** Le fasi che chiudono il cantiere: serve anche alla singola commessa. */
  statiChiusi: ReadonlySet<string>;
}

/**
 * Fonte condivisa per la struttura aziendale. I costi con order_id sono già
 * diretti sulla commessa e vengono esclusi, come la quota ripartita sulle commesse; gli operai già imputabili ai
 * cantieri restano nella manodopera, non vengono ripetuti nell'overhead.
 */
export function useCompanyStructure(enabled = true) {
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id ?? null;

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
  return useQuery({
    queryKey: ["economics", "company-structure", companyId, today, user?.id,"ruoli-v1"],
    enabled: enabled && !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<CompanyStructureResult> => {
      const [costsRes, employeesRes, ordersRes, parametriRes, statiRes] = await Promise.all([
        leggiTutteLeRighe((da, a) => supabase
          .from("company_costs")
          .select("id, name, amount, documento_data, due_date, recurrence, recurrence_end_date, allocations, quota_magazzino, category, cost_type, purchase_order_id", { count: "exact" })
          .eq("company_id", companyId!)
          // Anche i variabili senza commessa: non entrano nella quota mensile, ma
          // vanno contati fra quelli «da attribuire», o spariscono dal conto economico.
          .is("order_id", null)
          .is("annullato_il", null)
          .order("id").range(da, a)),
        leggiTutteLeRighe((da, a) => supabase
          .from("employees")
          .select("id, data_assunzione, data_inizio_lavoro, gross_salary, inps_rate, role_type, area, qualifica, profilo_costo", { count: "exact" })
          .eq("company_id", companyId!)
          .eq("is_active", true)
          .order("id").range(da, a)),
        leggiTutteLeRighe((da, a) => supabase
          .from("orders")
          .select("id, order_code, description, status, percentuale_avanzamento, work_start_date, work_end_date, fulfillment_status, current_status_id", { count: "exact" })
          .eq("company_id", companyId!)
          .neq("order_type", "interna") // la struttura la pagano i lavori venduti
          .is("deleted_at", null)
          .order("id").range(da, a)),
        supabase
          .from("costo_personale_parametri")
          .select("profilo, mensilita, inps, inail, cassa_edile, tfr, altri, ore_produttive")
          .eq("company_id", companyId!),
        supabase
          .from("order_statuses")
          .select("id, position, is_support_phase")
          .eq("company_id", companyId!),
      ]);

      if (parametriRes.error) throw parametriRes.error;
      if (statiRes.error) throw statiRes.error;
      // L'anagrafica decide quasi tutti i casi. Le assegnazioni servono solo
      // ai profili legacy per cui true/false danno una classificazione diversa.
      const fallbackEmployeeIds = [...new Set((employeesRes as StructureEmployee[])
        .filter(employee => isOperationalEmployee(employee, false) !== isOperationalEmployee(employee, true))
        .map(employee => employee.id))];
      const operationalRes: Array<{ employee_id: string }> = [];
      if (fallbackEmployeeIds.length) {
        const orderIds = [...new Set(ordersRes.map(order => order.id))];
        // Stessi ordini e stesso join protetto di prima; ogni richiesta legge
        // solo un blocco, senza rivalutare tutte le assegnazioni dell'azienda.
        for (let start = 0; start < orderIds.length; start += 25) {
          for (let employeeStart = 0; employeeStart < fallbackEmployeeIds.length; employeeStart += 50) {
            operationalRes.push(...await leggiTutteLeRighe<{ employee_id: string }>((da, a) => supabase
              .from("order_employees")
              .select("employee_id, orders!inner(company_id, deleted_at)", { count: "exact" })
              .in("order_id", orderIds.slice(start, start + 25))
              .in("employee_id", fallbackEmployeeIds.slice(employeeStart, employeeStart + 50))
              .eq("orders.company_id", companyId!)
              .is("orders.deleted_at", null)
              .order("id").range(da, a)));
          }
        }
      }

      const statiChiusi = statiCheChiudono((statiRes.data ?? []) as StatoCommessa[]);

      const parametri = parametriDaRighe(parametriRes.data);
      const operativi = new Set(operationalRes.map(r => r.employee_id));
      const ufficio = employeesRes.filter(e => personaleInterno(e) && !isOperationalEmployee(e, operativi.has(e.id)));
      const spese = [
        ...costsRes.map(c => ({ id: c.id, nome: c.name, categoria: c.category, importo: spesaFissaMensile(c), dal: c.documento_data ?? c.due_date, al: c.recurrence_end_date })),
        ...ufficio.map(e => ({ categoria: "Personale di struttura", importo: costoMensileVero(e, parametri), dal: e.data_inizio_lavoro ?? e.data_assunzione })),
      ];
      const storico = strutturaStorica(ordersRes, spese, today, statiChiusi);
      const snapshot = calculateCompanyStructureSnapshot({
        fixedCosts: costsRes.filter(c => (!c.recurrence_end_date || c.recurrence_end_date >= today)
          && (c.cost_type !== "fixed" || (c.documento_data ?? c.due_date ?? today) <= today)) as StructureFixedCost[],
        employees: employeesRes as StructureEmployee[],
        operationalEmployeeIds: operationalRes.map((row) => row.employee_id),
        orders: ordersRes as StructureOrder[],
        statiChiusi,
        today,
        parametri,
      });

      const activeOrderIds=ordersRes.filter(o=>isOrderActiveForStructure(o,today,statiChiusi)).map(o=>o.id);
      const fissiInPartenza = costsRes.reduce((sum, cost) => {
        const dal = cost.documento_data ?? cost.due_date;
        if (!dal || dal <= today || dal.slice(0, 7) !== today.slice(0, 7)
          || (cost.recurrence_end_date && cost.recurrence_end_date < dal)) return sum;
        return sum + spesaFissaMensile(cost);
      }, 0);
      const attivi = new Set(activeOrderIds);
      const nomiAttivi = Object.fromEntries(ordersRes.filter(o => attivi.has(o.id))
        .map(o => [o.id, [o.order_code, o.description].filter(Boolean).join(" · ") || o.id]));
      const ruoliInterni: Record<string,'ufficio'|'operativo'> = {};
      for(const e of employeesRes) if(personaleInterno(e)) ruoliInterni[e.id]=isOperationalEmployee(e,operativi.has(e.id))?'operativo':'ufficio';
      return { ...snapshot, speseFisse: spese.filter(s => s.importo > 0), ruoliInterni, storico, today, statiChiusi, activeOrderIds, nomiAttivi, fissiInPartenza };
    },
  });
}
