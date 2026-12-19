import { analizza, type Catalogo } from "./analisiNota";
import { modificaNota } from "./modificheNota";
import type { Giornata } from "./giornata";

type Tipo = "persona" | "mezzo" | "cantiere" | "ora";
export type Evidenza = { da:number; a:number; tipo:Tipo };

export interface RigaAppunti {
  titolo: string;
  persone: string[];
  mezzi: string[];
  orario: string;
  da: number;
  a: number;
  fascia?: {da:number; a:number; inizio:string; fine:string};
}
export interface ConflittoAppunti {
  riga: number;
  risorse: string;
  altro: string;
  da: string;
  a: string;
}
export function leggiAppunti(testo:string, c:Catalogo, giornata:Giornata, alias?:string, oggi?:string) {
  const evidenze:Evidenza[] = [];
  const avvisi = new Set<string>();
  const parole = new Map<string,Tipo>();
  const conflitti:ConflittoAppunti[] = [];
  const vuota = {evidenze, conflitti, avvisi:[] as string[], righe:[] as RigaAppunti[]};
  if (!testo.trim()) return vuota;
  if (/\bripeti\b/i.test(testo)) return {...vuota,avvisi:["Verifica le date nella proposta di ripetizione."]};
  const comando = modificaNota(testo,giornata,c,alias);
  if (comando) return {...vuota,avvisi:[comando.errore || "Modifica da controllare con Analizza programmazione."]};
  const proposte = analizza(testo,c,giornata.giorno,alias,oggi);
  const impegni = giornata.interventi.map(i=>({
    titolo:i.titolo, cantiere:i.orderId, inizio:i.inizio, fine:i.fine, persone:i.persone, mezzi:i.mezzi
  }));
  function segna(tipo:Tipo,...nomi:(string|null|undefined)[]) {
    for(const n of nomi) if(n && n.trim().length>1) parole.set(n.trim(),tipo);
  }
  let posizione = 0;
  const righe = proposte.map((r,k):RigaAppunti=>{
    // La stessa frase può comparire più volte nella nota.
    const da = testo.indexOf(r.originale, posizione);
    const a = da + r.originale.length;
    if (da >= 0) posizione = a;
    const intervallo = r.originale.match(/\b(?:[01]?\d|2[0-3])[:.][0-5]\d(?:[ \t]*[-–—][ \t]*|[ \t]+alle[ \t]+)(?:[01]?\d|2[0-3])[:.][0-5]\d\b/i);
    const inizioTesto = da + (intervallo?.index ?? 0);
    const fascia = da>=0 && intervallo && r.inizio && r.fine && !r.dubbi.includes("Più fasce orarie")
      ? {da:inizioTesto, a:inizioTesto+intervallo[0].length, inizio:r.inizio, fine:r.fine} : undefined;
    const sito = c.commesse.find(x=>x.id===r.cantiere);
    const titolo = sito?.cliente || sito?.codice || sito?.descrizione || r.attivita || "Cantiere da scegliere";
    if(sito) segna("cantiere",sito.cliente,sito.codice,sito.descrizione,sito.indirizzo);
    const persone = r.persone.map(id=>{
      const p=c.persone.find(x=>x.id===id);
      if(!p) return "Persona da verificare";
      const nome=[p.nome,p.cognome].filter(Boolean).join(" ");
      segna("persona",nome,p.nome);
      if(p.assenza) avvisi.add(nome+" · "+p.assenza);
      return nome;
    });
    const mezzi = r.mezzi.map(id=>{
      const m=c.mezzi.find(x=>x.id===id);
      segna("mezzo",m?.nome,m?.targa);
      return m?.nome || "Mezzo da verificare";
    });
    const eccezione = /\b(ferie|malattia|assent[ei]|riposo|permesso)\b/i.test(r.originale);
    for(const dubbio of r.dubbi) if(dubbio!=="Cantiere da scegliere") avvisi.add(dubbio);
    if(!eccezione) {
      for(const i of impegni) {
        if(r.cantiere && r.cantiere!=="libero" && r.cantiere===i.cantiere && (!r.inizio||i.inizio===r.inizio)) continue;
        const comuni = [...persone.filter((_,n)=>i.persone.includes(r.persone[n])),...mezzi.filter((_,n)=>i.mezzi.includes(r.mezzi[n]))];
        if(!comuni.length) continue;
        if(!r.inizio || !r.fine || !i.inizio || !i.fine) avvisi.add(comuni.join(", ")+" · Verifica gli orari con "+i.titolo);
        else if(r.inizio<i.fine && i.inizio<r.fine && r.inizio<r.fine && i.inizio<i.fine) {
          const risorse = comuni.join(", ");
          conflitti.push({riga:k, risorse, altro:i.titolo, da:r.inizio>i.inizio?r.inizio:i.inizio, a:r.fine<i.fine?r.fine:i.fine});
          avvisi.add(risorse+" · Sovrapposizione con "+i.titolo+" ("+i.inizio+"–"+i.fine+")");
        }
      }
      impegni.push({...r,titolo});
    }
    return {da,a,fascia,titolo:eccezione ? "Assenza da verificare" : titolo, persone, mezzi, orario:[r.inizio,r.fine].filter(Boolean).join("–")+(r.fine&&r.inizio>r.fine?" (+1?)":"")};
  });
  const nomi = [...parole.keys()].sort((a,b)=>b.length-a.length).slice(0,500);
  if(nomi.length) {
    const pattern = nomi.map(n=>n.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|");
    const tipi = new Map(nomi.map(n=>[n.toLowerCase(),parole.get(n)!]));
    for(const m of testo.matchAll(new RegExp("(?<![\\p{L}\\d])(?:"+pattern+")(?![\\p{L}\\d])","giu"))) {
      evidenze.push({da:m.index!, a:m.index!+m[0].length,tipo:tipi.get(m[0].toLowerCase())!});
    }
  }
  for(const m of testo.matchAll(/\b(?:(?:ore|alle|dalle)\s+(?:[01]?\d|2[0-3])(?:[:.][0-5]\d)?|(?:[01]?\d|2[0-3])[:.][0-5]\d)\b/gi)) {
    evidenze.push({da:m.index!,a:m.index!+m[0].length,tipo:"ora"});
  }
  evidenze.sort((a,b)=>a.da-b.da);
  return {evidenze, righe, conflitti, avvisi:[...avvisi]};
}
