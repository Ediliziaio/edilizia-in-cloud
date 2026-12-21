import type {RicevutaPdfForm} from "./ricevutaPdf";

export type CedenteEstero=Omit<RicevutaPdfForm,"totale"|"numero"|"data">;

// Limita il riconoscimento alle intestazioni note e ignora i dati del cliente.
export function leggiCedente(testo:string):CedenteEstero|undefined{
 const s=testo.replace(/\s+/g," ").trim().slice(0,3500);
 const ie=[...s.matchAll(/(Meta Platforms Ireland Limited) ([\p{L} .'-]{3,60} Road) (Dublin \d{1,2}) ([A-Z0-9]{3} [A-Z0-9]{4}) Ireland VAT Reg\. No\. IE(\d{7}[A-Z]{1,2})\b/giu)];
 const pl=[...s.matchAll(/NIP EU:\s*PL(\d{10})\b.{0,220}?(DRUTEX SPÓŁKA AKCYJNA)\b.{0,260}?(ul\. [\p{L} .'-]{2,55} \d+[a-z]?)\b.{0,200}?(\d{2}-\d{3})\s*-\s*([\p{L}-]+) pomorskie PL\b/giu)];
 if(ie.length+pl.length!==1)return;
 if(ie.length){
   const [,fornitore,indirizzo,comune,cap,partitaIva]=ie[0];
   return {fornitore,indirizzo,comune,cap,partitaIva,paese:"IE"};
 }
 const [,partitaIva,fornitore,indirizzo,cap,comune]=pl[0];
 return {fornitore,indirizzo,comune,cap,partitaIva,paese:"PL"};
}
