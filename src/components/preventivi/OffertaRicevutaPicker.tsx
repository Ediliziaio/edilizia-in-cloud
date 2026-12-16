import { UniformSelect } from "@/components/ui/uniform-select";
import {caricaOfferteRicevute,caricaRichiesteOfferta} from '@/lib/preventivi/offerteRicevutePreventivo';
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useAuth} from '@/contexts/AuthContext';
import {useFeatureFlags} from '@/hooks/useFeatureFlags';
import {usePermissions} from '@/hooks/usePermissions';
import {unitaCompatibili} from '@/lib/prezzario/confronto';
import {formatCurrency} from '@/lib/formatters';
import {useT} from '@/lib/campo/lingua/LinguaCampo';
import type {StatoCostoProgressivo} from '@/lib/preventivi/progressioneVoce';
export default function OffertaRicevutaPicker({unita,onScegli,onClose}:{unita:string;onScegli:(cost:number,stato:StatoCostoProgressivo)=>void;onClose:()=>void}){
 const t=useT(),auth=useAuth(),permissions=usePermissions(),features=useFeatureFlags(),company=auth.effectiveCompany?.id;
 const allowed=!!company&&!permissions.isLoading&&!permissions.loadError&&permissions.canViewCosts&&permissions.canViewMargins&&!features.isLoading&&features.isFeatureEnabled('preventivi_analisi_costi')&&(permissions.canManagePurchasing||permissions.isAdmin);
 const scope=[company,auth.user?.id,auth.role,auth.viewAsRole,auth.viewAsUserId,allowed];
 const scopeKey=JSON.stringify(scope);
 const [selection,setSelection]=useState({scope:scopeKey,rfq:'',verificata:false});
 const rfq=selection.scope===scopeKey?selection.rfq:'',verificata=selection.scope===scopeKey&&selection.verificata;
 const setRfq=(value:string)=>setSelection({scope:scopeKey,rfq:value,verificata:false});
 const setVerificata=(value:boolean)=>setSelection({scope:scopeKey,rfq,verificata:value});
 const elenco=useQuery({queryKey:['offerte-preventivo-richieste',...scope],enabled:allowed,gcTime:0,retry:false,queryFn:({signal})=>caricaRichiesteOfferta(company!,signal)});
 const offerte=useQuery({queryKey:['offerte-preventivo-righe',...scope,rfq],enabled:allowed&&!!rfq,gcTime:0,retry:false,queryFn:({signal})=>caricaOfferteRicevute(company!,rfq,signal)});
 if(!allowed)return <p role="alert">{t('Non hai accesso alle offerte ricevute.')}</p>;
 return <section aria-label={t('Collega offerta ricevuta')} className="space-y-2 rounded border bg-background p-3 text-sm">
 <button type="button" className="float-right underline" onClick={onClose}>{t('Chiudi')}</button><p className="font-medium">{t('Collega offerta ricevuta')}</p>
 <label className="grid gap-1">{t('Richiesta di offerta')}<UniformSelect value={rfq} onChange={e=>{setRfq(e.target.value);}} className="rounded border p-2"><option value="">{t('Scegli una richiesta')}</option>{elenco.data?.map(r=><option key={String(r.id)} value={String(r.id)}>{String(r.rfq_number)} · {String(r.titolo)}</option>)}</UniformSelect></label>
 {(elenco.isFetching||offerte.isFetching)&&<p role="status">{t('Caricamento offerte ricevute…')}</p>}
 {(elenco.isError||offerte.isError)&&<div role="alert">{t('Offerte ricevute non disponibili. Verifica i permessi e riprova.')} <button type="button" className="underline" onClick={()=>void(elenco.isError?elenco.refetch():offerte.refetch())}>{t('Riprova')}</button></div>}
 <label className="flex gap-2"><input type="checkbox" checked={verificata} onChange={e=>setVerificata(e.target.checked)}/>{t('Ho verificato che articolo, unità e perimetro dell’offerta corrispondono alla voce.')}</label>
 {!!rfq&&!offerte.isError&&!offerte.isFetching&&offerte.data?.length===0&&<p>{t('Nessuna offerta ricevuta valida e collegata disponibile per questa richiesta.')}</p>}
 {!offerte.isError&&!offerte.isFetching&&<ul className="max-h-64 overflow-auto">{offerte.data?.map(o=><li key={o.id} className="border-t py-2"><p>{o.fornitore} · {o.descrizione} · {formatCurrency(o.netto)}/{o.unita}</p>{!unitaCompatibili(unita,o.unita)&&<p>{t('Unità diverse: non applicare il costo senza una conversione verificata.')}</p>}<button type="button" disabled={!verificata||!unitaCompatibili(unita,o.unita)} className="rounded border px-2 py-1 disabled:opacity-50" onClick={()=>onScegli(o.netto,{stato:'indicativo',fornitoreId:o.fornitoreId,motivo:'Costo da offerta ricevuta; verifica gli altri costi della lavorazione.',offertaId:o.rfqId,offertaRigaId:o.id})}>{t('Collega e usa il costo unitario indicativo')}</button></li>)}</ul>}
 <p className="text-xs">{t('Il prezzo del fornitore non comprende automaticamente tutti i costi della lavorazione. La vendita non viene modificata.')}</p>
 </section>;
}
