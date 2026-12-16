import { UniformSelect } from "@/components/ui/uniform-select";
import {useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {useInputDraft} from '@/hooks/useInputDraft';
import {formatCurrency} from '@/lib/formatters';
import {economiaOda,percentualeConsecutiva} from '@/lib/orders/economiaOda';
import {refreshMaterialQueries} from '@/lib/orders/refreshMaterialQueries';
import type {PurchaseOrder,PurchaseOrderItem} from '@/hooks/usePurchaseOrders';
import {useT} from '@/lib/campo/lingua/LinguaCampo';
import {toast} from 'sonner';
export function OdaScontoFinale({order,items,editable}:{order:PurchaseOrder;items:PurchaseOrderItem[];editable:boolean}) {
 const t=useT(),qc=useQueryClient();
 const [tipo,setTipo]=useInputDraft(order.order_discount_type ?? 'none');
 const [valore,setValore]=useInputDraft(String(order.order_discount_value ?? 0));
 const [busy,setBusy]=useState(false);
 const salvata=economiaOda(items);
 let economia=salvata;
 const merceRicevuta=items.some(r=>Number(r.quantity_received)>0);
 const n=tipo==='percent'?percentualeConsecutiva(valore):Number(valore.replace(',','.'));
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
 return <section className="space-y-3 border-t p-4" aria-label={t('Sconto complessivo ordine')}>
  <div className="grid gap-2 text-sm sm:grid-cols-3">
   <p>{t('Totale lordo righe')}: <strong>{formatCurrency(economia.lordo)}</strong></p>
   <p>{t('Sconti sulle righe')}: <strong>{formatCurrency(economia.scontiRiga)}</strong></p>
   <p>{t('Subtotale')}: <strong>{formatCurrency(economia.subtotale)}</strong></p>
   <p>{t('Sconto complessivo ordine')}: <strong>{formatCurrency(economia.scontoFinale)}</strong></p>
   <p>{t('Imponibile')}: <strong>{formatCurrency(economia.imponibile)}</strong></p>
   <p>{t('IVA')}: <strong>{formatCurrency(economia.iva)}</strong></p>
   <p>{economia.daConfermare?t('Totale parziale'):t('Totale ordine')}: <strong>{formatCurrency(economia.totale)}</strong></p>
   <p>{t('Risparmio complessivo')}: <strong>{formatCurrency(economia.risparmio)}</strong></p>
  </div>
  {economia.daConfermare>0&&<p role="status" className="text-xs text-amber-800">{t('Da confermare')}: {economia.daConfermare}</p>}
  {editable&&!merceRicevuta&&<div className="flex flex-wrap items-end gap-3">
   <div><Label htmlFor={`sconto-tipo-${order.id}`}>{t('Sconto finale')}</Label><UniformSelect id={`sconto-tipo-${order.id}`} value={tipo} disabled={busy} onChange={e=>setTipo(e.target.value)} className="block h-9 rounded border bg-background px-2">
    <option value="none">{t('Nessuno')}</option><option value="percent">%</option><option value="amount">€</option>
   </UniformSelect></div>
   {tipo!=='none'&&<div><Label htmlFor={`sconto-valore-${order.id}`}>{t('Valore sconto')}</Label><Input id={`sconto-valore-${order.id}`} className="w-40" inputMode="decimal" value={valore} disabled={busy} onChange={e=>setValore(e.target.value)} placeholder={tipo==='percent'?'10 + 5':'0,00'}/></div>}
   <Button type="button" disabled={busy||!!errore} onClick={()=>void salva()}>{busy?t('Salvataggio…'):t('Applica sconto')}</Button>
   {errore&&<p role="alert" className="text-sm text-destructive">{t(errore)}</p>}
  </div>}
  {merceRicevuta&&<p className="text-xs text-muted-foreground">{t('Merce già ricevuta: lo sconto richiede una rettifica documentata.')}</p>}
  <p className="text-xs text-muted-foreground">{t('Sconti consecutivi: 10 + 5 equivale al 14,5%. Trasporto e oneri possono essere aggiunti come righe escluse dallo sconto.')}</p>
 </section>;
}
