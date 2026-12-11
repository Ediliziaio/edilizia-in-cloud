import { expect,it } from 'vitest';
import { assessmentGroup,orderedAssessmentSteps } from './assessment-guide';
import type { Requirement } from '../types';
const row=(id:string,kind:string,checked=false)=>({requirement:{id,description:id,kind,status:'da_verificare'} as Requirement,checked});
it('percorre prima fonti e codici e conserva anche verifiche riaperte e tipi sconosciuti, senza cambiare gli esiti',()=>{
 const rows=[row('documento','documentale'),row('soa','qualificazione'),row('progetto','fonte'),row('codici','coerenza_fonti'),row('legacy','legacy'),row('garanzia','garanzia',true),{...row('prova-scaduta','generale'),requirement:{...row('prova-scaduta','generale').requirement,status:'compatibile' as const}}];
 const before=JSON.stringify(rows),steps=orderedAssessmentSteps(rows);
 expect(steps.slice(0,3).map(r=>r.requirement.id)).toEqual(['codici','progetto','soa']);
 expect(steps.map(r=>r.requirement.id)).toEqual(expect.arrayContaining(['legacy','prova-scaduta','documento']));
 expect(steps.some(r=>r.requirement.id==='garanzia')).toBe(false);
 expect(steps).toHaveLength(6);expect(JSON.stringify(rows)).toBe(before);
 expect(assessmentGroup(steps[0].requirement)).toBe('fonti');expect(assessmentGroup(steps.at(-1)!.requirement)).toBe('documenti');
});
