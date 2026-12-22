import {parti} from "./dettagliEstere";
import { leggi,confronta,type Riga } from "./verificaEstere";
import {unzipSync} from "fflate";
import {getDocument,GlobalWorkerOptions,PDFWorker} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
GlobalWorkerOptions.workerSrc=worker;

async function pdf(bytes:Uint8Array,worker:PDFWorker){
  const task=getDocument({data:bytes,worker,useSystemFonts:true});
  try {
    const doc=await task.promise;
    if(doc.numPages>150) throw Error();
    let testo="";
    for(let i=1;i<=doc.numPages;i++){
      const pagina=await doc.getPage(i);
      testo+="\f"+(await pagina.getTextContent()).items.map(x=>"str" in x?x.str:"").join(" ");
      pagina.cleanup();
    }
    return testo;
  } finally {await task.destroy()}
}

export async function analizza(files:File[],progress:(v:string)=>void){
  const righe:Riga[]=[];
  let totale=0;
  let ocr:Record<string,unknown>={};
  const indice=files.find(f=>f.name.endsWith(".ocr.json"));
  if(indice){
    if(indice.size>8000000)throw Error("Indice OCR troppo grande");
    ocr=JSON.parse(await indice.text());
    if(!ocr||typeof ocr!=="object"||Array.isArray(ocr))throw Error("Indice OCR non valido");
  }
  const lettore=new PDFWorker();
  async function aggiungi(nome:string,b:Uint8Array){
    if(righe.length>=1000||b.length>32e6||(totale+=b.length)>250e6)throw Error("Riduci il lotto o la dimensione dei file");
    progress("Analisi file "+(righe.length+1));
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(b))),x=>x.toString(16).padStart(2,"0")).join("");
    const file=new Blob([new Uint8Array(b)],{type:/\.pdf$/i.test(nome)?"application/pdf":/\.jpe?g$/i.test(nome)?"image/jpeg":/\.png$/i.test(nome)?"image/png":"application/xml"});
    try{
      const testo=/\.pdf$/i.test(nome)?await pdf(b,lettore):/\.xml$/i.test(nome)?new TextDecoder().decode(b):"";
      const r=leggi(nome,hash,testo);
      if(r.stato==="PDF multiplo")r.parti=parti(testo.split("\f").slice(1));
      if(["pdf","xml","jpg","jpeg","png"].includes(r.tipo))r.file=file;
      const lettura=ocr[hash];
      if(!testo.trim()&&typeof lettura==="string"&&lettura.trim()){
        r.ocr=lettura.slice(0,40000);
        r.stato="OCR locale · verifica manuale";
      }
      righe.push(r);
    } catch {righe.push({...leggi("",hash,""),nome,stato:"File illeggibile"})}
  }
  try {
  for(const file of files){
    if(file===indice)continue;
    if(file.size>100e6)throw Error("File oltre 100 MB");
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(!/\.zip$/i.test(file.name)){await aggiungi(file.name,bytes);continue}
    let size=totale;
    const nomi=new Set<string>();
    const entries=unzipSync(bytes,{filter:f=>{
      if(f.name.endsWith("/"))return false;
      if(nomi.has(f.name)||nomi.size>=1000||f.originalSize>32e6||(size+=f.originalSize)>250e6)throw Error("Archivio troppo grande o nomi duplicati");
      nomi.add(f.name);return true;
    }});
    for(const [name,b] of Object.entries(entries))await aggiungi(name,b);
  }
  return confronta(righe);
  } finally {lettore.destroy()}
}
