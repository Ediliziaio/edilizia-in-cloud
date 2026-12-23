import {useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {useInputDraft} from '@/hooks/useInputDraft';
import {formatCurrency} from '@/lib/formatters';
import {numeroScritto,testoDelNumero} from '@/lib/parseDecimalIT';
import {economiaOda,percentualeConsecutiva} from '@/lib/orders/economiaOda';
import {refreshMaterialQueries} from '@/lib/orders/refreshMaterialQueries';
import type {PurchaseOrder,PurchaseOrderItem} from '@/hooks/usePurchaseOrders';
import {useT} from '@/lib/campo/lingua/LinguaCampo';
import {toast} from 'sonner';
export function OdaScontoFinale({order,items,editable}:{order:PurchaseOrder;items:PurchaseOrderItem[];editable:boolean}) {
 const t=useT(),qc=useQueryClient();
 const [tipo,setTipo]=useInputDraft(order.order_discount_type ?? 'none');
 const [valore,setValore]=useInputDraft(testoDelNumero(Number(order.order_discount_value ?? 0)));
 const [busy,setBusy]=useState(false);
 const salvata=economiaOda(items);
 let economia=salvata;
 const merceRicevuta=items.some(r=>Number(r.quantity_received)>0);
 const n=tipo==='none'?0:tipo==='percent'?percentualeConsecutiva(valore):numeroScritto(valore);
 let errore='';
 try{if(n==null || !Number.isFinite(n))errore='Sconto non valido';else if(editable&&!merceRicevuta)economia=economiaOda(items,{tipo:tipo as 'none'|'percent'|'amount',valore:n});}catch(e){errore=(e as Error).message;}
 async function salva(){
  if(busy||errore||n==null)return;setBusy(true);
  try{
   const {error}=await supabase.rpc('oda_sconto_finale_salva' as never,{p_id:order.id,p_tipo:tipo,p_valore:n,p_updated_at:order.updated_at} as never);
   if(error)throw error;
   refreshMaterialQueries(qc);toast.success(t('Sconto ordine aggiornato'));
  }catch(e){toast.error(t('Sconto non salvato'),{description:e instanceof Error?e.message:typeof e==='object'&&e&&'message'in e?String(e.message):t('Riprova')});}
  finally{setBusy(false);}
 }
 const conSconti=economia.scontiRiga>0||economia.scontoFinale>0||tipo!=='none';
 // Imponibile, IVA e totale sono già in fondo alla tabella: senza sconti qui non c'è niente da aggiungere.
 if(!editable&&!conSconti&&!economia.daConfermare)return null;
 const voce=(nome:string,importo:number)=><p>{nome}: <strong className="tabular-nums">{formatCurrency(importo)}</strong></p>;
 return <section className="space-y-3 border-t px-4 py-3" aria-label={t('Sconto complessivo ordine')}>
  {(conSconti||economia.daConfermare>0)&&<div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
   {conSconti&&<>
    {voce(t('Totale lordo righe'),economia.lordo)}
    {economia.scontiRiga>0&&voce(t('Sconti sulle righe'),economia.scontiRiga)}
    {economia.scontoFinale>0&&voce(t('Sconto complessivo ordine'),economia.scontoFinale)}
   </>}
   {voce(economia.daConfermare?t('Totale parziale'):t('Totale ordine'),economia.totale)}
   {economia.risparmio>0&&economia.scontiRiga>0&&economia.scontoFinale>0&&voce(t('Risparmio complessivo'),economia.risparmio)}
  </div>}
  {economia.daConfermare>0&&<p role="status" className="text-xs text-orange-800">{t('Da confermare')}: {economia.daConfermare}</p>}
  {editable&&!merceRicevuta&&<div className="flex flex-wrap items-end gap-3">
   <div><Label htmlFor={`sconto-tipo-${order.id}`}>{t('Sconto finale')}</Label><select id={`sconto-tipo-${order.id}`} value={tipo} disabled={busy} onChange={e=>setTipo(e.target.value)} className="block h-9 rounded-md border bg-background px-2 text-sm">
    <option value="none">{t('Nessuno')}</option><option value="percent">%</option><option value="amount">€</option>
   </select></div>
   {tipo!=='none'&&<div><Label htmlFor={`sconto-valore-${order.id}`}>{t('Valore sconto')}</Label><Input id={`sconto-valore-${order.id}`} className="w-40" inputMode="decimal" value={valore} disabled={busy} onChange={e=>setValore(e.target.value)} placeholder={tipo==='percent'?'10 + 5':'0,00'}/></div>}
   <Button type="button" size="sm" variant="outline" className="h-9" disabled={busy||!!errore} onClick={()=>void salva()}>{busy?t('Salvataggio…'):t('Applica sconto')}</Button>
   {errore&&<p role="alert" className="text-sm text-destructive">{t(errore)}</p>}
  </div>}
  {editable&&merceRicevuta&&<p className="text-xs text-muted-foreground">{t('Merce già ricevuta: lo sconto richiede una rettifica documentata.')}</p>}
  {editable&&!merceRicevuta&&tipo!=='none'&&<p className="text-xs text-muted-foreground">{t('Sconti consecutivi: 10 + 5 equivale al 14,5%. Trasporto e oneri possono essere aggiunti come righe escluse dallo sconto.')}</p>}
 </section>;
}
