import {it,expect,describe} from 'vitest';
import {saldiEdili,preparaExportEdile,csvEdile,validaMovimento,validaCassa,cassaPerGiorno,type SnapshotEdile,type MovimentoEdile,type RigaRegistro,type CassaConfigurata} from '@/lib/personale/registroEdile';
const movement=(dati:Partial<MovimentoEdile>,entity='a',rev=1):RigaRegistro<MovimentoEdile>=>({id:entity+rev,company_id:'demo',profilo_id:'persona',entita_id:entity,revisione:rev,tipo:'movimento',dati:{causale:'ferie',tipo:'saldo_iniziale',stato:'consuntivata',giorni:[{data:'2026-12-01',minuti:600,orderId:null as string|null}],nota:'Simulazione inventata',origine:null,...dati},richiesta_id:'request',created_at:'2026-12-01',created_by:'actor'});
const cassa:CassaConfigurata={dal:'2026-12-01',al:null,orderId:null as string|null,nome:'Cassa DEMO',codice:'DEMO',matricolaAzienda:'A1',matricolaLavoratore:'L1',piattaforma:'CSV consulente',versione:'1',mappatura:{ferie:'F'},nonApplicabile:false,motivo:''};
const cr=(data=cassa,profile:string|null='persona',entity='c'):RigaRegistro<CassaConfigurata>=>({...movement({},entity),tipo:'cassa',profilo_id:profile,dati:data});
describe('simulazioni dei saldi in minuti',()=>{
 it('1. saldo ignoto non diventa zero disponibile',()=>expect(saldiEdili([],'2026-12-31')[0].residuo).toBeNull());
 it('2. saldo iniziale esplicito zero è configurato',()=>expect(saldiEdili([movement({giorni:[{data:'2026-12-01',minuti:0,orderId:null as string|null}]})],'2026-12-31')[0].residuo).toBe(0));
 it('3. approvazione prenota; consuntivazione non sottrae due volte',()=>{const opening=movement({});const absent=movement({tipo:'assenza',stato:'approvata',giorni:[{data:'2026-12-03',minuti:240,orderId:null as string|null}]},'b');const done={...absent,id:'b2',revisione:2,dati:{...absent.dati,stato:'consuntivata' as const}};expect(saldiEdili([opening,absent],'2026-12-31')[0]).toMatchObject({prenotato:240,fruito:0,residuo:360});expect(saldiEdili([opening,absent,done],'2026-12-31')[0]).toMatchObject({prenotato:0,fruito:240,residuo:360});});
 it('4. revoca restituisce il prenotato una sola volta',()=>{const absent=movement({tipo:'assenza',stato:'approvata'},'b');expect(saldiEdili([movement({}),absent,{...absent,revisione:2,dati:{...absent.dati,stato:'annullata'}}],'2026-12-31')[0].residuo).toBe(600);});
 it('5. ferie e permessi retribuiti restano distinti',()=>expect(saldiEdili([movement({}),movement({causale:'permesso_retribuito'},'p')],'2026-12-31').map(s=>s.residuo)).toEqual([600,600]));
 it('6. giornata futura non consuma il residuo corrente',()=>expect(saldiEdili([movement({giorni:[{data:'2027-01-01',minuti:200,orderId:null as string|null}]})],'2026-12-31')[0].residuo).toBeNull());
 it('7. minuti frazionari, duplicati e date inesistenti sono rifiutati',()=>{for(const g of [[{data:'2026-12-01',minuti:0.1,orderId:null as string|null}],[{data:'2026-02-30',minuti:60,orderId:null as string|null}],[{data:'2026-12-01',minuti:60,orderId:null as string|null},{data:'2026-12-01',minuti:60,orderId:null as string|null}]])expect(()=>validaMovimento(movement({giorni:g}).dati)).toThrow();});
 it('8. permessi virtuali e non retribuiti non inventano maturazioni',()=>{expect(()=>validaMovimento(movement({causale:'permesso_virtuale'}).dati)).toThrow();expect(()=>validaMovimento(movement({causale:'permesso_non_retribuito_giustificato'}).dati)).toThrow();});
});
describe('Cassa e riepiloghi per il consulente',()=>{
 it('9. override personale e cantiere prevalgono sul modello',()=>{const id='10000000-0000-4000-8000-000000000001';expect(cassaPerGiorno([cr(cassa,null),cr({...cassa,nome:'Persona'},'persona','p')],'2026-12-03',null)?.nome).toBe('Persona');expect(cassaPerGiorno([cr(cassa),cr({...cassa,nome:'Cantiere',orderId:id},'persona','specific')],'2026-12-03',id)?.nome).toBe('Cantiere');});
 it('10. Cassa ambigua o non applicabilità senza motivazione sono rifiutate',()=>{expect(()=>cassaPerGiorno([cr(cassa),cr(cassa,'persona','second')],'2026-12-03',null)).toThrow('Più');expect(()=>validaCassa({...cassa,nonApplicabile:true})).toThrow('perché');});
 it('11. assenza a cavallo del mese resta un evento e si esporta per competenza',()=>{const m=movement({tipo:'assenza',giorni:[{data:'2026-11-30',minuti:240,orderId:null as string|null},{data:'2026-12-01',minuti:300,orderId:null as string|null}]});const snap:SnapshotEdile={versione:1 as const,mese:'2026-12',persona:'persona',movimenti:[m],casse:[cr()],contratti:[],generatoIl:'2026-12-03'};expect(preparaExportEdile(snap).righe.map(r=>r.minuti)).toEqual([300]);});
 it('12. destinazione non configurata resta anomalia, senza codice inventato',()=>{const snap:SnapshotEdile={versione:1 as const,mese:'2026-12',persona:'persona',movimenti:[movement({tipo:'assenza'})],casse:[],contratti:[],generatoIl:'2026-12-03'};expect(preparaExportEdile(snap).anomalie.join()).toContain('mancante');expect(preparaExportEdile(snap).righe[0].codiceDestinazione).toBe('');});
 it('13. CSV conserva minuti esatti e neutralizza formule provenienti dai nomi',()=>{const snap:SnapshotEdile={versione:1 as const,mese:'2026-12',persona:'persona',movimenti:[movement({tipo:'assenza',giorni:[{data:'2026-12-01',minuti:1,orderId:null as string|null}]})],casse:[cr({...cassa,nome:'=HYPERLINK("bad")'})],contratti:[],generatoIl:'2026-12-03'};const csv=csvEdile(snap);expect(csv).toContain('"1"');expect(csv).toContain("'=HYPERLINK");expect(csv).toContain('0.0167');});
});
it('14. opening balance at cutover does not deduct older absences twice',()=>{const old=movement({tipo:'assenza',giorni:[{data:'2026-11-30',minuti:120,orderId:null as string|null}]},'old');expect(saldiEdili([old,movement({})],'2026-12-31')[0]).toMatchObject({dal:'2026-12-01',fruito:0,residuo:600});});
it('15. accrual alone never implies a known starting balance',()=>expect(saldiEdili([movement({tipo:'maturazione'})],'2026-12-31')[0].residuo).toBeNull());
it('16. HR worked time and extraordinary part are not added twice',()=>{const s:SnapshotEdile={versione:1 as const,mese:'2026-12',persona:'p',movimenti:[],casse:[cr()],contratti:[],generatoIl:'2026-12-03',presenzeHr:[{id:'g',data:'2026-12-03',ore_lavorate:8,ore_straordinario:2,stato:'presente',anomalia:false}]};const report=preparaExportEdile(s);expect(report.righe).toHaveLength(1);expect(report.righe[0]).toMatchObject({minuti:480,straordinarioMinuti:120});});
it('17. requests already represented in the ledger are flagged and not added again',()=>{const s:SnapshotEdile={versione:1 as const,mese:'2026-12',persona:'p',movimenti:[movement({tipo:'assenza'})],casse:[],contratti:[],generatoIl:'2026-12-03',richiesteHr:[{id:'q',tipo:'ferie',data_inizio:'2026-12-01',data_fine:'2026-12-01',ore_richieste:10,stato:'approvata'}]};expect(preparaExportEdile(s).righe).toHaveLength(1);expect(preparaExportEdile(s).anomalie.join()).toContain('prioritario');});
it('18. missing hours in a multi-day request remain unknown rather than fabricated',()=>{const s:SnapshotEdile={versione:1 as const,mese:'2026-12',persona:'p',movimenti:[],casse:[],contratti:[],generatoIl:'2026-12-03',richiesteHr:[{id:'q',tipo:'malattia',data_inizio:'2026-12-01',data_fine:'2026-12-03',ore_richieste:null,stato:'approvata'}]};expect(preparaExportEdile(s).righe[0].minuti).toBeNull();expect(preparaExportEdile(s).anomalie.join()).toContain('ripartire');});
describe('contratto storico e qualifica nel riepilogo Cassa', () => {
 const contratto = (dal:string, qualifica:'operaio'|'impiegato', revisione=1, profilo_id:string|null='persona') => ({id:'contratto-'+revisione,company_id:'demo',profilo_id,valido_dal:dal,revisione,dati:{ccnl:'Edilizia industria',versioneCcnl:'Versione configurata',qualifica,livello:'1',integrativoTerritoriale:'Territorio configurato',minutiSettimana:[0,480,480,480,480,480,0],eccezioni:{}}});
 const snapshot = ():SnapshotEdile => ({versione:1,mese:'2026-12',persona:'persona',movimenti:[movement({tipo:'assenza',giorni:[{data:'2026-12-03',minuti:240,orderId:null},{data:'2026-12-17',minuti:240,orderId:null}]})],casse:[cr()],contratti:[contratto('2026-12-01','operaio'),contratto('2026-12-15','impiegato',2)],generatoIl:'2026-12-31'});
 it('conserva qualifica, CCNL e territorio effettivi al giorno, anche dopo un cambio qualifica', () => {
  const s=snapshot(),r=preparaExportEdile(s);
  expect(r.righe.map(x=>x.qualifica)).toEqual(['operaio','impiegato']);
  expect(r.righe[0]).toMatchObject({ccnl:'Edilizia industria',livello:'1',matricolaLavoratore:'L1',integrativoTerritoriale:'Territorio configurato'});
  expect(csvEdile(s)).toContain('qualifica;ccnl;versioneCcnl;livello');
 });
 it('un contratto futuro non nasconde le giornate prive di configurazione', () => {
  const s=snapshot();s.contratti=[contratto('2027-01-01','operaio')];
  expect(preparaExportEdile(s).anomalie).toContain('Contratto e calendario non configurati per 2026-12-03');
 });
 it('usa il modello aziendale prima della decorrenza personale', () => {
  const s=snapshot();s.contratti=[contratto('2026-01-01','operaio',1,null),contratto('2026-12-15','impiegato',2)];
  expect(preparaExportEdile(s).righe.map(x=>x.qualifica)).toEqual(['operaio','impiegato']);
 });
 it('non considera configurati codici vuoti e conserva la motivazione di non applicabilità', () => {
  const s=snapshot();s.casse=[cr({...cassa,mappatura:{ferie:'   '}})];
  expect(preparaExportEdile(s).anomalie.join()).toContain('Completa piattaforma');
  s.casse=[cr({...cassa,nonApplicabile:true,motivo:'Configurazione verificata dal consulente'})];
  expect(preparaExportEdile(s).righe[0]).toMatchObject({cassa:'Non applicabile',motivoNonApplicabile:'Configurazione verificata dal consulente'});
 });
});
