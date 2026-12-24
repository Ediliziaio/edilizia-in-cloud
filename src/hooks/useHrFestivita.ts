import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { HrFestivita } from "@/types/hr";
import { toast } from "sonner";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { cambiaChiusura } from "@/lib/personale/calendarioAziendale";
import { isoDay, missingItalianHolidays } from "@/lib/personale/calendarioLavorativo";

export function useImportHrFestivita() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["hr-festivita", companyId, "import"],
    mutationFn: async (year: number) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const { data, error } = await supabase.rpc("hr_importa_festivita" as never, { p_company: companyId, p_anno: year, p_festivita: missingItalianHolidays([], year) } as never);
      if (error) throw error;
      return Number(data);
    },
    onSuccess: (count) => { void qc.invalidateQueries({ queryKey: ["hr-festivita", companyId] }); void qc.invalidateQueries({ queryKey: ["hr-month-closure", companyId] }); toast.success(count === 1 ? "1 festa aggiunta" : count ? `${count} feste aggiunte` : "Calendario già aggiornato"); },
    onError: () => toast.error("Feste non aggiunte. Riprova."),
  });
}

/** `abilitato`: chi le usa solo dentro una finestra le chiede quando la finestra serve. */
export function useHrFestivita(abilitato = true) {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: ["hr-festivita", companyId],
    enabled: !!companyId && abilitato,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hr_festivita")
        .select("*")
        .eq("company_id", companyId!)
        .order("data");
      if (error) throw error;
      return (data || []) as HrFestivita[];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

/** Una festa cambia chi è atteso, le ferie da scalare e il controllo del mese. */
function useCambiaFestivita<T>(azione: string, fatto: string, mutationFn: (companyId: string, dati: T) => Promise<void>) {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["hr-festivita", companyId, azione],
    mutationFn: async (dati: T) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      await mutationFn(companyId, dati);
    },
    onSuccess: () => { toast.success(fatto); },
    onError: (e) => toast.error(messaggioErrore(e, "Calendario non salvato. Riprova.")),
    // Anche dopo un errore: una chiusura può essere stata salvata in parte, e a schermo deve esserci lo stato vero.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["hr-festivita", companyId] });
      void qc.invalidateQueries({ queryKey: ["hr-month-closure", companyId] });
    },
  });
}

export type DatiFesta = Pick<HrFestivita, "data" | "descrizione" | "ricorrente">;

export const useSalvaFesta = () => useCambiaFestivita("salva", "Calendario aggiornato", async (companyId, { id, ...dati }: DatiFesta & { id?: string }) => {
  isoDay(dati.data);
  const { error } = id
    ? await supabase.from("hr_festivita").update(dati).eq("id", id).eq("company_id", companyId)
    : await supabase.from("hr_festivita").insert({ company_id: companyId, ...dati });
  if (error) throw error;
});

export const useTogliFeste = () => useCambiaFestivita("togli", "Tolta dal calendario", async (companyId, ids: string[]) => {
  const { error } = await supabase.from("hr_festivita").delete().in("id", ids).eq("company_id", companyId);
  if (error) throw error;
});

/** Prima si aggiunge, poi si toglie: se si ferma a metà c'è qualche giorno chiuso in più, mai un giorno chiuso che sparisce. */
export const useSalvaChiusura = () => useCambiaFestivita("chiusura", "Chiusura salvata", async (companyId, { descrizione, aggiungi, rinomina, togli }: ReturnType<typeof cambiaChiusura> & { descrizione: string }) => {
  if (aggiungi.length) {
    const { error } = await supabase.from("hr_festivita").insert(aggiungi.map((data) => ({ company_id: companyId, data, descrizione, ricorrente: false })));
    if (error) throw error;
  }
  if (rinomina.length) {
    const { error } = await supabase.from("hr_festivita").update({ descrizione }).in("id", rinomina).eq("company_id", companyId);
    if (error) throw error;
  }
  if (togli.length) {
    const { error } = await supabase.from("hr_festivita").delete().in("id", togli).eq("company_id", companyId);
    if (error) throw error;
  }
});
