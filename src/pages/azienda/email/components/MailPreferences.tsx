import {useMutation} from "@tanstack/react-query";
import {useAuth} from "@/contexts/AuthContext";
import {supabase} from "@/integrations/supabase/client";
import {useMailConsent} from "../hooks/useMailConsent";
import {Switch} from "@/components/ui/switch";

export function MailPreferences(){
  const {effectiveCompany,userRoles}=useAuth();
  const id=effectiveCompany?.id;
  const settings=useMailConsent(id);
  const admin=userRoles?.some(role=>role==="super_admin"||role==="company_admin");
  const save=useMutation({
    mutationFn:async(value:{enabled:boolean;background:boolean})=>{
      if(!id||!admin) throw Error();
      const {error}=await supabase.from("mail_silvio_settings").upsert({company_id:id,...value}).select("enabled").single();
      if(error) throw error;
    },
    onSuccess:async()=>{await settings.refetch();}
  });
  const enabled=settings.isSuccess&&settings.data.enabled;
  const disabled=!admin||!settings.isSuccess||save.isPending;
  return <section className="mb-4 divide-y rounded-xl border bg-white px-4 text-sm">
    <div className="flex items-center justify-between gap-4 py-3"><div>
      <strong>Regole automatiche</strong><p className="text-xs text-slate-600">Riconoscono mittenti, parole chiave e priorità senza usare crediti AI.</p>
    </div><span className="rounded-full bg-emerald-50 px-2 text-xs text-emerald-800">Attive</span></div>
    <div className="flex items-center justify-between gap-4 py-3"><div>
      <label htmlFor="manual-mail" className="font-semibold">Silvio su richiesta</label>
      <p className="text-xs text-slate-600">Solo quando lo chiedi, Silvio può analizzare i messaggi e preparare risposte. Può consumare crediti.</p>
    </div><Switch id="manual-mail" checked={!!enabled} disabled={disabled} onCheckedChange={v=>save.mutate({enabled:v,background:false})}/></div>
    {enabled&&<div className="flex items-center justify-between gap-4 py-3"><div>
      <label htmlFor="auto-mail" className="font-semibold">Analisi AI in background</label>
      <p className="text-xs text-slate-600">Autorizza separatamente classificazione, indicizzazione e riepiloghi automatici della posta aziendale. Può consumare crediti anche a casella chiusa.</p>
    </div><Switch id="auto-mail" disabled={disabled} checked={settings.data?.background===true} onCheckedChange={v=>save.mutate({enabled:true,background:v})}/></div>}
    {(settings.isError||save.isError||!admin)&&<p role="status" className="py-2 text-xs text-amber-800">{settings.isError?"Configurazione non disponibile. Silvio resta bloccato in questa vista.":save.isError?"Salvataggio fallito. Impostazioni invariate.":"Solo gli amministratori possono modificare queste opzioni."}</p>}
  </section>;
}
