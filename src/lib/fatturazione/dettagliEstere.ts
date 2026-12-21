export function parti(pagine:string[]){
  const numeri=pagine.map(p=>[...new Set(p.match(/FUE\/[A-Z0-9/]+/g))]);
  if(numeri.some(ns=>ns.length!==1))return [];
  const gruppi:{numero:string;indici:number[]}[]=[];
  for(const [i,[numero]] of numeri.entries()){
    if(gruppi.at(-1)?.numero!==numero){
      if(gruppi.some(g=>g.numero===numero))return [];
      gruppi.push({numero,indici:[]});
    }
    gruppi[gruppi.length-1].indici.push(i);
  }
  return gruppi.length>1?gruppi:[];
}

// Importi nella stessa valuta. Arrotondamento solo sul residuo convertito.
export function residuo(totale:string,acconti:string[],cambio:string,addebiti:string[]=[],inverso=false){
  const parse=(v:string,cifre:number)=>{
    const [a,b=""]=v.trim().replace(",",".").split(".");
    if(!/^\d{1,12}([,.]\d+)?$/.test(v.trim())||b.length>cifre)throw Error("Controlla importi e cambio");
    return BigInt(a+b.padEnd(cifre,"0"));
  };
  const t=addebiti.reduce((n,x)=>n+parse(x,2),parse(totale,2)), c=parse(cambio,8);
  const a=acconti.reduce((n,x)=>n+parse(x,2),0n);
  if(!c||!t||a>t)throw Error("Controlla il cambio e gli acconti rispetto al totale");
  const euro=inverso?((t-a)*100000000n+c/2n)/c:((t-a)*c+50000000n)/100000000n;
  if(t>BigInt(Number.MAX_SAFE_INTEGER)||euro>BigInt(Number.MAX_SAFE_INTEGER))throw Error("Importo troppo elevato");
  return {saldo:Number(t-a)/100,euro:Number(euro)/100};
}

export async function estraiParte(file:Blob,indici:number[]){
  const {PDFDocument}=await import("pdf-lib");
  const origine=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});
  const copia=await PDFDocument.create();
  for(const pagina of await copia.copyPages(origine,indici))copia.addPage(pagina);
  return new Blob([new Uint8Array(await copia.save())],{type:"application/pdf"});
}
export function scarica(file:Blob,nome:string){
  const link=document.createElement("a");
  link.href=URL.createObjectURL(file);
  link.download=nome.split(/[\\/]/).pop()||"documento";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
export type Allegati={pdf:Blob;xml:Blob};
export async function archivio(chiave:string,dati?:Allegati){
  const bytes=dati?{pdf:await dati.pdf.arrayBuffer(),xml:await dati.xml.arrayBuffer()}:undefined;
  const db=await new Promise<IDBDatabase>((ok,no)=>{
    const req=indexedDB.open("estere-allegati-v1",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("coppie");
    req.onsuccess=()=>ok(req.result);
    req.onerror=()=>no(req.error);
  });
  try{
    return await new Promise<Allegati|undefined>((ok,no)=>{
      const tx=db.transaction("coppie",dati?"readwrite":"readonly");
      const store=tx.objectStore("coppie");
      const req=bytes?store.put(bytes,chiave):store.get(chiave);
      tx.oncomplete=()=>{
        if(dati||!req.result)return ok(dati);
        ok({pdf:new Blob([req.result.pdf],{type:"application/pdf"}),xml:new Blob([req.result.xml],{type:"application/xml"})});
      };
      tx.onabort=()=>no(tx.error);
    });
  }finally{db.close()}
}

// CSV locale in formato Date,USD,GBP,... con unità di valuta estera per 1 euro.
export function cambioStorico(csv:string,data:string,valuta:string){
  const righe=csv.replace(/^\uFEFF/,"").trim().split(/\r?\n/).map(x=>x.split(",").map(v=>v.trim()));
  const intestazione=righe.shift()??[];
  const idx=intestazione.indexOf(valuta);
  const valori=righe.filter(r=>r[0]===data);
  if(!data||intestazione[0]!=="Date"||idx<1||idx!==intestazione.lastIndexOf(valuta)||valori.length!==1)
    throw Error("Controlla data, valuta e intestazione del CSV");
  const t=valori[0][idx];
  if(!/^\d+(?:\.\d+)?$/.test(t)||!(Number(t)>0)||!Number.isFinite(1/Number(t)))
    throw Error("Cambio non disponibile per questa data");
  const risultato=(1/Number(t)).toFixed(8);
  if(!Number(risultato))throw Error("Cambio fuori intervallo");
  return risultato;
}

// Il PDF di origine rimane intatto. Nessuna pagina può essere omessa o ripetuta.
export async function estraiTutte(file:Blob,gruppi:{numero:string;indici:number[]}[]){
  const [{PDFDocument},{zipSync}]=await Promise.all([import("pdf-lib"),import("fflate")]);
  const originale=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});
  const pagine=gruppi.flatMap(g=>g.indici);
  if(gruppi.length<2||pagine.length!==originale.getPageCount()||pagine.some((p,i)=>p!==i)||
    gruppi.some(g=>!g.indici.length||!g.numero)||new Set(gruppi.map(g=>g.numero)).size!==gruppi.length)
    throw Error("Controlla la sequenza delle pagine");
  const files:Record<string,Uint8Array>={};
  for(const [i,g] of gruppi.entries()){
    const pdf=await PDFDocument.create();
    for(const pagina of await pdf.copyPages(originale,g.indici))pdf.addPage(pagina);
    files[(i+1)+"-"+g.numero.replace(/[^A-Z0-9_-]/gi,"-")+".pdf"]=await pdf.save();
  }
  return new Blob([new Uint8Array(zipSync(files,{level:0}))],{type:"application/zip"});
}
