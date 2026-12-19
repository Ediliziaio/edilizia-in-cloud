import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

type Profilo = { foto: string | null; ingressi: { ora: string; codice: string | null }[] };

async function miniatura(file: File) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10 * 1024 ** 2) throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const lato = Math.min(bitmap.width, bitmap.height);
    canvas.width = canvas.height = 224;
    canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width-lato)/2, (bitmap.height-lato)/2, lato, lato, 0, 0, 224, 224);
    return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
  } finally { bitmap.close(); }
}

export function ProfiloOperaioEsterno({id,nome,scrive,attivo}:{id:string;nome:string;scrive:boolean;attivo:boolean}) {
  const t = useT();
  const [open,setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button size="sm" variant="outline" className="mt-1 gap-1" onClick={()=>setOpen(true)} aria-label={t("Foto e ingressi")+" · "+nome}>
      <Camera className="size-4"/>{t("Foto e ingressi")}
    </Button>
    {open && <Dati id={id} nome={nome} scrive={scrive} attivo={attivo}/>}
  </Dialog>;
}

function Dati({id,nome,scrive,attivo}:{id:string;nome:string;scrive:boolean;attivo:boolean}) {
  const t = useT();
  const [foto,setFoto] = useState<string|null|undefined>();
  const [lettura,setLettura] = useState(false);
  const [errore,setErrore] = useState(false);
  async function carica(value?: string|null) {
    const {data,error} = await (supabase as unknown as {rpc:(name:string,args:Record<string,unknown>)=>Promise<{data:Profilo;error:unknown}>})
      .rpc("profilo_operaio_esterno",{p_operaio:id,p_modifica:value!==undefined,p_foto:value??null});
    if(error || !data) throw Error();
    return data;
  }
  const profilo=useQuery({queryKey:["profilo-esterno",id],queryFn:()=>carica(),gcTime:0,retry:false});
  const salva=useMutation({mutationFn:()=>carica(foto),onSuccess:async()=>{await profilo.refetch();setFoto(undefined)}});
  const src=foto===undefined?profilo.data?.foto:foto;
  return <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
    <DialogHeader><DialogTitle className="break-words pr-6">{nome}</DialogTitle>
      <DialogDescription>{t("Foto e ingressi")}</DialogDescription></DialogHeader>
    {profilo.isLoading ? <p>{t("Carico…")}</p> : profilo.isError ? <Button onClick={()=>profilo.refetch()}>{t("Riprova")}</Button> :
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/30 p-3">
        {src ? <img className="size-20 rounded-full object-cover" alt={nome} src={"data:image/jpeg;base64,"+src}/> : <Camera className="size-8 text-muted-foreground"/>}
        {scrive && <fieldset className="min-w-0 flex-1 space-y-2" disabled={lettura||salva.isPending}>
          {attivo && <label className="block text-xs">{t("Foto visibile alla ditta e all’ufficio")} · JPG, PNG, WebP · 10 MB
            <input className="mt-2 block w-full text-sm" type="file" accept="image/jpeg,image/png,image/webp" onChange={async e=>{
              const file=e.target.files?.[0]; if(!file)return;
              e.target.value="";setLettura(true);setErrore(false);setFoto(undefined);
              try {setFoto(await miniatura(file))} catch {setErrore(true)} finally {setLettura(false)}
            }}/>
          </label>}
          {src && <Button variant="outline" size="sm" onClick={()=>setFoto(null)}>{t("Rimuovi foto")}</Button>}
          {foto!==undefined && <Button size="sm" onClick={()=>salva.mutate()}>{foto?t("Salva foto"):t("Conferma rimozione")}</Button>}
          {(errore||salva.isError)&&<p role="alert" className="text-sm text-destructive">{t("Foto non salvata. Controlla il file e riprova.")}</p>}
          {salva.isSuccess && foto===undefined && !errore && <p role="status">{t("Modifica salvata")}</p>}
        </fieldset>}
      </div>
      <h3 className="text-sm font-semibold">{t("Ultimi 30 ingressi registrati")}</h3>
      <p className="text-xs text-muted-foreground">{t("Sono inclusi solo gli ingressi collegati alla scheda. Le ore lavorate si verificano nei rapportini.")}</p>
      {!profilo.data?.ingressi.length && <p className="text-sm">{t("Nessun ingresso collegato")}</p>}
      <ul className="divide-y">{profilo.data?.ingressi.map((i,n)=><li className="flex flex-wrap justify-between gap-2 py-2 text-sm" key={n}>
        <span>{i.codice}</span>{new Date(i.ora).toLocaleString("it-IT",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Rome"})}
      </li>)}</ul>
    </>}
  </DialogContent>;
}
