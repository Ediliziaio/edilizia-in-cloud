import {isCommercialFunctionMissing} from '@/lib/commercial/access';
import {useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {useAuth} from '@/contexts/AuthContext';
import {usePermissions} from '@/hooks/usePermissions';
import {commercialRpc} from '@/lib/commercial/api';
import {useT} from '@/lib/campo/lingua/LinguaCampo';
import {Button} from '@/components/ui/button';
import {Textarea} from '@/components/ui/textarea';
import {AlertDialog,AlertDialogContent,AlertDialogTitle,AlertDialogDescription,AlertDialogHeader,AlertDialogFooter,AlertDialogCancel} from '@/components/ui/alert-dialog';
import {toast} from 'sonner';
type UncertainEmail={id:string;to_emails:string[];subject:string|null;status:string;created_at:string;last_error:string|null;commercial_delivery_unknown:boolean};
type Outcome='sent'|'not_sent';
type Channel='email'|'sms';
const queryKey=(companyId:string,channel:Channel)=>[channel==='sms'?'commercial-uncertain-sms':'commercial-uncertain-emails',companyId];
export function CommercialEmailReview({companyId,channel='email'}:{companyId:string;channel?:Channel}){
 const {effectiveCompany,user}=useAuth();const {isAdmin}=usePermissions();
 if(!user?.id||!isAdmin||effectiveCompany?.id!==companyId)return null;
 return <EmailReview companyId={companyId} channel={channel}/>;
}
export function CommercialSmsReview({companyId}:{companyId:string}){return <CommercialEmailReview companyId={companyId} channel="sms"/>;}
function EmailReview({companyId,channel}:{companyId:string;channel:Channel}){
 const t=useT();const emails=useQuery({queryKey:queryKey(companyId,channel),retry:false,queryFn:async()=>{if(channel==='email')return commercialRpc<UncertainEmail[]>('commercial_email_uncertain',{p_company_id:companyId,p_limit:50});const rows=await commercialRpc<{id:string;recipient:string;status:string;created_at:string;last_error:string|null}[]>('commercial_sms_uncertain',{p_company_id:companyId,p_limit:50});return rows.map(row=>({...row,to_emails:[row.recipient],subject:'SMS',commercial_delivery_unknown:true}));}});
 if(emails.isError&&isCommercialFunctionMissing(emails.error))return null;
 // Senza niente da verificare il riquadro non c'è.
 if(!emails.isError&&!emails.data?.length)return null;
 return <section className="space-y-4 rounded border p-4"><h3 className="font-medium">{channel==='sms'?t('SMS con consegna da verificare'):t('Email con consegna da verificare')}</h3><p className="text-sm text-muted-foreground">{channel==='sms'?t('Verifica l’esito presso il fornitore SMS prima di confermare. Questa operazione non invia SMS.'):t('Verifica l’esito presso il fornitore email prima di confermare. Questa operazione non invia email.')}</p><p className="text-sm text-muted-foreground">{t('La verifica non riavvia l’automazione')}</p>{emails.isError?<p role="alert">{t('Impossibile verificare le autorizzazioni. Riprova.')}<Button variant="link" onClick={()=>void emails.refetch()}>{t('Riprova')}</Button></p>:(emails.data??[]).map(email=><EmailCard key={email.id} companyId={companyId} email={email} channel={channel}/>)}</section>;
}
function EmailCard({companyId,email,channel}:{companyId:string;email:UncertainEmail;channel:Channel}){
 const t=useT(),cache=useQueryClient();const [note,setNote]=useState(''),[outcome,setOutcome]=useState<Outcome|null>(null),[verified,setVerified]=useState(false);
 const reconcile=useMutation({mutationFn:async(input:{outcome:Outcome;note:string})=>{if(input.note.trim().length<10)throw new Error('Verification note required');const result=await commercialRpc<{id?:string;operation_id?:string;status:string;commercial_delivery_unknown:boolean}>(channel==='sms'?'commercial_reconcile_sms':'commercial_reconcile_email',{p_company_id:companyId,...(channel==='sms'?{p_operation_id:email.id}:{p_outbox_id:email.id}),p_outcome:input.outcome,p_note:input.note.trim()});if((channel==='sms'?result.operation_id:result.id)!==email.id||result.commercial_delivery_unknown!==false)throw new Error('Reconciliation not confirmed');return result;},onSuccess:()=>{setOutcome(null);setNote('');setVerified(false);void cache.invalidateQueries({queryKey:queryKey(companyId,channel)});toast.success(t('Esito verificato e annotato'));},onError:()=>toast.error(t('Impossibile registrare l’esito'))});
 const choose=(value:Outcome)=>{setVerified(false);setOutcome(value);};
 return <article className="space-y-3 rounded border p-3"><header className="space-y-1 break-words"><strong>{email.subject}</strong><p className="text-sm">{email.to_emails.join(', ')}</p><time className="text-xs text-muted-foreground" dateTime={email.created_at}>{new Date(email.created_at).toLocaleString()}</time></header><label className="block space-y-1 text-sm"><span>{t('Nota della verifica')}</span><Textarea aria-label={t('Nota della verifica')} placeholder={t('Descrivi la verifica effettuata (almeno 10 caratteri)')} value={note} onChange={event=>setNote(event.target.value)} maxLength={2000} disabled={reconcile.isPending}/></label><div className="flex flex-wrap gap-2"><Button className="min-h-11" variant="outline" disabled={note.trim().length<10||reconcile.isPending} onClick={()=>choose('sent')}>{t('Conferma invio')}</Button><Button className="min-h-11" variant="outline" disabled={note.trim().length<10||reconcile.isPending} onClick={()=>choose('not_sent')}>{t('Conferma mancato invio')}</Button></div><AlertDialog open={outcome!==null} onOpenChange={open=>{if(!open&&!reconcile.isPending)setOutcome(null);}}><AlertDialogContent className="max-h-[90dvh] overflow-y-auto"><AlertDialogHeader><AlertDialogTitle>{channel==='sms'?t('Confermi di aver verificato l’esito dell’SMS?'):t('Confermi di aver verificato l’esito dell’email?')}</AlertDialogTitle><AlertDialogDescription className="max-h-48 overflow-auto break-words">{t(outcome==='sent'?'Conferma invio':'Conferma mancato invio')} · {email.to_emails.join(', ')}<br/>{note}</AlertDialogDescription></AlertDialogHeader><label className="flex items-start gap-2 text-sm"><input className="mt-1 h-4 w-4" type="checkbox" disabled={reconcile.isPending} checked={verified} onChange={event=>setVerified(event.target.checked)}/>{t('Ho verificato l’esito e voglio registrarlo')}</label><AlertDialogFooter><AlertDialogCancel disabled={reconcile.isPending}>{t('Annulla')}</AlertDialogCancel><Button disabled={!verified||!outcome||reconcile.isPending||note.trim().length<10} onClick={()=>{if(outcome&&verified)reconcile.mutate({outcome,note});}}>{t('Registra esito')}</Button></AlertDialogFooter></AlertDialogContent></AlertDialog></article>;
}
