import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { useGiornate } from "@/hooks/useGiornate";
import { useRichieste } from "@/hooks/useRichieste";
import { useHrAssenzePeriodo } from "@/hooks/useHrAssenze";
import { useDailyHours } from "@/hooks/useDailyHours";
import { readAllPages } from "@/lib/personale/readAllPages";
import { periodoMensile, type PersonaMensile, type TimbraturaMensile } from "@/lib/personale/hrMensile";
import { leggiControlloHrMese } from "@/lib/personale/hrConsegnaMensile";

export interface OstacoloHrMensile {
  tipo: "giornata_hr" | "timbratura_orfana" | "richiesta" | "calendario" | "giornata_mancante" | "rapportino_da_consolidare" | "assenza_rapportino" | "rapportino_attesa" | "rapportino_senza_persona" | "profilo_ambiguo";
  profilo_id: string | null;
  data: string | null;
  record_id: string | null;
  order_id?: string | null;
}

export function useHrMensile(mese: string, options?: { includeHr?: boolean; includeCantiere?: boolean }) {
  const companyId = useEffectiveCompanyId();
  const p = usePermissions();
  const { inizio, fine } = periodoMensile(mese);
  const enabled = !!companyId && !p.isLoading && p.canViewPersone;

  const persone = useQuery({
    queryKey: ["hr-profili-all", companyId, "mensile"],
    enabled,
    queryFn: ({ signal }) => readAllPages<PersonaMensile>((from, to) => supabase.from("hr_profili")
      .select("id,employee_id,nome,cognome,reparto,mansione,sede_id,attivo,data_assunzione,data_cessazione")
      .eq("company_id", companyId!).order("cognome").order("nome").order("id").range(from, to).abortSignal(signal)),
    staleTime: 60_000,
  });
  const sedi = useQuery({
    queryKey: ["hr-sedi", companyId, "mensile"],
    enabled,
    queryFn: ({ signal }) => readAllPages<{ id: string; nome: string }>((from, to) => supabase.from("hr_sedi")
      .select("id,nome").eq("company_id", companyId!).order("nome").order("id").range(from, to).abortSignal(signal)),
    staleTime: 60_000,
  });
  const includeHr = options?.includeHr !== false;
  const giornate = useGiornate(inizio, fine, { enabled: enabled && includeHr });
  const richieste = useRichieste({ meseAnno: mese }, { enabled: enabled && includeHr });
  const assenzeScheda = useHrAssenzePeriodo(companyId, inizio, fine, enabled && includeHr);
  const timbrature = useQuery({
    queryKey: ["hr-timbrature", companyId, inizio, fine, "mensile"],
    enabled: enabled && includeHr,
    queryFn: ({ signal }) => readAllPages<TimbraturaMensile>((from, to) => supabase.rpc("hr_timbrature_mensili", {
      p_company: companyId!, p_da: inizio, p_a: fine, p_offset: from, p_limit: to - from + 1,
    }).abortSignal(signal)),
    staleTime: 60_000,
  });
  const periodo = useMemo(() => ({ da: inizio, a: fine }), [inizio, fine]);
  const cantiere = useDailyHours(undefined, periodo, { enabled: enabled && options?.includeCantiere !== false });
  const caricati = persone.isSuccess && giornate.isSuccess && richieste.isSuccess && timbrature.isSuccess;
  const verifiche = useQuery({
    queryKey: ["hr-month-closure", companyId, mese, "preflight",
      persone.dataUpdatedAt, giornate.dataUpdatedAt, richieste.dataUpdatedAt, timbrature.dataUpdatedAt,
      cantiere.allowed ? cantiere.dataUpdatedAt : null],
    enabled: enabled && includeHr && p.isAdmin && caricati,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("hr_verifica_mese" as never,
        { p_company: companyId, p_mese: inizio } as never).abortSignal(signal);
      if (error) throw error;
      return leggiControlloHrMese(data, companyId!, mese);
    },
  });
  return { companyId, allowed: enabled, permissionsLoading: p.isLoading, persone, sedi, giornate, richieste, assenzeScheda, timbrature, cantiere, verifiche,
    isAdmin: p.isAdmin, puoRettificare: enabled && !p.solaLettura && (p.isAdmin || p.canEditPersone) };
}
