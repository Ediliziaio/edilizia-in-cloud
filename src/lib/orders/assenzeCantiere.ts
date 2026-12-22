import type { SupabaseClient } from "@supabase/supabase-js";
import { ASSENZE_SENZA_SALDO, oreAssenzaGiorno, type AssenzaPresenze } from "../personale/assenzePresenze";
import { dateLavorative } from "./previsionaleSalvato";

export type Indisponibilita = { persona: string; giorno: string; ore: number | null };
type Richiesta = AssenzaPresenze & { profilo_id: string | null; user_id: string | null };

// Non conservare motivi, allegati o tipi di richiesta nella cache di cantiere.
export async function leggiAssenzeCantiere(client: SupabaseClient, azienda: string, dal: string, al: string,
  profili: ReadonlyMap<string, string>, utenti: ReadonlyMap<string, string>, orari: Record<string, number>) {
  const richieste = new Map<string, Richiesta[]>();
  let complete = true;
  for (const [campo, mappa] of [["profilo_id", profili], ["user_id", utenti]] as const) {
    const ids = [...mappa.keys()];
    for (let i = 0; i < ids.length; i += 100) {
      let query = client.from("hr_richieste")
        .select("id,profilo_id,user_id,tipo,stato,data_inizio,data_fine,ore_richieste,consumo_calendario,consumo_minuti,consumo_permessi")
        .eq("company_id", azienda).eq("stato", "approvata").in("tipo", ["ferie", "permesso", "rol", ...ASSENZE_SENZA_SALDO])
        .lte("data_inizio", al).gte("data_fine", dal).in(campo, ids.slice(i, i + 100));
      if (campo === "user_id") query = query.is("profilo_id", null);
      const { data, error } = await query.limit(1000);
      if (error || !data || data.length >= 1000) complete = false;
      for (const r of (data ?? []) as Richiesta[]) {
        const persona = mappa.get(r[campo] ?? "");
        if (!persona) continue;
        const gruppo = richieste.get(persona) ?? [];
        gruppo.push(r);
        richieste.set(persona, gruppo);
      }
    }
  }
  const assenze: Indisponibilita[] = [];
  if (richieste.size) {
    const giorni = dateLavorative(dal, al, () => true);
    for (const [persona, gruppo] of richieste) for (const giorno of giorni) {
      const ore = oreAssenzaGiorno(gruppo, giorno, orari[persona] ?? null);
      if (ore !== 0) assenze.push({ persona, giorno, ore: ore != null && Number.isFinite(ore) && ore > 0 ? ore : null });
    }
  }
  return { assenze, complete };
}
