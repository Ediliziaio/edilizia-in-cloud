import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useHrFestivita } from "@/hooks/useHrFestivita";
import { oggiRoma } from "@/hooks/useOperai";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useRichieste } from "@/hooks/useRichieste";
import { scaricaTimbratureAdmin, type TimbraturaAdminRow } from "@/hooks/useTimbratura";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
import { giornateRegistro } from "@/lib/personale/registroGiornate";
import { spostaGiorno, type RigaTimbratura } from "@/lib/personale/timbrature";

export type EventoRegistro = RigaTimbratura & { colore: string | null; sede_id: string | null };

/** La riga di hr_timbrature nel formato dei filtri e dell'esportazione. */
export function aRiga(t: TimbraturaAdminRow): EventoRegistro {
  return {
    id: t.id, data_evento: t.data_evento, ora_evento: t.ora_evento ?? null, timestamp: t.timestamp ?? null,
    tipo: t.tipo, fonte: t.fonte ?? null, note: t.note ?? null, lat: t.lat ?? null, lng: t.lng ?? null,
    profilo_id: t.profilo_id, profilo_nome: t.profilo_nome, profilo_cognome: t.profilo_cognome,
    reparto: t.profilo_reparto ?? null, mansione: t.profilo_mansione ?? null,
    cantiere_codice: t.cantiere_codice, cantiere_descrizione: t.cantiere_descrizione,
    colore: t.profilo_colore ?? null, sede_id: t.sede_id ?? null,
  };
}

/** Circa tre mesi per quaranta persone: oltre, si mostrano i giorni più recenti e lo si dice. */
const MASSIMO = 10_000;

export function useRegistroGiornate(da: string, a: string) {
  const companyId = useEffectiveCompanyId();
  const oggi = oggiRoma();
  // Un giorno in più ai lati: l'uscita di un turno di notte cade il giorno dopo.
  const prima = spostaGiorno(da, -1), dopo = spostaGiorno(a, 1);
  const timbrature = useQuery({
    queryKey: ["hr-timbrature", companyId, da, a, "registro"],
    enabled: !!companyId && da <= a,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const righe = (await scaricaTimbratureAdmin(companyId!, prima, dopo, MASSIMO)).map(aRiga);
      if (righe.length < MASSIMO) return { righe, dal: null as string | null };
      // Il giorno più vecchio arrivato può essere a metà: si parte da quello dopo.
      const dal = spostaGiorno(righe.reduce((m, r) => (r.data_evento < m ? r.data_evento : m), dopo), 1);
      return { righe: righe.filter((r) => r.data_evento >= dal), dal };
    },
  });
  const corrette = useQuery({
    queryKey: ["hr-giornate", companyId, "registro", da, a],
    enabled: !!companyId && da <= a,
    staleTime: 60 * 1000,
    queryFn: ({ signal }) => readAllPages<{ profilo_id: string; data: string; ore_lavorate: number | null; anomalia: boolean | null }>((x, y) => supabase.from("hr_giornate")
      .select("profilo_id, data, ore_lavorate, anomalia").eq("company_id", companyId!).eq("bloccata", true).gte("data", da).lte("data", a)
      .order("data").order("id").range(x, y).abortSignal(signal)),
  });
  const profili = useAllHrProfili(), richieste = useRichieste(), festivita = useHrFestivita();
  const letture = [timbrature, corrette, profili, richieste, festivita];
  const isLoading = letture.some((q) => q.isLoading), errore = letture.find((q) => q.isError)?.error ?? null;
  const giornate = useMemo(() => isLoading || errore || !timbrature.data ? []
    : giornateRegistro({ oggi, righe: timbrature.data.righe, profili: profili.data ?? [], richieste: richieste.data ?? [], corrette: corrette.data ?? [], festivita: festivita.data ?? [] })
      .filter((g) => g.data >= da && g.data <= a).sort((x, y) => y.data.localeCompare(x.data) || x.persona.localeCompare(y.persona, "it")),
  [isLoading, errore, oggi, da, a, timbrature.data, profili.data, richieste.data, corrette.data, festivita.data]);
  return { giornate, righe: timbrature.data?.righe ?? [], /** Primo giorno mostrato, se il periodo era troppo lungo. */ dal: timbrature.data?.dal ?? null, isLoading, errore,
    isFetching: letture.some((q) => q.isFetching), refetch: () => Promise.all(letture.filter((q) => q.isError || q.isLoading).map((q) => q.refetch())) };
}
