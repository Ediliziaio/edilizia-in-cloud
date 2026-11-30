import {describe,expect,it} from 'vitest';
import {controllaOrdini} from '@/lib/ddt/controlloOrdini';
import {abbinamentiCerti,punteggioAbbinamento,type RigaOrdine,type RigaBollaDaAbbinare} from '@/lib/ddt/abbinaRigheOrdine';
import {unitaCompatibili} from '@/lib/ddt/unitaConfronto';
const ordine: RigaOrdine={id:'o',description:'Malta cementizia',sku:'M1',unit_of_measure:'pz',quantity:10,quantity_received:4};
const bolla={id:'b',purchase_order_item_id:'o',quantita:6,unita_misura:'pz'};
const consegna={id:'c',riga_id:'b',purchase_order_item_id:'o',quantita:6,unita_misura:'pz',tipo:'ingresso'};
describe('unità di misura dei documenti',()=>{
 it.each([['colli','pz'],['kg','mq'],['kg','g'],['mq','ml'],['','pz'],[null,'pz']])('%s non equivale a %s',(a,b)=>expect(unitaCompatibili(a,b)).toBe(false));
 it.each([['M²','mq'],['m2','mq'],['PCS','pz'],['n.','pezzi'],['m','ml']])('%s e %s sono solo alias, senza conversione',(a,b)=>expect(unitaCompatibili(a,b)).toBe(true));
 it.each(['colli','kg','mq',null])('non somma la bolla in %s con l’ordine a pezzi',(um)=>{
   const r=controllaOrdini([ordine],[{...bolla,unita_misura:um}],[])[0];
   expect(r).toMatchObject({inBolla:null,unitaDaVerificare:true,daRicevere:6,stato:'parziale'});
 });
 it('non mescola conferme espresse in UM diverse',()=>{
   const r=controllaOrdini([ordine],[bolla],[consegna,{...consegna,id:'c2',unita_misura:'colli'}])[0];
   expect(r.accettataQui).toBeNull();expect(r.inBolla).toBeNull();expect(r.unitaDaVerificare).toBe(true);
 });
 it('non sottrae una ripartizione in altra UM come se fossero quantità equivalenti',()=>{
   const r=controllaOrdini([ordine],[bolla],[{...consegna,purchase_order_item_id:'altro',unita_misura:'kg'}])[0];
   expect(r.inBolla).toBeNull();expect(r.unitaDaVerificare).toBe(true);
 });
 it('usa parziale ed eccedenza dell’ordine senza ricalcolare dagli OCR',()=>{
   const r=controllaOrdini([ordine,{...ordine,id:'o2',quantity_received:12}],[bolla],[consegna]);
   expect(r[0]).toMatchObject({inBolla:6,accettataQui:6,daRicevere:6,stato:'parziale'});
   expect(r[1]).toMatchObject({eccedenza:2,stato:'eccedenza'});
 });
 it('le righe persistite ripetute da un join non raddoppiano il DDT e le conferme',()=>{
   const r=controllaOrdini([ordine,ordine],[bolla,bolla],[consegna,consegna]);
   expect(r).toHaveLength(1);expect(r[0]).toMatchObject({inBolla:6,accettataQui:6});
 });
 it('due righe distinte con stessa descrizione e quantità restano distinte',()=>{
   expect(controllaOrdini([ordine],[bolla,{...bolla,id:'b2'}],[])[0].inBolla).toBe(12);
 });
 it('l’abbinamento automatico non sceglie un ordine incompatibile anche se codice e quantità coincidono',()=>{
   const r: RigaBollaDaAbbinare={...bolla,descrizione:'Malta cementizia',codice_articolo:'M1',purchase_order_item_id:null,unita_misura:'colli'};
   expect(punteggioAbbinamento(r,ordine)).toBe(0);expect(abbinamentiCerti([r],[ordine])).toEqual({});
 });
 it('gli alias mantengono l’abbinamento automatico e i conteggi',()=>{
   expect(abbinamentiCerti([{...bolla,descrizione:'Malta cementizia',codice_articolo:'M1',purchase_order_item_id:null,unita_misura:'PCS'}],[ordine])).toEqual({b:'o'});
   expect(controllaOrdini([ordine],[{...bolla,unita_misura:'PCS'}],[])[0]).toMatchObject({inBolla:6,unitaDaVerificare:false});
 });
});
