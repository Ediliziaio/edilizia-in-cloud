/**
 * L5 (07/12/2026): i due controlli fra bolle e fatture ricevute, calcolati dal database.
 * - `ddt_discordanze`: righe dove bolla e fattura non tornano (quantità o prezzo), con la
 *   differenza in euro, oltre le soglie dell'azienda (`discordanze_soglie`).
 * - `ddt_arrivate_non_fatturate`: bolle confermate da più di N giorni senza fattura collegata.
 * Le funzioni rispondono solo a chi vede i costi o gestisce gli acquisti: qui si chiede
 * soltanto se il permesso c'è, il controllo vero è nel database.
 */
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { documentiDb } from "@/lib/ddt/documentiPersistenti";
import { queryKeys } from "@/lib/queryKeys";

export interface DiscordanzaBolla {
  fattura_id: string;
  numero_fattura: string | null;
  data_fattura: string | null;
  fornitore_id: string | null;
  fornitore: string | null;
  ddt_ids: string[];
  riga_ids: string[];
  descrizione: string;
  unita: string | null;
  unita_presunta: boolean;
  tipo: "quantita" | "prezzo";
  quantita_bolla: number;
  quantita_fattura: number;
  prezzo_fattura: number | null;
  prezzo_riferimento: number | null;
  fonte_riferimento: "ordine" | "bolla" | null;
  differenza_euro: number;
}

export interface BollaNonFatturata {
  ddt_id: string;
  numero_ddt: string | null;
  data_documento: string | null;
  fornitore_id: string | null;
  fornitore: string | null;
  giorni: number;
  righe: number;
  valore: number | null;
  fattura_citata_id: string | null;
  fattura_citata: string | null;
}

export function usePuoVedereControlliBolle() {
  const p = usePermissions();
  return !p.isLoading && (p.canViewCosts || p.canManagePurchasing || p.isAdmin);
}

export function useDiscordanzeBolle(ddtId?: string) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const puo = usePuoVedereControlliBolle();
  return useQuery<DiscordanzaBolla[]>({
    queryKey: [...queryKeys.ddtRicezione.all, "discordanze", companyId, ddtId ?? null],
    enabled: !!companyId && puo,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await documentiDb.rpc("ddt_discordanze", { p_company: companyId, p_ddt: ddtId ?? null });
      if (error) throw error;
      return (Array.isArray(data) ? data : []) as DiscordanzaBolla[];
    },
  });
}

export function useBolleNonFatturate() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const puo = usePuoVedereControlliBolle();
  return useQuery<Map<string, BollaNonFatturata>>({
    queryKey: [...queryKeys.ddtRicezione.all, "non-fatturate", companyId],
    enabled: !!companyId && puo,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await documentiDb.rpc("ddt_arrivate_non_fatturate", { p_company: companyId });
      if (error) throw error;
      return new Map(((Array.isArray(data) ? data : []) as BollaNonFatturata[]).map((b) => [b.ddt_id, b]));
    },
  });
}
