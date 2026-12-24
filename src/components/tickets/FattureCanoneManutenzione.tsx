import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { intlCampo } from '@/lib/campo/lingua/LinguaCampo';

type Canone = { documento_id: string; periodo_dal: string; periodo_al: string };
type Documento = { id: string; numero: string | null; stato: string; totale_da_pagare: number | null; importo_pagato: number | null };
const db = supabase as any; // Tipi generati dopo la migrazione locale.
export function FattureCanoneManutenzione({ companyId, contrattoId }: { companyId: string; contrattoId: string }) {
 const query = useQuery({ queryKey: ['fatture-canone-manutenzione', companyId, contrattoId], retry: false, queryFn: async () => {
   const canoni: Canone[] = [];
   for (let offset = 0; ; offset += 200) {
     const { data, error } = await db.from('manutenzione_fatture_canone').select('documento_id,periodo_dal,periodo_al').eq('company_id', companyId).eq('contratto_id', contrattoId).order('periodo_dal', { ascending: false }).order('id').range(offset, offset + 199);
     if (error) throw error;
     canoni.push(...(data ?? [])); if (!data || data.length < 200) break;
   }
   const documenti = new Map<string, Documento>();
   for (let i=0; i<canoni.length; i+=100) {
     const { data, error } = await supabase.from('documenti_fiscali').select('id,numero,stato,totale_da_pagare,importo_pagato').eq('company_id',companyId).in('id',canoni.slice(i,i+100).map(c => c.documento_id)).is('deleted_at',null);
     if (error) throw error;
     for (const doc of data ?? []) documenti.set(doc.id,doc);
   }
   return { canoni, documenti };
 } });
 if (query.isLoading) return <p role="status" className="text-sm">Caricamento fatture del canone…</p>;
 if (query.isError || !query.data) return <div role="alert" className="rounded-lg border border-allerta-200 bg-allerta-50 p-3 text-sm dark:border-allerta-500/30 dark:bg-allerta-500/10">Fatture del canone non disponibili. Il servizio dati potrebbe richiedere un aggiornamento. <Button variant="link" size="sm" onClick={() => void query.refetch()}>Riprova</Button></div>;
 const euro = (n: number | null) => n == null ? 'Da verificare' : Number(n).toLocaleString(intlCampo(), { style: 'currency', currency: 'EUR' });
 return <section className="space-y-3 rounded-xl border bg-white p-4 dark:bg-white/5"><div><h3 className="font-semibold">Fatture del canone</h3><p className="mt-1 text-xs text-muted-foreground">Sono mostrate le fatture collegate al contratto. Verifica a parte eventuali documenti precedenti non collegati.</p></div>{query.data.canoni.length === 0 ? <p className="text-sm text-muted-foreground">Nessuna fattura del canone collegata.</p> : <ul className="divide-y rounded-lg border">{query.data.canoni.map((c) => { const d=query.data.documenti.get(c.documento_id); return <li key={c.documento_id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-medium">{c.periodo_dal} — {c.periodo_al} · {d?.numero || 'Documento non disponibile'}</p>{d && <p className="mt-1 text-xs text-muted-foreground">{d.stato} · Totale {euro(d.totale_da_pagare)} · Incassato {euro(d.importo_pagato)}</p>}</div>{d && <Button asChild size="sm" variant="outline"><Link to={`/azienda/documenti/${d.id}`}>Apri fattura</Link></Button>}</li>; })}</ul>}</section>;
}
