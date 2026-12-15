import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatoDrive,resolveMediaLibraryOpenTarget,type MediaLibraryItem } from "@/lib/mediaLibrary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog,DialogTitle,DialogDescription,DialogContent,DialogHeader } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

async function scarica(file:MediaLibraryItem) {
  const destinazione=resolveMediaLibraryOpenTarget(file);
  if(destinazione.kind!=="storage") throw Error();
  const {data,error}=await supabase.storage.from(destinazione.storageBucket).download(destinazione.storagePath);
  if(error||!data) throw Error();
  return data;
}

export function ZipDrive({files,svuota}:{files:MediaLibraryItem[];svuota:()=>void}) {
  const t=useT();
  const [numero,aggiorna]=useState<number|null>(null);
  const limite=50*1024*1024;
  const eccesso=files.length>50 || files.reduce((tot,f)=>tot+(f.fileSize??0),0)>limite;
  async function scaricaZip(){
    aggiorna(0);
    try {
      const {default:JSZip}=await import("jszip");
      const zip=new JSZip();
      let peso=0;
      for(const [i,file] of files.entries()){
        const dati=await scarica(file);
        peso+=dati.size;
        if(peso>limite){ toast.error(t("Seleziona meno file. Limite di 50 MB superato."));return; }
        zip.file(String(i+1)+"-"+file.fileName.replace(/[^\p{L}\p{N}._ -]/gu,"_").slice(-150),dati);
        aggiorna(i+1);
      }
      const link=document.createElement("a");
      link.href=URL.createObjectURL(await zip.generateAsync({type:"blob"}));
      link.download="EiC-Drive.zip";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    } catch {toast.error(t("ZIP non creato. Verifica che tutti i file siano disponibili."));}
    finally {aggiorna(null);}
  }
  if(!files.length && numero===null) return null;
  return <div className="flex flex-wrap items-center gap-2 text-xs">
    <Button size="sm" disabled={eccesso||numero!==null||!files.length} onClick={scaricaZip}>{t("Scarica ZIP")} · {numero!==null?numero+"/":""}{files.length}</Button>
    <Button size="sm" variant="ghost" disabled={numero!==null} onClick={svuota}>{t("Deseleziona")}</Button>
    {t("Fino a 50 file e 50 MB nei risultati visibili")}
  </div>;
}

