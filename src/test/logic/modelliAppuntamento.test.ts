import {it,expect} from "vitest";
import {controllaOrario,perSettore,showroomDisponibili} from "@/lib/opportunita/modelliAppuntamento";
const giorno=new Date(2026,11,14);
const parametri={giorno,adesso:giorno.getTime(),durataMin:30,regole:[{day_of_week:1,start_time:"09:00",end_time:"18:00"}],appuntamenti:[{inizio:"10:00",fine:"10:30"}],occupatiEsterni:[{start_at:new Date(2026,11,14,13).toISOString(),end_at:new Date(2026,11,14,14).toISOString()}]};
it("ordina le proposte per settore senza modificare gli altri modelli",()=>{
 expect(perSettore("Divani",true)[0].nome).toBe("Showroom");
 expect(perSettore("Coperture")[0].nome).toBe("Sopralluogo");
 expect(perSettore("Fotovoltaico")[1].nome).toBe("Verifica tecnica");
 expect(perSettore()).toHaveLength(5);
 expect(perSettore("Divani").some(m=>m.sede)).toBe(false);
 expect(perSettore("Fotovoltaico").find(m=>m.nome==="Conferma ordine")?.sede).toBeNull();
});
it("considera solo punti vendita attivi e rispetta la sede del calendario",()=>{
 const sedi=["ufficio","magazzino","showroom","negozio","showroom"].map((tipo,i)=>({id:String(i),tipo,attiva:i!==4}));
 expect(showroomDisponibili(sedi).map(s=>s.id)).toEqual(["2","3"]);
 expect(showroomDisponibili(sedi,"2")).toEqual([sedi[2]]);
 for(const id of ["0","1","4","estranea"])expect(showroomDisponibili(sedi,id)).toEqual([]);
});
it.each([["10:00","10:15"],["13:10","14:00"],["09:45","10:15"],["23:45","00:15"],["12:00","12:00"]])("blocca conflitti o durate non valide %s–%s",(a,b)=>{
 expect(controllaOrario(parametri,[],a,b)).toBeTruthy();
});
it("rispetta confini, limiti, preavviso, margini e impegni di altri incaricati",()=>{
 expect(controllaOrario(parametri,[],"09:30","10:00")).toBeNull();
 expect(controllaOrario({...parametri,bufferDopoMin:10},[],"09:30","10:00")).toBeTruthy();
 expect(controllaOrario({...parametri,maxAlGiorno:1},[],"09:30","10:00")).toBeTruthy();
 expect(controllaOrario({...parametri,preavvisoMin:600},[],"09:30","10:00")).toBeTruthy();
 expect(controllaOrario(parametri,[{inizio:"09:00",fine:null}],"09:30","10:00")).toBeTruthy();
});

import {visibili} from "@/components/opportunities/regolePopup";
it("ordina le domande e richiede solo quelle pertinenti alla risposta",()=>{
 const campi=[
  {id:"1",name:"Orario",field_type:"select",anagrafica:{ordinePopup:2}},
  {id:"2",name:"Dettaglio",field_type:"text",anagrafica:{ordinePopup:1,dipendeDa:"Orario",valoreCondizione:"Sera",obbligatorioIn:"f"}},
  {id:"3",name:"Interno",field_type:"text",anagrafica:{nascostoPopup:true}},
 ];
 expect(visibili(campi,{"1":"Mattina"},"f").map(c=>c.id)).toEqual(["1"]);
 expect(visibili(campi,{"1":"Sera"},"f").map(c=>[c.id,c.is_required])).toEqual([["2",true],["1",false]]);
});
