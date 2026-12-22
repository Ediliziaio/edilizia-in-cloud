// src/hooks/useManutenzioniNelleCommesse.ts
// Le manutenzioni dentro le commesse (docs/piano-nuovi-tipi-di-commessa.md, tappa 3a). La colonna e le
// funzioni ci sono solo dove il tipo «Manutenzioni» si può accendere: nessuna lettura parte prima.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { invalidaAppartenenza } from "@/hooks/useCommesseGenerali";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { componiMacro, type ContrattoMacro, type ImpiantoMacro, type PianoMacro } from "@/lib/manutenzione/macroManutenzione";
import { contrattoPrincipale, type ContrattoManutenzione } from "@/lib/manutenzione/contratto";
import { leggiPagine } from "@/lib/manutenzione/storico";

// Colonna e RPC non sono ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface GruppoManutenzioni {
  macro_id: string;
  nome: string;
  cliente: string | null;
  nuova: boolean;
  cose: { impianto_id: string; commessa_id: string; nome: string; codice: string | null; cliente: string | null }[];
}

/** `prova`: fa vedere i gruppi senza cambiare niente. */
export async function portaNelleCommesse(companyId: string, impianti: string[], { macroId = null, prova = false }: { macroId?: string | null; prova?: boolean } = {}): Promise<GruppoManutenzioni[]> {
  const { data, error } = await db.rpc("manutenzione_porta_in_commesse", { p_azienda: companyId, p_impianti: impianti, p_macro: macroId, p_prova: prova });
  if (error) throw error;
  return (data ?? []) as GruppoManutenzioni[];
}

const aLotti = async <T,>(ids: string[], leggi: (lotto: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
  const lotti: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) lotti.push(ids.slice(i, i + 100));
  return (await Promise.all(lotti.map(async (l) => {
    const { data, error } = await leggi(l);
    if (error) throw error;
    return data ?? [];
  }))).flat();
};

export const CHIAVE_DA_PORTARE = "manutenzioni-da-portare";

/** Le manutenzioni attive che non stanno in nessuna commessa (o la cui commessa è nel cestino). */
export function useManutenzioniDaPortare(attivo: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: [CHIAVE_DA_PORTARE, companyId],
    enabled: attivo && !!companyId,
    staleTime: 60_000,
    meta: { silent: true },
    queryFn: async () => {
      const righe = await leggiPagine<{ id: string; commessa_manutenzione_id: string | null }>((da, a) => db
        .from("impianti_cliente").select("id, commessa_manutenzione_id").eq("company_id", companyId!).eq("attivo", true).order("id").range(da, a));
      const legate = righe.flatMap((r) => (r.commessa_manutenzione_id ? [r.commessa_manutenzione_id] : []));
      const vive = new Set((await aLotti<{ id: string }>(legate, (l) => db.from("orders").select("id").in("id", l).is("deleted_at", null))).map((o) => o.id));
      return righe.filter((r) => !r.commessa_manutenzione_id || !vive.has(r.commessa_manutenzione_id)).map((r) => r.id);
    },
  });
}

export function useAggiornaManutenzioniCommesse() {
  const qc = useQueryClient();
  return () => {
    invalidaAppartenenza(qc);
    for (const chiave of [CHIAVE_DA_PORTARE, "macro-manutenzione", "impianti", "impianto", "scheda-della-commessa", "contratti-manutenzione", "piani-attivi", "interventi-impianto"]) {
      void qc.invalidateQueries({ queryKey: [chiave] });
    }
  };
}

export function useTogliDalleCommesse() {
  const { effectiveCompany } = useAuth();
  const aggiorna = useAggiornaManutenzioniCommesse();
  return useMutation({
    mutationFn: async (impianti: string[]) => {
      const { data, error } = await db.rpc("manutenzione_togli_dalle_commesse", { p_azienda: effectiveCompany!.id, p_impianti: impianti });
      if (error) throw error;
      return data as number;
    },
    onSuccess: aggiorna,
  });
}

