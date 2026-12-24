import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { riconciliaStorniIntervento, type FatturaIntervento, type QuotaFatturaIntervento, type StornoFatturaIntervento } from '@/lib/assistenzaCostiFatture';
import { intlCampo } from '@/lib/campo/lingua/LinguaCampo';
import { TicketContoEconomico } from '@/components/tickets/TicketContoEconomico';
import type { ComponentProps } from 'react';

/** Quote contabilizzate: lettura derivata, non crea nuovi costi contabili. */
export function useCostiFattureIntervento(companyId: string, ticketId: string) {
  return useQuery({ queryKey: ['costi-fatture-intervento', companyId, ticketId], queryFn: async () => {
    const orders: string[] = [];
    for (let offset = 0; ; offset += 200) {
      const { data, error } = await supabase.from('purchase_orders').select('id').eq('company_id', companyId).eq('ticket_id', ticketId).order('id').range(offset, offset + 199);
      if (error) throw error;
      orders.push(...(data ?? []).map(o => o.id));
      if (!data || data.length < 200) break;
    }
    const invoices = new Map<string, FatturaIntervento>();
    const idsQuota = new Set<string>();
    for (let i = 0; i < orders.length; i += 100) {
      const ids = orders.slice(i, i + 100);
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase.from('fatture_ricevute').select('id,purchase_order_id,imponibile_totale,tipo_documento,stato,company_cost_id').eq('company_id', companyId).in('purchase_order_id', ids).order('id').range(offset, offset + 199);
        if (error) throw error;
        for (const f of data ?? []) invoices.set(f.id, f);
        if (!data || data.length < 200) break;
      }
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase.from('fattura_ricevuta_ordini').select('fattura_id').eq('company_id', companyId).in('purchase_order_id', ids).order('id').range(offset, offset + 199);
        if (error) throw error;
        for (const q of data ?? []) idsQuota.add(q.fattura_id);
        if (!data || data.length < 200) break;
      }
    }
    const daLeggere = [...idsQuota].filter(id => !invoices.has(id));
    for (let i = 0; i < daLeggere.length; i += 100) {
      const { data, error } = await supabase.from('fatture_ricevute').select('id,purchase_order_id,imponibile_totale,tipo_documento,stato,company_cost_id').eq('company_id', companyId).in('id', daLeggere.slice(i, i + 100));
      if (error) throw error;
      for (const f of data ?? []) invoices.set(f.id, f);
    }
    // Una nota di credito può riferirsi al costo, senza riportare l'OdA.
    // Leggiamo anche gli altri documenti sullo stesso costo per capire se il
    // collegamento è univoco; non assumiamo che tutta la nota sia del ticket.
    const costi = [...new Set([...invoices.values()].map(f => f.company_cost_id).filter((id): id is string => !!id))];
    for (let i = 0; i < costi.length; i += 100) for (let offset = 0; ; offset += 200) {
      const { data, error } = await supabase.from('fatture_ricevute').select('id,purchase_order_id,imponibile_totale,tipo_documento,stato,company_cost_id').eq('company_id', companyId).in('company_cost_id', costi.slice(i, i + 100)).order('id').range(offset, offset + 199);
      if (error) throw error;
      for (const f of data ?? []) invoices.set(f.id, f);
      if (!data || data.length < 200) break;
    }
    const quote: QuotaFatturaIntervento[] = [];
    const idsFatture = [...invoices.keys()];
    for (let i = 0; i < idsFatture.length; i += 100) for (let offset = 0; ; offset += 200) {
      const { data, error } = await supabase.from('fattura_ricevuta_ordini').select('fattura_id,purchase_order_id,importo').eq('company_id', companyId).in('fattura_id', idsFatture.slice(i, i + 100)).order('id').range(offset, offset + 199);
      if (error) throw error;
      quote.push(...(data ?? []));
      if (!data || data.length < 200) break;
    }
    // Gli storni possono essere collegati alla fattura originale senza OdA
    // né company_cost_id sulla nota. Finché non c'è una ripartizione certa
    // sul ticket, non presentare il vecchio subtotale come definitivo.
    const originali = [...invoices.values()].filter(f => !['TD04', 'TD08', 'passive_credit_note'].includes(f.tipo_documento || '')).map(f => f.id);
    const storni: StornoFatturaIntervento[] = [];
    for (let i = 0; i < originali.length; i += 100) for (let offset = 0; ; offset += 200) {
      const { data, error } = await (supabase as any).from('note_credito_storni').select('id,nota_id,fattura_id,imponibile').eq('company_id', companyId).in('fattura_id', originali.slice(i, i + 100)).order('id').range(offset, offset + 199);
      if (error) throw error;
      storni.push(...(data ?? []));
      if (!data || data.length < 200) break;
    }
    // Lo storno da solo non prova che la nota sia stata contabilizzata.
    // Una nota può non avere né OdA né costo collegato e non essere stata
    // caricata dalle query precedenti: verificarla prima di ridurre il costo.
    const noteIds = [...new Set(storni.map(s => s.nota_id))];
    const noteDaLeggere = noteIds.filter(id => !invoices.has(id));
    for (let i = 0; i < noteDaLeggere.length; i += 100) {
      const { data, error } = await supabase.from('fatture_ricevute').select('id,purchase_order_id,imponibile_totale,tipo_documento,stato,company_cost_id').eq('company_id', companyId).in('id', noteDaLeggere.slice(i, i + 100));
      if (error) throw error;
      for (const f of data ?? []) invoices.set(f.id, f);
    }
    // Una nota può stornare più fatture, anche di altri interventi: la somma
    // completa serve a verificare che non superi l'imponibile della nota.
    const tuttiStorniNota: StornoFatturaIntervento[] = [];
    for (let i = 0; i < noteIds.length; i += 100) for (let offset = 0; ; offset += 200) {
      const { data, error } = await (supabase as any).from('note_credito_storni').select('id,nota_id,fattura_id,imponibile').eq('company_id', companyId).in('nota_id', noteIds.slice(i, i + 100)).order('id').range(offset, offset + 199);
      if (error) throw error;
      tuttiStorniNota.push(...(data ?? []));
      if (!data || data.length < 200) break;
    }
    return riconciliaStorniIntervento(orders, [...invoices.values()], quote, storni, tuttiStorniNota);
  } });
 }

