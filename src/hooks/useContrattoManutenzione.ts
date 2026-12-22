// src/hooks/useContrattoManutenzione.ts
// Contratto, canoni e conto delle manutenzioni (docs/piano-nuovi-tipi-di-commessa.md, tappa 3b).
// Quello che il database non ha ancora si legge come «non c'è»: nessun avviso, nessun numero inventato.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useAggiornaManutenzioniCommesse } from "@/hooks/useManutenzioniNelleCommesse";
import { contrattoPrincipale, type CanoneDaFatturare, type ContoMacro, type ContrattoManutenzione, type CoperturaContratto } from "@/lib/manutenzione/contratto";

// Colonne e funzioni non sono ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** I contratti di questa manutenzione: quello di tutta la commessa e il suo. Possono esserci tutti e due. */
export function useContratto(impiantoId: string | undefined, macroId: string | null) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["contratto-impianto", impiantoId, companyId, macroId],
    enabled: !!companyId && !!impiantoId,
    queryFn: async (): Promise<{ comune: ContrattoManutenzione | null; suo: ContrattoManutenzione | null }> => {
      const leggi = async (colonna: string, valore: string) => {
        const { data, error } = await db.from("contratti_manutenzione").select("*").eq("company_id", companyId!).eq(colonna, valore);
        if (error) throw error;
        return (data ?? []) as ContrattoManutenzione[];
      };
      const [comuni, suoi] = await Promise.all([
        macroId ? leggi("commessa_generale_id", macroId) : [],
        leggi("impianto_id", impiantoId!),
      ]);
      const comune = contrattoPrincipale(comuni);
      const suo = contrattoPrincipale(suoi.filter((c) => !c.commessa_generale_id));
      // Dei due, uno chiuso non si mostra accanto a uno vivo.
      const chiuso = (c: ContrattoManutenzione | null) => c?.stato === "terminato";
      return { comune: chiuso(comune) && suo ? null : comune, suo: chiuso(suo) && comune && !chiuso(comune) ? null : suo };
    },
  });
}

export function useCanoniDaFatturare(macroId: string | null, attivo: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["canoni-da-fatturare", companyId, macroId],
    enabled: attivo && !!companyId,
    retry: false,
    meta: { silent: true },
    queryFn: async (): Promise<CanoneDaFatturare[]> => {
      const { data, error } = await db.rpc("manutenzione_canoni_da_fatturare", { p_azienda: companyId!, p_macro: macroId });
      if (error) throw error;
      return ((data ?? []) as CanoneDaFatturare[]).map((c) => ({ ...c, importo: Number(c.importo) }));
    },
  });
}

/** null: chi guarda non può vederlo. */
export function useContoMacro(macroId: string, anno: number, attivo: boolean) {
  const { effectiveCompany } = useAuth();
  return useQuery({
    queryKey: ["conto-macro", effectiveCompany?.id, macroId, anno],
    enabled: attivo && !!effectiveCompany?.id,
    retry: false,
    meta: { silent: true },
    queryFn: async (): Promise<ContoMacro | null> => {
      const { data, error } = await db.rpc("manutenzione_conto", { p_macro: macroId, p_dal: `${anno}-01-01`, p_al: `${anno}-12-31` });
      if (error) throw error;
      return data ?? null;
    },
  });
}

/** Compreso nel contratto o no, e quante visite restano nell'anno di quel giorno. null: nessun contratto. */
export function useCopertura(impiantoId: string | null | undefined, attivo = true, giorno: string | null = null) {
  const { effectiveCompany } = useAuth();
  return useQuery({
    queryKey: ["copertura-contratto", effectiveCompany?.id, impiantoId, giorno],
    enabled: attivo && !!effectiveCompany?.id && !!impiantoId,
    retry: false,
    staleTime: 30_000,
    // Cambiando solo il giorno la risposta di prima resta finché arriva la nuova.
    placeholderData: (prima, richiesta) => (richiesta?.queryKey[2] === impiantoId ? prima : undefined),
    meta: { silent: true },
    queryFn: async (): Promise<CoperturaContratto | null> => {
      const { data, error } = await db.rpc("manutenzione_copertura", { p_impianto: impiantoId, p_giorno: giorno });
      if (error) throw error;
      return data ?? null;
    },
  });
}

export function useAggiornaContratti() {
  const qc = useQueryClient();
  const commesse = useAggiornaManutenzioniCommesse();
  return () => {
    commesse();
    for (const chiave of ["contratto-impianto", "canoni-da-fatturare", "conto-macro", "copertura-contratto", "fatture-canone-manutenzione", "rinnovi-contratto"]) {
      void qc.invalidateQueries({ queryKey: [chiave] });
    }
  };
}

export type DatiContratto = Partial<Omit<ContrattoManutenzione, "id">>;

export function useSalvaContratto() {
  const { effectiveCompany } = useAuth();
  const aggiorna = useAggiornaContratti();
  return useMutation({
    mutationFn: async ({ id, dati }: { id: string | null; dati: DatiContratto }) => {
      const tabella = db.from("contratti_manutenzione");
      const { data, error } = await (id
        ? tabella.update(dati).eq("id", id).eq("company_id", effectiveCompany!.id)
        : tabella.insert({ ...dati, company_id: effectiveCompany!.id })).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Contratto non disponibile");
    },
    onSuccess: aggiorna,
  });
}

/** I periodi fino a questo sono già stati fatturati altrove. Restituisce come tornare indietro. */
export function useGiaFatturato() {
  const { effectiveCompany } = useAuth();
  const aggiorna = useAggiornaContratti();
  return useMutation({
    mutationFn: async ({ contrattoId, fino }: { contrattoId: string; fino: string | null }): Promise<string | null> => {
      const del = () => db.from("contratti_manutenzione");
      const { data: prima, error: e1 } = await del().select("canoni_fatturati_fino").eq("id", contrattoId).eq("company_id", effectiveCompany!.id).single();
      if (e1) throw e1;
      const { data, error } = await del().update({ canoni_fatturati_fino: fino }).eq("id", contrattoId).eq("company_id", effectiveCompany!.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Contratto non disponibile");
      return prima.canoni_fatturati_fino ?? null;
    },
    onSuccess: aggiorna,
  });
}

export function useRinnovaContratto() {
  const aggiorna = useAggiornaContratti();
  return useMutation({
    mutationFn: async ({ contratto, scadenza, canone }: { contratto: ContrattoManutenzione; scadenza: string; canone: number }) => {
      const { error } = await db.rpc("manutenzione_rinnova_contratto", { p_contratto: contratto.id, p_scadenza_attuale: contratto.data_scadenza, p_scadenza: scadenza, p_canone: canone });
      if (error) throw error;
    },
    onSuccess: aggiorna,
  });
}

export interface Rinnovo { id: string; scadenza_prima: string; scadenza_dopo: string; canone_prima: number; canone_dopo: number }
export function useRinnovi(contrattoId: string, attivo: boolean) {
  return useQuery({
    queryKey: ["rinnovi-contratto", contrattoId],
    enabled: attivo,
    retry: false,
    meta: { silent: true },
    queryFn: async (): Promise<Rinnovo[]> => {
      const { data, error } = await db.from("manutenzione_rinnovi").select("id, scadenza_prima, scadenza_dopo, canone_prima, canone_dopo").eq("contratto_id", contrattoId).order("scadenza_prima", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}
