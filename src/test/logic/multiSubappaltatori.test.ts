import { describe, expect, it } from 'vitest';
import { perDitta, quoteAttivita, riepilogoChiFaCosa, statoVoce, type AffidamentoChiFaCosa, type VoceChiFaCosa } from '@/lib/subappaltatori/affidamentiCommessa';
import { elencoDaAffidamenti, type VoceLavoro } from '@/lib/orders/ditteLavori';
import { righeContratto } from '@/lib/subappaltatori/affidaEContratto';
import { situazioneSubappalto, registroVuoto } from '@/lib/subappaltatori/richiesteDaLavorazioni';
const v: VoceChiFaCosa & VoceLavoro = {id:'v',phase_id:'f',descrizione:'Ponteggi',costo_manodopera:0,tariffa_id:null,quantita:300,unita:'mq',importo:18000,costo_materiali:5};
const fasi=[{id:'f',name:'Ponteggi'}];
const quote:AffidamentoChiFaCosa[]=['Montaggio','Noleggio','Smontaggio'].map((attivita,i)=>({id:`a${i}`,voce_id:'v',attivita,subappaltatore_id:`d${i}`,quantita:300,prezzo_unitario:[4,8,3][i],origine_prezzo:'manuale',comprende:'posa',stato:'bozza'}));
describe('Più ditte sulla stessa voce',()=>{
  it('mantiene una voce e un ricavo, sommando solo i costi delle tre attività',()=>{
    expect(riepilogoChiFaCosa([v],quote)).toMatchObject({venduto:18000,vendutoAffidato:18000,costoDitte:4500,voci:1,ditte:3,attivitaDistinte:true});
    expect(statoVoce(v,quote)).toMatchObject({affidata:300,oltre:0,margine:null});
    expect([...perDitta([v],quote).values()].every(r=>r.venduto===0)).toBe(true);
  });
  it('il residuo e lo sforamento si calcolano nella stessa attività, ignorando maiuscole e spazi',()=>{
    const parziali=[{...quote[0],quantita:200},quote[1],quote[2]];
    expect(statoVoce(v,quoteAttivita(parziali,' MONTAGGIO ')).residua).toBe(100);
    expect(statoVoce(v,quoteAttivita(parziali,'Pulizia')).residua).toBe(300);
    expect(statoVoce(v,[...quote,{...quote[0],id:'altra',quantita:1}]).oltre).toBe(1);
  });
  it('il contratto contiene solo attività, prezzo e id della ditta scelta',()=>{
    const elenco=elencoDaAffidamenti(fasi,[v],quote,'d1',null);
    expect(elenco).toHaveLength(1);
    expect(elenco[0].comprende).toBeUndefined(); // Il noleggio non viene etichettato come sola posa.
    expect(elenco[0]).toMatchObject({descrizione:'Ponteggi · Noleggio',quantita:300,prezzo:8,importo:2400,affidamento_id:'a1',voce_id:'v'});
  });
  it('una ditta con due attività non crea due copie della voce né trascina una quota nel contratto dell’altra attività',()=>{
    const stessa=quote.map(a=>({...a,subappaltatore_id:'d'}));
    expect(perDitta([v],stessa).get('d')).toMatchObject({voci:1,costo:4500});
    const elenco=righeContratto(fasi,[v],stessa,'d',[{voceId:'v',attivita:'Noleggio',quantita:300,prezzo:8}]);
    expect(elenco).toHaveLength(1);
    expect(elenco[0]).toMatchObject({affidamento_id:'a1',descrizione:'Ponteggi · Noleggio',importo:2400});
  });
  it('conserva prezzi diversi quando la stessa ditta ha più attività nel medesimo contratto',()=>{
    const stessa=quote.map(a=>({...a,subappaltatore_id:'d'}));
    const elenco=righeContratto(fasi,[v],stessa,'d',stessa.map(a=>({voceId:a.voce_id,attivita:a.attivita,quantita:a.quantita,prezzo:a.prezzo_unitario})));
    expect(elenco.map(r=>r.importo)).toEqual([1200,2400,900]);
    expect(elenco.map(r=>r.affidamento_id)).toEqual(['a0','a1','a2']);
  });
  it('il riepilogo lavorazioni non mostra 900 mq contrattualizzati per 300 mq di ponteggi',()=>{
    const s=situazioneSubappalto('v:v',300,registroVuoto,quote.map(a=>({...a,stato:'a_contratto'})),{bozze:new Set(),aCorpo:0,aCorpoInBozza:0});
    expect(s).toMatchObject({stato:'Attività affidate',contrattata:300,attivita:['Montaggio','Noleggio','Smontaggio']});
  });
});
