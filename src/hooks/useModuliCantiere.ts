/**
 * I moduli di cantiere dell'azienda: lettura per chi compila e per le impostazioni, salvataggio per chi configura.
 * Una lettura che fallisce non ferma il cantiere: si lavora con il modulo di oggi, e l'obbligatorietà non è sul server.
 *
 * Dal 08/12/2026 i moduli di un tipo possono essere più d'uno (20290825100000_moduli_cantiere_multipli). Quale vale su
 * una commessa lo decide il database, in quest'ordine: scelto sulla commessa → assegnazione (committente, lavorazione,
 * tipo di commessa) → predefinito dell'azienda → nessuno, e si lavora come oggi.
 */
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { SCHEMA_COME_OGGI, leggiSchema, type ModuloSchema } from "../../supabase/functions/_shared/moduliCantiere";

export type TipoModulo = "rapportino" | "verbale";
export interface ModuloAzienda { id: string; tipo: TipoModulo; nome: string; schema: ModuloSchema; attivo: boolean; predefinito: boolean }

export const CRITERI_ASSEGNAZIONE = ["committente", "lavorazione", "tipo_commessa"] as const;
export type CriterioAssegnazione = (typeof CRITERI_ASSEGNAZIONE)[number];
export interface AssegnazioneModulo { id: string; modulo_id: string; tipo: TipoModulo; criterio: CriterioAssegnazione; valore: string }

/** Il modello di verbale che vale su una commessa, quando l'azienda l'ha deciso. */
export interface ModuloVerbaleScelto { id: string; nome: string; schema: ModuloSchema }

// La tabella e le funzioni non sono ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any;

const senzaFunzione = (error: { code?: string } | null) => error?.code === "PGRST202" || error?.code === "42883";

/**
 * I modelli di verbale da proporre sul cantiere: se la catena ha risolto un modello per questa commessa si offre
 * solo quello, altrimenti restano tutti (azienda senza scelte = si lavora come oggi). Un id risolto che non è fra i
 * modelli leggibili non nasconde niente: meglio tutti che nessuno.
 */
export function soloModelloScelto<T extends { id: string }>(modelli: T[], scelto: { id: string } | null | undefined): T[] {
  const solo = scelto ? modelli.find(m => m.id === scelto.id) : undefined;
  return solo ? [solo] : modelli;
}

/** Lo schema che vale su una commessa. Con un database senza la funzione (PGRST202, 42883) si lavora come oggi. */
export function useModuloRapportino(orderId: string | undefined): { schema: ModuloSchema; isLoading: boolean; isError: boolean } {
  const { user, profile } = useAuth();
  const q = useQuery<ModuloSchema>({
    queryKey: ["modulo-rapportino", orderId, profile?.company_id, user?.id],
    enabled: !!orderId && !!user?.id && !!profile?.company_id,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await db().rpc("modulo_rapportino_per_ordine", { p_order_id: orderId });
      if (senzaFunzione(error)) return SCHEMA_COME_OGGI;
      if (error) throw error;
      return leggiSchema(data);
    },
  });
  const schema = useMemo(() => leggiSchema(q.data), [q.data]);
  return { schema, isLoading: q.isLoading, isError: q.isError };
}

/**
 * Il modello di verbale che vale su questa commessa, o null se l'azienda non ha deciso niente: allora in cantiere si
 * scelgono tutti i modelli pronti, come prima del 08/12/2026.
 */
export function useModuloVerbale(orderId: string | undefined) {
  const { user, profile } = useAuth();
  return useQuery<ModuloVerbaleScelto | null>({
    queryKey: ["modulo-verbale", orderId, profile?.company_id, user?.id],
    enabled: !!orderId && !!user?.id,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await db().rpc("modulo_verbale_per_ordine", { p_order_id: orderId });
      if (senzaFunzione(error)) return null;
      if (error) throw error;
      const m = data as { id?: unknown; nome?: unknown; schema?: unknown } | null;
      if (!m || typeof m.id !== "string") return null;
      return { id: m.id, nome: typeof m.nome === "string" ? m.nome : "", schema: leggiSchema(m.schema) };
    },
  });
}

export function useModuliAzienda(companyId: string | undefined, tipo: TipoModulo) {
  return useQuery<ModuloAzienda[]>({
    queryKey: ["moduli-azienda", companyId, tipo],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db().from("moduli_cantiere").select("id, tipo, nome, schema, attivo, predefinito")
        .eq("company_id", companyId).eq("tipo", tipo).is("deleted_at", null).order("nome");
      if (error) throw error;
      return ((data ?? []) as Array<ModuloAzienda & { schema: unknown }>)
        .map(m => ({ ...m, predefinito: m.predefinito === true, schema: leggiSchema(m.schema) }));
    },
  });
}

/** A cosa è assegnato ogni modulo dell'azienda. */
export function useAssegnazioniModuli(companyId: string | undefined, tipo: TipoModulo) {
  return useQuery<AssegnazioneModulo[]>({
    queryKey: ["moduli-assegnazioni", companyId, tipo],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db().from("moduli_cantiere_assegnazioni").select("id, modulo_id, tipo, criterio, valore")
        .eq("company_id", companyId).eq("tipo", tipo).order("criterio");
      // Un database senza la tabella (sviluppo, anteprima) non è un errore da mostrare.
      if (error?.code === "42P01" || error?.code === "PGRST205") return [];
      if (error) throw error;
      return (data ?? []) as AssegnazioneModulo[];
    },
  });
}

