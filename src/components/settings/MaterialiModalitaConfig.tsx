import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { SezioneImpostazione } from '@/components/impostazioni/SezioneImpostazione';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { useT } from '@/lib/campo/lingua/LinguaCampo';

type Modalita = 'manuale' | 'automatica';
type Risposta = { data: unknown; error: { message: string } | null };
const db = supabase as unknown as { rpc: (nome: string, argomenti: Record<string, string>) => Promise<Risposta> };

export default function MaterialiModalitaConfig({ puoModificare }: { puoModificare: boolean }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const client = useQueryClient();
  const key = ['materiali-preferenze', companyId];
  const preferenza = useQuery({
    queryKey: key,
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await db.rpc('materiali_preferenze_leggi', { p_company_id: companyId! });
      if (error) throw new Error(error.message);
      if (data !== 'manuale' && data !== 'automatica') throw new Error('Risposta non valida');
      return data as Modalita;
    },
    retry: false,
  });
  const salva = useMutation({
    mutationFn: async (modalita: Modalita) => {
      if (!companyId) throw new Error('Azienda non disponibile');
      const { error } = await db.rpc('materiali_preferenze_salva', { p_company_id: companyId, p_modalita: modalita });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => { await client.invalidateQueries({ queryKey: key }); },
  });
  return (
    <SezioneImpostazione id="modalita-materiali" titolo={t('Modalità gestione materiali')} descrizione={t('Preferenza aziendale per le proposte del ciclo materiali.')}>
      <p className="text-sm text-muted-foreground">{t('La modalità automatica non è ancora operativa: anche se selezionata, non avvia carichi né movimenti. La ricezione fisica deve sempre essere confermata da una persona autorizzata.')}</p>
      {!companyId || preferenza.isLoading ? <p className="mt-3 text-sm">{t('Caricamento impostazioni…')}</p> : preferenza.isError ? (
        <div role="alert" className="mt-3 text-sm"><p>{t('Impostazioni materiali non disponibili. Nessuna preferenza è stata modificata.')}</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void preferenza.refetch()}>{t('Riprova')}</Button></div>
      ) : <fieldset className="mt-3 space-y-2" disabled={!puoModificare || salva.isPending || preferenza.isFetching}>
        <legend className="text-sm font-medium">{t('Preferenza salvata')}</legend>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="modalita-materiali" checked={preferenza.data === 'manuale'} onChange={() => salva.mutate('manuale')} />{t('Manuale')}</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="modalita-materiali" checked={preferenza.data === 'automatica'} onChange={() => salva.mutate('automatica')} />{t('Automatica — non ancora operativa')}</label>
      </fieldset>}
      {salva.isError && <div role="alert" className="mt-2 text-sm text-destructive">{t('Impossibile confermare il salvataggio. Ricarica la preferenza prima di riprovare.')} <Button variant="outline" size="sm" onClick={() => void preferenza.refetch()}>{t('Riprova')}</Button></div>}
    </SezioneImpostazione>
  );
}
