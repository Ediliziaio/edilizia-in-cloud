// src/hooks/useCondominio.ts
// Il condominio (docs/piano-nuovi-tipi-di-commessa.md, tappe 5 e 6). Le tabelle sono chiuse al browser:
// si legge e si scrive solo con le funzioni, che danno proprietari e quote a chi vede gli importi.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCreaGenerale } from "@/hooks/useCommesseGenerali";
import { elencoDaSalvare, leggiCondominio, type Amministratore, type Condominio, type ElencoProprietari } from "@/lib/orders/generali/condominio";

// Le funzioni non sono ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const chiave = (id: string | undefined) => ["condominio", id] as const;

async function chiama<T = unknown>(nome: string, parametri: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(nome, parametri);
  if (error) throw error;
  return data as T;
}

export function useCondominio(generaleId: string) {
  return useQuery({
    queryKey: chiave(generaleId),
    staleTime: 15_000,
    queryFn: async (): Promise<Condominio> => {
      const letto = leggiCondominio(await chiama("condominio_leggi", { p_generale: generaleId }));
      if (!letto) throw new Error("Condominio non leggibile.");
      return letto;
    },
  });
}

export interface AmministratoreInElenco extends Amministratore { palazzi: number }

/** Gli amministratori già scritti: lo stesso studio segue più palazzi. */
export function useAmministratori(attivo = true) {
  const { effectiveCompany } = useAuth();
  return useQuery({
    queryKey: ["condominio-amministratori", effectiveCompany?.id],
    enabled: attivo && !!effectiveCompany?.id,
    staleTime: 60_000,
    queryFn: async () => (await chiama<AmministratoreInElenco[]>("condominio_amministratori_elenco", { p_azienda: effectiveCompany!.id })) ?? [],
  });
}

export interface AmministratoreScelto { id: string | null; nome: string; telefono: string; email: string }
const salvaAmministratore = (generaleId: string, a: AmministratoreScelto) =>
  chiama("condominio_amministratore_salva", { p_generale: generaleId, p_amministratore: a.id, p_nome: a.nome.trim(), p_telefono: a.telefono.trim() || null, p_email: a.email.trim() || null });

/** Una scrittura sul condominio, che poi rilegge la pagina. */
function useScrittura<V>(generaleId: string, scrivi: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: scrivi, onSettled: () => qc.invalidateQueries({ queryKey: chiave(generaleId) }) });
}

export function useSalvaAmministratore(generaleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: AmministratoreScelto) => salvaAmministratore(generaleId, a),
    // I recapiti valgono per tutti i palazzi dello stesso studio.
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["condominio"] }); void qc.invalidateQueries({ queryKey: ["condominio-amministratori"] }); },
  });
}
export const useSalvaProprietari = (generaleId: string) => useScrittura(generaleId, (v: { versione: number; elenco: ElencoProprietari }) =>
  chiama("condominio_proprietari_salva", { p_generale: generaleId, p_versione: v.versione, ...elencoDaSalvare(v.elenco) }));
export const useTabellaDelLavoro = (generaleId: string) => useScrittura(generaleId, (v: { commessa: string; tabella: string }) =>
  chiama("condominio_lavoro_tabella", { p_generale: generaleId, p_commessa: v.commessa, p_tabella: v.tabella }));
export const useQuoteAttive = (generaleId: string) => useScrittura(generaleId, (attive: boolean) =>
  chiama("condominio_quote_attiva", { p_generale: generaleId, p_attive: attive }));
export const useSalvaVersamento = (generaleId: string) => useScrittura(generaleId, (v: { proprieta: string; importo: number; data: string; nota: string }) =>
  chiama("condominio_versamento_salva", { p_generale: generaleId, p_proprieta: v.proprieta, p_importo: v.importo, p_data: v.data, p_nota: v.nota.trim() || null }));
export const useEliminaVersamento = (generaleId: string) => useScrittura(generaleId, (id: string) =>
  chiama("condominio_versamento_elimina", { p_generale: generaleId, p_versamento: id }));

/** Crea il palazzo e ci mette l'amministratore. `amministratoreSalvato: false` = il palazzo c'è, lui si riscrive dalla pagina. */
export function useCreaCondominio() {
  const crea = useCreaGenerale();
  return useMutation({
    mutationFn: async (v: { nome: string; clienteId: string; amministratore: AmministratoreScelto }) => {
      const id = await crea.mutateAsync({ modello: "condominio", nome: v.nome.trim(), clienteId: v.clienteId, valore: null });
      if (!v.amministratore.nome.trim()) return { id, amministratoreSalvato: true };
      return salvaAmministratore(id, v.amministratore).then(() => ({ id, amministratoreSalvato: true }), () => ({ id, amministratoreSalvato: false }));
    },
  });
}

/** I clienti che hanno già la loro commessa «Condominio»: non si ripropongono. */
export function useClientiConCondominio() {
  const { effectiveCompany } = useAuth();
  return useQuery({
    queryKey: ["condominio", "clienti", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id,
    staleTime: 30_000,
    queryFn: async (): Promise<string[]> => {
      const generali = await db.from("commesse_generali").select("order_id").eq("company_id", effectiveCompany!.id).eq("modello", "condominio").limit(500);
      if (generali.error) throw generali.error;
      const ids = ((generali.data ?? []) as { order_id: string }[]).map((r) => r.order_id);
      if (ids.length === 0) return [];
      const { data, error } = await db.from("orders").select("customer_id").eq("company_id", effectiveCompany!.id).in("id", ids).is("deleted_at", null);
      if (error) throw error;
      return ((data ?? []) as { customer_id: string | null }[]).map((r) => r.customer_id).filter((x): x is string => !!x);
    },
  });
}
