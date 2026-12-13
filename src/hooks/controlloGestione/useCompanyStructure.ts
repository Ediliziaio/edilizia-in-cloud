import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { useQuery } from "@tanstack/react-query";
import { parametriDaRighe } from "@/lib/costoPersonale";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  calculateCompanyStructureSnapshot,
  isOperationalEmployee,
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
  activeOrderIds: string[];
  /** Le fasi che chiudono il cantiere: serve anche alla singola commessa. */
  statiChiusi: ReadonlySet<string>;
}

/**
 * Fonte condivisa per la struttura aziendale. I costi con order_id sono già
 * diretti sulla commessa e vengono esclusi, come la quota ripartita sulle commesse; gli operai già imputabili ai
 * cantieri restano nella manodopera, non vengono ripetuti nell'overhead.
 */
export function useCompanyStructure(enabled = true) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? null;

  return useQuery({
    queryKey: ["economics", "company-structure", companyId],
    enabled: enabled && !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<CompanyStructureResult> => {
      const [costsRes, employeesRes, ordersRes, parametriRes, statiRes] = await Promise.all([
        leggiTutteLeRighe((da, a) => supabase
          .from("company_costs")
          .select("amount, recurrence, recurrence_end_date, allocations, quota_magazzino, category, cost_type, purchase_order_id", { count: "exact" })
          .eq("company_id", companyId!)
          // Anche i variabili senza commessa: non entrano nella quota mensile, ma
          // vanno contati fra quelli «da attribuire», o spariscono dal conto economico.
          .is("order_id", null)
          .is("annullato_il", null)
          // Un costo fisso già finito non pesa più sulla struttura (stesso filtro di useMarginData).
          .or(`recurrence_end_date.is.null,recurrence_end_date.gte.${new Date().toLocaleDateString("en-CA")}`)
          .order("id").range(da, a)),
        leggiTutteLeRighe((da, a) => supabase
          .from("employees")
          .select("id, gross_salary, inps_rate, role_type, area, qualifica, profilo_costo", { count: "exact" })
          .eq("company_id", companyId!)
          .eq("is_active", true)
          .order("id").range(da, a)),
        leggiTutteLeRighe((da, a) => supabase
          .from("orders")
          .select("id, status, percentuale_avanzamento, work_start_date, work_end_date, fulfillment_status, current_status_id", { count: "exact" })
          .eq("company_id", companyId!)
          .is("deleted_at", null)
          .order("id").range(da, a)),
        (supabase as any)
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
            operationalRes.push(...await leggiTutteLeRighe<{ employee_id: string }>((da, a) => (supabase as any)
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

      const today = new Date().toLocaleDateString("en-CA");
      const snapshot = calculateCompanyStructureSnapshot({
        fixedCosts: costsRes as StructureFixedCost[],
        employees: employeesRes as StructureEmployee[],
        operationalEmployeeIds: operationalRes.map((row) => row.employee_id),
        orders: ordersRes as StructureOrder[],
        statiChiusi,
        today,
        parametri: parametriDaRighe(parametriRes.data),
      });

      const activeOrderIds=ordersRes.filter(o=>isOrderActiveForStructure(o,today,statiChiusi)).map(o=>o.id);
      return { ...snapshot, today, statiChiusi, activeOrderIds };
    },
  });
}
