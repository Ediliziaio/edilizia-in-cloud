import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

/** L'importo arriva solo a chi ha «Venduto e importi»: agli altri è null, e null non è zero (24/12/2026). */
export type VarianteCommessa = Omit<Database['public']['Tables']['ordini_variazione']['Row'], 'impatto_economico'> & { impatto_economico: number | null };

/** Same rows for variation editor, agreed revenue and customer payment plan. */
export function useOrderVariations(orderId?: string, companyId?: string, enabled = true) {
  return useQuery({
    queryKey: ['ordini-variazione', orderId, companyId],
    enabled: enabled && !!orderId && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from('ordini_variazione').select('*')
        .eq('order_id', orderId!).eq('company_id', companyId!).order('numero_odv', { ascending: true });
      if (error) throw error;
      return (data ?? []) as VarianteCommessa[];
    },
  });
}
