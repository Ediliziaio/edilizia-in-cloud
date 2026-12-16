import {testoListino} from "../../../supabase/functions/_shared/fvListino";
type Extra={descrizione:string;listino_id:string|null;quantita:number};
type Voce={nome:string;descrizione?:string|null;famigliaId?:string|null;quantita:number};
const normalizza=(s:string)=>s.trim().replace(/\s+/g," ").toLocaleLowerCase("it-IT");
export function separaExtraKit<T extends Extra>(extra:T[],voci:Voce[]){
 const residui=voci.map(v=>({...v}));
 const rimasti:T[]=[],inclusi:T[]=[];
 for(const r of extra){
  let q=r.quantita;
  for(const v of residui){
   if(!(q>0&&v.quantita>0))continue;
   if(r.listino_id&&v.famigliaId?r.listino_id!==v.famigliaId:!normalizza(r.descrizione)||![v.nome,testoListino(v.nome,v.descrizione)].map(normalizza).includes(normalizza(r.descrizione)))continue;
   const n=Math.min(q,v.quantita);
   q-=n;v.quantita-=n;
  }
  if(q===r.quantita){rimasti.push(r);continue}
  inclusi.push({...r,quantita:r.quantita-q});
  if(q>0)rimasti.push({...r,quantita:q});
 }
 return {rimasti,inclusi};
}
