/**
 * Il database fa nascere la commessa solo da un preventivo «accettata». Un vinto scritto nella forma vecchia
 * («accettato») si riscrive al salvataggio della commessa. Fino al 28/12/2026 succedeva anche alle bozze: ora un
 * preventivo va prima segnato come vinto (`preventivoNonVinto`).
 */
import { supabase } from "@/integrations/supabase/client";
import { eAncoraQuelCliente, type ClienteAnagrafica } from "@/lib/clienti/clienteDaContratto";

/** Segna vinto il preventivo letto nel modulo e restituisce la sua nuova versione. */
export async function segnaVintoConLaCommessa(companyId: string, quoteId: string, versione: number): Promise<number> {
  const { data, error } = await supabase.from("quotes").update({ status: "accettata" })
    .eq("company_id", companyId).eq("id", quoteId).eq("version", versione).is("deleted_at", null).select("version");
  if (error) throw new Error(error.message);
  if (data?.length !== 1) throw new Error("Il preventivo è cambiato, o non hai il permesso di segnarlo come vinto. Ricarica la pagina e riprova.");
  return Number(data[0].version);
}

/**
 * La commessa non è nata: il preventivo torna com'era e si può correggere. Se invece era nata e si è persa solo la
 * risposta, lo stato è già «convertita» e non si tocca. Restituisce la versione nuova, o null se non c'era da annullare.
 */
export async function annullaVintoConLaCommessa(companyId: string, quoteId: string, versione: number, statoPrima: string): Promise<number | null> {
  const { data } = await supabase.from("quotes").update({ status: statoPrima })
    .eq("company_id", companyId).eq("id", quoteId).eq("version", versione).eq("status", "accettata").select("version");
  return data?.length === 1 ? Number(data[0].version) : null;
}

const chiaveCliente = (quoteId: string) => `commessa-da-preventivo:${quoteId}:cliente`;

/**
 * Il cliente già scelto per la commessa di questo preventivo. Creare un cliente fa ripartire l'app (il controllo dei
 * permessi commerciali): senza questo appunto il modulo richiedeva il cliente e se ne creava un secondo uguale.
 */
export function clienteSceltoPerLaCommessa(quoteId: string): string | null {
  try { return window.sessionStorage.getItem(chiaveCliente(quoteId)); } catch { return null; }
}

export function ricordaClientePerLaCommessa(quoteId: string | null, clienteId: string | null) {
  if (!quoteId) return;
  try {
    if (clienteId) window.sessionStorage.setItem(chiaveCliente(quoteId), clienteId);
    else window.sessionStorage.removeItem(chiaveCliente(quoteId));
  } catch { /* senza memoria si richiede il cliente, come prima */ }
}

/**
 * Il cliente della commessa di un preventivo: quello appena scelto o creato, poi quello del preventivo se è davvero
 * fra i clienti dell'azienda ed è ancora la persona scritta sul preventivo. «nuovo»: c'è solo un nome, va creato. null: non c'è niente da proporre.
 */
export function clienteDelPreventivo(
  cliente: { name: string; company: string; fiscalCode: string; vatNumber: string; customerId: string | null },
  clienti: readonly ClienteAnagrafica[], giaScelto: string | null,
): { id: string } | "nuovo" | null {
  if (giaScelto) return { id: giaScelto };
  const collegato = cliente.customerId ? clienti.find((c) => c.id === cliente.customerId) : undefined;
  if (collegato && eAncoraQuelCliente({ nomi: [cliente.name, cliente.company], codiceFiscale: cliente.fiscalCode, partitaIva: cliente.vatNumber }, collegato)) return { id: collegato.id };
  return cliente.name.trim() ? "nuovo" : null;
}
