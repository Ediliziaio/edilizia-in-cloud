import type { Cella } from './computoGriglia.ts';
import type { ComputoStrutturato, ComputoVoceStrutturata } from './computoStrutturato.ts';

const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const totalLabel = /^totale(?:\s+(?:generale|complessivo|lavori))?\s*[:€]?$/i;
const blank: Cella = {testo:'',testoUnito:'',numero:null,formulaSenzaRisultato:false,grassetto:false};
/** Conservative fallback: stable numeric columns, every line reconciled, printed grand total required.
 * Never evaluates formulas or derives a missing quantity/price from an amount. */
export function computoSenzaIntestazione(righe: Cella[][]): ComputoStrutturato | null {
  if (righe.length > 10000) return null;
  const width = Math.min(32, Math.max(0,...righe.map(r=>r.length)));
  const candidates: {d:number;q:number;p:number;i:number;rows:number[]}[]=[];
  for(let d=0;d<Math.min(3,width);d++) {
    const data=righe.flatMap((r,n)=> /[a-zà-ü]/i.test(r[d]?.testo??'') && !totalLabel.test(r[d].testo.trim()) && r.filter(c=>c.numero!==null).length>=3 ? [n]:[]);
    if(data.length<3) continue;
    for(let i=d+3;i<width;i++) for(let p=d+2;p<i;p++) for(let q=d+1;q<p;q++) {
      if(!data.every(n=>[q,p,i].every(c=>righe[n][c]?.numero!=null))) continue;
      if(!data.every(n=>Math.abs(money(righe[n][q].numero!*righe[n][p].numero!)-righe[n][i].numero!)<=0.011)) continue;
      const sums=righe.filter(r=>r.some(c=>totalLabel.test(c.testo.trim())) && r[i]?.numero!=null && r.filter(c=>c.numero!==null).length===1);
      if(sums.length!==1 || Math.abs(money(data.reduce((s,n)=>s+righe[n][i].numero!,0))-sums[0][i].numero!)>0.011) continue;
      // Do not silently drop a partially populated sales row.
      if(righe.some((r,n)=>!data.includes(n) && !totalLabel.test(r[d]?.testo.trim()??'') && /[a-zà-ü]/i.test(r[d]?.testo??'') && (r[p]?.numero!=null || r[i]?.numero!=null || r[p]?.formulaSenzaRisultato || r[i]?.formulaSenzaRisultato))) continue;
      candidates.push({d,q,p,i,rows:data});
    }
  }
  if(!candidates.length) return null;
  // Repeated intermediate factors can coincidentally match: ambiguity is not a successful import.
  const signatures=new Set(candidates.map(c=>c.rows.map(n=>`${righe[n][c.d].testo}|${righe[n][c.q].numero}|${righe[n][c.p].numero}|${righe[n][c.i].numero}`).join('\n')));
  if(signatures.size!==1) return null;
  const c=candidates.sort((a,b)=>b.q-a.q)[0];
  let zone='',section=''; const voci: ComputoVoceStrutturata[]=[];
  const indices=new Set(c.rows);
  righe.forEach((r,n)=>{
    const desc=(r[c.d]??blank).testo.trim();
    if(!indices.has(n)) {
      if(/^zona\b/i.test(desc)) {zone=desc;section='';}
      else if(/^(?:sub\s*\d|piano\b|ambiente\b)/i.test(desc)) section=desc;
      return;
    }
    const unitMatch=/\((cadauno|cad\.?|pz|mt|ml|mq|mc|m[²³23]|m|kg|h|ml\s*\/\s*cm)\)/i.exec(desc);
    const raw=unitMatch?.[1].replace(/\s+/g,'')??'';
    const unit=/^(?:cadauno|cad\.?|pz)$/i.test(raw)?'cad':/^mt$/i.test(raw)?'ml':raw;
    const warnings:string[]=[];
    if(!unit) warnings.push('Unità non indicata nel documento: da completare.');
    if(raw.includes('/')) warnings.push('Unità composta del documento: verificare la base del prezzo prima di confermare.');
    const notes=r.slice(c.i+1).map(x=>x.testo).filter(Boolean).join(' ');
    const quantity=r[c.q].numero!,price=r[c.p].numero!,amount=r[c.i].numero!;
    if(quantity===0) warnings.push('Quantità a zero nel documento originale.');
    const chapter=[zone,section].filter(Boolean).join(' · ');
    voci.push({numero_ordine:String(voci.length+1),codici:[],codice_tariffa:'',descrizione:desc+(notes?'\n'+notes:''),descrizione_troncata:false,
      unita_misura:unit,quantita:quantity,prezzo_unitario:price,importo:amount,sezione:chapter||null,
      super_categoria:null,categoria:chapter?{numero:null,nome:chapter}:null,sotto_categoria:null,is_sicurezza:false,is_detrazione:quantity<0||amount<0,a_corpo:false,misure:[],pagina:null,
      provenienza_documentale:{posizione:`riga tabella ${n+1}`,cella:`${String.fromCharCode(65+c.d)}${n+1}`},avvisi:warnings});
  });
  return {formato:'excel',metadata:{},voci,totale_dichiarato:money(voci.reduce((s,v)=>s+v.importo!,0)),riepiloghi:[],prezzari:[],
    avvisi:['Tabella senza intestazioni: colonne riconosciute verificando quantità × prezzo e totale del documento. Le misure intermedie restano nel file originale; nessuna formula o dimensione è stata inventata.']};
}
