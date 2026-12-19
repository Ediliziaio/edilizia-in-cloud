import {describe,it,expect} from "vitest";
import {stimaKit,stimaPdf} from "@/lib/fotovoltaico/stimaKit";
const pannello={categoria_fv:"pannello",descrizione:"Sun-Earth Mod.Titan DXM8-60H/BF 500 W.",potenza_w:500,listino_family_id:"titan",prezzo_vendita:100};
const kit={fv_kwp:6.5,fv_accumulo_kwh:16,descrizione:"13 pannelli Sun Earth TITAN DXM8-60H/BF 500 W (TOPCon) · inverter ibrido WeCo ESX da 6 kW · accumulo WeCo 16K0-LV da 16 kWh (1 × 16 kWh)"};
describe("Kit descrittivi",()=>{
 it("mantiene la distinta esplicita",()=>expect(stimaKit({...kit,voci:[{}]},[pannello])).toEqual([]));
 it("non inventa un prodotto per un testo libero",()=>expect(stimaKit({descrizione:"Chiavi in mano"},[pannello])).toEqual([]));
 it("usa i 13 moduli del testo e non equipara sigle simili o taglie differenti",()=>{
 const r=stimaKit(kit,[pannello,{categoria_fv:"inverter",descrizione:"Inverter Weko ESX",potenza_kw:6,listino_family_id:"esx"},{categoria_fv:"accumulo",descrizione:"WeCo 16K0-LV",capacita_kwh:16.3,listino_family_id:"bat"}]);
 expect(r.map(x=>x.id)).toEqual(["titan",undefined,undefined]);
 expect(r[0].valore).toBe(1300);
 expect(stimaPdf(r)[0].quantita).toBe(13);
 expect(r[1].motivo).toContain("Weko");
 });
 it("scarta doppioni, prodotti inattivi e potenza incoerente",()=>{
 expect(stimaKit(kit,[pannello,pannello])[0].id).toBeUndefined();
 expect(stimaKit(kit,[{...pannello,attivo:false}])[0].id).toBeUndefined();
 expect(stimaKit({...kit,fv_kwp:6},[pannello])[0].id).toBeUndefined();
 });
});
