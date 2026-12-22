import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { oggiRoma } from "@/hooks/useOperai";
import { readAllPages } from "@/lib/personale/readAllPages";
import { chiTimbraDiSolito } from "@/lib/personale/attesiOggi";
import { istanteRoma, usciteDimenticate, type TimbraturaGiorno, type UscitaDimenticata } from "@/lib/personale/usciteDimenticate";

const GIORNI = 31;
type Riga = Omit<TimbraturaGiorno, "nome" | "orarioFine"> & { hr_profili: { nome: string | null; cognome: string | null; orario_fine: string | null } | null };

/** Le uscite non timbrate dell'ultimo mese. Restano fuori i mesi chiusi e le giornate già corrette a mano. */
export function useUsciteDimenticate(enabled = true) {
  const companyId = useEffectiveCompanyId();
  const oggi = oggiRoma();
  const dal = new Date(Date.parse(`${oggi}T12:00:00Z`) - GIORNI * 864e5).toISOString().slice(0, 10);
  const q = useQuery({
    queryKey: ["hr-timbrature", companyId, "uscite-dimenticate", oggi],
    enabled: !!companyId && enabled,
    staleTime: 60 * 1000,
    queryFn: async ({ signal }) => {
      const [timbrature, sistemate, chiusure] = await Promise.all([
        readAllPages<Riga>((da, a) => supabase.from("hr_timbrature")
          .select("profilo_id, data_evento, ora_evento, tipo, hr_profili!hr_timbrature_profilo_id_fkey(nome, cognome, orario_fine)")
          .eq("company_id", companyId!).gte("data_evento", dal).lte("data_evento", oggi)
          .order("timestamp").order("id").range(da, a).abortSignal(signal).overrideTypes<Riga[], { merge: false }>()),
        readAllPages<{ profilo_id: string; data: string }>((da, a) => supabase.from("hr_giornate").select("profilo_id, data")
          .eq("company_id", companyId!).eq("bloccata", true).gte("data", dal).lt("data", oggi).order("data").order("id").range(da, a).abortSignal(signal)),
        supabase.from("hr_chiusure_mensili" as never).select("mese").eq("company_id", companyId!).eq("stato", "chiuso").gte("mese", `${dal.slice(0, 7)}-01`).abortSignal(signal),
      ]);
      if (chiusure.error) throw chiusure.error;
      return { timbrature, sistemate, mesi: ((chiusure.data ?? []) as { mese: string }[]).map((c) => c.mese.slice(0, 7)) };
    },
  });
  const uscite = useMemo(() => q.data ? usciteDimenticate(
    q.data.timbrature.map((r) => ({ ...r, nome: [r.hr_profili?.nome, r.hr_profili?.cognome].filter(Boolean).join(" ") || "—", orarioFine: r.hr_profili?.orario_fine })),
    oggi, new Set(q.data.sistemate.map((g) => `${g.profilo_id}|${g.data}`)), new Set(q.data.mesi)) : [], [q.data, oggi]);
  const timbranti = useMemo(() => chiTimbraDiSolito(q.data?.timbrature ?? [], oggi), [q.data, oggi]);
  return { uscite, timbranti, isLoading: q.isLoading, isError: q.isError, refetch: q.refetch };
}

/** Aggiunge la timbratura che manca: ore e pausa le ricalcola il database, e resta scritto chi l'ha messa. */
export function useAggiungiUscita() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ uscita, ora }: { uscita: UscitaDimenticata; ora: string }) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      if (ora <= uscita.ultima) throw new Error("L'uscita deve venire dopo l'ultima timbratura");
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from("hr_timbrature").insert({
        company_id: companyId, profilo_id: uscita.profiloId, tipo: "uscita", timestamp: istanteRoma(uscita.giorno, ora),
        fonte: "manuale", note: "Uscita aggiunta dall'ufficio", validata: true, validata_da: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => Promise.all(["hr-timbrature", "hr-giornate", "hr-live-status", "hr-month-closure", "manodopera"].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  });
}
