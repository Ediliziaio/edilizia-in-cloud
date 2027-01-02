import { pesiGiorno, type RipartoAzienda, strutturaStorica, type FotoSalvata } from "@/lib/controlloGestione/strutturaStorica";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { useQuery } from "@tanstack/react-query";
import { parametriDaRighe } from "@/lib/costoPersonale";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  calculateCompanyStructureSnapshot, destinazioneCosto, spesaFissaMensile,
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
  criterio?: RipartoAzienda;
  mensili?: Map<string,number>;
  speseFisse?: import("@/lib/controlloGestione/strutturaStorica").SpesaMensile[];
  ruoliInterni?: Record<string, 'ufficio'|'operativo'>;
  fissiInPartenza?: number;
  activeOrderIds: string[];
  nomiAttivi?: Record<string, string>;
  storico: ReturnType<typeof strutturaStorica>;
  /** Le fasi che chiudono il cantiere: serve anche alla singola commessa. */
  statiChiusi: ReadonlySet<string>;
}

/** Costo del personale d'ufficio in totale, per periodi: lo somma il database, senza nomi né stipendi. */
export interface PeriodoPersonale { dal: string | null; al: string | null; importo: number }

const valeIl = (p: PeriodoPersonale, giorno: string) => (!p.dal || p.dal <= giorno) && (!p.al || p.al >= giorno);

/** Oggi a Roma, la data su cui si fermano i mesi aperti. */
const oggiStruttura = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });

/**
 * Fonte condivisa per la struttura aziendale. I costi con order_id sono già
 * diretti sulla commessa e vengono esclusi, come la quota ripartita sulle commesse; gli operai già imputabili ai
 * cantieri restano nella manodopera, non vengono ripetuti nell'overhead.
 */
export function useCompanyStructure(enabled = true) {
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id ?? null;

  const today = oggiStruttura();
  return useQuery({
    queryKey: ["economics", "company-structure", companyId, today, user?.id,"mesi-chiusi-v1"],
    enabled: enabled && !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: () => leggiStrutturaAzienda(companyId!, today),
  });
}

// Il riparto uniforme non richiede gli importi dei contratti.
async function ordiniPerRiparto(companyId: string) {
  const impostazioni = await supabase.from("cg_impostazioni" as never)
    .select("riparto_struttura").eq("company_id", companyId);
  if (impostazioni.error) throw impostazioni.error;
  const scelta = (impostazioni.data?.[0] as { riparto_struttura?: string } | undefined)?.riparto_struttura;
  const criterio: RipartoAzienda = scelta === "valore" ? "valore" : "uguali";
  const campi = "id, order_code, description, status, percentuale_avanzamento, work_start_date, work_end_date, fulfillment_status, current_status_id";
  const ordini = await leggiTutteLeRighe((da, a, opzioniPagina) => {
    const tabella = supabase.from("orders");
    const richiesta = criterio === "valore"
      ? tabella.select(`${campi}, total_amount` as const, opzioniPagina)
      : tabella.select(campi, opzioniPagina);
    return richiesta.eq("company_id", companyId)
      .neq("order_type", "interna")
      .is("deleted_at", null)
      .order("id").range(da, a);
  });
  return { criterio, ordini };
}

