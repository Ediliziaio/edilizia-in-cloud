// src/hooks/useGeneraleUnita.ts
// Modulo «Unità e vendite» della commessa generale: una lettura (generale_unita_elenco) e le
// scritture, tutte via RPC (migrazione 20281031120000). Ogni scrittura può cambiare l'importo
// delle commesse figlie (il prezzo dell'unità), quindi rilegge anche il riepilogo della generale.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from 'react';
import { supabase } from "@/integrations/supabase/client";
import { chiaviGenerali } from "@/hooks/useCommesseGenerali";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { caricaVarianti } from "@/hooks/useGeneraleVarianti";
import { conVarianti } from "@/lib/orders/generali/varianti";
import { leggiElencoUnita, type DatiCambioStato, type ElencoUnita, type StatoVendita, type TipoMovimento } from "@/lib/orders/generali/unita";
import { conAffitti, leggiAffitti, type AffittoUnita } from "@/lib/orders/generali/affitti";
import type { ParteCalcolata } from "@/lib/orders/generali/unitaConti";
import type { UnitaDaCreare } from "@/lib/orders/generali/unitaSerie";

// Tabelle e RPC non sono ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaviUnita = {
  elenco: (generaleId: string | undefined) => ["generale-unita", generaleId] as const,
};

/** Le unità di una generale, con pagamenti, costi e varianti degli acquirenti (che entrano nel prezzo). */
export function useUnitaGenerale(generaleId: string | undefined) {
  return useQuery({
    queryKey: chiaviUnita.elenco(generaleId),
    enabled: !!generaleId,
    staleTime: 30_000,
    queryFn: async (): Promise<ElencoUnita> => {
      const [{ data, error }, varianti] = await Promise.all([
        db.rpc("generale_unita_elenco", { p_generale_id: generaleId }),
        caricaVarianti(generaleId!),
      ]);
      if (error) throw error;
      const e = leggiElencoUnita(data);
      if (!e) throw new Error("Unità non trovate.");
      const [ordinate, affitti] = await Promise.all([conPosizioni(e), caricaAffitti({ p_generale: generaleId })]);
      if (affitti) {
        ordinate.affitti = true;
        ordinate.unita = conAffitti(ordinate.unita, affitti);
      }
      return conVarianti(ordinate, varianti);
    },
  });
}

/**
 * Le unità in affitto; null = la funzione non c'è ancora sul database, e allora non si propone niente.
 * Un errore vero si vede: un'unità affittata non deve passare per libera, o salvandola si perdono inquilino e date.
 */
export async function caricaAffitti(chiave: { p_generale?: string; p_azienda?: string }): Promise<Map<string, AffittoUnita> | null> {
  const { data, error } = await db.rpc("unita_affitti_leggi", chiave);
  if (error?.code === "PGRST202" || error?.code === "42883") return null;
  if (error) throw error;
  return leggiAffitti(data);
}

/** Mette un'unità in affitto, ne cambia i dati o la toglie (canone null). */
export function useSalvaAffitto(generaleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { orderId: string; canone: number | null; inquilino: string; dal: string | null; scadenza: string | null }) => {
      const { error } = await db.rpc("unita_affitto_salva", { p_order_id: v.orderId, p_canone: v.canone, p_inquilino: v.inquilino.trim() || null, p_dal: v.dal, p_scadenza: v.scadenza });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chiaviUnita.elenco(generaleId) }),
  });
}

/**
 * L'ordine scelto a mano (unita_immobiliari.posizione, 20290820100000). Non passa da
 * generale_unita_elenco: si legge a parte, e se la lettura non riesce le unità restano per sigla.
 */
