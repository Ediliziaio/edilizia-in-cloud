import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useDailyHours } from "@/hooks/useDailyHours";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { aggiornaPresenze } from "@/lib/personale/aggiornaPresenze";
import { leggiControlloHrMese } from "@/lib/personale/hrConsegnaMensile";
import { periodoMensile } from "@/lib/personale/hrMensile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type CorrezioneMese = { tipo: "giornata_mancante" | "timbratura_orfana" | "rapportino_da_consolidare"; voci: { profilo: string; data?: string; ore?: number }[] };

/** Il controllo del mese e le correzioni in blocco. Le correzioni ci sono solo col conto completo (migrazione 20300102090000). */
export function useChiusuraMese(mese: string) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const permessi = usePermissions();
  const qc = useQueryClient();
  const { inizio, fine } = periodoMensile(mese);
  const controllo = useQuery({
    queryKey: ["hr-month-closure", companyId, mese, "guida"],
    enabled: !!companyId && !permessi.isLoading && !!permessi.isAdmin,
    refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("hr_verifica_mese" as never, { p_company: companyId, p_mese: inizio } as never).abortSignal(signal);
      if (error) throw error;
      return leggiControlloHrMese(data, companyId!, mese);
    },
  });
  const inBlocco = !!controllo.data?.riepilogo && !!permessi.canEditPersone && !permessi.solaLettura;
  const periodo = useMemo(() => ({ da: inizio, a: fine }), [inizio, fine]);
  const cantiere = useDailyHours(undefined, periodo, { enabled: inBlocco && controllo.data!.riepilogo!.some((r) => r.tipo === "rapportino_da_consolidare") });
  const sistema = useMutation({
    mutationFn: async ({ tipo, voci }: CorrezioneMese) => {
      const { data, error } = await supabase.rpc("hr_sistema_giornate_mese" as never, { p_company: companyId, p_mese: inizio, p_tipo: tipo, p_voci: voci } as never);
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: async (n) => {
      await aggiornaPresenze(qc);
      if (n > 0) toast.success(n === 1 ? t("1 giornata sistemata") : t("{n} giornate sistemate", { n }));
      else toast.info(t("Nessuna giornata da cambiare: controlla assenze e richieste."));
    },
    onError: (e) => toast.error(messaggioErrore(e, t("Correzione non riuscita. Riprova."))),
  });
  return { controllo, inBlocco, cantiere, sistema };
}
