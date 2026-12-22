import {describe,it,expect} from "vitest";
import {leggiCedente} from "@/lib/fatturazione/anagraficaEstere";
import {leggi} from "@/lib/fatturazione/verificaEstere";

const polonia="NIP EU: PL1234567890 DRUTEX SPÓŁKA AKCYJNA ul. Test 3 12-345 - MIASTO pomorskie PL";
const irlanda="Meta Platforms Ireland Limited Example Road Dublin 5 D04 ABC1 Ireland VAT Reg. No. IE1234567A";
describe("Proposte da intestazione estera",()=>{
 it("estrae la sede polacca senza leggere il destinatario",()=>{
   expect(leggi("a.pdf","hash",polonia+" Cliente Rossi via Demo").cedente).toMatchObject({paese:"PL",partitaIva:"1234567890",comune:"MIASTO",indirizzo:"ul. Test 3"});
 });
 it("conserva il codice postale irlandese e separa il paese",()=>{
   expect(leggiCedente(irlanda)).toMatchObject({paese:"IE",partitaIva:"1234567A",cap:"D04 ABC1",comune:"Dublin 5"});
 });
 it("non propone intestazioni multiple o incomplete",()=>{
   expect(leggiCedente(irlanda+" "+polonia)).toBeUndefined();
   expect(leggiCedente(polonia.replace("PL1234567890",""))).toBeUndefined();
   expect(leggiCedente(irlanda+" "+irlanda)).toBeUndefined();
 });
});