async function conPosizioni(e: ElencoUnita): Promise<ElencoUnita> {
  const ids = e.unita.map((u) => u.orderId);
  if (!ids.length) return e;
  try {
    type Riga = { superfici?: DatiUnita["superfici"]; order_id: string; posizione: number | null; prezzo_minimo?: number | null };
    const righe = new Map<string, Riga>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db.from("unita_immobiliari")
        .select(e.permessi.importi ? "order_id,posizione,prezzo_minimo,superfici" : "order_id,posizione,superfici").in("order_id", ids.slice(i, i + 100));
      if (error || !Array.isArray(data)) return e;
      for (const r of data as Riga[]) righe.set(r.order_id, r);
    }
    return { ...e, unita: e.unita.map(u => {
      const r = righe.get(u.orderId);
      return { ...u, superfici: r?.superfici, posizione: r?.posizione ?? null, minimo: e.permessi.importi ? r?.prezzo_minimo : undefined };
    }) };
  } catch {
    return e;
  }
}

/** Salva l'ordine delle unità: l'elenco completo, nell'ordine in cui si vedono. */
export function useOrdinaUnita(generaleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ordine: string[]) => {
      const { data, error } = await db.rpc("generale_unita_ordina", { p_generale_id: generaleId, p_ordine: ordine });
      if (error) throw error;
      if (data !== ordine.length) {
        await qc.invalidateQueries({ queryKey: chiaviUnita.elenco(generaleId) });
        throw new Error("Ordine aggiornato solo in parte. Verifica le unità e riprova.");
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chiaviUnita.elenco(generaleId) }),
  });
}

function useRileggi(generaleId: string) {
  const qc = useQueryClient();
  return (nuoveCommesse = false) => {
    refreshFinancialQueries(qc);
    const aggiornaUnita = qc.invalidateQueries({ queryKey: chiaviUnita.elenco(generaleId) }, { cancelRefetch: false });
    void qc.invalidateQueries({ queryKey: chiaviGenerali.riepilogo(generaleId) });
    // Un pagamento cambia anche l'elenco delle commesse e i suoi riquadri.
    void qc.invalidateQueries({ queryKey: ["mappa-commesse-generali"] });
    void qc.invalidateQueries({ queryKey: ["incassi-unita"] });
    void qc.invalidateQueries({ queryKey: ["orders-global-stats"] });
    if (nuoveCommesse) void qc.invalidateQueries({ queryKey: ["orders"] });
    return aggiornaUnita;
  };
}

export interface DatiUnita {
  superfici?: import("@/lib/orders/generali/superfici").Superfici;
  sigla?: string;
  edificio?: string | null;
  piano?: string | null;
  tipologia?: string | null;
  mq_commerciali?: number | null;
  millesimi?: number | null;
  prezzo_minimo?: number | null;
  prezzo_listino?: number | null;
  prezzo_trattato?: number | null;
  prezzo_rogito?: number | null;
  agenzia?: string | null;
  provvigione_agenzia?: number | null;
  note?: string | null;
}

/** Salva solo i campi passati (il database lascia gli altri come sono). */
export function useSalvaUnita(generaleId: string) {
  const rileggi = useRileggi(generaleId);
  return useMutation({
    mutationFn: async ({ orderId, dati, precedente }: { orderId: string; dati: DatiUnita; precedente?: number | null }) => {
      if ("prezzo_minimo" in dati) {
        if (precedente === undefined || dati.prezzo_minimo === undefined || Object.keys(dati).length !== 1) throw new Error("Ricarica il prezzo minimo.");
        const { error } = await db.rpc("generale_unita_minimo", {
          p_generale: generaleId, p_unita: orderId, p_minimo: dati.prezzo_minimo, p_prima: precedente,
        });
        if (error) throw error;
        return;
      }
      const { error } = await db.rpc(dati.superfici ? "generale_unita_superfici" : "generale_unita_salva", { p_order_id: orderId, p_dati: dati });
      if (error) throw error;
    },
    onSuccess: () => rileggi(),
  });
}

