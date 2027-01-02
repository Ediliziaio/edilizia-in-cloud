import {laborAmount, type LaborLedgerRow} from "./laborEconomics";
import type { PhaseAssignment, WorkPhase } from "@/hooks/useOrderWorkPhases";
import type { PersonaCosto } from "./costoDaCedolini";
import type { riepilogaPrevisioni } from "./previsionaleSalvato";

type Fasi = ReturnType<typeof riepilogaPrevisioni>["fasi"];
type Riga = Pick<PhaseAssignment, "source" | "employee_id" | "phase_id" | "hours" | "cost_consuntivo" | "planned_hours" | "cost_preventivo">;
const cent = (n: number) => Math.round(n * 100) / 100;

// La quota già coperta dal calendario è assorbita come in economiaFasi.
// Si consumano solo le ore della stessa persona nella stessa lavorazione.
export function residuoManodopera(righe: Riga[], fasi: Pick<WorkPhase,"id"|"status"|"percentuale">[], piani?: Fasi, chiusa = false) {
  const persone = new Map<string, PersonaCosto>();
  const gruppi = new Map<string,{ fase:string | null; fatte:number; previste:number; costo:number }>();
  const progresso = new Map(fasi.map(f => [f.id, f.status === "completata" ? 1 : Math.max(0, Math.min(1,(f.percentuale || 0)/100))]));
  const gruppo = (fase:string | null, id:string) => {
    const k = (fase ?? "")+"/"+id;
    const g = gruppi.get(k) ?? {fase, fatte:0, previste:0, costo:0};
    gruppi.set(k,g);
    return g;
  };
  let incompleto = false;
  for (const [fase, p] of piani ?? []) {
    incompleto ||= p.incompleto || !p.ore;
    for (const [id,ore] of p.orePerPersona) {
      const g = gruppo(fase,id);
      g.previste = ore;
      g.costo = p.costoPerPersona?.get(id) ?? 0;
      if (!g.costo) incompleto = true;
    }
  }
  for(const a of righe) {
    if(a.source!=="employee" || !a.employee_id) continue;
    const id = a.employee_id;
    const g = gruppo(a.phase_id,id);
    const p = persone.get(id);
    persone.set(id,{id,ore:(p?.ore ?? 0)+(a.hours ?? 0),costo:cent((p?.costo ?? 0)+a.cost_consuntivo)});
    g.fatte += a.hours ?? 0;
    const piano = a.phase_id ? piani?.get(a.phase_id)?.orePerPersona.get(id) : undefined;
    const ore = a.planned_hours ?? 0;
    const extra = Math.max(0,ore-(piano ?? 0));
    if((!ore && piano == null) || (extra && !a.cost_preventivo) || (a.hours && !a.cost_consuntivo)) incompleto = true;
    g.previste += extra;
    if(extra) g.costo += a.cost_preventivo * extra / ore;
  }
  let residue = 0, costoResiduo = 0, budget = 0, previste = 0, fatte = 0;
  for(const g of gruppi.values()) {
    const quota = chiusa ? 1 : (g.fase && progresso.get(g.fase)) || 0;
    // Se il ritmo osservato supera il piano, proietta il consumo fino al 100%.
    const fine = quota > 0 ? Math.max(g.previste, g.fatte / quota) : g.previste;
    const ore = quota === 1 ? 0 : Math.max(0,fine-g.fatte);
    if (!quota && g.fatte >= g.previste && g.fatte > 0) incompleto = true;
    residue += ore;
    budget += g.costo;
    previste += g.previste;
    fatte += g.fatte;
    if(g.previste) costoResiduo += ore * g.costo / g.previste;
  }
  return {persone:[...persone.values()], residue:cent(residue), costoResiduo:cent(costoResiduo), budget:cent(budget), previste:cent(previste), fatte:cent(fatte), incompleto};
}

export function stimaConPaghe(input:{
  ricavo:number; costi:number; impegniExtra:number; budget:number|null; budgetOperai:number;
  registrato:number; differenza:number; residuo:ReturnType<typeof residuoManodopera>;
}) {
  const {ricavo,costi,impegniExtra,budget,budgetOperai,registrato,differenza,residuo} = input;
  const maturato = cent(registrato+differenza);
  const aFine = cent(maturato+residuo.costoResiduo);
  const completa = budget != null && budget >= budgetOperai && ricavo>0 && !residuo.incompleto &&
    Math.abs(budgetOperai-residuo.budget)<0.011 && costi >= registrato-0.005 && maturato>=0;
  const altri = Math.max((budget ?? 0)-budgetOperai,costi-registrato+impegniExtra);
  return { maturato, costiRiconciliati:cent(costi+differenza), aFine:completa ? aFine:null,
    delta:completa ? cent(aFine-budgetOperai):null, margine:completa ? cent(ricavo-altri-aFine):null };
}

// Solo per la lettura. La porzione storica non coperta dal piano rimane nel budget.
export function righeConPiano(righe: LaborLedgerRow[], fasi?: Fasi, nomi?: Map<string,string>) {
  if(!fasi?.size) return righe;
  const risultato = righe.map(r => {
    const piano = r.phase_id ? fasi.get(r.phase_id)?.orePerPersona.get(r.employee_id) : undefined;
    if(piano == null) return r;
    const ore = laborAmount(r.planned_hours) ?? 0;
    const costo = laborAmount(r.cost_preventivo);
    const residue = Math.max(0,ore-piano);
    return {...r,planned_hours:residue,cost_preventivo:!residue ? 0 : costo ? costo*residue/ore : null};
  });
  for (const [fase, piano] of fasi) for (const [id,ore] of piano.orePerPersona) {
    risultato.push({id:"piano/"+fase+"/"+id,phase_id:fase,employee_id:id,planned_hours:ore,
      cost_preventivo:piano.costoPerPersona?.get(id) || null, hours_worked:0,total_cost:0,hourly_rate:null,
      employee:{id,user_id:null,first_name:nomi?.get(id)}});
  }
  return risultato;
}
