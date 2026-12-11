import {describe,it,expect} from 'vitest';
import {venditeNegata} from '../../../supabase/functions/_shared/venditeNegata';

// Le edge col service role (create-customer, send-quote-signature) chiedono il «nega» delle
// vendite al database (20290914370000).
const finto=(risposte:Record<number,{data:unknown;error:{code?:string}|null}>)=>{
 const chiamate:Record<string,unknown>[]=[];
 return{chiamate,rpc:(fn:string,args:Record<string,unknown>)=>{chiamate.push({fn,...args});return Promise.resolve(risposte[args._action as number]??{data:false,error:null});}};
};
describe('venditeNegata',()=>{
 it('chiede ogni azione e si ferma alla prima negata',async()=>{
  const db=finto({4:{data:false,error:null},5:{data:true,error:null}});
  expect(await venditeNegata(db,'u','c','can_view_preventivi',[4,5])).toBe(true);
  expect(db.chiamate).toEqual([{fn:'authorization_vendite_negata',_user:'u',_company:'c',_domain:'can_view_preventivi',_action:4},
   {fn:'authorization_vendite_negata',_user:'u',_company:'c',_domain:'can_view_preventivi',_action:5}]);
 });
 it('niente di negato: via libera',async()=>{expect(await venditeNegata(finto({}),'u','c','can_view_customers',[2])).toBe(false);});
 it('funzione non ancora nel database: via libera',async()=>{
  expect(await venditeNegata(finto({2:{data:null,error:{code:'PGRST202'}}}),'u','c','can_view_customers',[2])).toBe(false);});
 it('ogni altro errore vale come negato',async()=>{
  expect(await venditeNegata(finto({2:{data:null,error:{code:'57014'}}}),'u','c','can_view_customers',[2])).toBe(true);});
});
