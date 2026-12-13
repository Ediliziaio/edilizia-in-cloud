import {it,expect} from 'vitest';
import {coperturaGiornata,oreAssenzaGiorno,saldoAssenza,type ContestoAssenza,type AssenzaPresenze} from '@/lib/personale/assenzePresenze';
const ctx:ContestoAssenza={orePreviste:8,chiuso:false,giornata:null,richieste:[],registro:[],ferieGiorni:20,permessiOre:40,oreGiornaliere:8};
const req:AssenzaPresenze={id:'a',tipo:'permesso',stato:'approvata',data_inizio:'2026-12-10',data_fine:'2026-12-10',ore_richieste:2,updated_at:'v',consumo_permessi:2};
it('subtracts ordinary work and absence without treating overtime as covering missing ordinary hours',()=>{
 expect(coperturaGiornata(8,6,2).mancanti).toBe(0);expect(coperturaGiornata(8,4,2).mancanti).toBe(2);
 expect(coperturaGiornata(8,8,2).eccedenza).toBe(2);expect(coperturaGiornata(8,6,2,2).mancanti).toBe(2);
 expect(coperturaGiornata(null,0,0).mancanti).toBeNull();
});
it('previews partial legacy vacation days and refunds the replaced permission before charging its new amount',()=>{
 expect(saldoAssenza(ctx,'ferie','2026-12-10','2026-12-10',2)).toMatchObject({attuale:20,dopo:19.75,unita:'gg'});
 expect(saldoAssenza({...ctx,permessiOre:38},'permesso','2026-12-10','2026-12-10',4,req).dopo).toBe(36);
 expect(saldoAssenza({...ctx,permessiOre:38},'permesso','2026-12-10','2026-12-10',0,req).dopo).toBe(40);
});
it('counts only approved requests on the frozen calendar and respects frozen minutes',()=>{
 expect(oreAssenzaGiorno([req],'2026-12-10',8)).toBe(2);
 expect(oreAssenzaGiorno([{...req,stato:'revocata'}],'2026-12-10',8)).toBe(0);
 expect(oreAssenzaGiorno([{...req,consumo_minuti:[{data:'2026-12-10',minuti:180}]}],'2026-12-10',8)).toBe(3);
 expect(oreAssenzaGiorno([{...req,consumo_calendario:['2026-12-09']}],'2026-12-10',8)).toBe(0);
});
