/**
 * React Query hooks per la macchina delle TARIFFE ORARIE manodopera edile.
 *
 * La tabella `manodopera_tariffa` è CONDIVISA (cross-company): RLS SELECT a tutti
 * gli autenticati (dato di riferimento pubblico), write riservata al super_admin
 * (`public.is_super_admin()`). Proviene dalla migrazione LOCALE
 * `20271022000000_prezzari_regionali.sql` e NON è nei tipi generati di Supabase →
 * usiamo il cast `supabase as any` (stesso pattern di `queries.ts` /
 * `useListinoLavorazioni.ts`).
 *
 * - `useManodoperaTariffe()`  — tutte le tariffe, per la pagina super-admin.
 * - `useSalvaManodopera()`    — crea/aggiorna in blocco (super_admin → RLS ok).
 * - `useEliminaManodopera()`  — elimina per id (super_admin → RLS ok).
 * - `useCostoUfficiale(companyId)` — sola lettura: il costo nella provincia dell'azienda,
 *   accanto al costo orario delle sue tariffe.
 *
 * Vedi docs/superpowers/specs/2026-06-20-prezzari-regionali-design.md
 */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { trovaProvincia } from "@/lib/crm/provinceItalia";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { costoUfficialeDi, type CostoUfficiale } from "./manodoperaPerProvincia";
import type { ManodoperaTariffa, QualificaManodopera } from "./tipi";

// manodopera_tariffa non rigenerata nei tipi Supabase → client non tipizzato
// (stesso pattern di queries.ts / useListinoLavorazioni).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = () => supabase as any;

const QK = {
  tariffe: ["manodopera-tariffe"] as const,
  lookup: (companyId?: string | null) => ["manodopera-lookup", companyId ?? "nessuna"] as const,
};

/** Tutte le tariffe, a pagine: 424 righe l'anno superano presto il limite REST di mille. */
export function useManodoperaTariffe() {
  return useQuery<ManodoperaTariffa[]>({
    queryKey: QK.tariffe,
    staleTime: 0, // l'admin crea/modifica/elimina: nessuna cache stantia
    queryFn: () => loadCatalogPages<ManodoperaTariffa>(
      (from, to) => sb().from("manodopera_tariffa").select("*").order("id").range(from, to), 1000),
  });
}

export interface ManodoperaTariffaInput {
  /** Presente = aggiorna; assente = nuova. */
  id?: string;
  regione: string | null;
  provincia: string | null;
  anno: number | null;
  qualifica: QualificaManodopera | null;
  costo_orario: number | null;
  fonte: string | null;
}

function useAggiornaCache() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["manodopera-tariffe"] });
    void qc.invalidateQueries({ queryKey: ["manodopera-lookup"] });
  };
}

/** Crea o aggiorna più tariffe in una sola scrittura: o entrano tutte o nessuna. */
export function useSalvaManodopera() {
  const aggiorna = useAggiornaCache();
  return useMutation({
    mutationFn: async (righe: (ManodoperaTariffaInput & { id: string })[]): Promise<void> => {
      const { error } = await sb().from("manodopera_tariffa").upsert(righe);
      if (error) throw new Error(error.message);
    },
    onSuccess: aggiorna,
  });
}

export function useEliminaManodopera() {
  const aggiorna = useAggiornaCache();
  return useMutation({
    mutationFn: async (ids: string[]): Promise<void> => {
      const { error } = await sb().from("manodopera_tariffa").delete().in("id", ids);
      if (error) throw new Error(error.message);
    },
    onSuccess: aggiorna,
  });
}

/**
 * Il costo ufficiale nella provincia dell'azienda (sede operativa, poi legale). `mancaProvincia` solo
 * se i costi ufficiali ci sono: altrimenti compilarla non servirebbe. L'azienda si rilegge al ritorno
 * sulla scheda, perché la provincia si compila dal profilo aperto accanto.
 */
export function useCostoUfficiale(companyId: string | null | undefined, attivo = true) {
  return useQuery<{ ufficiale: CostoUfficiale | null; mancaProvincia: boolean }>({
    queryKey: QK.lookup(companyId),
    enabled: attivo && !!companyId,
    staleTime: 0,
    refetchOnWindowFocus: "always",
    queryFn: async () => {
      const { data: a, error: erroreAzienda } = await sb().from("companies")
        .select("operational_province, operational_city, legal_province, legal_city").eq("id", companyId).maybeSingle();
      if (erroreAzienda) throw new Error(erroreAzienda.message);
      const sigla = (trovaProvincia(a?.operational_province, a?.operational_city) ?? trovaProvincia(a?.legal_province, a?.legal_city))?.sigla;
      const tariffe = sb().from("manodopera_tariffa").select("*");
      const { data, error } = await (sigla ? tariffe.or(`provincia.eq.${sigla},provincia.is.null`) : tariffe.limit(1));
      if (error) throw new Error(error.message);
      const righe = (data ?? []) as ManodoperaTariffa[];
      return sigla
        ? { ufficiale: costoUfficialeDi(righe, sigla, new Date().getFullYear()), mancaProvincia: false }
        : { ufficiale: null, mancaProvincia: righe.length > 0 };
    },
  });
}
