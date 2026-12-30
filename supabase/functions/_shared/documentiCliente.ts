/**
 * Un cliente con commesse, fatture, preventivi, contratti o documenti non si elimina:
 * resterebbero senza intestatario (o sparirebbero con lui). Controllo del server, dentro
 * delete-company-user; l'interfaccia ferma già le commesse (D, 30/12/2026).
 * Quello che è nel cestino non conta. Se una lettura fallisce si lancia: non si elimina alla cieca.
 */
const PROGETTI = ["fv", "sr", "rst", "bgn", "tet", "clm", "ele", "idr", "pav", "pis"].map((s) => `${s}_progetti`);

// deno-lint-ignore no-explicit-any
type Db = any;

async function quanti(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const { count, error } = await query;
  if (error) throw new Error("Non riesco a controllare i documenti collegati al cliente: riprova.");
  return count ?? 0;
}

async function ids(query: PromiseLike<{ data: { id: string }[] | null; error: unknown }>): Promise<string[]> {
  const { data, error } = await query;
  if (error) throw new Error("Non riesco a controllare i documenti collegati al cliente: riprova.");
  return (data ?? []).map((r) => r.id);
}

export async function motivoDocumentiCliente(db: Db, userId: string): Promise<string | null> {
  const conta = (tabella: string) => db.from(tabella).select("*", { count: "exact", head: true });

  const anagrafiche = await ids(db.from("anagrafiche_native").select("id").eq("cliente_id", userId));
  const contatti = await ids(db.from("marketing_contacts").select("id").eq("customer_profile_id", userId));

  const commesse = await quanti(conta("orders").eq("customer_id", userId).is("deleted_at", null));
  let fatture = await quanti(conta("invoices").eq("client_id", userId).is("deleted_at", null));
  if (anagrafiche.length) {
    fatture += await quanti(conta("documenti_fiscali").in("anagrafica_id", anagrafiche).is("deleted_at", null));
  }
  const filtroPreventivi = contatti.length
    ? `customer_id.eq.${userId},contact_id.in.(${contatti.join(",")})`
    : `customer_id.eq.${userId}`;
  let preventivi = await quanti(conta("quotes").or(filtroPreventivi).is("deleted_at", null));
  // I preventivatori di settore tengono i progetti in tabelle loro: contano se non c'è già il preventivo.
  if (preventivi === 0) {
    for (const tabella of PROGETTI) {
      preventivi += await quanti(conta(tabella).eq("cliente_id", userId).is("deleted_at", null));
    }
  }
  const contratti = await quanti(conta("appalto_contratti").eq("committente_id", userId))
    + await quanti(conta("contratti_manutenzione").eq("customer_id", userId));
  const documenti = await quanti(conta("customer_documents").eq("customer_id", userId));

  const parti = ([
    [commesse, "commessa", "commesse"],
    [fatture, "fattura o documento fiscale", "fatture o documenti fiscali"],
    [preventivi, "preventivo", "preventivi"],
    [contratti, "contratto", "contratti"],
    [documenti, "documento caricato", "documenti caricati"],
  ] as const).filter(([n]) => n > 0).map(([n, uno, tanti]) => `${n} ${n === 1 ? uno : tanti}`);
  if (!parti.length) return null;
  const elenco = parti.length === 1 ? parti[0] : `${parti.slice(0, -1).join(", ")} e ${parti[parti.length - 1]}`;
  return `Non si può eliminare il cliente: ha ${elenco} a suo nome. Sono documenti che devono restare con lui.`;
}
