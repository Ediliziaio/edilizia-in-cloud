import { useState } from 'react';
import { parseDecimalITStrict } from "@/lib/parseDecimalIT";
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatCurrency } from '@/lib/formatters';
import { refreshFinancialQueries } from '@/lib/orders/financialRefresh';
import type { SALSubappaltatore } from '@/types/subappaltatori';
import { toast } from 'sonner';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
interface Candidates {documenti: {id:string;numero:string}[];pagamenti:{id:string;data:string;disponibile:number;riferimento:string|null}[]}
export function SalPaymentDialog({sal, onClose, onSaved, avvisoDurc, obsoleto=false}: {avvisoDurc?:string|null;obsoleto?:boolean;sal:SALSubappaltatore;onClose:()=>void;onSaved:()=>void}) {
  const t = useT();
  const qc = useQueryClient();
  const [amount,setAmount] = useState<string|null>(null);
  const [date,setDate] = useState<string|null>(null);
  const [reference,setReference] = useState('');
  const [method,setMethod] = useState('bonifico');
  const [mode,setMode] = useState('auto');
  const [existing,setExisting] = useState('');
  const [cost,setCost] = useState('');
  const [request,setRequest] = useState(crypto.randomUUID());
  const changed = () => setRequest(crypto.randomUUID());
  const candidates = useQuery({queryKey:['pagamenti-sal-candidati',sal.id],queryFn:async():Promise<Candidates>=>{const {data,error}=await db.rpc('pagamenti_sal_candidati',{p_sal:sal.id});if(error)throw new Error(error.message);return data;}});
  const linkExisting = mode==='esistente' || (mode==='auto' && !!candidates.data?.pagamenti.length);
  const existingId = existing || candidates.data?.pagamenti[0]?.id;
  const costId = cost || (candidates.data?.documenti.length===1 ? candidates.data.documenti[0].id : null);
  const available = candidates.data?.pagamenti.find(p=>p.id===existingId)?.disponibile??0;
  const residual=Math.max(0,Math.round((Number(sal.importo_netto)-Number(sal.pagato_registrato??0))*100)/100);
  const effectiveAmount=amount??String(linkExisting?Math.min(residual,available):residual);
  const effectiveDate=date??(linkExisting?candidates.data?.pagamenti.find(p=>p.id===existingId)?.data:null)??new Date().toLocaleDateString('en-CA');
  const quota=parseDecimalITStrict(effectiveAmount);
  const nonValida=obsoleto||!(quota>0)||quota>residual||(linkExisting&&quota>available);
  const mutation = useMutation({mutationFn:async()=>{
    if(nonValida)throw new Error(t("Verifica l’importo del pagamento."));
    const {error}=await db.rpc('registra_pagamento_sal_sub' ,{p_sal:sal.id,p_richiesta:request,p_importo:parseDecimalITStrict(effectiveAmount),p_data:effectiveDate,p_metodo:method,p_riferimento:reference||null,p_costo:costId,p_esistente:linkExisting?existingId:null});
    if(error) throw new Error(error.message);
  },onSuccess:()=>{refreshFinancialQueries(qc);onSaved();toast.success(linkExisting?t("Pagamento collegato al SAL, nessuna nuova uscita"):t("Pagamento e SAL aggiornati"));},onError:(e:Error)=>{
    void qc.invalidateQueries({queryKey:['sal-sub']});
    void candidates.refetch();
    toast.error(e.message);
  }});
  return <Dialog open onOpenChange={v=>{if(!v&&!mutation.isPending)onClose();}}><DialogContent ampiezza="conferma" struttura="scorrevole" className="p-0 gap-0 [&>.commessa-modal-body]:p-5"><DialogHeader className="border-b bg-primary/5 p-5 pr-12"><DialogTitle>{t("Pagamento SAL n. {numero_sal}", { numero_sal: String(sal.numero_sal ?? "") })}</DialogTitle><DialogDescription>{t("Collega un pagamento esistente oppure registra un importo già versato. La garanzia rimane distinta.")}</DialogDescription></DialogHeader>
    {avvisoDurc && <p role="status" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">{avvisoDurc}</p>}
    {obsoleto && <p role="alert" className="p-3 text-sm text-destructive">{t("SAL modificato o non verificabile. Chiudi e riapri il pagamento per controllare il residuo aggiornato.")}</p>}
    {obsoleto ? null : candidates.isPending ? <p>{t("Verifica pagamenti già presenti…")}</p> : candidates.isError ? <p role="alert">{candidates.error.message}<Button variant="link" onClick={()=>void candidates.refetch()}>{t("Riprova")}</Button></p> : <div className="space-y-4">
      <div className="rounded-lg bg-muted/40 p-3 text-sm">{t("Netto SAL {importo_netto} · Pagato {pagato} · Garanzia {ritenuta_importo}", { importo_netto: formatCurrency(sal.importo_netto), pagato: formatCurrency(Number(sal.pagato_registrato??0)), ritenuta_importo: formatCurrency(sal.ritenuta_importo) })}</div>
      {!!candidates.data?.pagamenti.length && <div className="space-y-2"><Label>{t("Operazione")}</Label><Select value={linkExisting?'esistente':'nuovo'} onValueChange={v=>{setMode(v);setAmount(null);setDate(null);changed();}}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="esistente">{t("Collega un pagamento già registrato")}</SelectItem><SelectItem value="nuovo">{t("Registra un nuovo pagamento eseguito")}</SelectItem></SelectContent></Select><p className="text-xs text-muted-foreground">{t("Un pagamento è già presente sul contratto. Collegandolo non si aggiunge una seconda uscita.")}</p></div>}
      {linkExisting ? <div className="space-y-2"><Label>{t("Pagamento da attribuire")}</Label><Select value={existingId} onValueChange={v=>{setExisting(v);setAmount(null);setDate(null);changed();}}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{candidates.data?.pagamenti.map(p=><SelectItem key={p.id} value={p.id}>{p.data.split('-').reverse().join('/')} · {t("{importo} disponibili", { importo: formatCurrency(p.disponibile) })}{p.riferimento?` · ${p.riferimento}`:''}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">{t("Disponibile per questo SAL: {available}", { available: formatCurrency(available) })}</p></div> : candidates.data && candidates.data.documenti.length>1 && <div className="space-y-2"><Label>{t("Fattura da pagare")}</Label><Select value={cost} onValueChange={v=>{setCost(v);changed();}}><SelectTrigger><SelectValue placeholder={t("Scegli la fattura")}/></SelectTrigger><SelectContent>{candidates.data.documenti.map((f,i)=><SelectItem key={`${f.id}-${i}`} value={f.id}>{t("Fattura {numero}", { numero: String(f.numero ?? "") })}</SelectItem>)}</SelectContent></Select></div>}
      <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="sal-payment-amount">{t("Importo da attribuire al SAL")}</Label><Input id="sal-payment-amount" inputMode="decimal" value={effectiveAmount} onChange={e=>{setAmount(e.target.value);changed();}}/></div><div className="space-y-2"><Label htmlFor="sal-payment-date">{t("Data")}</Label><Input id="sal-payment-date" type="date" max={new Date().toLocaleDateString('en-CA')} value={effectiveDate} onChange={e=>{setDate(e.target.value);changed();}}/></div></div>
      {!linkExisting && <><div className="space-y-2"><Label>{t("Metodo")}</Label><Select value={method} onValueChange={v=>{setMethod(v);changed();}}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{['bonifico','contanti','assegno','altro'].map(m=><SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label htmlFor="sal-payment-reference">{t("Riferimento")}</Label><Input id="sal-payment-reference" maxLength={500} value={reference} onChange={e=>{setReference(e.target.value);changed();}} placeholder={t("CRO o nota")}/></div></>}
      <div className="rounded-lg border p-3 text-sm">
        <p className="flex flex-wrap justify-between gap-2">{t("Residuo attuale")} <strong>{formatCurrency(residual)}</strong></p>
        {nonValida?<p role="alert" className="mt-1 text-destructive">{t("Indica un importo positivo entro il residuo e la disponibilità.")}</p>:
        <p className="mt-2 flex flex-wrap justify-between gap-2 border-t pt-2">{t("Residuo dopo la registrazione")} <strong className="text-primary">{formatCurrency(residual-quota)}</strong></p>}
      </div>
    </div>}
    <DialogFooter><Button variant="outline" disabled={mutation.isPending} onClick={onClose}>{t("Annulla")}</Button><Button disabled={nonValida||mutation.isPending||!candidates.data||!effectiveDate||(!linkExisting&&candidates.data.documenti.length>1&&!costId)} onClick={()=>mutation.mutate()}>{mutation.isPending?t("Registrazione…"):linkExisting?t("Collega pagamento"):t("Conferma pagamento")}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
