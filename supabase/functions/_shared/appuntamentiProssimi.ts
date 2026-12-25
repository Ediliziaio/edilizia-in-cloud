/**
 * Quanti appuntamenti ha l'azienda nelle prossime 48 ore.
 *
 * Giorno e ora stanno in due colonne, scritte in ora italiana; il server gira in
 * UTC, quindi «adesso» si calcola col fuso di Roma e si confronta come testo.
 */

// deno-lint-ignore no-explicit-any
type Client = { from: (tabella: string) => any };

const ROMA = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

/** «2026-12-25 09:30» in Italia. */
const oraItaliana = (istante: Date) => ROMA.format(istante);

export async function contaAppuntamentiProssimi(client: Client, companyId: string, adesso = new Date()): Promise<number> {
  const da = oraItaliana(adesso);
  const a = oraItaliana(new Date(adesso.getTime() + 48 * 60 * 60 * 1000));
  const { data, error } = await client
    .from("appointments")
    .select("appointment_date, appointment_time")
    .eq("company_id", companyId)
    .is("cancelled_at", null)
    .eq("is_blocked_slot", false)
    .gte("appointment_date", da.slice(0, 10))
    .lte("appointment_date", a.slice(0, 10));
  if (error) throw new Error(`Appuntamenti non leggibili: ${error.message}`);
  return ((data ?? []) as { appointment_date: string; appointment_time: string | null }[]).filter((r) => {
    if (!r.appointment_time) return true; // tutto il giorno
    const quando = `${r.appointment_date} ${r.appointment_time.slice(0, 5)}`;
    return quando >= da && quando <= a;
  }).length;
}
