import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { createBlock, DEFAULT_PROPS, type BuilderBlock } from "@/components/email-builder/builderTypes";

const models = [
  ["Serramenti","Misure e finiture per i tuoi serramenti","Per preparare il sopralluogo, indicaci quante finestre vuoi sostituire, il tipo di apertura e le finiture che preferisci.","Rispondi con due orari comodi per verificare insieme misure e posa."],
  ["Fotovoltaico","Quanto consumi nelle diverse ore del giorno?","Per dimensionare l’impianto ci aiutano il consumo annuo in kWh e gli orari in cui usi più energia. Se prevedi una pompa di calore o una ricarica per l’auto, segnalacelo.","Rispondi con i consumi e un orario per parlarne con un tecnico."],
  ["Ristrutturazione","Da quale ambiente vuoi iniziare?","Raccontaci quali stanze vuoi rinnovare e quali lavori hanno la precedenza. Se la casa resterà abitata, ne terremo conto nella sequenza degli interventi.","Indica le tue priorità e il periodo in cui vorresti iniziare."],
  ["Cantiere","Prepariamo il prossimo incontro in cantiere","Durante la visita controlleremo insieme gli accessi, gli spazi disponibili per i materiali e gli eventuali vincoli di orario.","Conferma chi sarà presente e segnala eventuali regole di accesso."],
];

function copyBlock(block:BuilderBlock):BuilderBlock {
  if(!block || !Object.hasOwn(DEFAULT_PROPS,block.type) || !block.props)throw Error();
  return {...block,id:crypto.randomUUID(),children:block.children?.map(col=>col.map(copyBlock))};
}

type Props={campaignId:string; read:()=>Json; restore:(data:Json)=>void; selected?:BuilderBlock|null; insert?:(rows:BuilderBlock[])=>void};
export function EmailStudio({campaignId,read,restore,selected,insert}:Props) {
  const {effectiveCompany:company,user}=useAuth();
  const t=useT();
  const [open,setOpen]=useState(false);
  const [name,setName]=useState("");
  const [section,setSection]=useState(false);
  const kind=section?"section":insert?"blocks":"html";
  const list=useQuery({queryKey:["email-library",company?.id,user?.id,campaignId,kind],enabled:open&&!!company?.id&&!!user?.id,gcTime:0,queryFn:async()=>{
    const query=supabase.from("email_studio_items").select("id,name,created_at").eq("company_id",company!.id).eq("owner_id",user!.id).eq("kind",kind);
    const {data,error}=await (section?query:query.eq("campaign_id",campaignId)).order("created_at",{ascending:false}).limit(100);
    if(error)throw error;
    return data;
  }});
  const action=useMutation({mutationFn:async({id,remove}:{id?:string;remove?:boolean})=>{
    if(!company?.id||!user?.id)throw Error();
    const db=supabase.from("email_studio_items");
    if(!id){
      const content=section?selected as unknown as Json:read();
      if(!content) throw Error();
      const {error}=await db.insert({company_id:company.id,campaign_id:section?null:campaignId,kind,name:name.trim(),content});
      if(error)throw error;
      setName("");
    }else if(remove){
      const {error}=await db.delete().eq("company_id",company.id).eq("owner_id",user.id).eq("id",id).select("id").single();
      if(error)throw error;
    }else{
      const {data,error}=await db.select("content,campaign_id").eq("id",id).eq("company_id",company.id).eq("owner_id",user.id).eq("kind",kind).single();
      if(error||(!section&&data.campaign_id!==campaignId))throw Error();
      if(section)insert?.([copyBlock(data.content as unknown as BuilderBlock)]);
      else if(window.confirm(t("Ripristina")+"?"))restore(data.content);
      else return;
      setOpen(false);
    }
    await list.refetch();
  },onError:()=>toast.error(t("Errore"))});
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button size="icon" variant="outline" aria-label={t("Versioni")} title={t("Versioni")} onClick={()=>setOpen(true)}><History className="h-4 w-4"/></Button>
    <DialogContent className="max-h-[85dvh] overflow-auto">
      <DialogTitle>{t("Versioni")}{insert?" · "+t("Sezioni"):""}</DialogTitle>
      <DialogDescription>{t("Email")} · {company?.name}</DialogDescription>
      {insert&&<details><summary className="cursor-pointer text-sm font-medium">{t("Modelli")}</summary>
        <div className="mt-2 grid grid-cols-2 gap-2">{models.map(([sector,title,body,cta])=>
          <button key={sector} className="rounded-lg border p-3 text-left hover:bg-muted" onClick={()=>{
            insert([title,"Ciao {{contact.first_name}},",body,cta].map((content,index)=>{
              const block=createBlock("text");
              return {...block,props:{...DEFAULT_PROPS.text,content,fontSize:index===0?"24px":"16px",fontWeight:index===0?"700":"400"}};
            }));
            setOpen(false);
          }}><strong className="text-sm">{t(sector)}</strong><p className="text-xs text-muted-foreground">{title}</p></button>)}</div>
      </details>}
      {insert&&<div className="flex gap-2">{[false,true].map(value=><Button key={String(value)} size="sm" variant={value===section?"default":"outline"} disabled={action.isPending} onClick={()=>setSection(value)}>{value?t("Sezioni"):t("Versioni")}</Button>)}</div>}
      <div className="flex gap-2"><Input aria-label={t("Nome")} placeholder={t("Nome")} value={name} onChange={e=>setName(e.target.value)} maxLength={150}/>
        <Button disabled={!name.trim()||action.isPending||(section&&!selected)} onClick={()=>action.mutate({})}>{t("Salva")}</Button></div>
      {section&&!selected&&<p className="text-xs text-muted-foreground">{t("Seleziona un blocco")}</p>}
      {list.isError?<Button onClick={()=>list.refetch()}>{t("Riprova")}</Button>:list.isLoading?t("Caricamento…"):!list.data?.length?t("Nessun dato"):
      <ul className="divide-y">{list.data.map(row=><li key={row.id} className="flex items-center gap-2 py-2 text-sm">
        <div className="min-w-0 flex-1 truncate">{row.name}<p className="text-xs text-muted-foreground">{new Date(row.created_at).toLocaleString(intlCampo())}</p></div>
        <Button size="sm" variant="outline" disabled={action.isPending} onClick={()=>action.mutate({id:row.id})}>{section?t("Inserisci"):t("Ripristina")}</Button>
        <Button size="sm" variant="ghost" disabled={action.isPending} onClick={()=>{if(window.confirm(t("Elimina")+"?"))action.mutate({id:row.id,remove:true});}}>{t("Elimina")}</Button>
      </li>)}</ul>}
    </DialogContent>
  </Dialog>;
}