export function CostiFattureIntervento({ companyId, ticketId }: { companyId: string; ticketId: string }) {
  const query = useCostiFattureIntervento(companyId, ticketId);
  if (query.isLoading) return <p role="status" className="text-sm">Caricamento fatture contabilizzate…</p>;
  if (query.isError) return <p role="alert" className="text-sm text-allerta-700">Non riesco a leggere le fatture dell’intervento. <button type="button" className="underline" onClick={() => void query.refetch()}>Riprova</button></p>;
  const risultato = query.data!;
  if (risultato.storniDaVerificare > 0) return <div role="alert" className="rounded-lg border border-allerta-200 bg-allerta-50 p-3 text-sm"><p className="font-semibold">Quote fatture da verificare</p><p className="mt-1 text-xs">Sono presenti {risultato.storniDaVerificare} storni collegati alle fatture. Il totale non è disponibile finché non viene verificata l'attribuzione all'intervento.</p></div>;
  return <div className="rounded-lg border bg-slate-50 p-3 text-sm"><p className="font-semibold">Quote di fatture contabilizzate collegate: {risultato.totale.toLocaleString(intlCampo(), { style: 'currency', currency: 'EUR' })} senza IVA</p><p className="mt-1 text-xs text-muted-foreground">{risultato.contabilizzate} fatture o note di credito · {risultato.daVerificare} da contabilizzare o verificare. Le quote sono considerate nel riepilogo solo quando non rischiano di duplicare i costi manuali.</p></div>;
}

export function ContoEconomicoConFatture({ companyId, ticketId, ...props }: { companyId: string; ticketId: string } & Omit<ComponentProps<typeof TicketContoEconomico>, 'fatture'>) {
  const query = useCostiFattureIntervento(companyId, ticketId);
  if (query.isLoading) return <p role="status" className="text-sm">Caricamento costi e fatture…</p>;
  if (query.isError) return <p role="alert" className="text-sm text-allerta-700">Non riesco a riconciliare le fatture. <button type="button" className="underline" onClick={() => void query.refetch()}>Riprova</button></p>;
  return <TicketContoEconomico {...props} fatture={query.data} />;
}
