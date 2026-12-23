/**
 * L'ultimo esito del collegamento automatico, dalla traccia (`acquisti_collegamenti`):
 * quante proposte aspettano una conferma e l'ultimo collegamento fatto.
 * Lo legge chi vede costi o acquisti (regola della tabella): agli altri dice «nessun esito».
 */
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { UltimoEsito } from "@/components/settings/automazioni/registroAutomatismi";
import { esito, esitoDellaLettura, senzaPermesso } from "@/components/settings/automazioni/esito";

type Riga = { id: string; company_id: string; stato: string; esito: string; regola: string; created_at: string; updated_at: string };
type Db = { public: { Tables: { acquisti_collegamenti: { Row: Riga; Insert: never; Update: never; Relationships: [] } }; Views: {}; Functions: {} } };
const db = supabase as unknown as SupabaseClient<Db>;

export function testoUltimoCollegamento(inAttesa: number, ultimo: Pick<Riga, "stato" | "esito" | "updated_at"> | null): UltimoEsito | null {
  if (inAttesa > 0)
    return esito("attenzione", ultimo?.updated_at ?? null,
      inAttesa === 1 ? "1 collegamento proposto aspetta la tua conferma" : "{n} collegamenti proposti aspettano la tua conferma", { n: inAttesa }, inAttesa);
  if (!ultimo) return null;
  const cosa =
    ultimo.stato === "collegato" && ultimo.esito === "automatico"
      ? "Ultimo collegamento fatto da solo"
      : ultimo.stato === "annullato" || ultimo.stato === "rifiutato"
        ? "Ultimo collegamento annullato da una persona"
        : "Ultimo collegamento confermato";
  // Un collegamento annullato non è un errore, ma nemmeno una buona notizia: tono neutro.
  return esito(ultimo.stato === "annullato" || ultimo.stato === "rifiutato" ? "neutro" : "ok", ultimo.updated_at, cosa);
}

export function useUltimoCollegamento(companyId: string): UltimoEsito | null | undefined {
  const { data, isError } = useQuery({
    queryKey: ["ultimo-collegamento", companyId],
    enabled: !!companyId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const [attesa, ultimo] = await Promise.all([
        db.from("acquisti_collegamenti").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("stato", "proposto"),
        db.from("acquisti_collegamenti").select("stato, esito, updated_at").eq("company_id", companyId).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      const guasto = attesa.error ?? ultimo.error;
      if (senzaPermesso(guasto)) return null;
      if (guasto) throw guasto;
      return testoUltimoCollegamento(attesa.count ?? 0, (ultimo.data as Riga | null) ?? null);
    },
  });
  return esitoDellaLettura({ data, isError });
}
