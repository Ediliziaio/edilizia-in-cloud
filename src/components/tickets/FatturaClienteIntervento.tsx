import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { intlCampo } from '@/lib/campo/lingua/LinguaCampo';

/** Dati reali della fattura, distinti dal flag manuale presente sul ticket. */
export function FatturaClienteIntervento({ companyId, documentoId }: { companyId: string; documentoId: string }) {
  const query = useQuery({ queryKey: ['intervento-fattura-cliente', companyId, documentoId], queryFn: async () => {
    const { data, error } = await supabase.from('documenti_fiscali').select('numero,stato,totale_da_pagare,importo_pagato').eq('company_id', companyId).eq('id', documentoId).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('Fattura non disponibile');
    return data;
  } });
  if (query.isLoading) return <p role="status" className="text-xs text-muted-foreground">Caricamento fattura…</p>;
  if (query.isError || !query.data) return <div role="alert" className="rounded-lg border border-allerta-200 bg-allerta-50 p-3 text-sm dark:border-allerta-500/30 dark:bg-allerta-500/10">Non riesco a verificare la fattura collegata. <button type="button" className="underline" onClick={() => void query.refetch()}>Riprova</button></div>;
  const f = query.data;
  const euro = (n: number | null) => n == null ? 'Da verificare' : Number(n).toLocaleString(intlCampo(), { style: 'currency', currency: 'EUR' });
  const stati: Record<string, string> = { bozza: 'Bozza', emessa: 'Emessa', pagata: 'Pagata', parzialmente_pagata: 'Parzialmente pagata', annullata: 'Annullata', stornata: 'Stornata' };
  return <div className="space-y-2 rounded-lg border bg-white p-3 text-sm dark:bg-white/5"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">Fattura {f.numero || 'senza numero'} · {stati[f.stato] || f.stato}</p><Link className="text-primary underline" to={`/azienda/documenti/${documentoId}`}>Apri fattura e incassi</Link></div><div className="grid gap-2 sm:grid-cols-2"><p>Totale dovuto: <strong>{euro(f.totale_da_pagare)}</strong></p><p>Incassato sulla fattura: <strong>{euro(f.importo_pagato)}</strong></p></div><p className="text-xs text-muted-foreground">Valori dell'intero documento, che può comprendere anche altri lavori. Gestisci incassi parziali e abbinamenti dalla fattura.</p></div>;
}
