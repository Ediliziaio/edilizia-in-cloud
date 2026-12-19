import { useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { CalendarClock } from "lucide-react";
import { useEvidenzeFascicolo } from "@/hooks/useFascicoloCantiere";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardContent, CardTitle } from "@/components/ui/card";

export function ScadenzeFascicoloDitta({companyId,subId,apri}:{companyId:string;subId:string;apri:(id:string)=>void}) {
  const t=useT();
  const q=useEvidenzeFascicolo({companyId,subId});
  const [tutte,setTutte]=useState(false);
  if(q.isError) return <p role="alert">{t("Scadenze del fascicolo non disponibili")} <Button variant="link" onClick={()=>void q.refetch()}>{t("Riprova")}</Button></p>;
  const oggi=new Date();
  const termine=format(addDays(oggi,30),"yyyy-MM-dd");
  const elenco=(q.data??[]).flatMap(d=>{
    if(["superato","non_applicabile"].includes(d.stato)) return [];
    const richiesta=["richiesto","integrazione","da_richiedere"].includes(d.stato);
    const date=[d.data_scadenza,richiesta?d.termine:null].filter((v):v is string=>!!v&&v<=termine);
    if(!date.length) return [];
    const data=date.sort()[0];
    return [{id:d.id,titolo:d.titolo,data,richiesta:richiesta&&data===d.termine}];
  }).sort((a,b)=>a.data.localeCompare(b.data));
  if(!elenco.length) return null;
  return <Card>
    <CardHeader className="pb-3 max-sm:p-3">
      <CardTitle className="flex items-center gap-2 text-base"><CalendarClock className="size-4 text-primary"/>
        {t("Fascicolo · Scadenze passate e prossimi 30 giorni")} · {elenco.length}
      </CardTitle>
    </CardHeader>
    <CardContent className="divide-y pt-0 max-sm:px-3">
      {elenco.slice(0,tutte?undefined:3).map(d=><div key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <div className="min-w-0 flex-1 basis-52"><strong className="break-words">{d.titolo}</strong>
          <p className={d.data<format(oggi,"yyyy-MM-dd")?"text-destructive":"text-muted-foreground"}>
            {t(d.richiesta?"Termine richiesta":"Scadenza documento")} · {format(parseISO(d.data),"dd/MM/yyyy")}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={()=>apri(d.id)}>{t("Apri nel fascicolo")}</Button>
      </div>)}
      {elenco.length>3&&<Button aria-expanded={tutte} variant="link" onClick={()=>setTutte(!tutte)}>{t(tutte?"Mostra meno":"Mostra tutte")}</Button>}
    </CardContent>
  </Card>;
}