/** La lettura vera, senza cache: chi chiude un mese fotografa i dati di quel momento. `dalMese` include quel mese anche senza cantieri. */
export async function leggiStrutturaAzienda(companyId: string, today = oggiStruttura(), dalMese?: string): Promise<CompanyStructureResult> {
  const [costsRes, employeesRes, riparto, parametriRes, statiRes, personaleRes, fotoRes] = await Promise.all([
    leggiTutteLeRighe((da, a, opzioniPagina) => supabase
      .from("company_costs")
      .select("id, name, amount, documento_data, due_date, recurrence, recurrence_end_date, allocations, quota_magazzino, category, cost_type, purchase_order_id", opzioniPagina)
      .eq("company_id", companyId)
      // Anche i variabili senza commessa: non entrano nella quota mensile, ma
      // vanno contati fra quelli «da attribuire», o spariscono dal conto economico.
      .is("order_id", null)
      .is("annullato_il", null)
      .order("id").range(da, a)),
    leggiTutteLeRighe((da, a, opzioniPagina) => supabase
      .from("employees")
      .select("id, data_assunzione, data_inizio_lavoro, gross_salary, inps_rate, role_type, area, qualifica, profilo_costo", opzioniPagina)
      .eq("company_id", companyId)
      .eq("is_active", true)
      .order("id").range(da, a)),
    ordiniPerRiparto(companyId),
    supabase
      .from("costo_personale_parametri")
      .select("profilo, mensilita, inps, inail, cassa_edile, tfr, altri, ore_produttive")
      .eq("company_id", companyId),
    supabase
      .from("order_statuses")
      .select("id, position, is_support_phase")
      .eq("company_id", companyId),
    supabase.rpc("struttura_personale_ufficio" as never, { p_company: companyId } as never),
    supabase.rpc("struttura_fotografie" as never, { p_company: companyId } as never),
  ]);
  const { criterio, ordini: ordersRes } = riparto;
  if (parametriRes.error) throw parametriRes.error;
  if (statiRes.error) throw statiRes.error;
  // Senza queste due letture i mesi chiusi si ricalcolerebbero e il personale sparirebbe: meglio un errore.
  if (personaleRes.error) throw personaleRes.error;
  if (fotoRes.error) throw fotoRes.error;
  const personale = ((personaleRes.data ?? []) as unknown as PeriodoPersonale[]).map(p => ({ ...p, importo: Number(p.importo) }));
  const fotografie = (fotoRes.data ?? []) as unknown as FotoSalvata[];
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
        operationalRes.push(...await leggiTutteLeRighe<{ employee_id: string }>((da, a, opzioniPagina) => supabase
          .from("order_employees")
          .select("employee_id, orders!inner(company_id, deleted_at)", opzioniPagina)
          .in("order_id", orderIds.slice(start, start + 25))
          .in("employee_id", fallbackEmployeeIds.slice(employeeStart, employeeStart + 50))
          .eq("orders.company_id", companyId)
          .is("orders.deleted_at", null)
          .order("id").range(da, a)));
      }
    }
  }

  const statiChiusi = statiCheChiudono((statiRes.data ?? []) as StatoCommessa[]);

  const parametri = parametriDaRighe(parametriRes.data);
  const operativi = new Set(operationalRes.map(r => r.employee_id));
  const spese = [
    ...costsRes.map(c => ({ id: c.id, nome: c.name, categoria: c.category, importo: spesaFissaMensile(c), dal: c.documento_data ?? c.due_date, al: c.recurrence_end_date })),
    ...personale.map(p => ({ categoria: "Personale di struttura", ...p })),
  ];
  const storico = strutturaStorica(ordersRes, spese, today, statiChiusi, fotografie, dalMese, criterio);
  const personaleUfficioMensile = personale.find(p => valeIl(p, today))?.importo ?? 0;
  const snapshot = calculateCompanyStructureSnapshot({
    // Gli storni si contano anche se la spesa è finita: vanno corretti comunque.
    fixedCosts: costsRes.filter(c => (Number(c.amount) < 0 && destinazioneCosto(c) !== "gia_contato") || (!c.recurrence_end_date || c.recurrence_end_date >= today)
      && (c.cost_type !== "fixed" || (c.documento_data ?? c.due_date ?? today) <= today)) as StructureFixedCost[],
    employees: employeesRes as StructureEmployee[],
    operationalEmployeeIds: operationalRes.map((row) => row.employee_id),
    orders: ordersRes as StructureOrder[],
    statiChiusi,
    today,
    parametri,
    personaleUfficioMensile,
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
  // Nell'elenco il personale è una riga sola, col costo di oggi: i periodi servono solo al riparto.
  const speseFisse = [
    ...spese.filter(s => "id" in s && s.importo > 0),
    ...(personaleUfficioMensile > 0 ? [{ categoria: "Personale di struttura", importo: personaleUfficioMensile, dal: personale[0].dal }] : []),
  ];
  const pesi = ordersRes.filter(o=>attivi.has(o.id)).map(o=>({id:o.id,peso:Number("total_amount" in o ? o.total_amount : 0)}));
  const {ponderato,divisore} = pesiGiorno(pesi,criterio);
  const mensili = new Map<string,number>();
  if (ponderato && snapshot.monthlyStructure > 0) {
    // Arrotondiamo il cumulato per non creare né perdere centesimi.
    const totale = Math.round(snapshot.monthlyStructure * 100);
    let cumulato = 0, assegnato = 0;
    for (const {id, peso} of pesi) {
      cumulato += peso;
      const finoAQui = Math.round(totale * cumulato / divisore);
      mensili.set(id, (finoAQui - assegnato) / 100);
      assegnato = finoAQui;
    }
  }
  return { ...snapshot, criterio, mensili, speseFisse, ruoliInterni, storico, today, statiChiusi, activeOrderIds, nomiAttivi, fissiInPartenza };
}
