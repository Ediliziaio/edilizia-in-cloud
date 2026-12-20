import { aggiungiGiorni, giorniTra, type FaseCrono } from "./cronoprogramma";
import { previsioneFase } from "./previsioneFase";

export type Vincolo = { dopo?:string; esterno?:boolean; mezzo?:string; materialiDal?:string; squadraDal?:string; mezzoDal?:string };
export type Risorse = { squadra:string[]; mancanti:number; ordinati:number; mezzoAltrove?:boolean };
export type Risultato = { dal:string; al:string; note:string[]; scarto:number|null };

export function scenarioCantiere(fasi:FaseCrono[], oggi:string, lav:(d:string)=>boolean,
  vincoli:Record<string,Vincolo>, risorse:Record<string,Risorse>, pioggia:ReadonlySet<string>) {
  const fine = new Map<string,string>();
  const uso = new Map<string,string>();
  const esiti = new Map<string,Risultato>();
  const aperte = new Set(fasi.filter(f=>f.stato!=="completata").map(f=>f.id));
  for (const f of fasi) if(f.stato==="completata") fine.set(f.id,f.realeFine??aggiungiGiorni(oggi,-1));
  while (aperte.size) {
    const n = aperte.size;
    for(const f of fasi){
      if(!aperte.has(f.id)) continue;
      const v=vincoli[f.id]??{};
      if(v.dopo && aperte.has(v.dopo)) continue;
      aperte.delete(f.id);
      const note:string[]=[];
      const blocca=(motivo:string)=>esiti.set(f.id,{dal:"",al:"",note:[...note,motivo],scarto:null});
      if(v.dopo && !fine.has(v.dopo)){blocca("Predecessore senza previsione");continue;}
      if(f.dateIncoerenti){blocca("Date incoerenti");continue;}
      const r=risorse[f.id]??{squadra:[],mancanti:0,ordinati:0};
      if(!r.squadra.length) note.push("Squadra da confermare");
      if(r.mancanti) note.push("Materiali da ordinare · "+r.mancanti);
      if(r.ordinati) note.push("Consegne da verificare · "+r.ordinati);
      if(r.mezzoAltrove) note.push("Mezzo su altro cantiere");
      if(((r.mancanti||r.ordinati)&&!v.materialiDal)||(r.mezzoAltrove&&!v.mezzoDal)){blocca("Indica disponibilità");continue;}
      const stima=previsioneFase(f,oggi,lav);
      let giorni=stima?.restanti??0;
      if(!stima){
        if(!f.previstoInizio||!f.previstoFine||giorniTra(f.previstoInizio,f.previstoFine)>3650){blocca("Pianifica le date");continue;}
        for(let d=f.previstoInizio;d<=f.previstoFine;d=aggiungiGiorni(d,1)) if(lav(d)) giorni++;
        giorni=Math.max(1,Math.ceil(giorni*(100-f.avanzamento)/100));
        note.push("Durata da piano");
      } else note.push("Ritmo osservato");
      let inizio=stima?aggiungiGiorni(oggi,1):oggi;
      const slitta=(d:string|undefined,causa:string)=>{if(d && d>inizio){inizio=d;note.push(causa);}};
      slitta(f.previstoInizio??undefined,"Inizio previsto");
      if(v.dopo) slitta(aggiungiGiorni(fine.get(v.dopo)!,1),"Attesa fase precedente");
      slitta(v.squadraDal,"Disponibilità squadra");
      slitta(v.materialiDal,"Attesa materiali");
      slitta(v.mezzoDal,"Disponibilità mezzo");
      const chiavi=[...r.squadra,...(v.mezzo?["mezzo:"+v.mezzo]:[])];
      for(const k of chiavi) slitta(uso.get(k),k.startsWith("mezzo:")?"Mezzo condiviso":"Squadra condivisa");
      let dal="",al="",fermi=0;
      for(let i=0;i<3660 && giorni>0;i++){
        const d=aggiungiGiorni(inizio,i);
        if(!lav(d))continue;
        if(v.esterno && pioggia.has(d)){fermi++;continue;}
        if(!dal)dal=d;
        al=d;giorni--;
      }
      if(giorni){blocca("Oltre l’orizzonte di calcolo");continue;}
      if(fermi)note.push("Sospensioni meteo · "+fermi);
      for(const k of chiavi)uso.set(k,aggiungiGiorni(al,1));
      fine.set(f.id,al);
      esiti.set(f.id,{dal,al,note:[...new Set(note)],scarto:f.previstoFine?giorniTra(f.previstoFine,al):null});
    }
    if(n===aperte.size){
      for(const id of aperte)esiti.set(id,{dal:"",al:"",scarto:null,note:["Verifica dipendenze circolari"]});
      break;
    }
  }
  return esiti;
}
