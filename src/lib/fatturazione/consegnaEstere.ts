import type {Riga} from "./verificaEstere";

const decisioni = {
  chiarire:"Richiedi chiarimenti",
  allegato:"Conserva come allegato",
  escluso:"Escludi dalla lavorazione",
  aperto:"",
};

export async function chiaveLotto(rows:Riga[]){
  if (!rows.length || rows.some(r=>!/^[0-9a-f]{64}$/.test(r.hash))) throw Error("Impronte mancanti");
  const bytes=new TextEncoder().encode(rows.map(r=>r.hash).join("|"));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
}

export function daCondividere(rows:Riga[]){
  return rows.map(r=>Object.entries(decisioni).find(([,v])=>v===r.revisione)?.[0]??"aperto");
}

export function applicaDecisioni(rows:Riga[], valori:unknown, importabili:Set<Riga>){
  if (!Array.isArray(valori)||valori.length!==rows.length) throw Error("Lotto diverso");
  return rows.map((r,i)=>{
    const codice=valori[i];
    if(typeof codice!=="string"||!Object.hasOwn(decisioni,codice))throw Error("Decisione non valida");
    if(importabili.has(r)||r.revisione==="Ricevuta registrata")return r;
    return {...r,revisione:decisioni[codice as keyof typeof decisioni]};
  });
}
