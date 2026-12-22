import { createRoot } from "react-dom/client";
import { useState } from "react";
import { PianificaAssegnazione } from "../src/components/orders/PianificaAssegnazione";
import { incarichiSottofasi } from "../src/lib/orders/previsionaleLavoro";
import { pianoIncarichi } from "../src/lib/orders/pianoIncarichi";

async function post(url:string,data:unknown){
  const res=await fetch(url,{method:"POST",body:JSON.stringify(data)});
  const result=await res.json();
  if(!res.ok) throw Object.assign(new Error(result.message || "Accesso negato"),result);
  return result;
}
type User={actor:string;edit:boolean;fase:string;dal:string;al:string};
export function Lab({initial}:{initial:User|null}){
  const [user,set]=useState(initial);
  const [error,fail]=useState(false);
  if(!user)return <form onSubmit={async e=>{
    e.preventDefault();
    try{set(await post("/login",Object.fromEntries(new FormData(e.currentTarget))))}
    catch{fail(true)}
  }}>
    <label>Operatore<input name="name"/></label>
    <label>Password<input type="password" name="password"/></label>
    <button>Entra</button>{error && <p>Accesso negato</p>}
  </form>;
  const sub = "10000000-0000-4000-a000-000000000005";
  const voce = location.hash==="#voce";
  return <><h1>{user.actor}</h1>{user.edit && <PianificaAssegnazione
    persone={[{id:"10000000-0000-4000-a000-000000000003",label:"Operaio prova"}]}
    ambiti={[voce ? {id:sub,faseId:user.fase,sottofaseId:sub,nome:"Voce posa"} : {id:user.fase,faseId:user.fase,nome:"Posa",dal:user.dal,al:user.al}]}
    calendario={{lavorativo:()=>true,sabato:false}} squadre={[]}
    puoPersone puoDate puoVoci puoSquadre={false} onOccupato={()=>{}}
    onPassaggi={p=>[{nome:"Salvataggio congiunto",compatibilita:[],esegui:()=>post("/save",{
      order:"10000000-0000-4000-a000-000000000001",
      plan:pianoIncarichi(p.ambiti,p.periodo,p.diretti,incarichiSottofasi(p.ambiti,p.persone,[],()=>false),[],[])
    })}]}
  />}</>;
}
fetch("/state").then(r=>r.ok?r.json():null).then(initial=>{
  createRoot(document.getElementById("root")!).render(<Lab initial={initial}/>);
});
