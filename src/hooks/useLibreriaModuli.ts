/**
 * La libreria di settore dei moduli di cantiere, la proposta all'azienda e la copia fra aziende
 * (lotto 7, 08/12/2026). Tabella e funzioni: migrazioni 20290826160000 e 20290826160100.
 *
 * Una libreria che non si legge non ferma nessuno: si lavora con la copia di scorta nel codice
 * (`src/lib/campo/moduliPreset.ts`), che ha gli stessi codici.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PRESET_RAPPORTINO, PRESET_VERBALE, type PresetModulo } from "@/lib/campo/moduliPreset";
import { leggiSchema } from "../../supabase/functions/_shared/moduliCantiere";
import type { TipoModulo } from "@/hooks/useModuliCantiere";

// Tabella e funzioni nuove: non sono ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any;

export interface ModelloLibreria extends PresetModulo {
  /** Manca quando il modello arriva dalla copia di scorta nel codice. */
  rigaId?: string;
  tipo: TipoModulo;
  ordine: number;
  attivo: boolean;
  diSistema: boolean;
}

const scorta = (tipo: TipoModulo): ModelloLibreria[] =>
  (tipo === "rapportino" ? PRESET_RAPPORTINO : PRESET_VERBALE)
    .map((p, i) => ({ ...p, tipo, ordine: (i + 1) * 10, attivo: true, diSistema: true }));

interface RigaLibreria {
  id: string; codice: string; tipo: TipoModulo; nome: string; descrizione: string | null;
  settori: string[] | null; schema: unknown; ordine: number; attivo: boolean; di_sistema: boolean;
}

const daRiga = (r: RigaLibreria): ModelloLibreria => ({
  rigaId: r.id, id: r.codice, tipo: r.tipo, nome: r.nome,
  ...(r.descrizione ? { descrizione: r.descrizione } : {}),
  settori: r.settori ?? [], schema: leggiSchema(r.schema),
  ordine: r.ordine, attivo: r.attivo, diSistema: r.di_sistema,
});

/** I modelli accesi, per l'editor dell'azienda. Senza libreria leggibile: la copia di scorta. */
export function useLibreriaModuli(tipo: TipoModulo) {
  return useQuery<ModelloLibreria[]>({
    queryKey: ["libreria-moduli", tipo],
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await db().from("moduli_cantiere_libreria")
        .select("id, codice, tipo, nome, descrizione, settori, schema, ordine, attivo, di_sistema")
        .eq("tipo", tipo).eq("attivo", true).order("ordine");
      if (error) return scorta(tipo);
      const righe = ((data ?? []) as RigaLibreria[]).map(daRiga);
      return righe.length ? righe : scorta(tipo);
    },
    placeholderData: scorta(tipo),
  });
}

export interface Proposta {
  proponi: boolean;
  settore?: string | null;
  rapportini?: number;
  ha_modulo?: boolean;
  rifiutata?: boolean;
  modelli?: Array<{ codice: string; nome: string; descrizione: string | null; del_settore: boolean }>;
}

/** Se e cosa proporre a questa azienda: lo decide il server (settore in anagrafica, conto dei rapportini). */
export function useProposta(companyId: string | undefined) {
  return useQuery<Proposta>({
    queryKey: ["modulo-proposta", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    retry: 0,
    queryFn: async () => {
      const { data, error } = await db().rpc("modulo_cantiere_proposta", { p_company_id: companyId });
      // Database senza la funzione: nessuna proposta, nessun errore in faccia all'utente.
      if (error) return { proponi: false };
      return (data ?? { proponi: false }) as Proposta;
    },
  });
}

/** «No grazie», una volta per tutte (o il ripensamento, con p_rifiuta = false). */
export function useRifiutaProposta(companyId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rifiuta: boolean) => {
      const { error } = await db().rpc("modulo_cantiere_proposta_rifiuta", { p_company_id: companyId, p_rifiuta: rifiuta });
      if (error) throw error;
      return rifiuta;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["modulo-proposta", companyId] }),
  });
}

// ── Area superadmin ─────────────────────────────────────────────────────────
/** Tutta la libreria, spenti compresi: la cura la piattaforma. */
export function useLibreriaCompleta() {
  return useQuery<ModelloLibreria[]>({
    queryKey: ["libreria-moduli", "tutta"],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db().from("moduli_cantiere_libreria")
        .select("id, codice, tipo, nome, descrizione, settori, schema, ordine, attivo, di_sistema").order("tipo").order("ordine");
      if (error) throw error;
      return ((data ?? []) as RigaLibreria[]).map(daRiga);
    },
  });
}

export function useSalvaLibreria() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (m: ModelloLibreria & { eliminare?: boolean }) => {
      if (m.eliminare) {
        const { error } = await db().rpc("moduli_cantiere_libreria_elimina", { p_id: m.rigaId });
        if (error) throw error;
        return null;
      }
      const { data, error } = await db().rpc("moduli_cantiere_libreria_salva", {
        p_id: m.rigaId ?? null, p_codice: m.id, p_tipo: m.tipo, p_nome: m.nome,
        p_descrizione: m.descrizione ?? null, p_settori: m.settori ?? [], p_schema: m.schema,
        p_ordine: m.ordine, p_attivo: m.attivo,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["libreria-moduli"] }),
  });
}

export interface ModuloPiattaforma {
  id: string; company_id: string; azienda: string; settore: string | null;
  tipo: TipoModulo; nome: string; attivo: boolean; campi: number; aggiornato_il: string;
}

/** I moduli già scritti dalle aziende: da qui si sceglie quale copiare. */
export function useModuliPiattaforma(abilitato = true) {
  return useQuery<ModuloPiattaforma[]>({
    queryKey: ["admin-moduli-piattaforma"],
    enabled: abilitato,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db().rpc("admin_moduli_cantiere_elenco");
      if (error) throw error;
      return (data ?? []) as ModuloPiattaforma[];
    },
  });
}

export interface EsitoCopia { ok: boolean; id: string; tipo: TipoModulo; nome: string; sovrascritto: boolean; da: string; a: string }

/**
 * Copia il modulo su un'altra azienda. Senza `sovrascrivi` il server si ferma con 23505 se l'azienda
 * ha già un modulo che la copia toccherebbe: la pagina chiede e richiama con `sovrascrivi`.
 */
export function useCopiaModulo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { sorgente: string; aCompany: string; sovrascrivi?: boolean }) => {
      const { data, error } = await db().rpc("modulo_cantiere_copia", {
        p_sorgente: p.sorgente, p_a_company: p.aCompany, p_sovrascrivi: p.sovrascrivi ?? false,
      });
      if (error) throw error;
      return data as EsitoCopia;
    },
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["admin-moduli-piattaforma"] }),
      qc.invalidateQueries({ queryKey: ["moduli-azienda"] }),
      qc.invalidateQueries({ queryKey: ["modulo-proposta"] }),
    ]),
  });
}

/** Il 23505 di `modulo_cantiere_copia`: l'azienda ha già un modulo, serve una conferma. */
export const chiedeConferma = (e: unknown): boolean => (e as { code?: string } | null)?.code === "23505";
