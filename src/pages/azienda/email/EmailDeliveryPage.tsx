import {useQuery} from "@tanstack/react-query";
import {Loader2,RefreshCw,Mail} from "lucide-react";
import {useAuth} from "@/contexts/AuthContext";
import {useActionPermissions} from "@/contexts/ActionPermissionsContext";
import {useNativeEmailAction} from "@/hooks/useNativeEmailAction";
import {usePermissions} from "@/hooks/usePermissions";
import {supabase} from "@/integrations/supabase/client";
import {Button} from "@/components/ui/button";
import {Card,CardContent,CardHeader,CardTitle} from "@/components/ui/card";
import {useT,intlCampo} from "@/lib/campo/lingua/LinguaCampo";

interface DeliveryReceipt {
 id:string;inviata_il:string;destinatario:string|null;oggetto:string|null;stato:string|null;
 consegnata_il:string|null;aperta_il:string|null;errore:string|null;allegati:string[]|null;
}
const labels:Record<string,string>={sent:"Inviata",delivered:"Consegnata",bounced:"Respinta",failed:"Non partita",complained:"Segnalata come spam"};
export default function EmailDeliveryPage(){
 const t=useT(),{effectiveCompany,user}=useAuth();
 const permissions=usePermissions();
 const {loading}=useActionPermissions();
 const company=effectiveCompany?.id;
 const canRead=useNativeEmailAction("email_caselle.6");
 const sourceVersion=JSON.stringify({
  revision:permissions.actionPermissionsRevision??0,invalid:permissions.actionPolicyInvalid??false,
  receipts:permissions.actionPolicy?.actions["email_caselle.6"]??null,
  documents:permissions.actionPolicy?.actions["email_documenti.3"]??null,
  administrator:permissions.isAdmin,billing:permissions.canViewBilling,
  quotes:permissions.canViewPreventivi,orders:permissions.canViewOrders,assigned:permissions.onlyAssigned,
 });
 const query=useQuery({
  queryKey:["email-delivery-outcomes",user?.id,company,sourceVersion],
  enabled:canRead&&!permissions.isLoading&&!permissions.actionPolicyInvalid&&!!user?.id&&!!company,staleTime:30_000,
  queryFn:async():Promise<DeliveryReceipt[]>=>{
   const{data,error}=await supabase.rpc("authorization_email_delivery_history" as never,{_company:company,_limit:100} as never);
   if(error)throw error;
   if(data!==null&&!Array.isArray(data))throw Error("Invalid delivery response");
   return(data??[]) as unknown as DeliveryReceipt[];
  },
 });
 if(!user?.id||permissions.actionPolicyInvalid)return <div role="status" className="p-6">{t("Non hai il permesso di consultare questa sezione.")}</div>;
 if(loading||permissions.isLoading||canRead&&!!company&&query.isPending)return <div role="status" className="p-6"><Loader2 className="h-5 w-5 animate-spin"/>{t("Caricamento…")}</div>;
 if(!company)return <div role="status" className="p-6">{t("Seleziona un’azienda prima di continuare.")}</div>;
 if(!canRead)return <div role="status" className="p-6">{t("Non hai il permesso di consultare questa sezione.")}</div>;
 const rows=query.data??[];
 return <div className="space-y-4 p-4 md:p-6">
  <div className="flex items-center justify-between gap-3"><div><h1 className="flex items-center gap-2 text-xl font-semibold"><Mail className="h-5 w-5"/>{t("Esiti delle email")}</h1><p className="mt-1 text-sm text-muted-foreground">{t("Le consegne dei tuoi invii e dei documenti che puoi consultare.")}</p></div><Button variant="outline" className="shrink-0" disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw className="mr-2 h-4 w-4"/>{t("Aggiorna")}</Button></div>
  {query.isError?<Card><CardContent className="p-4" role="alert">{t("Impossibile caricare gli esiti delle email.")}</CardContent></Card>:rows.length===0?<Card><CardContent className="p-4">{t("Nessun esito email disponibile.")}</CardContent></Card>:rows.map(row=><Card key={row.id}><CardHeader className="pb-2"><CardTitle className="text-base">{row.oggetto||t("Senza oggetto")}</CardTitle></CardHeader><CardContent className="space-y-1 text-sm"><p><span className="font-medium">{t("Destinatario")}: </span>{row.destinatario??"—"}</p><p><span className="font-medium">{t("Stato")}: </span>{t(row.aperta_il?"Aperta":labels[row.stato??""]??"In attesa")}</p><p className="text-muted-foreground">{new Date(row.inviata_il).toLocaleString(intlCampo())}</p>{!!row.allegati?.length&&<p><span className="font-medium">{t("Allegati")}: </span>{row.allegati.join(", ")}</p>}</CardContent></Card>)}
 </div>;
}
