/**
 * Un preventivo e le sue revisioni (parent_quote_id) sono la stessa offerta: quando
 * se ne manda una in firma, i link delle altre non devono più far firmare.
 * Vale l'ultima mandata, anche se ha un numero di revisione più basso.
 * Una versione già firmata (o conclusa) non si tocca.
 */
const APERTE = ["pending", "otp_verified"];
const STATI_DA_CHIUDERE = ["bozza", "inviata", "scaduta"];

export async function altreVersioniDaChiudere(
  // deno-lint-ignore no-explicit-any
  db: any,
  quote: { id: string; company_id: string; parent_quote_id?: string | null },
): Promise<string[]> {
  const radice = quote.parent_quote_id || quote.id;
  const { data, error } = await db.from("quotes").select("id, status, signed_at")
    .eq("company_id", quote.company_id)
    .or(`id.eq.${radice},parent_quote_id.eq.${radice}`);
  if (error) throw new Error("Impossibile leggere le altre versioni del preventivo.");
  const ids = ((data ?? []) as { id: string; status: string; signed_at: string | null }[])
    .filter((q) => q.id !== quote.id && !q.signed_at && STATI_DA_CHIUDERE.includes(q.status))
    .map((q) => q.id);
  if (!ids.length) return [];
  // Preventivo cointestato con una firma già messa: è già firmato in parte, resta com'è.
  const firmate = await db.from("signature_requests").select("quote_id")
    .eq("company_id", quote.company_id).in("quote_id", ids).eq("status", "signed");
  if (firmate.error) throw new Error("Impossibile leggere le firme delle altre versioni.");
  const giaFirmate = new Set(((firmate.data ?? []) as { quote_id: string }[]).map((r) => r.quote_id));
  return ids.filter((id) => !giaFirmate.has(id));
}

export async function annullaLinkAltreVersioni(
  // deno-lint-ignore no-explicit-any
  db: any,
  quote: { id: string; company_id: string; parent_quote_id?: string | null },
): Promise<void> {
  const ids = await altreVersioniDaChiudere(db, quote);
  if (!ids.length) return;
  const adesso = new Date().toISOString();
  // Link con codice (/firma-fea/…): la richiesta annullata non si apre e non si firma più.
  const richieste = await db.from("signature_requests").update({ status: "cancelled", updated_at: adesso })
    .eq("company_id", quote.company_id).in("quote_id", ids).in("status", APERTE);
  if (richieste.error) throw new Error("Link di firma delle versioni precedenti non annullati.");
  // Link del preventivo (/offerta/<token>): senza token non si trova più, quindi non si firma col solo nome.
  const link = await db.from("quotes").update({ signature_token: null, updated_at: adesso })
    .eq("company_id", quote.company_id).in("id", ids).in("status", STATI_DA_CHIUDERE);
  if (link.error) throw new Error("Link di firma delle versioni precedenti non annullati.");
}
