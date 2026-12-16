import {useRef, useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import {AnteprimaAllegatoBozza} from "@/components/conversazioni/AnteprimaAllegatoBozza";

type Item = {key:string; name:string; size:number; mime:string};
const limit = 15 * 1024 ** 2;
const safeName = (name:string) => name.replace(/[/\\:\p{Cc}]/gu,"_").replace(/^\.+/,"_") || "allegato";

async function original(mailId:string, fileKey?:string) {
  const {data,error} = await supabase.functions.invoke("email-poll-inbox",{
    body:{modo:"original_files",mailId,fileKey}
  });
  if (error || !data) throw Error();
  return data;
}

function download(file:File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

export function OriginalFiles({mailId,attach,disabled}:{mailId:string;attach?:(file:File)=>void;disabled?:boolean}) {
  const [items,setItems] = useState<Item[]>();
  const [cache,setCache] = useState<Map<string,File>>(new Map());
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  const lock = useRef(false);
  async function run(action:()=>Promise<void>) {
    if(lock.current) return;
    lock.current=true;
    setError("");
    try { await action(); }
    catch { setError("Recupero non riuscito. Verifica il collegamento della casella e che il messaggio sia ancora presente."); }
    finally { lock.current=false; setBusy(""); }
  }
  async function load(item:Item) {
    const saved = cache.get(item.key);
    if(saved) return saved;
    const blob = await original(mailId,item.key);
    if(!(blob instanceof Blob) || !blob.size || blob.size>limit || (item.size && blob.size!==item.size)) throw Error();
    const file = new File([blob],safeName(item.name),{type:item.mime});
    setCache(prev=>new Map(prev).set(item.key,file));
    return file;
  }
  async function list() {
    setBusy("Ricerca nella casella…");
    const result = await original(mailId);
    if (!Array.isArray(result.files)) throw Error();
    setItems(result.files);
    setCache(new Map());
  }
  async function zip() {
    if (!items) return;
    setBusy("Preparazione ZIP…");
    const {default:Zip} = await import("jszip");
    const archive = new Zip();
    let total = 0;
    for (const [i,item] of items.entries()) {
      setBusy(`Recupero ${i+1} di ${items.length}…`);
      const file = await load(item);
      total += file.size;
      if(total>30*1024**2) throw Error();
      archive.file(`${i+1}-${file.name}`,file);
    }
    download(new File([await archive.generateAsync({type:"blob"})],"allegati.zip",{type:"application/zip"}));
  }
  const tooLarge = items?.some(i=>i.size>limit) || (items?.reduce((n,i)=>n+i.size,0)??0)>30*1024**2;
  return <section className="space-y-2 border-t px-4 py-2 text-xs">
    <div className="flex flex-wrap items-center gap-3 text-blue-700">
      <button type="button" disabled={!!busy} onClick={()=>run(list)}>{items?"Aggiorna elenco originale":"Cerca allegati nella casella originale"}</button>
      {items && items.length>1 && (tooLarge?<span className="text-muted-foreground">ZIP fino a 30 MB · 15 MB per file</span>:
        <button type="button" disabled={!!busy} onClick={()=>run(zip)}>Scarica tutti (.zip)</button>)}
      {busy && <span role="status">{busy}</span>}
    </div>
    {error && <p role="alert" className="text-amber-800">{error}</p>}
    {items?.length===0 && <p>Nessun file recuperabile trovato nella casella originale.</p>}
    {items?.map(item=>{
      const file = cache.get(item.key);
      return <div key={item.key} className="flex items-center gap-2 rounded-md bg-muted/40 px-3 py-2">
        {file?<AnteprimaAllegatoBozza file={file}/>:<span className="min-w-0 truncate" title={item.name}>{item.name}</span>}
        <span className="ml-auto shrink-0 text-muted-foreground">{Math.ceil(item.size/1024)} KB</span>
        {attach && file && <button type="button" className="text-blue-700" disabled={disabled || !!busy} onClick={()=>attach(file)}>Allega</button>}
        {item.size>limit?<span>Oltre 15 MB</span>:<button type="button" className="text-blue-700" disabled={!!busy}
          onClick={()=>run(async()=>{setBusy("Download…");const result=await load(item);if(!attach || file) download(result);})}>{attach && !file?"Recupera":"Scarica"}</button>}
      </div>;
    })}
  </section>;
}
