import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { gruppoPersona, type Gruppo } from "@/lib/formazione/corsi";

export interface PersonaCorsi {
  userId: string;
  nome: string;
  mansione: string | null;
  gruppo: Gruppo | null;
}

interface Scheda {
  id: string;
  user_id: string | null;
  nome: string | null;
  cognome: string | null;
  mansione: string | null;
  reparto: string | null;
  attivo: boolean | null;
}

/** Chi non ha una scheda del personale si riconosce dal tipo di accesso: venditori e operai li hanno separati. */
const gruppoDaAccesso = (ruoli: readonly string[] = []): Gruppo | null =>
  ruoli.includes("salesperson") || ruoli.includes("call_center") ? "commerciali" : ruoli.includes("worker") ? "operai" : null;

const nomeDi = (nome?: string | null, cognome?: string | null) => [nome, cognome].map((x) => x?.trim()).filter(Boolean).join(" ");

/**
 * A chi si può assegnare un corso: chi lavora in azienda e ha un accesso. Prima l'elenco erano tutti gli utenti legati
 * all'azienda, clienti compresi. `senzaAccesso` sono le persone in forza che un corso non lo possono aprire.
 */
export function usePersoneCorsi(companyId: string) {
  const staff = useCompanyStaffUsers(companyId);
  const schede = useQuery({
    queryKey: ["corsi-schede-personale", companyId],
    staleTime: 60_000,
    queryFn: () => readAllPages<Scheda>((da, a) => supabase
      .from("hr_profili")
      .select("id, user_id, nome, cognome, mansione, reparto, attivo")
      .eq("company_id", companyId)
      .order("id")
      .range(da, a)),
  });

  return useMemo(() => {
    const perUtente = new Map((schede.data ?? []).filter((s) => s.user_id).map((s) => [s.user_id!, s]));
    const persone: PersonaCorsi[] = (staff.data ?? [])
      .filter((u) => perUtente.get(u.id)?.attivo !== false)
      .map((u) => {
        const scheda = perUtente.get(u.id);
        return {
          userId: u.id,
          nome: nomeDi(scheda?.nome, scheda?.cognome) || nomeDi(u.first_name, u.last_name) || u.email || "—",
          mansione: scheda?.mansione?.trim() || null,
          gruppo: (scheda && gruppoPersona(scheda)) || gruppoDaAccesso(u.roles),
        };
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, "it"));
    return {
      persone,
      senzaAccesso: (schede.data ?? [])
        .filter((s) => s.attivo !== false && !s.user_id)
        .map((s) => ({ nome: nomeDi(s.nome, s.cognome) || "—", gruppo: gruppoPersona(s) }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "it")),
      isLoading: staff.isLoading || schede.isLoading,
      isError: staff.isError,
    };
  }, [staff.data, staff.isLoading, staff.isError, schede.data, schede.isLoading]);
}
