import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { GIORNI_CHIAMATE_PERSE, numeroPulito } from "@/lib/centralinoCoda";
import { phoneForFishCallback, puoModificareAttivita } from "@/lib/fishCallbacks";
import { buildTaskStatusUpdate } from "@/lib/taskStatuses";

/** Titolo delle attività che la regola «per ogni chiamata persa» crea nel database (centralino_missed_action). */
export const TITOLO_CHIAMATA_PERSA = "Richiamare · chiamata persa";

export type AttivitaPersa = {
  id: string; numero: string; stato: string; chiusa: boolean; quando: number; creata: string; daRegola: boolean; assegnata: string | null;
  modificabile: boolean;
};
const CAMPI = "created_by,order_id,ufficio_id,id,title,notes,status,assigned_to,created_at,completed_at,updated_at";

/**
 * Richiami e attività che dicono chi è già stato sentito, toccati negli stessi giorni delle
 * chiamate perse, più tutte le attività della regola ancora aperte, anche vecchie:
 * altrimenti resterebbero da fare senza che nel Centralino si veda.
 */
export function useAttivitaPerse(company: string | null | undefined, chiusi: string[], attiva: boolean, io: { isAdmin: boolean; id?: string }) {
  return useQuery({
    queryKey: ["fish-callbacks", company, "perse", chiusi, io.isAdmin, io.id],
    enabled: !!company && attiva,
    refetchInterval: 30_000,
    queryFn: async (): Promise<AttivitaPersa[]> => {
      const [recenti, aperte] = await Promise.all([
        supabase.from("tasks").select(CAMPI).eq("company_id", company!)
          .or(`fish_call_id.not.is.null,title.eq."${TITOLO_CHIAMATA_PERSA}"`)
          .gte("updated_at", new Date(Date.now() - GIORNI_CHIAMATE_PERSE * 86_400_000).toISOString())
          .order("updated_at", { ascending: false }).limit(1000),
        supabase.from("tasks").select(CAMPI).eq("company_id", company!).eq("title", TITOLO_CHIAMATA_PERSA)
          .not("status", "in", `(${chiusi.map(c => `"${c}"`).join(",")})`)
          .order("created_at", { ascending: false }).limit(200),
      ]);
      if (recenti.error || aperte.error) throw new Error("Attività di richiamo non disponibili.");
      const righe = new Map([...(recenti.data ?? []), ...(aperte.data ?? [])].map(r => [r.id, r]));
      return [...righe.values()].flatMap(r => {
        const numero = numeroPulito(phoneForFishCallback(r.notes));
        const stato = r.status ?? "da_fare";
        const daRegola = r.title === TITOLO_CHIAMATA_PERSA;
        // Un richiamo annullato non è una telefonata fatta: la persa deve tornare in elenco.
        if (!numero || (!daRegola && stato.startsWith("annullat"))) return [];
        return [{
          id: r.id, numero, stato, daRegola, chiusa: chiusi.includes(stato), assegnata: r.assigned_to,
          quando: Date.parse(r.completed_at ?? r.updated_at ?? ""), creata: r.created_at ?? "",
          modificabile: puoModificareAttivita(r, io),
        }];
      });
    },
  });
}

type Aperta = Pick<AttivitaPersa, "id" | "stato">;
/** Quello che serve per tornare indietro con «Annulla». */
export type Segnata = { company: string; riaprire: Aperta[]; creata: string | null };

/**
 * «Già sentito»: chiude le attività aperte che si possono modificare oppure, se non ce ne sono,
 * ne lascia una già completata. Quella di un collega resta a lui, con scritto che il cliente è stato sentito. Così lo sanno anche i colleghi e resta scritto chi l'ha fatto.
 */
export async function segnaSentita(company: string, numero: string, aperte: Aperta[]): Promise<Segnata> {
  const errore = "Non riesco a segnare la chiamata come gestita. Riprova.";
  if (aperte.length) {
    const { data, error } = await supabase.from("tasks").update(buildTaskStatusUpdate("completata"))
      .eq("company_id", company).in("id", aperte.map(a => a.id)).select("id");
    if (error || data?.length !== aperte.length) throw new Error(errore);
    return { company, riaprire: aperte, creata: null };
  }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(errore);
  const { data, error } = await supabase.from("tasks").insert({
    company_id: company, title: TITOLO_CHIAMATA_PERSA, notes: `Numero: ${numero}\nGià sentito, segnato dal centralino.`,
    created_by: user.id, assigned_to: user.id, priority: "normale", ...buildTaskStatusUpdate("completata"),
  }).select("id").single();
  if (error) throw new Error(errore);
  return { company, riaprire: [], creata: data.id };
}

/** «Annulla» dopo «Già sentito»: le attività chiuse tornano com'erano, quella appena creata si toglie. */
export async function annullaSentita({ company, riaprire, creata }: Segnata) {
  const esiti = await Promise.all([
    ...riaprire.map(a => supabase.from("tasks").update({ status: a.stato, completed_at: null })
      .eq("company_id", company).eq("id", a.id).select("id")),
    ...(creata ? [supabase.from("tasks").delete().eq("company_id", company).eq("id", creata).select("id")] : []),
  ]);
  if (esiti.some(e => e.error || e.data?.length !== 1)) throw new Error("Non riesco ad annullare. Controlla la pagina Attività.");
}
