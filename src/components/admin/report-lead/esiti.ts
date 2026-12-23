import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { leggiInneschi } from "./automazioni";

export const esiti = { presentato: "Fatta", no_show: "Non presentata" } as const;
export type Esito = keyof typeof esiti;
export const tuttiEsiti = Object.keys(esiti) as Esito[];

/** L'evento che il database emette quando un appuntamento prende quello stato (fire_marketing_automation). */
const eventoStato = (stato: string) => stato === "no_show" ? "appointment_no_show" : stato === "confermato" || stato === "confirmed" ? "appointment_confirmed"
  : stato === "completato" || stato === "completed" ? "appointment_completed" : "appointment_status_changed";

export interface Cambio { id: string; da: string; a: string }
/**
 * Scrive gli stati sugli appuntamenti e dice quali sono stati salvati davvero.
 * Si cambia solo chi ha ancora lo stato che si vede: un collega può averlo già segnato.
 * Se un'automazione accesa parte da quello stato non si salva niente: scriverebbe a chi ha avuto la videochiamata giorni fa.
 */
export async function scriviStati(cambi: Cambio[]): Promise<{ salvati: Set<string>; blocco?: string }> {
  const nuovi = new Set<string>(cambi.map((c) => eventoStato(c.a)));
  try {
    const flusso = (await leggiInneschi()).find((i) => nuovi.has(i.tipo))?.flusso;
    if (flusso) return { salvati: new Set(), blocco: "Non salvato: farebbe partire l’automazione «" + flusso + "»" };
  } catch {
    return { salvati: new Set(), blocco: "Non salvato: controllo delle automazioni non riuscito, riprova" };
  }
  const gruppi = new Map<string, Cambio[]>();
  for (const c of cambi) {
    const chiave = c.da + ">" + c.a;
    gruppi.set(chiave, [...(gruppi.get(chiave) ?? []), c]);
  }
  const salvati = new Set<string>();
  for (const gruppo of gruppi.values()) {
    // A blocchi: gli id viaggiano nell'indirizzo della richiesta, che ha una lunghezza massima.
    for (let i = 0; i < gruppo.length; i += 100) {
      const blocco = gruppo.slice(i, i + 100);
      const { data } = await supabase.from("appointments").update({ status: blocco[0].a })
        .eq("company_id", PLATFORM_ADMIN_COMPANY_ID).in("id", blocco.map((c) => c.id)).eq("status", blocco[0].da).select("id");
      for (const r of data ?? []) salvati.add(r.id);
    }
  }
  return { salvati };
}
