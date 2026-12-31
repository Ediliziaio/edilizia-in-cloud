import { orarioSpostato } from "@/lib/calendar/griglia";
import { describe, expect, it } from "vitest";
import { chiaveImpegni, finestraImpegni, firmaTappe, leggiPagine, perPersona, ripristinaOrari } from "@/lib/calendar/disponibilita";
import { finestreConfronto, migliorePerFascia } from "@/components/calendar/mappa/fasce";
import { cercaTappe } from "@/components/calendar/mappa/ricerca";
import type { VoceMappa } from "@/components/calendar/mappa/dati";
import type { EsitoVicini } from "@/components/calendar/mappa/servizio";

describe("agende e mappa", () => {
  const base = { azienda:"a", utente:"u", visibilita:"personale" as const, dal:"2026-03-29", al:"2026-03-29" };
  it.each(["apple","outlook","google"] as const)("separa ambito e identità per %s", provider => {
    for (const patch of [{azienda:"b"},{utente:"v"},{visibilita:"squadra" as const},{al:"2026-03-30"}]) {
      expect(chiaveImpegni(provider,base)).not.toEqual(chiaveImpegni(provider,{...base,...patch}));
    }
  });
  it.each([["2026-03-29",23],["2026-10-25",25]] as const)("giorno italiano %s", (dal,ore) => {
    const {da,fino} = finestraImpegni({...base,dal,al:dal});
    expect(Date.parse(fino)-Date.parse(da)).toBe(ore*3600000);
  });
  it("oltre il limite di mille senza ripetizioni", async () => {
    const dati = Array.from({length:1501},(_,i)=>i);
    expect(await leggiPagine(async (da,a)=>({data:dati.slice(da,a+1),error:null}))).toEqual(dati);
  });
  it("nessun risultato parziale",async () => {
    await expect(leggiPagine(async da=>({data:Array(500).fill(1),error:da ? new Error("rete") : null}))).rejects.toThrow("rete");
    const c = new AbortController();
    await expect(leggiPagine(async ()=>{ c.abort(); return {data:Array(500).fill(1),error:null}; },c.signal)).rejects.toThrow();
  });
  it("isola i percorsi e ricalcola per orario, posizione e ordine",()=>{
    const a = {id:"1",appointment_date:base.dal,appointment_time:"09:00",assigned_to:"a",lat:44};
    const b = {...a,id:"2",assigned_to:"b"};
    expect(perPersona([a,b,{...a,assigned_to:null},{...b,appointment_time:null}])).toEqual([[a],[b]]);
    for (const tappe of [[b,a],[{...a,lat:45},b],[{...a,appointment_time:"12:00"},b]]) expect(firmaTappe(tappe)).not.toEqual(firmaTappe([a,b]));
  });
  it("annulla anche orari nulli",()=>{
    const prima: Parameters<typeof ripristinaOrari>[0]={appointment_date:base.dal,appointment_time:null,appointment_end_time:null};
    expect(ripristinaOrari(prima,{appointment_time:"09:00",appointment_end_time:"10:00"})).toEqual(prima);
  });
  it("preserva la durata evitando pausa e mezzanotte",()=>{
    const giorno=base.dal;
    expect(finestreConfronto({giorno,inizio:"12:30",fine:"13:30"},true).map(f=>f.inizio)).toEqual(["14:00","15:00","16:00"]);
    expect(finestreConfronto({giorno,inizio:"23:00",fine:"23:59"},false)).toHaveLength(1);
  });
  it("valuta entrambi i margini e richiede un percorso stradale",()=>{
    const r={id:"1",nome:"Ada",fonte:"base",metri:500,secondi:100,margineArrivo:10,margineRientro:10};
    const esito: EsitoVicini={metodo:"strada",senzaOrigine:[],valutati:3,totale:3,risultati:[r,{...r,secondi:30,margineRientro:9},{...r,secondi:20,margineArrivo:8}]};
    expect(migliorePerFascia(esito,10)).toBe(r);
    expect(migliorePerFascia({...esito,metodo:"linea"},0)).toBeUndefined();
  });
  it("combina ricerca e raggio, esclude posizioni sconosciute",()=>{
    const voci=[44,44.001,45,null].map((lat,i)=>({id:String(i),titolo:"Città Nord",cliente:"Rossi",attivita:[] as VoceMappa["attivita"],punto:lat ? {lat,lng:11}:null})) as VoceMappa[];
    expect(cercaTappe(voci,"rossi CITTA","0",1)).toEqual(voci.slice(0,2));
    expect(cercaTappe(voci,"sud","0",1)).toEqual([]);
  });
});

it("spostamento manuale al minuto con durata invariata e limite a mezzanotte",()=>{
  expect(orarioSpostato("09:00","10:00",7,true)).toEqual({inizio:"09:07",fine:"10:07"});
  expect(orarioSpostato("09:00","10:00",840,true).inizio).not.toBe("23:00");
});
