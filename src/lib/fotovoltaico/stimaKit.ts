type Kit = { descrizione?:string|null; fv_kwp?:number|null; fv_accumulo_kwh?:number|null; voci?:unknown[] };
type Articolo = Record<string,unknown>;
export type StimaVoce = {nome:string;quantita:number;motivo:string;id?:string;foto?:string;valore?:number};
const num=(s:string)=>Number(s.replace(",","."));
const modello=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,"");
const titolo=(a:Articolo)=>modello(String(a.descrizione??"").replace(/\bmod\./gi,""));

/** Proposte isolate dalla distinta salvata e dal prezzo a corpo. */
export function stimaKit(k:Kit|undefined,catalogo:Articolo[]):StimaVoce[]{
 if(!k?.descrizione||k.voci?.length)return [];
 const parti=k.descrizione.split("·").map(t=>t.trim());
 const pannello=parti[0].match(/^(\d+) pannelli (.+?) (\d{3,4})\s*Wp?\b/i);
 if(!pannello||!Number(pannello[1]))return [];
 const righe:StimaVoce[]=[];
 const aggiungi=(nome:string,quantita:number,candidati:Articolo[],problema:string)=>{
   const a=candidati.length===1?candidati[0]:undefined;
   const valido=a&&!problema&&a.listino_family_id;
   righe.push({nome,quantita,motivo:problema||(candidati.length>1?"Più varianti":!valido?"Nessuna corrispondenza esatta":"Modello e taglia corrispondenti"),
    ...(valido&&a?{id:String(a.listino_family_id),foto:typeof a.immagine_url==="string"?a.immagine_url:undefined,
     valore:Number(a.prezzo_vendita)>0?Number(a.prezzo_vendita)*quantita:undefined}:{})});
 };
 const n=Number(pannello[1]),w=Number(pannello[3]);
 const attivi=catalogo.filter(a=>a.attivo!==false);
 const moduli=attivi.filter(a=>a.categoria_fv==="pannello"&&Number(a.potenza_w)===w&&titolo(a)===modello(pannello[2])+w+"w");
 aggiungi(pannello[2]+" "+w+" W",n,moduli,Number(k.fv_kwp)>0&&Math.abs(n*w-Number(k.fv_kwp)*1000)<.01?"":"Potenza totale incoerente");
 for(const parte of parti.slice(1)){
   const inv=parte.match(/^inverter (.+?) da ([\d,.]+) kW$/i);
   if(inv){
     const codice=inv[1].replace(/\b(ibrido|monofase|trifase)\b/gi,"").trim();
     const modelli=attivi.filter(a=>a.categoria_fv==="inverter"&&codice&&titolo(a).endsWith(modello(codice))&&!(/trifase/i.test(parte)&&/monofase/i.test(String(a.descrizione))));
     const esatti=modelli.filter(a=>Number(a.potenza_kw)===num(inv[2]));
     // Grafie simili indicano un candidato da controllare, mai un codice equivalente.
     const sigla=codice.match(/^WeCo (ESX|XTR)$/i)?.[1];
     const simili=sigla?attivi.filter(a=>a.categoria_fv==="inverter"&&titolo(a).endsWith("weko"+sigla.toLowerCase())):[];
     const simile=simili.length===1?simili[0]:undefined;
     const avviso=simile?"Verifica WeCo / Weko · "+(simile.potenza_kw?"listino "+simile.potenza_kw+" kW":"potenza assente"):"";
     aggiungi(parte,1,esatti,modelli.length&&!esatti.length?"Potenza diversa o mancante":modelli.length?"":avviso);
   }
   const acc=parte.match(/^accumulo (.+?) da ([\d,.]+) kWh(?: \((\d+) × ([\d,.]+) kWh\))?/i);
   const tesla=parte.match(/^(\d+) × (Tesla Powerwall 3) \(([\d,.]+) kWh\)/i);
   if(acc||tesla){
     const q=Number(acc?.[3]??tesla?.[1]??1),capacita=num(acc?.[4]??acc?.[2]??tesla![3]);
     const nome=acc?.[1]??tesla![2];
     const modelli=attivi.filter(a=>a.categoria_fv==="accumulo"&&titolo(a).includes(modello(nome))&&!/gateway/i.test(titolo(a)));
     const esatti=modelli.filter(a=>Number(a.capacita_kwh)===capacita);
     const discordanza=Math.abs(q*capacita-Number(k.fv_accumulo_kwh))>.001||(acc&&num(acc[2])!==q*capacita);
     aggiungi(acc?.[3]?nome+" "+capacita+" kWh":parte.replace(/^\d+ × /,""),q,esatti,discordanza?"Capacità totale incoerente":modelli.length&&!esatti.length?"Capacità diversa dal listino"+(modelli.length===1?" · "+modelli[0].capacita_kwh+" kWh":""):"");
   }
 }
 return righe;
}
export function stimaPdf(righe:StimaVoce[]){
 return righe.map(r=>({descrizione:r.nome,quantita:r.quantita,foto:r.foto,dettaglio:"Stima da verificare · "+r.motivo}));
}

