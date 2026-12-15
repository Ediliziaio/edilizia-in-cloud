const giornoRoma=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit"});
export function periodoVoce(data:Date) {
  const oggi=giornoRoma.format(data);
  const primo=oggi.slice(0,7)+"-01";
  const utc=Date.parse(primo+"T00:00:00Z");
  const ore=Number(new Intl.DateTimeFormat("it-IT",{hour:"2-digit",hourCycle:"h23",timeZone:"Europe/Rome"}).format(utc));
  return {oggi,inizio:new Date(utc-ore*3600000).toISOString()};
}

type Voce={agent_v2_id:string|null;agent_id:string|null;created_at:string|null;duration_min:number;cost_billed_total:number;llm_model:string;tts_model:string};
export function riepilogaVoce(righe:Voce[],vecchi:{id:string;name:string}[],nuovi:{id:string;nome:string}[],oggi:string) {
  const nomi=new Map([...vecchi.map(a=>[a.id,a.name] as const),...nuovi.map(a=>[a.id,a.nome] as const)]);
  const gruppi=new Map<string,{agent_id:string;name:string;calls:number;minutes:number;cost:number;oggi:number;llm:string;tts:string}>();
  for(const r of righe){
    const id=r.agent_v2_id??r.agent_id??"senza-agente";
    const g=gruppi.get(id)??{agent_id:id,name:nomi.get(id)??"Agente non identificato",calls:0,minutes:0,cost:0,oggi:0,llm:r.llm_model,tts:r.tts_model};
    if(g.llm!==r.llm_model) g.llm="Vari";
    if(g.tts!==r.tts_model) g.tts="Vari";
    g.calls++;
    g.minutes+=Number(r.duration_min);
    g.cost+=Number(r.cost_billed_total);
    if(r.created_at && giornoRoma.format(new Date(r.created_at))===oggi) g.oggi+=Number(r.cost_billed_total);
    gruppi.set(id,g);
  }
  return Array.from(gruppi.values()).sort((a,b)=>b.cost-a.cost);
}

export function previsioneVoce(spesa:number,oggi:string) {
  const [anno,mese,giorno]=oggi.split("-").map(Number);
  return spesa*new Date(Date.UTC(anno,mese,0)).getUTCDate()/giorno;
}
export function csvVoce(righe:ReturnType<typeof riepilogaVoce>) {
  const cella=(v:string)=>'"'+(/^[\s]*[=+@-]/.test(v)?"'":"")+v.replaceAll('"','""')+'"';
  const num=(v:number)=>v.toFixed(6).replace(".",",");
  return ["Agente;Chiamate;Minuti;Spesa oggi EUR;Spesa mese EUR;Media per chiamata EUR",
    ...righe.map(r=>[cella(r.name),r.calls,num(r.minutes),num(r.oggi),num(r.cost),num(r.cost/r.calls)].join(";"))].join("\r\n");
}
