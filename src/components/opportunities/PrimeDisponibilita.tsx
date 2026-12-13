import { AvvisoOrariCalendario } from "./AvvisoOrariCalendario";
import { useQuery } from "@tanstack/react-query";
import { addDays, format, startOfDay } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { calcolaSlotLiberi, chiaveGiorno, type ParametriSlot, type Occupato } from "@/lib/opportunita/slotCalendario";
import { sovrapposizioni } from "@/lib/opportunita/appuntamentoPrecompilato";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";

interface Props {
  azienda:string;
  calendario:string;
  calendari:string[];
  titolare:string|null;
  cliente:string;
  incaricato:string;
  parametri:ParametriSlot;
  scegli:(data:Date,ora:string)=>void;
}

// Un'unica lettura per sorgente, indipendentemente dal numero di giorni chiusi.
export function PrimeDisponibilita({azienda,calendario,calendari,titolare,cliente,incaricato,parametri,scegli}:Props) {
  const t=useT();
  const oggi=startOfDay(new Date());
  const fine=addDays(oggi,21);
  const da=chiaveGiorno(oggi), a=chiaveGiorno(fine);
  const {durataMin,passoMin,bufferPrimaMin,bufferDopoMin,preavvisoMin,maxAlGiorno}=parametri;
  const query=useQuery({
    queryKey:["appointments_for_slot","prime",azienda,calendario,calendari,titolare,cliente,incaricato,da],
    staleTime:30000,retry:false,refetchOnWindowFocus:"always",
    queryFn:async()=>{
      const incontri=()=>supabase.from("appointments").select("appointment_date,appointment_time,appointment_end_time")
        .eq("company_id",azienda).neq("status","annullato").gte("appointment_date",da).lt("appointment_date",a);
      const esterni=async(tabella:string):Promise<Occupato[]>=>{
        if(!titolare)return [];
        const {data,error}=await supabase.from(tabella as never).select("start_at,end_at").eq("user_id" as never,titolare as never)
          .lt("start_at" as never,fine.toISOString() as never).gt("end_at" as never,oggi.toISOString() as never);
        if(error)throw error;
        return (data??[]) as unknown as Occupato[];
      };
      const [regole,agenda,persone,...provider]=await Promise.all([
        supabase.from("marketing_calendar_availability").select("*").eq("calendar_id",calendario)
          .or(`specific_date.is.null,and(specific_date.gte.${da},specific_date.lt.${a})`),
        incontri().in("calendar_id",calendari),
        incaricato?incontri().or(`assigned_to.eq.${incaricato},contact_id.eq.${cliente}`):incontri().eq("contact_id",cliente),
        esterni("google_calendar_busy_slots"),esterni("outlook_calendar_busy_slots"),esterni("apple_calendar_busy_slots"),
      ]);
      if(regole.error||agenda.error||persone.error)throw regole.error||agenda.error||persone.error;
      return {regole:regole.data??[],agenda:agenda.data??[],persone:persone.data??[],esterni:provider.flat()};
    }
  });
  const offerte:{data:Date;ora:string}[]=[];
  if(query.data && !query.isError){
    const dati=query.data;
    for(let i=0;i<21 && offerte.length<3;i++){
      const giorno=addDays(oggi,i);
      const fasce=(righe:typeof dati.agenda)=>righe.filter(r=>r.appointment_date===chiaveGiorno(giorno))
        .map(r=>({inizio:r.appointment_time,fine:r.appointment_end_time}));
      const persone=fasce(dati.persone);
      const {slot}=calcolaSlotLiberi({giorno,durataMin,passoMin,bufferPrimaMin,bufferDopoMin,preavvisoMin,maxAlGiorno,
        appuntamenti:fasce(dati.agenda),regole:dati.regole,occupatiEsterni:dati.esterni});
      const ora=slot.find(h=>{
        const fine=Number(h.slice(0,2))*60+Number(h.slice(3))+durataMin;
        return fine<1440 && !sovrapposizioni(h,String(Math.floor(fine/60)).padStart(2,"0")+":"+String(fine%60).padStart(2,"0"),persone).length;
      });
      if(ora)offerte.push({data:giorno,ora});
    }
  }
  if(query.isError)return <button type="button" className="text-sm text-primary" onClick={()=>void query.refetch()}>{t("Disponibilità non verificate · Riprova")}</button>;
  if(query.isLoading)return <p role="status" className="text-sm">{t("Cerco i primi orari liberi…")}</p>;
  if (!offerte.length) return <AvvisoOrariCalendario azienda={azienda} calendario={calendario} messaggio={t("Nessun orario libero nei prossimi 21 giorni")} />;
  return <div className="space-y-2">
    <p className="text-xs font-medium text-muted-foreground">{t("Prime disponibilità · prossimi 21 giorni")}</p>
    <div className="flex flex-wrap gap-2">{offerte.map(({data,ora})=>
      <Button type="button" key={chiaveGiorno(data)} size="sm" variant="outline" className="border-blue-200 text-primary" onClick={()=>scegli(data,ora)}>
        {format(data,"EEE d MMM",{locale:dateFnsCampo()})} · {ora}
      </Button>)}</div>
  </div>;
}
