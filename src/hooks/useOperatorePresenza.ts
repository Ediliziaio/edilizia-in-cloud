import { statoInterni } from "@/lib/centralinoInterni";
/**
 * useOperatorePresenza — "sono al pezzo, passatemi pure le chiamate".
 *
 * L'assistente vocale trasferisce solo a chi risulta libero adesso. "Adesso"
 * ha bisogno di due cose: una dichiarazione esplicita (il collega accende
 * l'interruttore) e un battito che dice che è ancora lì. Senza il battito, un
 * "disponibile" acceso il lunedì manderebbe clienti nel vuoto per tutta la
 * settimana, e nessuno se ne accorgerebbe.
 *
 * Il battito parte SOLO da disponibile: chi non riceve chiamate non fa
 * traffico inutile. Lato database la soglia è 3 minuti, qui si batte ogni 60
 * secondi — così un buco di rete non fa sparire nessuno dall'elenco.
 */
import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAuth } from "@/contexts/AuthContext";

const BATTITO_MS = 60_000;

export interface OperatoreLibero {
  user_id: string;
  nome: string;
  telefono: string | null;
}

export function useOperatorePresenza() {
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [salvataggio, setSalvataggio] = useState(false);

  const mia = useMiaPresenza();
  // Chi altro è libero: serve a capire se si può staccare senza lasciare
  // scoperto il telefono.
  const liberi = useQuery({
    queryKey: ["operatori-liberi", companyId, user?.id],
    enabled: !!companyId && !!user?.id,
    refetchInterval: 15_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 120_000).toISOString();
      const [presence, busy] = await Promise.all([
        supabase
          .from("operatori_presenza")
          .select(
            "user_id, telefono, disponibile, ultimo_segnale, occupato_fino_a, ultimo_passaggio_at, profiles!operatori_presenza_user_id_fkey(first_name, last_name, email)",
          )
          .eq("company_id", companyId!),
        supabase
          .from("passaggi_chiamata")
          .select("operatore_id, stato, creato_il")
          .eq("company_id", companyId!)
          .or(`stato.eq.risposto,and(stato.eq.in_attesa,creato_il.gt.${since})`)
          .is("chiuso_il", null)
          .eq("contesto_ai->>provider", "fish_audio"),
      ]);
      if (presence.error || busy.error) throw presence.error || busy.error;
      const pending=(busy.data??[]).filter(r=>r.stato==="in_attesa").sort((a,b)=>Date.parse(a.creato_il)-Date.parse(b.creato_il));
      return statoInterni(
        presence.data ?? [],
        new Set(
          (busy.data ?? [])
            .filter((r) => r.stato === "risposto")
            .map((r) => r.operatore_id ?? ""),
        ),
        Date.now(),
        new Set(
          (busy.data ?? [])
            .filter((r) => r.stato === "in_attesa")
            .map((r) => r.operatore_id ?? ""),
        ),
      ).map(row=>{
        const position=pending.findIndex(r=>r.operatore_id===row.user_id);
        return {...row,attesaDa:position<0?null:pending[position].creato_il,ordineAttesa:position+1};
      });
    },
  });

  const segnala = useCallback(
    async (disponibile: boolean, telefono?: string | null) => {
      if (!companyId || !user?.id) throw Error("Sessione non disponibile.");
      const { error } = await supabase.rpc("segnala_presenza_operatore", {
        p_company_id: companyId,
        p_disponibile: disponibile,
        p_telefono: telefono ?? null,
      });
      if (error) throw new Error(error.message);
    },
    [companyId, user?.id],
  );

  /** Accende o spegne la disponibilità, salvando anche il numero. */
  const impostaDisponibilita = useCallback(
    async (disponibile: boolean, telefono?: string | null) => {
      setSalvataggio(true);
      try {
        await segnala(disponibile, telefono);
        await queryClient.invalidateQueries({ queryKey: ["presenza-mia"] });
        await queryClient.invalidateQueries({ queryKey: ["operatori-liberi"] });
      } finally {
        setSalvataggio(false);
      }
    },
    [segnala, queryClient],
  );

  const sonoDisponibile = !!mia.data?.disponibile;
  const team = liberi.isError ? [] : (liberi.data ?? []);
  const me = team.find((r) => r.user_id === user?.id);
  return {
    disponibile: sonoDisponibile,
    telefono: (mia.data?.telefono as string | null) ?? "",
    occupatoFinoA: (mia.data?.occupato_fino_a as string | null) ?? null,
    caricamento: mia.isLoading,
    salvataggio,
    impostaDisponibilita,
    companyId,
    colleghi: team.filter((r) => r.disponibile),
    team,
    mioId: user?.id,
    me,
    errorePersonale: mia.isError,
    ricaricaPresenza: mia.refetch,
    errore: liberi.isError,
    inAttesa: liberi.isPending,
    aggiorna: liberi.refetch,
  };
}

function useMiaPresenza() {
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  // La mia riga: interruttore e numero su cui squillare.
  return useQuery({
    queryKey: ["presenza-mia", companyId, user?.id],
    enabled: !!companyId && !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("operatori_presenza")
        .select("telefono, disponibile, ultimo_segnale, occupato_fino_a")
        .eq("company_id", companyId!)
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

// Una sola istanza nel guscio aziendale, anche quando si esce dalla pagina Telefono.
export function useBattitoCentralino() {
  const company = useEffectiveCompanyId();
  const { user, isImpersonating } = useAuth();
  const mia = useMiaPresenza();
  const { refetch } = mia;
  const enabled = !!mia.data?.disponibile;
  useEffect(() => {
    if (!enabled || !company || !user?.id || isImpersonating) return;
    let closed = false;
    async function beat() {
      try {
        const { data, error } = await supabase.rpc(
          "centralino_battito" as never,
          { p_company: company } as never,
        );
        if (!closed && !error && !data) void refetch();
      } catch {
        /* Senza rete la disponibilità scade sul server. */
      }
    }
    void beat();
    const timer = window.setInterval(beat, BATTITO_MS);
    return () => {
      closed = true;
      window.clearInterval(timer);
    };
  }, [company, user?.id, enabled, isImpersonating, refetch]);
}
