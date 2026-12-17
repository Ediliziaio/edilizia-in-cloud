type Banca = {status:string|null; institution_name:string|null;created_at?:string|null;last_sync_at?:string|null};
const ora=3600000;
export function ritardoBanca(c:Banca,adesso:number){
  if(c.status!=="linked")return false;
  const data=Date.parse(c.last_sync_at||c.created_at||"");
  return !Number.isFinite(data)||adesso-data>=24*ora;
}
export function raggruppaBanche<T extends Banca>(rows:T[],adesso:number){
  const principali:T[]=[],storico:T[]=[],nomi=new Set<string>();
  for(const c of rows){
    if(c.status!=="pending"){principali.push(c);continue;}
    const nome=c.institution_name?.trim().toLowerCase();
    const anonimo=!nome||nome==="banca da scegliere";
    const chiave=anonimo?"":nome;
    const vecchio=adesso-Date.parse(c.created_at??"")>=24*ora;
    if(nomi.has(chiave)||(anonimo&&vecchio))storico.push(c);
    else {principali.push(c);nomi.add(chiave);}
  }
  return {principali,storico};
}
export function guidaBanca(nome:string|null){
  if(/banco\s*bpm/i.test(nome??""))return "Apri YouApp manualmente e verifica anche la possibile seconda richiesta per lo storico oltre 90 giorni.";
  if(/unicredit/i.test(nome??""))return "Controlla la richiesta nel canale di sicurezza indicato da UniCredit e torna alla scheda di collegamento.";
  if(/intesa\s*sanpaolo/i.test(nome??""))return "Controlla il dispositivo associato al profilo Intesa Sanpaolo e torna alla scheda di collegamento.";
  return "Completa l’autorizzazione nel canale indicato dalla banca e torna alla stessa scheda del browser.";
}
export function intervalliVuoti(date:string[]){
  const giorni=[...new Set(date)].sort();
  const buchi:string[]=[];
  for(let i=1;i<giorni.length;i++){
    const a=Date.parse(giorni[i-1]),b=Date.parse(giorni[i]);
    if(b-a>=15*24*ora){
      const fmt=(n:number)=>new Date(n).toISOString().slice(0,10).split("-").reverse().join("/");
      buchi.push(fmt(a+24*ora)+" – "+fmt(b-24*ora));
    }
  }
  return buchi;
}
