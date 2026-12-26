import { useEffect, useRef, useState } from "react";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { useBlobRef } from "./useBlobRef";

type Foto = {nome:string; immagine:Blob; avvisi:string[]};
function Vista({foto}:{foto:Foto}) {
  const ref = useBlobRef<HTMLImageElement>(foto.immagine,"src");
  return <figure className="min-w-0 overflow-hidden rounded-lg border">
    <img ref={ref} alt={foto.nome} className="aspect-[3/2] w-full object-contain"/>
    <figcaption className="break-words p-2 text-sm font-medium">{foto.nome}
      {foto.avvisi.map((a,i)=><p key={i} className="text-xs text-orange-700">{a}</p>)}
    </figcaption>
  </figure>;
}

export function ConfrontoVisteVarianti({documento,livello,locale,variante}:{
  documento:Planimetria; livello:string; locale?:string; variante:string;
}) {
  const t=useT();
  const piano=documento.livelli.find(l=>l.id===livello);
  const opzioni=piano?.proposte.filter(p=>!locale||p.locali.some(l=>l.id===locale)) ?? [];
  const [ids,scegli]=useState(()=>[variante,...opzioni.map(p=>p.id).filter(id=>id!==variante)].slice(0,3));
  const [foto,mostra]=useState<Foto[]>([]);
  const [stato,aggiorna]=useState("");
  const [errore,segnala]=useState(false);
  const attivo=useRef(false);
  useEffect(()=>()=>{attivo.current=false;},[]);
  if(opzioni.length<2 || !opzioni.some(o=>o.id===variante))return null;

  async function prepara(tipo:"alto"|"spaccato") {
    if(attivo.current) return;
    attivo.current=true;
    segnala(false);
    mostra([]);
    aggiorna(t("Preparo il confronto…"));
    try {
      const [{pianteDaPlanimetria},{preparaVistaCliente,cameraConfronto},{catturaVistaProgetto},{ASPETTO_PREDEFINITO}]=await Promise.all([
        import("@/lib/planimetrie/tred"),import("@/lib/planimetrie/tred/vistaCliente"),
        import("./tred/fotogramma"),import("@/lib/planimetrie/tred/aspettoOpzioni"),
      ]);
      if(!attivo.current)return;
      const viste=ids.map(propostaId=>{
        const pianta=pianteDaPlanimetria(documento,{livelloId:livello,propostaId,materialiAmbito:"progetto:"+propostaId}).progetto;
        return preparaVistaCliente(pianta,{tipo,vista:"progetto",localeId:locale,aspetto:1.5});
      });
      const telecamera=cameraConfronto(viste.map(v=>v.scena),tipo,1.5);
      const risultati:Foto[]=[];
      for(const [i,v] of viste.entries()){
        aggiorna(t("Vista 3D")+" "+(i+1)+" / "+viste.length);
        const immagine=await catturaVistaProgetto({...v,telecamera,vista:"progetto",soffitto:false,elementi:true,
          larghezza:960,altezza:640,aspetto:{...ASPETTO_PREDEFINITO,sfondoNeutro:true,effetti:false}});
        if(!attivo.current)return;
        risultati.push({nome:opzioni.find(o=>o.id===ids[i])!.nome,immagine,avvisi:v.scena.avvisi});
      }
      mostra(risultati);
    } catch {
      if(attivo.current) segnala(true);
    } finally {
      if(attivo.current) aggiorna("");
      attivo.current=false;
    }
  }

  return <div className="my-3 space-y-3">
    <p className="text-xs text-muted-foreground">{piano?.nome} · {t("Stessa inquadratura per due o tre varianti. Anteprime 3D locali senza crediti AI.")}</p>
    <fieldset disabled={!!stato} className="flex min-w-0 flex-wrap gap-3">
      {opzioni.map(o=><label key={o.id} className="flex items-center gap-1">
        <input type="checkbox" checked={ids.includes(o.id)} disabled={o.id===variante || (!ids.includes(o.id)&&ids.length>=3)}
          onChange={e=>{scegli(e.target.checked?[...ids,o.id]:ids.filter(i=>i!==o.id));mostra([]);segnala(false);}}/>{o.nome}
      </label>)}
    </fieldset>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={!!stato||ids.length<2} onClick={()=>void prepara("alto")}>{t("Confronta dall’alto")}</Button>
      <Button size="sm" variant="outline" disabled={!!stato||ids.length<2} onClick={()=>void prepara("spaccato")}>{t("Confronta in 3D")}</Button>
    </div>
    {stato && <p role="status">{stato}</p>}
    {errore && <p role="alert">{t("Anteprime non disponibili. Verifica le geometrie e il supporto 3D del browser.")}</p>}
    {foto.length>0 && <div className={foto.length===3?"grid gap-2 md:grid-cols-3":"grid gap-2 sm:grid-cols-2"}>
      {foto.map((f,i)=><Vista foto={f} key={i}/>)}
    </div>}
  </div>;
}
