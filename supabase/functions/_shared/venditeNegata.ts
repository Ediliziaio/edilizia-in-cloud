// Permessi dettagliati delle vendite (20290914370000) per le edge function che scrivono col
// service role: il trigger del database non vede chi agisce, quindi il «nega» lo chiede la
// funzione. Utente e azienda li deve aver già verificati chi chiama.
//
// Funzione non ancora nel database (edge pubblicata prima della migrazione): nessun «nega»
// esiste ancora e non c'è niente da applicare. Ogni altro errore si tratta come negato.

export type DominioVendite =
  | "can_view_customers"
  | "can_view_preventivi"
  | "can_view_marketing_opportunities"
  | "can_view_marketing_activities";

interface ClienteRpc {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

/** Vero se una delle azioni è negata (o la .1 del dominio), o se il controllo non riesce. */
export async function venditeNegata(
  admin: ClienteRpc, userId: string, companyId: string, dominio: DominioVendite, azioni: number[],
): Promise<boolean> {
  for (const azione of azioni) {
    const { data, error } = await admin.rpc("authorization_vendite_negata", {
      _user: userId, _company: companyId, _domain: dominio, _action: azione,
    });
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") return false;
      return true;
    }
    if (data === true) return true;
  }
  return false;
}
