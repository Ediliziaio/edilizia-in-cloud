import {describe,it,expect} from "vitest";
import {descriviRilevazioneGps,filtraProntezzaMappa,leggiGpsMappa,prontezzaDelPunto} from "@/lib/programmazione/mappaReadiness";
import type {ProntezzaCommessa} from "@/lib/operations/readiness";
const value={companyId:"a",orderId:"o",giorno:"2026-12-04",stato:"bloccato"} as ProntezzaCommessa;
const gps={persona_id:"p",nome:"Test",tipo:"uscita",ora:"2026-12-04T08:00:00Z",lat:45,lng:9,precisione:12};
describe("prontezza della mappa senza formule parallele",()=>{
 it("usa lo stesso DTO solo per il giorno, azienda e commessa correnti",()=>{expect(prontezzaDelPunto({o:value},"a","2026-12-04","o")).toBe(value);expect(prontezzaDelPunto({o:value},"b","2026-12-04","o")).toBeUndefined();expect(prontezzaDelPunto({o:value},"a","2026-12-05","o")).toBeUndefined();expect(prontezzaDelPunto({o:{...value,orderId:"altro"}},"a","2026-12-04","o")).toBeUndefined();});
 it("mantiene tappe senza commessa o coordinate tra i dati insufficienti",()=>{const rows=[{orderId:"o"},{orderId:null}];expect(filtraProntezzaMappa(rows,"bloccato",{o:value},"a","2026-12-04")).toEqual([rows[0]]);expect(filtraProntezzaMappa(rows,"dati_insufficienti",{o:value},"a","2026-12-04")).toEqual([rows[1]]);});
 it("gestisce mille tappe senza perderne né inventare esiti",()=>{const rows=Array.from({length:1000},()=>({orderId:"o"}));expect(filtraProntezzaMappa(rows,"bloccato",{o:value},"a","2026-12-04")).toHaveLength(1000);expect(filtraProntezzaMappa(rows,"pronto",{o:value},"a","2026-12-04")).toHaveLength(0);});
});
describe("eventi GPS storici e controllati",()=>{
 it("uno zero verificato è una lista vuota; un errore di contratto non lo è",()=>{expect(leggiGpsMappa([],"2026-12-04")).toEqual({eventi:[],truncated:false});expect(()=>leggiGpsMappa(null,"2026-12-04")).toThrow();});
 it("indica uscita, data e precisione senza affermare una posizione attuale",()=>{const result=leggiGpsMappa([gps],"2026-12-04");expect(descriviRilevazioneGps(result.eventi[0])).toContain("Uscita registrata 04/12");expect(descriviRilevazioneGps(result.eventi[0])).toContain("±12 m");expect(descriviRilevazioneGps(result.eventi[0])).not.toContain("attuale");});
 it.each([{lat:Infinity},{lng:200},{ora:"non-data"},{ora:"2026-12-03T08:00:00Z"},{lat:0,lng:0}])("rifiuta rilevazione non coerente %j",patch=>{expect(()=>leggiGpsMappa([{...gps,...patch}],"2026-12-04")).toThrow();});
 it("non scambia una lista troncata per completa",()=>{const result=leggiGpsMappa(Array.from({length:501},()=>gps),"2026-12-04");expect(result.eventi).toHaveLength(500);expect(result.truncated).toBe(true);});
 it("precisione assente rimane ignota e il giorno segue Roma",()=>{const result=leggiGpsMappa([{...gps,ora:"2026-12-03T23:30:00Z",precisione:null}],"2026-12-04");expect(descriviRilevazioneGps(result.eventi[0])).toContain("precisione non nota");});
});