export function useCambiaStatoUnita(generaleId: string) {
  const rileggi = useRileggi(generaleId);
  const richiesta=useRef<{chiave:string;id:string}|null>(null);
  return useMutation({
    mutationFn: async ({ orderId, stato, dati }: { orderId: string; stato: StatoVendita; dati: Partial<DatiCambioStato> }) => {
      // Solo le chiavi scritte: un prezzo non scritto lo decide il database (trattato, poi listino).
      const p: Record<string, unknown> = {};
      if (dati.acquirenteId !== undefined) p.acquirente_id = dati.acquirenteId;
      if (dati.data) p.data = dati.data;
      if (dati.prezzo !== undefined && dati.prezzo !== null) p.prezzo = dati.prezzo;
      if (dati.caparra) p.caparra = dati.caparra;
      if (dati.saldo) p.saldo = dati.saldo;
      if(dati.caparraCassa!=null) p.caparra_cassa=dati.caparraCassa;
      if(dati.saldoCassa!=null) p.saldo_cassa=dati.saldoCassa;
      if (dati.rogitoPrevisto !== undefined) p.rogito_previsto = dati.rogitoPrevisto;
      const chiave=JSON.stringify({orderId,stato,p});
      if(richiesta.current?.chiave!==chiave) richiesta.current={chiave,id:crypto.randomUUID()};
      p.richiesta_id=richiesta.current.id;
      const { error } = await db.rpc("generale_unita_stato", { p_order_id: orderId, p_stato: stato, p_dati: p });
      if (error) throw error;
    },
    onSuccess: () => {
      richiesta.current = null;
      return rileggi();
    },
  });
}

export function useAggiungiMovimento(generaleId: string) {
  const rileggi = useRileggi(generaleId);
  const richiesta=useRef<{chiave:string;id:string}|null>(null);
  return useMutation({
    mutationFn: async (v: { orderId: string; tipo: TipoMovimento; importo: number; importoCassa: number; data: string | null; descrizione: string | null }) => {
      const chiave=JSON.stringify(v);
      if(richiesta.current?.chiave!==chiave) richiesta.current={chiave,id:crypto.randomUUID()};
      const { error } = await db.rpc("generale_unita_incasso_registra", {
        p_order_id: v.orderId, p_richiesta:richiesta.current.id,p_importo_cassa:v.importoCassa,
        p_tipo: v.tipo, p_importo: v.importo, p_data: v.data, p_descrizione: v.descrizione,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      richiesta.current = null;
      return rileggi();
    },
  });
}

export function useContabilizzaIncassoUnita(generaleId:string) {
  const rileggi=useRileggi(generaleId);
  return useMutation({mutationFn:async(v:{movimentoId:string;importoCassa:number;primaNotaId:string|null})=>{
    const {error}=await db.rpc('generale_unita_incasso_contabilizza',{p_movimento_id:v.movimentoId,p_importo_cassa:v.importoCassa,p_prima_nota_id:v.primaNotaId});
    if(error) throw error;
  },onSuccess:()=>rileggi()});
}

export function useEliminaMovimento(generaleId: string) {
  const rileggi = useRileggi(generaleId);
  return useMutation({
    mutationFn: async (movimentoId: string) => {
      const { error } = await db.rpc("generale_unita_movimento_elimina", { p_movimento_id: movimentoId });
      if (error) throw error;
    },
    onSuccess: () => rileggi(),
  });
}

/** Le commesse figlie e le loro unità, tutte insieme. Restituisce quante ne ha create. */
export function useCreaUnitaInSerie(generaleId: string) {
  const rileggi = useRileggi(generaleId);
  return useMutation({
    mutationFn: async (unita: UnitaDaCreare[]): Promise<number> => {
      const { data, error } = await db.rpc("generale_unita_serie", { p_generale_id: generaleId, p_righe: unita });
      if (error) throw error;
      return typeof data === "number" ? data : unita.length;
    },
    onSuccess: () => rileggi(true),
  });
}

export function useDividiUnita(generaleId: string) {
  const rileggi = useRileggi(generaleId);
  return useMutation({
    mutationFn: async ({ orderId, parti }: { orderId: string; parti: ParteCalcolata[] }): Promise<number> => {
      const { data, error } = await db.rpc("generale_unita_dividi", {
        p_order_id: orderId,
        p_parti: parti.map((p) => ({
          sigla: p.sigla, tipologia: p.tipologia, mq_commerciali: p.mq, millesimi: p.millesimi, prezzo_listino: p.listino,
        })),
      });
      if (error) throw error;
      return typeof data === "number" ? data : parti.length;
    },
    onSuccess: () => rileggi(true),
  });
}
