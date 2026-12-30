import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Props = {id:string; versione:number; utente:string; contesto:string; modifica:boolean};

export function CommentiPianta(props: Props) {
  const [aperto, apri] = useState(false);
  return <Dialog open={aperto} onOpenChange={apri}>
    <Button size="sm" variant="outline" aria-label="Commenti della squadra" title="Commenti della squadra" onClick={()=>apri(true)}>
      <MessageSquare className="size-4"/><span className="ml-2 max-lg:hidden">Commenti</span>
    </Button>
    <DialogContent>
      <DialogHeader><DialogTitle>Commenti della squadra</DialogTitle>
        <DialogDescription>Ultimi 100 commenti della planimetria. Ogni messaggio indica la versione e la vista di partenza.</DialogDescription>
      </DialogHeader>
      {aperto && <Discussione key={props.id+props.utente} {...props}/>}
    </DialogContent>
  </Dialog>;
}

function Discussione({id,versione,utente,contesto,modifica}:Props) {
  const [testo,scrivi]=useState("");
  const [attesa,attendi]=useState(false);
  const [errore,segnala]=useState(false);
  const [live,connetti]=useState(false);
  const {data,isLoading,isError,refetch}=useQuery({
    queryKey:["planimetrie-commenti",utente,id],
    staleTime:0, gcTime:0, refetchInterval:live ? 60000 : 10000,
    queryFn:async()=>{
      const {data,error}=await supabase.from("planimetrie_commenti").select("*").eq("planimetria_id",id)
        .order("creato",{ascending:false}).order("id",{ascending:false}).limit(100);
      if(error) throw error;
      return data;
    },
  });
  useEffect(()=>{
    const aggiorna=()=>{void refetch();};
    const channel=supabase.channel("note-pianta-"+id+"-"+crypto.randomUUID())
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"planimetrie_commenti",filter:"planimetria_id=eq."+id},aggiorna)
      .subscribe(stato=>{connetti(stato==="SUBSCRIBED");if(stato==="SUBSCRIBED") aggiorna();});
    return ()=>{void supabase.removeChannel(channel);};
  },[id,refetch]);

  async function invia(){
    if(!modifica || attesa || !testo.trim()) return;
    attendi(true);
    segnala(false);
    try {
      const {error}=await supabase.from("planimetrie_commenti").insert({
        planimetria_id:id, versione, contesto:contesto.slice(0,300), testo:testo.trim(),
      });
      if(error) throw error;
      scrivi("");
      await refetch();
    } catch {segnala(true);} finally {attendi(false);}
  }
  return <div className="min-w-0 space-y-3 text-sm">
    <p role="status" className="text-xs text-muted-foreground">{live?"In tempo reale":"Aggiornamento periodico"} · v{versione} · {contesto}</p>
    {modifica && <div className="space-y-2">
      <textarea className="w-full rounded-md border bg-background p-2" aria-label="Nuovo commento" placeholder="Scrivi alla squadra…" rows={2}
        maxLength={1500} value={testo} disabled={attesa} onChange={e=>scrivi(e.target.value)}/>
      <Button disabled={attesa || !testo.trim()} onClick={()=>void invia()}>Invia commento</Button>
      {errore && <p role="alert">Invio non confermato. Controlla i commenti e la versione della pianta prima di riprovare.</p>}
    </div>}
    {isError ? <Button variant="outline" onClick={()=>void refetch()}>Riprova a leggere i commenti</Button> :
      isLoading ? <p>Caricamento…</p> : !data?.length ? <p>Nessun commento.</p> :
      <ol className="max-h-[40dvh] divide-y overflow-auto" aria-live="polite">
        {data.map(m=><li key={m.id} className="break-words py-3">
          <p className="text-xs text-muted-foreground">{m.autore===utente?"Tu":"Collega · "+m.autore.slice(0,6)} · {new Date(m.creato).toLocaleString("it-IT")} · v{m.versione} · {m.contesto}</p>
          <p className="mt-1 whitespace-pre-wrap">{m.testo}</p>
        </li>)}
      </ol>}
  </div>;
}
