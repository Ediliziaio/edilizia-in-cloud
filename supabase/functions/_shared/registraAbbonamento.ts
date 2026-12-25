/**
 * La riga dell'abbonamento in `company_subscriptions`: una per azienda.
 *
 * Il webhook di Stripe la scriveva con `upsert(…, { onConflict: "company_id" })`,
 * ma sulla tabella non c'è un indice unico su `company_id`: Postgres risponde
 * 42P10 a ogni chiamata e, siccome l'errore non veniva guardato, il cliente
 * pagava e la riga non nasceva. Qui si cerca la riga e la si aggiorna; se manca
 * la si crea. Ogni errore viene lanciato: l'evento resta «error» nel registro,
 * il webhook risponde 500 e Stripe lo riconsegna.
 *
 * Aggiornare (e non cancellare e reinserire) serve anche ai crediti render: il
 * trigger li accredita quando nasce una riga o cambia il periodo, e un evento
 * ripetuto non deve accreditarli due volte.
 */

// Il client arriva dalle funzioni edge e dalle prove: si descrive solo quel che serve.
// deno-lint-ignore no-explicit-any
type Client = { from: (tabella: string) => any };

export interface RigaAbbonamento {
  company_id: string;
  plan_id: string;
  status: string;
  billing_period: "monthly" | "yearly";
  stripe_subscription_id: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  canceled_at: string | null;
}

interface RigaEsistente {
  id: string;
  status: string | null;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
}

const IN_CORSO = ["active", "trialing"];

async function rigaDaAggiornare(client: Client, companyId: string, abbonamentoId: string | null): Promise<RigaEsistente | null> {
  const { data, error } = await client
    .from("company_subscriptions")
    .select("id, status, stripe_subscription_id, current_period_end")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Abbonamento dell'azienda non leggibile: ${error.message}`);
  const righe = (data ?? []) as RigaEsistente[];
  return righe.find((r) => abbonamentoId !== null && r.stripe_subscription_id === abbonamentoId)
    ?? righe.find((r) => IN_CORSO.includes(r.status ?? ""))
    ?? righe[0]
    ?? null;
}

/**
 * Crea o aggiorna la riga dell'azienda. Con `periodoProvvisorio` le date sono una
 * stima: se la riga di quell'abbonamento ha già quelle vere di Stripe, restano.
 */
export async function registraAbbonamento(
  client: Client,
  riga: RigaAbbonamento,
  opzioni: { periodoProvvisorio?: boolean } = {},
): Promise<void> {
  const aggiorna = async (esistente: RigaEsistente) => {
    const { company_id: _azienda, current_period_start, current_period_end, ...resto } = riga;
    const giaConDate = opzioni.periodoProvvisorio && !!esistente.current_period_end
      && esistente.stripe_subscription_id !== null
      && esistente.stripe_subscription_id === riga.stripe_subscription_id;
    // Una data che Stripe non ha mandato non cancella quella che c'è.
    const periodo = giaConDate ? {} : {
      ...(current_period_start ? { current_period_start } : {}),
      ...(current_period_end ? { current_period_end } : {}),
    };
    const { error } = await client.from("company_subscriptions").update({ ...resto, ...periodo }).eq("id", esistente.id);
    if (error) throw new Error(`Aggiornamento dell'abbonamento fallito: ${error.message}`);
  };

  const esistente = await rigaDaAggiornare(client, riga.company_id, riga.stripe_subscription_id);
  if (esistente) return aggiorna(esistente);

  const { error } = await client.from("company_subscriptions").insert(riga);
  if (!error) return;
  // Un altro evento l'ha creata nel frattempo (con l'indice unico proposto): si aggiorna quella.
  if (error.code === "23505") {
    const nata = await rigaDaAggiornare(client, riga.company_id, riga.stripe_subscription_id);
    if (nata) return aggiorna(nata);
  }
  throw new Error(`Registrazione dell'abbonamento fallita: ${error.message}`);
}

/** L'abbonamento letto da Stripe è già finito: un evento riconsegnato in ritardo non deve riattivarlo. */
export function abbonamentoFinito(statoStripe: unknown): boolean {
  return statoStripe === "canceled" || statoStripe === "incomplete_expired";
}
