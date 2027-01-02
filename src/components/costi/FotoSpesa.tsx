import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, ImageOff, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Props = { company:string; costo:string; user?:string; personale:boolean; allegati:boolean };

export function FotoSpesa({company,costo,user,personale,allegati}:Props) {
  const t=useT();
  const [indice,scegli]=useState(0);
  const [zoom,ingrandisci]=useState(1);
  const [giri,ruota]=useState(0);
  const [errore,fallita]=useState("");
  const foto=useQuery({
    queryKey:["fattura-allegati","company_cost_id",costo,"anteprima",company,user,personale,allegati],
    enabled:personale || allegati,
    gcTime:0, refetchInterval:240_000, retry:1,
    queryFn:async()=>{
      const file:{bucket:string;path:string}[]=[];
      if(personale){
        const {data,error}=await supabase.from("campo_spese").select("foto_path")
          .eq("company_id",company).eq("company_cost_id",costo).maybeSingle();
        if(error) throw error;
        if(data?.foto_path) file.push({bucket:"campo-spese",path:data.foto_path});
      }
      if(allegati){
        const {data,error}=await supabase.from("fattura_allegati").select("mime_type,file_name,storage_path")
          .eq("company_id",company).eq("company_cost_id",costo).order("created_at");
        if(error) throw error;
        for(const a of data??[]) if(a.mime_type?.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp|avif)$/i.test(a.file_name))
          file.push({bucket:"fatture-allegati",path:a.storage_path});
      }
      return file;
    },
  });
  const pos=Math.min(indice,Math.max(0,(foto.data?.length??0)-1));
  const file=foto.data?.[pos];
  const link=useQuery({
    queryKey:["foto-spesa",company,user,costo,file?.bucket,file?.path],
    enabled:!!file, gcTime:0, refetchInterval:240_000, retry:1,
    queryFn:async()=>{
      if(!file) return null;
      const {data,error}=await supabase.storage.from(file.bucket).createSignedUrl(file.path,300);
      if(error) throw error;
      return data.signedUrl;
    },
  });
  const url=file && link.data;
  const azzera=()=>{ingrandisci(1);ruota(0);fallita("");};
  return <section className="sr-visore" aria-label={t("Scontrino")}>
    <div className="sr-strumenti">
      <strong>{t("Scontrino")}</strong>
      {url && <a href={url} target="_blank" rel="noopener noreferrer">{t("Apri originale")} <ExternalLink size={15}/></a>}
    </div>
    <div className="sr-immagine">
      {foto.isError || (file && link.isError) || (url && errore===url) ?
        <button onClick={()=>{azzera();void (file?link.refetch():foto.refetch());}}>{t("Ricevuta non disponibile. Riprova")}</button> :
        foto.isLoading || (file && link.isLoading) ? <p role="status">{t("Caricamento…")}</p> :
        url ? <div style={{width:zoom*100+"%",height:zoom*100+"%"}}>
          <img data-ruotata={giri%2===1} alt={t("Foto dello scontrino")} src={url} onError={()=>fallita(url)}
            style={{transform:"rotate("+giri*90+"deg)"}}/>
        </div> : <p><ImageOff size={28}/>{t("Nessuna foto disponibile")}</p>}
    </div>
    {url && <div className="sr-strumenti">
      {(foto.data?.length??0)>1 && <select aria-label={t("Foto")} value={pos} onChange={e=>{scegli(Number(e.target.value));azzera();}}>
        {foto.data?.map((_,i)=><option key={i} value={i}>{i+1} / {foto.data.length}</option>)}
      </select>}
      <button aria-label={t("Riduci")} disabled={zoom<=1} onClick={()=>ingrandisci(zoom-.5)}><ZoomOut size={18}/></button>
      <button aria-label={t("Ripristina")} onClick={azzera}>{zoom*100}%</button>
      <button aria-label={t("Ingrandisci")} disabled={zoom>=4} onClick={()=>ingrandisci(zoom+.5)}><ZoomIn size={18}/></button>
      <button aria-label={t("Ruota")} onClick={()=>ruota((giri+1)%4)}><RotateCw size={18}/></button>
    </div>}
  </section>;
}