/** Per ogni chiave, quanti documenti contengono già quel campo. Conta su tutta l'azienda, non per modulo. */
export function useUsoModulo(companyId: string | undefined, tipo: TipoModulo) {
  return useQuery<Record<string, number>>({
    queryKey: ["moduli-uso", companyId, tipo],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db().rpc("moduli_cantiere_uso", { p_company_id: companyId, p_tipo: tipo });
      if (error) throw error;
      return (data ?? {}) as Record<string, number>;
    },
  });
}

const CHIAVI_DA_RINFRESCARE = ["moduli-azienda", "moduli-uso", "moduli-assegnazioni", "modulo-rapportino", "modulo-verbale"] as const;

function useRinfresca(companyId: string | undefined) {
  const qc = useQueryClient();
  return () => Promise.all(CHIAVI_DA_RINFRESCARE.map(k =>
    qc.invalidateQueries({ queryKey: k.startsWith("moduli-") ? [k, companyId] : [k] })));
}

export function useSalvaModulo(companyId: string | undefined) {
  const rinfresca = useRinfresca(companyId);
  return useMutation({
    mutationFn: async (m: { id?: string | null; tipo: TipoModulo; nome: string; schema: ModuloSchema; attivo?: boolean; predefinito?: boolean }) => {
      if (!companyId) throw new Error("Seleziona un’azienda prima di salvare.");
      const { data, error } = await db().rpc("moduli_cantiere_salva", {
        p_company_id: companyId, p_id: m.id ?? null, p_tipo: m.tipo, p_nome: m.nome, p_schema: m.schema,
        p_attivo: m.attivo ?? true, p_predefinito: m.predefinito ?? null,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: rinfresca,
  });
}

/** Il modulo che vale per l'azienda quando nessuna assegnazione corrisponde. Uno per tipo. */
export function useImpostaPredefinito(companyId: string | undefined) {
  const rinfresca = useRinfresca(companyId);
  return useMutation({
    mutationFn: async (moduloId: string) => {
      if (!companyId) throw new Error("Seleziona un’azienda prima di salvare.");
      const { error } = await db().rpc("moduli_cantiere_predefinito", { p_company_id: companyId, p_modulo_id: moduloId });
      if (error) throw error;
    },
    onSuccess: rinfresca,
  });
}

export function useAssegnaModulo(companyId: string | undefined) {
  const rinfresca = useRinfresca(companyId);
  return useMutation({
    mutationFn: async (a: { moduloId: string; criterio: CriterioAssegnazione; valore: string }) => {
      if (!companyId) throw new Error("Seleziona un’azienda prima di salvare.");
      const { error } = await db().rpc("moduli_cantiere_assegna", {
        p_company_id: companyId, p_modulo_id: a.moduloId, p_criterio: a.criterio, p_valore: a.valore,
      });
      if (error) throw error;
    },
    onSuccess: rinfresca,
  });
}

export function useTogliAssegnazione(companyId: string | undefined) {
  const rinfresca = useRinfresca(companyId);
  return useMutation({
    mutationFn: async (id: string) => {
      if (!companyId) throw new Error("Seleziona un’azienda prima di salvare.");
      const { error } = await db().rpc("moduli_cantiere_assegnazione_togli", { p_company_id: companyId, p_id: id });
      if (error) throw error;
    },
    onSuccess: rinfresca,
  });
}

/** La forzatura dell'ufficio su una singola commessa: null = «quello che decide l'azienda». */
export function useModuloScelto(orderId: string | undefined, tipo: TipoModulo) {
  const colonna = tipo === "verbale" ? "modulo_verbale_id" : "modulo_rapportino_id";
  return useQuery<string | null>({
    queryKey: ["modulo-scelto-commessa", orderId, tipo],
    enabled: !!orderId,
    staleTime: 60_000,
    queryFn: async () => {
      // `orders` qui è un'intenzione: `protectedOrderRequests` riscrive la GET verso
      // `orders_visibili`, e la colonna deve stare ANCHE là (migrazione 20290827130000).
      // Fino all'08/12/2026 un `42703` veniva inghiottito e questa funzione rispondeva
      // «quello che decide l'azienda»: l'ufficio sceglieva il modulo, salvava, ricaricava, e
      // la tendina era tornata indietro senza un errore. Ora l'errore esce: se un domani una
      // colonna sparisce dalla vista, si vede subito invece di degradare in silenzio.
      const { data, error } = await db().from("orders").select(colonna).eq("id", orderId).maybeSingle();
      if (error) throw error;
      return ((data ?? {}) as Record<string, string | null>)[colonna] ?? null;
    },
  });
}

export function useScegliModulo(orderId: string | undefined, tipo: TipoModulo) {
  const qc = useQueryClient();
  const colonna = tipo === "verbale" ? "modulo_verbale_id" : "modulo_rapportino_id";
  return useMutation({
    mutationFn: async (moduloId: string | null) => {
      if (!orderId) throw new Error("Commessa non trovata.");
      const { error } = await db().from("orders").update({ [colonna]: moduloId }).eq("id", orderId).select("id");
      if (error) throw error;
      return moduloId;
    },
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["modulo-scelto-commessa", orderId] }),
      qc.invalidateQueries({ queryKey: ["modulo-rapportino", orderId] }),
      qc.invalidateQueries({ queryKey: ["modulo-verbale", orderId] }),
    ]),
  });
}