const CHIUSI = "(risolto,chiuso,annullato,preventivo_rifiutato,da_fatturare)";

/** Le schede delle manutenzioni di una commessa «Manutenzioni», già messe insieme alle sue commesse. */
export function useMacroManutenzione(r: RiepilogoGenerale) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const ids = r.figlie.map((f) => f.id).sort();
  const query = useQuery({
    queryKey: ["macro-manutenzione", companyId, r.generale.id, ids],
    enabled: !!companyId,
    queryFn: async () => {
      type Riga = Omit<ImpiantoMacro, "cliente"> & { customer: { first_name: string | null; last_name: string | null; business_name: string | null } | null };
      const righe = await aLotti<Riga>(ids, (l) => db.from("impianti_cliente")
        .select("id, commessa_manutenzione_id, attivo, customer:profiles!impianti_cliente_customer_id_fkey(first_name, last_name, business_name)")
        .eq("company_id", companyId!).in("commessa_manutenzione_id", l));
      const impianti: ImpiantoMacro[] = righe.map(({ customer, ...i }) => ({
        ...i, cliente: customer?.business_name || [customer?.first_name, customer?.last_name].filter(Boolean).join(" ") || null,
      }));
      const cose = impianti.map((i) => i.id);
      const [piani, contratti, tickets, comuni] = await Promise.all([
        aLotti<PianoMacro>(cose, (l) => db.from("piani_manutenzione").select("impianto_id, prossima_scadenza").eq("company_id", companyId!).eq("attivo", true).in("impianto_id", l)),
        aLotti<ContrattoMacro>(cose, (l) => db.from("contratti_manutenzione").select("impianto_id, nome_contratto, stato, importo_canone, tipo_fatturazione, commessa_generale_id").eq("company_id", companyId!).in("impianto_id", l)),
        aLotti<{ impianto_id: string }>(cose, (l) => db.from("tickets").select("impianto_id").eq("company_id", companyId!).in("impianto_id", l).not("status", "in", CHIUSI)),
        aLotti<ContrattoManutenzione>([r.generale.id], (l) => db.from("contratti_manutenzione").select("*").eq("company_id", companyId!).in("commessa_generale_id", l)),
      ]);
      const aperti: Record<string, number> = {};
      for (const x of tickets) aperti[x.impianto_id] = (aperti[x.impianto_id] ?? 0) + 1;
      return { impianti, piani, contratti, aperti, contratto: contrattoPrincipale(comuni) };
    },
  });
  const d = query.data;
  return { ...query, contratto: d?.contratto ?? null, macro: d ? componiMacro(r.figlie, d.impianti, d.piani, d.contratti, new Map(Object.entries(d.aperti)), d.contratto) : null };
}

/** La manutenzione di cui questa commessa è la scheda; null per un lavoro extra. */
export function useSchedaDellaCommessa(orderId: string | undefined, attivo: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["scheda-della-commessa", companyId, orderId],
    enabled: attivo && !!companyId && !!orderId,
    staleTime: 60_000,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await db.from("impianti_cliente").select("id").eq("company_id", companyId!).eq("commessa_manutenzione_id", orderId!).maybeSingle();
      if (error) throw error;
      return data?.id ?? null;
    },
  });
}

/** La commessa di questa manutenzione, se c'è, non è nel cestino e chi guarda può aprirla. */
export function useCommessaDellaScheda(commessaId: string | null | undefined, attivo: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["scheda-della-commessa", companyId, "viva", commessaId],
    enabled: attivo && !!companyId && !!commessaId,
    staleTime: 60_000,
    meta: { silent: true },
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await db.from("orders").select("id, commessa_generale_id").eq("company_id", companyId!).eq("id", commessaId!).is("deleted_at", null).maybeSingle();
      if (error) throw error;
      return data?.commessa_generale_id ? data.id : null;
    },
  });
}
