import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

// La risposta è valida soltanto per questa coppia azienda/commessa.
export function usePianoRateVerificato(companyId?: string | null, orderId?: string | null, enabled = true) {
  return useQuery({
    queryKey: ['rate-piano-da-verificare', companyId, orderId],
    enabled: enabled && !!companyId && !!orderId,
    retry: false,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)('rate_piano_da_verificare', { p_company: companyId, p_order: orderId });
      if (error) throw error;
      if (typeof data !== 'boolean') throw new Error('Verifica piano rate non disponibile');
      return data;
    },
  });
}
