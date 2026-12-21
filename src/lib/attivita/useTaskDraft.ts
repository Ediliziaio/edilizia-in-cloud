import { useMemo, useReducer } from "react";

type Draft = {text:string; assignee?:string; literal?:boolean; payload?:string; id?:string; expires?:number};
function read(key:string):Draft {
  try {
    const d = JSON.parse(sessionStorage.getItem(key) || "null");
    if (typeof d?.text==="string" && d.expires>Date.now()) return d;

  } catch { /* La scheda può vietare lo storage. */ }
  return {text:""};
}

function createStore(key:string,refresh:()=>void) {
  let current=read(key);
  function save(d:Draft) {
    current={...d,expires:Date.now()+86400000};
    try {
      if(d.text) sessionStorage.setItem(key,JSON.stringify(current));
      else sessionStorage.removeItem(key);
    } catch { /* Resta disponibile in memoria. */ }
    refresh();
  }
  return {
    get text(){return current.text},
    get literal(){return current.literal===true},
    get assignee(){return current.assignee},
    setLiteral(literal:boolean){save({text:current.text,literal,assignee:current.assignee})},
    assign(assignee:string){save({text:current.text,literal:current.literal,assignee})},
    edit(text:string){save({text,assignee:current.assignee})},
    request(payload:string){
      const d=current;
      if(d.payload===payload && d.id) return d.id;
      const id=crypto.randomUUID();
      save({...d,payload,id});
      return id;
    },
    clear(id:string){
      const stored=read(key);
      if(current.id===id && (!stored.text || stored.id===id)) save({text:""});
    },
  };
}

export function useTaskDraft(scope:string) {
  const [,refresh]=useReducer((n:number)=>n+1,0);
  return useMemo(()=>createStore("task-draft:v1:"+scope,refresh),[scope]);
}