export function AzioniDrive({file,azienda,modifica,aggiorna,cestinoDisponibile}:{
  file:MediaLibraryItem;azienda:string;modifica:boolean;aggiorna:()=>void;cestinoDisponibile:boolean;
}) {
  const t=useT();
  const [scelta,apri]=useState<"link"|"pdf"|"nome"|"cestino"|null>(null);
  const [testo,scrivi]=useState("");
  const [nome,rinomina]=useState(file.fileName);
  const [occupato,attendi]=useState(false);
  const [esito,mostra]=useState("");
  const cestino=file.status==="drive_trash";
  async function esegui(){
    attendi(true); mostra("");
    try {
      if(scelta==="link"){
        if(!modifica||cestino||file.storageBucket!=="eic-drive"||!file.storagePath) throw Error();
        const {data,error}=await supabase.storage.from("eic-drive").createSignedUrl(file.storagePath,900);
        if(error||!data) throw Error();
        await navigator.clipboard.writeText(data.signedUrl);
        toast.success(t("Link copiato. Scade tra 15 minuti."));apri(null);
      }else if(scelta==="pdf"){
        const bytes=await scarica(file);
        if(bytes.size>25000000){mostra(t("PDF oltre 25 MB"));return;}
        const pdf=await import("pdfjs-dist");
        pdf.GlobalWorkerOptions.workerSrc=(await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
        const task=pdf.getDocument({data:new Uint8Array(await bytes.arrayBuffer())});
        try {
          const doc=await task.promise;
          const pagine:number[]=[];
          for(let n=1;n<=Math.min(doc.numPages,200);n++){
            const pagina=await doc.getPage(n);
            const contenuto=await pagina.getTextContent();
            if(contenuto.items.map(x=>"str" in x?x.str:"").join(" ").toLowerCase().includes(testo.trim().toLowerCase())) pagine.push(n);
            pagina.cleanup();
          }
          mostra((pagine.length?t("Pagine trovate")+" "+pagine.join(", "):t("Testo non trovato. Le scansioni possono richiedere OCR."))+
            (doc.numPages>200?" · "+t("Solo prime 200 pagine"):""));
        } finally {await task.destroy();}
      }else if(modifica&&cestinoDisponibile&&file.source==="drive_archive"){
        const modificaNome=scelta==="nome";
        const cambi=modificaNome?{name:nome.trim()}:{trashed_at:cestino?null:new Date().toISOString()};
        let q=supabase.from("media_library_files").update(cambi).eq("id",file.id.slice(6)).eq("company_id",azienda).eq("name",file.fileName);
        q=cestino?q.not("trashed_at","is",null):q.is("trashed_at",null);
        const {data,error}=await q.select("id").maybeSingle();
        if(error||!data) throw Error();
        apri(null);aggiorna();
        toast.success(modificaNome?t("Nome aggiornato"):cestino?t("File ripristinato"):t("Spostato nel cestino"));
      }
    }catch{mostra(t("Operazione non riuscita. Controlla i permessi e la disponibilità del file."));}
    finally{attendi(false);}
  }
  const pdf=formatoDrive(file)==="PDF" && resolveMediaLibraryOpenTarget(file).kind==="storage" && (file.fileSize??0)<=25000000;
  if(!pdf&&!modifica) return null;
  return <div className="mb-2 flex flex-wrap gap-1">
    {pdf&&!cestino&&<Button size="sm" variant="outline" onClick={()=>{mostra("");apri("pdf");}}>{t("Cerca nel PDF")}</Button>}
    {modifica&&!cestino&&file.storageBucket==="eic-drive"&&<Button size="sm" variant="outline" onClick={()=>{mostra("");apri("link");}}>{t("Link temporaneo")}</Button>}
    {modifica&&cestinoDisponibile&&<>
      {!cestino&&<Button size="sm" variant="outline" onClick={()=>{mostra("");apri("nome");}}>{t("Rinomina")}</Button>}
      <Button size="sm" variant="outline" onClick={()=>{mostra("");apri("cestino");}}>{cestino?t("Ripristina"):t("Sposta nel cestino")}</Button>
    </>}
    <Dialog open={scelta!==null} onOpenChange={v=>{if(!v&&!occupato)apri(null);}}>
      <DialogContent><DialogHeader><DialogTitle className="break-all">{file.fileName}</DialogTitle>
      <DialogDescription>{scelta==="link"?t("Chiunque riceve il link può leggere il file per 15 minuti. Copialo solo se sei autorizzato a condividerlo."):
        scelta==="pdf"?t("Ricerca locale nel testo delle prime 200 pagine. Nessun invio all’AI."):
        scelta==="nome"?t("Modifica il nome mantenendo l’estensione."):cestino?t("Riporta il file nella cartella originale."):t("Il file sparisce dal Drive per tutti gli utenti. Potrai ripristinarlo dal cestino.")}</DialogDescription></DialogHeader>
        {scelta==="nome"&&<Input aria-label={t("Nome file")} value={nome} maxLength={200} onChange={e=>rinomina(e.target.value)}/>}
        {scelta==="pdf"&&<Input aria-label={t("Testo nel PDF")} value={testo} onChange={e=>scrivi(e.target.value)}/>}
        <Button onClick={esegui} disabled={occupato||(scelta==="pdf"&&!testo.trim())||(scelta==="nome"&&(!nome.trim()||/[\\/]/.test(nome)||nome.trim()===file.fileName||nome.trim().match(/\.[^.]+$/)?.[0]!==file.fileName.match(/\.[^.]+$/)?.[0]))}>
          {occupato?t("Attendi…"):scelta==="link"?t("Copia link"):scelta==="pdf"?t("Cerca"):t("Conferma")}
        </Button>
        {esito&&<p role="status" className="text-sm">{esito}</p>}
      </DialogContent>
    </Dialog>
  </div>;
}
