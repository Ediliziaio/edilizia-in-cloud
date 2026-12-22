import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {obiettivoResiduo} from "@/lib/orders/generali/verificaMargini";
import {importoPiano} from "@/lib/orders/generali/pianoIva";
describe("Piano generale",()=>{
 it("calcola una sola soglia aggregata e sottrae i confermati una volta",()=>{
   expect(obiettivoResiduo(80000,20,30000)).toBe(70000);
   expect(obiettivoResiduo(80000,20,101000)).toBe(-1000);
   expect(obiettivoResiduo(1.01,20,0)).toBe(1.27);
   expect(obiettivoResiduo(1,100,0)).toBeNull();
 });
 it("converte solo con aliquota esplicita, anche zero",()=>{
   expect(importoPiano(122,"22")).toEqual({importo:100,aliquotaIva:22});
   expect(importoPiano(122,"0")).toEqual({importo:122,aliquotaIva:0});
   expect(importoPiano(122,"netto")).toEqual({importo:122});
   expect(()=>importoPiano(122,"")).toThrow();
 });
 it("protegge entrambi i servizi e lo scatto manuale",()=>{
   const sql=readFileSync("supabase/migrations/20291224170000_generale_accessi.sql","utf8");
   for(const nome of ["pagamenti","iva"]){
     const corpo=sql.split("create or replace function private.generale_piano_"+nome+"(")[1].split("$function$;")[0];
     for(const controllo of ["auth.uid()", "can_view_margins","can_view_orders","puo_vedere_costi","can_view_order_amounts","o.company_id = g.company_id"]) expect(corpo).toContain(controllo);
   }
   expect(readFileSync("supabase/migrations/20291224171000_generale_foto.sql","utf8")).toContain("generale_fotografie.origine <> 'manuale'");
 });
});
