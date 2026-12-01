import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Riga = Database["public"]["Tables"]["prima_nota_entries"]["Row"];
export type PossibileDuplicato = Pick<Riga, "id" | "description" | "amount" | "entry_date" | "is_auto" | "auto_source" | "bank_transaction_id">;
interface Ricerca {
  companyId: string;
  amount: number;
  date: string;
  direction: "entrata" | "uscita";
  bankAccountId: string | null;
  contoLiquiditaId: string | null;
  accountLabel: string;
}
const LIMITE = 50;

/** Avviso preventivo, non prova di identità né lock contro scritture concorrenti. */
export async function cercaPossibiliDuplicati(p: Ricerca): Promise<PossibileDuplicato[]> {
  if (!p.companyId || !Number.isFinite(p.amount) || p.amount <= 0 || !p.date) throw new Error("Ricerca incompleta");
  let query = supabase.from("prima_nota_entries")
    .select("id, description, amount, entry_date, is_auto, auto_source, bank_transaction_id")
    .eq("company_id", p.companyId).eq("direction", p.direction)
    .eq("amount", Math.round(p.amount * 100) / 100).eq("entry_date", p.date)
    .is("reversal_of", null);
  if (p.bankAccountId) query = query.eq("bank_account_id", p.bankAccountId);
  else if (p.contoLiquiditaId) query = query.eq("conto_liquidita_id", p.contoLiquiditaId);
  else query = query.eq("account_label", p.accountLabel);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(LIMITE + 1);
  if (error) throw error;
  if (!data || data.length > LIMITE) throw new Error("Impossibile completare il controllo delle registrazioni");
  if (!data.length) return [];
  // Lo storno può avere altra data/importo/verso: cercarlo fuori dal filtro del candidato.
  const { data: storni, error: erroreStorni } = await supabase.from("prima_nota_entries")
    .select("reversal_of").eq("company_id", p.companyId)
    .in("reversal_of", data.map(r => r.id)).limit(LIMITE + 1);
  if (erroreStorni) throw erroreStorni;
  if (!storni || storni.length > LIMITE) throw new Error("Impossibile verificare gli storni");
  const stornate = new Set(storni.map(r => r.reversal_of));
  return data.filter(r => !stornate.has(r.id));
}
