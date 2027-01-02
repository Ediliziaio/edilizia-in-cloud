/** Pedaggi Telepass: si legge e si scrive solo dalle funzioni del database, che controllano i permessi. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { oggiIso } from "@/types/mezzi";
import { meseSenzaFile } from "@/lib/mezzi/consumi";
import type { Destinazione, Pedaggio, Prova, RigaPedaggio, TipoMovimento } from "@/lib/mezzi/pedaggi";

export interface MezzoPedaggi { id: string; nome: string; targa: string | null }
export interface CaricamentoPedaggi { lotto: string; nome_file: string; caricato_il: string; movimenti: number; decisi: number }
export interface ElencoPedaggi {
  movimenti: Pedaggio[]; prove: Prova[]; commesse: Record<string, string>; mezzi: MezzoPedaggi[]; caricamenti: CaricamentoPedaggi[];
}
export interface SceltaPedaggio { id: string; destinazione: Destinazione; order_id: string | null; mezzo_id: string | null }

const db = supabase as unknown as {
  rpc: (nome: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};
/** Il tipo si manda solo per il carburante: così i pedaggi funzionano anche col database che non lo conosce ancora. */
const conTipo = (tipo: TipoMovimento) => (tipo === "carburante" ? { p_tipo: tipo } : {});
async function chiama<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(nome, args);
  if (error) throw new Error(error.code === "PGRST202" ? "p_tipo" in args ? "Il carburante non è ancora attivo su questo server." : "I pedaggi non sono ancora attivi su questo server." : error.message, { cause: error.code });
  return data as T;
}

export function usePedaggi(dal: string, al: string, abilitato: boolean, tipo: TipoMovimento = "pedaggio") {
  const company = useEffectiveCompanyId();
  const utente = useAuth().user?.id;
  return useQuery({
    queryKey: ["pedaggi", company, utente, tipo, dal, al],
    enabled: abilitato && !!company && !!utente,
    queryFn: async () => {
      const elenco = await chiama<ElencoPedaggi | null>("pedaggi_elenco", { p_company: company, p_dal: dal, p_al: al, ...conTipo(tipo) });
      if (!elenco) throw new Error("Elenco dei movimenti non disponibile.");
      return elenco;
    },
    retry: false,
    staleTime: 15_000,
  });
}

/** Gli ultimi tre mesi: il massimo che il database legge in una volta. */
function usePedaggiRecenti(abilitato: boolean, tipo: TipoMovimento) {
  const al = oggiIso();
  const dal = new Date(Date.parse(`${al}T00:00:00Z`) - 92 * 86_400_000).toISOString().slice(0, 10);
  return usePedaggi(dal, al, abilitato, tipo);
}

/** Il mese chiuso di cui manca il file («2026-11»), solo se l'azienda li carica già. */
export function useMeseSenzaFile(abilitato: boolean, tipo: TipoMovimento = "pedaggio") {
  const { data } = usePedaggiRecenti(abilitato, tipo);
  return data ? meseSenzaFile(data.movimenti, oggiIso()) : null;
}

/** Giorno dell'ultimo pedaggio caricato negli ultimi tre mesi. */
export function useUltimoPedaggio(abilitato: boolean, tipo: TipoMovimento = "pedaggio") {
  const { data } = usePedaggiRecenti(abilitato, tipo);
  return data?.movimenti.reduce<string | null>((ultimo, m) => (!ultimo || m.giorno > ultimo ? m.giorno : ultimo), null) ?? null;
}

export function useAzioniPedaggi() {
  const company = useEffectiveCompanyId();
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: ["pedaggi", company] });
  return {
    carica: useMutation({
      mutationFn: (v: { file: string; righe: RigaPedaggio[]; tipo: TipoMovimento }) =>
        chiama<{ nuovi: number; gia_presenti: number }>("pedaggi_carica", { p_company: company, p_lotto: crypto.randomUUID(), p_file: v.file, p_righe: v.righe, ...conTipo(v.tipo) }),
      onSuccess,
    }),
    decidi: useMutation({
      mutationFn: (scelte: SceltaPedaggio[]) => chiama<number>("pedaggi_decidi", { p_company: company, p_scelte: scelte }),
      onSuccess,
    }),
    collega: useMutation({
      mutationFn: (v: { apparato: string; mezzo: string; dal: string }) =>
        chiama<void>("pedaggi_apparato_collega", { p_company: company, p_apparato: v.apparato, p_mezzo: v.mezzo, p_dal: v.dal }),
      onSuccess,
    }),
    annulla: useMutation({
      mutationFn: (lotto: string) => chiama<number>("pedaggi_caricamento_annulla", { p_company: company, p_lotto: lotto }),
      onSuccess,
    }),
  };
}
