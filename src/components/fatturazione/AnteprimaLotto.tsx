import {useEffect,useRef,useState} from "react";
import type {PDFDocumentLoadingTask} from "pdfjs-dist";

export function AnteprimaLotto({file}:{file:Blob}){
 const [zoom,setZoom]=useState(100);
 const [angolo,ruota]=useState(0);
 const host=useRef<HTMLDivElement>(null);
 const [pagina,setPagina]=useState(1);
 const [pagine,setPagine]=useState(0);
 const [stato,setStato]=useState("Caricamento pagina…");
 useEffect(()=>{
   let active=true;
   let task:PDFDocumentLoadingTask|undefined;
   const box=host.current!;
   box.replaceChildren();

   async function mostra(){
     const [pdf,worker,bytes]=await Promise.all([
       import("pdfjs-dist"),import("pdfjs-dist/build/pdf.worker.min.mjs?url"),file.arrayBuffer()
     ]);
     if(!active)return;
     pdf.GlobalWorkerOptions.workerSrc=worker.default;
     task=pdf.getDocument({data:new Uint8Array(bytes),useSystemFonts:true});
     const doc=await task.promise;
     if(!active)return;
     setPagine(doc.numPages);
     const page=await doc.getPage(pagina);
     if(!active)return;
     const size=page.getViewport({scale:1});
     const viewport=page.getViewport({rotation:(page.rotate+angolo)%360,scale:Math.min(1050/size.width,1600/size.height)});
     const canvas=document.createElement("canvas");
     canvas.width=Math.ceil(viewport.width);
     canvas.height=Math.ceil(viewport.height);
     canvas.setAttribute("aria-label","Originale PDF, pagina "+pagina);
     await page.render({canvas,canvasContext:canvas.getContext("2d")!,viewport}).promise;
     if(active){box.append(canvas);setStato("")}
   }
   mostra().catch(()=>{if(active)setStato("Anteprima non disponibile. Scarica l’originale per controllarlo.")});
   return ()=>{active=false;void task?.destroy()};
 },[file,pagina,angolo]);
 function cambia(n:number){setStato("Caricamento pagina…");setPagina(n)}
 return <div className="mt-2">
   {pagine>1&&<div className="flex items-center justify-between">
    <button type="button" disabled={pagina===1} onClick={()=>cambia(pagina-1)}>Precedente</button>
    <span>{pagina} / {pagine}</span>
    <button type="button" disabled={pagina===pagine} onClick={()=>cambia(pagina+1)}>Successiva</button>
   </div>}
   <span role="status">{stato}</span>
   <div className="flex items-center gap-2 my-2">
    <button type="button" aria-label="Riduci" disabled={zoom<=75} onClick={()=>setZoom(zoom-25)}>−</button>
    <button type="button" onClick={()=>setZoom(100)}>{zoom}%</button>
    <button type="button" aria-label="Ingrandisci" disabled={zoom>=225} onClick={()=>setZoom(zoom+25)}>+</button>
    <button type="button" onClick={()=>ruota((angolo+90)%360)}>Ruota 90°</button>
   </div>
   <div ref={host} style={{"--pdf-zoom":zoom+"%"} as React.CSSProperties} className="max-h-[55vh] overflow-auto border rounded-md"/>
 </div>
}
