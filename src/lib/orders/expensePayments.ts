import { supabase } from '@/integrations/supabase/client';
import type { PaymentRpc } from "@/lib/authorization/paymentCommands";
const nativeRpc:PaymentRpc=(name,args)=>supabase.rpc(name as never,args as never) as never;
/** Importi con centesimi, anche nel formato italiano 1.234,56. */
export function importoPagamento(testo: string): number | null {
  let s = testo.trim().replace(/\s/g, '');
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  return Number.isSafeInteger(Math.round(n * 100)) ? n : null;
}
export async function registerExpensePayment(input: {
  costId: string; requestId: string; amount?: number; date: string; method?: string;
  reference?: string; bankId?: string; existingId?: string;
  account?: { bankAccountId: string | null; liquidityAccountId: string | null };
},rpc:PaymentRpc=nativeRpc) {
  // Anche dal comando rapido nei Costi serve il percorso autorizzato, non solo
  // dal popup che passa esplicitamente un conto. I collegamenti bancari usano
  // invece la loro RPC originale e i relativi permessi di Tesoreria.
  if (input.account || (!input.bankId && !input.existingId)) {
    const { data, error } = await rpc('registra_pagamento_costo_con_conto', {
      p_costo: input.costId, p_richiesta: input.requestId, p_importo: input.amount ?? null,
      p_data: input.date, p_metodo: input.method ?? 'bonifico', p_riferimento: input.reference ?? null,
      p_conto_banca: input.account?.bankAccountId ?? null, p_conto_liquidita: input.account?.liquidityAccountId ?? null,
    });
    if (error) throw new Error(error.message);
    return data;
  }
  const { data, error } = await rpc('registra_pagamento_costo', {
    p_costo: input.costId, p_richiesta: input.requestId, p_importo: input.amount ?? null,
    p_data: input.date, p_metodo: input.method ?? 'bonifico', p_riferimento: input.reference ?? null,
    p_banca: input.bankId ?? null, p_esistente: input.existingId ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}
export async function reverseExpensePayments(costId: string,rpc:PaymentRpc=nativeRpc) {
  const { error } = await rpc('storna_pagamenti_costo', { p_costo: costId });
  if (error) throw new Error(error.message);
}
