import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useHrAssenzePeriodo } from "@/hooks/useHrAssenze";
import { useHrFestivita } from "@/hooks/useHrFestivita";
import { oggiRoma } from "@/hooks/useOperai";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useRichieste } from "@/hooks/useRichieste";
import { useLiveStatus } from "@/hooks/useTimbratura";
import { useUsciteDimenticate } from "@/hooks/useUsciteDimenticate";
import { supabase } from "@/integrations/supabase/client";
import { attesiOggi } from "@/lib/personale/attesiOggi";
import { readAllPages } from "@/lib/personale/readAllPages";

/** Le giornate di oggi già scritte in Presenze (assenze approvate, registrazioni a mano, presenze da orario). */
export function useGiornateDiOggi() {
  const companyId = useEffectiveCompanyId();
  const oggi = oggiRoma();
  return useQuery({
    queryKey: ["hr-giornate", companyId, "regia", oggi],
    enabled: !!companyId,
    staleTime: 60 * 1000,
    queryFn: ({ signal }) => readAllPages<{ profilo_id: string; stato: string }>((da, a) => supabase.from("hr_giornate").select("profilo_id, stato")
      .eq("company_id", companyId!).eq("data", oggi).order("id").range(da, a).abortSignal(signal)),
  });
}

/** Tutte le persone di oggi, ognuna in un gruppo solo. Si aggiorna ogni minuto con le timbrature. */
export function useAttesiOggi() {
  const companyId = useEffectiveCompanyId();
  const oggi = oggiRoma();
  const profili = useAllHrProfili(), live = useLiveStatus(), richieste = useRichieste(), festivita = useHrFestivita();
  const assenze = useHrAssenzePeriodo(companyId, oggi, oggi), giornate = useGiornateDiOggi(), uscite = useUsciteDimenticate();
  const letture = [profili, live, richieste, festivita, assenze, giornate, uscite];
  const isLoading = !companyId || letture.some((q) => q.isLoading), isError = letture.some((q) => q.isError);
  // L'ora cambia a ogni lettura delle timbrature: chi doveva entrare passa da «più tardi» a «manca» da solo.
  const aggiornato = live.dataUpdatedAt;
  const persone = useMemo(() => {
    if (isLoading || isError) return [];
    const adesso = new Date().toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hour12: false });
    return attesiOggi({ oggi, adesso, profili: profili.data ?? [], live: live.data ?? [], richieste: richieste.data ?? [], assenze: assenze.data ?? [],
      giornate: giornate.data ?? [], festivita: festivita.data ?? [], timbranti: uscite.timbranti });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, isError, oggi, aggiornato, profili.data, live.data, richieste.data, assenze.data, giornate.data, festivita.data, uscite.timbranti]);
  return { persone, isLoading, isError, refetch: () => Promise.all(letture.filter((q) => q.isError).map((q) => q.refetch())) };
}
