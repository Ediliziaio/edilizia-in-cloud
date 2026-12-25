import type {Riga} from "./verificaEstere";

type Lotto={scade:number;righe:(Omit<Riga,"file">&{bytes?:ArrayBuffer})[]};
export async function lottoLocale(key:string,azione:"salva"|"riprendi"|"elimina",rows:Riga[]=[]){
  const righe:Lotto["righe"]=[];
  if(azione==="salva"){
    for(const {file,...r} of rows)righe.push({...r,bytes:await file?.arrayBuffer()});
  }
  const db=await new Promise<IDBDatabase>((ok,no)=>{
    const req=indexedDB.open("estere-lotti-v1",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("lotti");
    req.onsuccess=()=>ok(req.result);
    req.onerror=()=>no(req.error);
  });
  try{
    return await new Promise<Riga[]>((ok,no)=>{
      const tx=db.transaction("lotti","readwrite");
      const store=tx.objectStore("lotti");
      let dati:Riga[]=[];
      if(azione==="salva")store.put({scade:Date.now()+86400000,righe},key);
      if(azione==="elimina")store.delete(key);
      if(azione==="riprendi"){
        const req=store.get(key);
        req.onsuccess=()=>{
          const saved:Lotto|undefined=req.result;
          if(!saved||saved.scade<Date.now()){store.delete(key);return}
          dati=saved.righe.map(({bytes,...r})=>({...r,file:bytes?new Blob([bytes],{type:r.tipo==="pdf"?"application/pdf":r.tipo==="png"?"image/png":["jpg","jpeg"].includes(r.tipo)?"image/jpeg":"application/xml"}):undefined}));
        };
      }
      tx.oncomplete=()=>ok(dati);
      tx.onabort=()=>no(tx.error);
    });
  }finally{db.close()}
}
export async function inBase64(file?:Blob){
  if(!file)throw Error("Allegato mancante");
  return new Promise<string>((ok,no)=>{
    const reader=new FileReader();
    reader.onload=()=>ok(String(reader.result).split(",")[1]);
    reader.onerror=()=>no(reader.error);
    reader.readAsDataURL(file);
  });
}
