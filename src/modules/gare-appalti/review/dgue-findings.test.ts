import { describe, expect, it } from 'vitest';
import { summarizeDgueFindings } from './dgue-findings';
import type { XmlReport } from './types';
const finding=(rule_id:string,origin?:'also_in_request'|'response_only')=>({rule_id,origin,message:'Diagnostic retained',location:'/',severity:'error',layer:'schematron'});
describe('Rilievi DGUE spiegati',()=>{
 it('conta ogni rilievo e distingue origine condivisa, Response e confronto mancante',()=>{
  const rows:XmlReport['findings']=[finding('BR-TC-07','also_in_request'),finding('BR-TC-13','also_in_request'),finding('BR-OTH-08','also_in_request'),finding('BR-RESP-10-06','response_only'),finding('UNKNOWN')];
  const result=summarizeDgueFindings(rows);
  expect(result.reduce((sum,g)=>sum+g.count,0)).toBe(rows.length);
  expect(result.find(g=>g.id==='criteri')).toMatchObject({count:2,shared:2,responseOnly:0,unknown:0});
  expect(result.find(g=>g.id==='operatore')).toMatchObject({count:1,shared:0,responseOnly:1});
  expect(result.find(g=>g.id==='altri')).toMatchObject({count:1,shared:0,responseOnly:0,unknown:1});
  expect(rows.every(f=>f.severity==='error'&&f.message==='Diagnostic retained')).toBe(true);
 });
 it('un elenco vuoto non dichiara compatibilità o validità del documento',()=>expect(summarizeDgueFindings([])).toEqual([]));
});
