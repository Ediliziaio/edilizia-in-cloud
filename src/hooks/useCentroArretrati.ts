/**
 * Le letture del centro arretrati e il giro guidato (29/12/2026). Le chiavi cominciano come quelle degli elenchi: la diretta
 * e ogni approvazione le rileggono da sole, quindi un documento controllato sparisce ovunque nello stesso momento.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { campoWorkDay } from "@/lib/campo/workDay";
import { leggiArretrati, type Arretrato, type ConteggioMese, type RispostaArretrati, type TipoControllo } from "@/lib/orders/centroArretrati";

const radice = (tipo: TipoControllo) => (tipo === "rapportini" ? "commesse-rapportini" : "rendiconti-azienda");

/** `soloDi`: chi non può vedere i documenti degli altri conta solo i suoi. */
export function useCentroArretrati(tipo: TipoControllo, companyId: string | null | undefined, soloDi: string | null = null) {
  const oggi = campoWorkDay();
  const qc = useQueryClient();
  const chiave = [radice(tipo), companyId, "arretrati", soloDi, oggi];
  const lettura = useQuery({
    queryKey: chiave,
    enabled: !!companyId,
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<RispostaArretrati> => {
      const { data, error } = await supabase.rpc("controllo_arretrati", { p_company: companyId, p_tipo: tipo, p_oggi: oggi, p_solo_di: soloDi }).abortSignal(signal);
      if (error) throw error;
      return data as unknown as RispostaArretrati;
    },
  });
  const voci = useMemo(() => (lettura.data ? leggiArretrati(lettura.data, oggi) : undefined), [lettura.data, oggi]);
  /** Controllati adesso: escono subito dall'elenco, senza aspettare che si rilegga (con poca linea ci mette). */
  const togli = (ids: readonly string[]) => {
    const via = new Set(ids);
    if (via.size) qc.setQueryData<RispostaArretrati>(chiave, (prima) => prima && { ...prima, voci: prima.voci.filter((v) => !via.has(v.id)) });
  };
  return { voci, oggi, togli, isLoading: lettura.isLoading, isError: lettura.isError && !lettura.data, isFetching: lettura.isFetching, refetch: lettura.refetch };
}

export interface ConteggioCommessa extends ConteggioMese {
  order_code?: string | null; client_name?: string | null; client_company?: string | null; description?: string | null; customer_id?: string | null;
  scheda?: { first_name?: string | null; last_name?: string | null; business_name?: string | null } | null;
}
export function useConteggiControllo<T extends ConteggioMese = ConteggioMese>(tipo: TipoControllo, companyId: string | null | undefined, opzioni: { da: string; a: string; per: "mese" | "commessa"; soloDi?: string | null; attivo?: boolean }) {
  const { da, a, per, soloDi = null, attivo = true } = opzioni;
  return useQuery({
    queryKey: [radice(tipo), companyId, "conteggi", per, da, a, soloDi],
    enabled: !!companyId && attivo,
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<T[]> => {
      const { data, error } = await supabase.rpc("controllo_conteggi", { p_company: companyId, p_tipo: tipo, p_da: da, p_a: a, p_per: per, p_solo_di: soloDi }).abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as unknown as T[];
    },
  });
}

interface Giro { coda: string[]; voci: ReadonlyMap<string, Arretrato>; fatti: string[]; saltati: string[]; corrente: string | null }

/**
 * Il giro guidato: una coda fissata alla partenza (filtri e ordine di quel momento), scorsa un documento alla volta. Un
 * documento è verificato quando non è più fra gli arretrati, chiunque l'abbia controllato; saltato resta arretrato.
 */
export function useSmaltimento(voci: readonly Arretrato[] | undefined, onGiaFatto?: () => void) {
  const [giro, setGiro] = useState<Giro | null>(null);
  const vivi = useMemo(() => new Set((voci ?? []).map((v) => v.id)), [voci]);
  const resta = useCallback((g: Giro) => g.coda.filter((id) => vivi.has(id) && !g.fatti.includes(id)), [vivi]);
  /** Il primo dopo quello aperto, poi da capo; i saltati non si ripropongono finché non lo si chiede. */
  const prossimo = useCallback((g: Giro) => {
    const dopo = g.corrente ? g.coda.indexOf(g.corrente) : -1, aperti = resta(g).filter((id) => id !== g.corrente && !g.saltati.includes(id));
    return aperti.find((id) => g.coda.indexOf(id) > dopo) ?? aperti[0] ?? null;
  }, [resta]);
  const avvia = (ids: string[]) => setGiro(ids.length ? { coda: ids, voci: new Map((voci ?? []).map((v) => [v.id, v])), fatti: [], saltati: [], corrente: ids[0] } : null);
  const fatto = (id: string) => setGiro((g) => { if (!g || g.corrente !== id) return g; const n = { ...g, fatti: [...g.fatti, id] }; return { ...n, corrente: prossimo(n) }; });
  const salta = () => setGiro((g) => { if (!g?.corrente) return g; const n = { ...g, saltati: [...g.saltati, g.corrente] }; return { ...n, corrente: prossimo(n) }; });
  const interrompi = () => setGiro((g) => (g ? { ...g, corrente: null } : g));
  /** Riparte dal primo rimasto, saltati compresi. */
  const riprendi = () => setGiro((g) => { if (!g) return g; const n: Giro = { ...g, saltati: [], corrente: null }; const primo = resta(n)[0] ?? null; return primo ? { ...n, corrente: primo } : null; });
  const chiudi = () => setGiro(null);
  const avvisa = useRef(onGiaFatto);
  useEffect(() => { avvisa.current = onGiaFatto; });
  // Un collega ha controllato proprio quello aperto: si passa avanti, non lo si ricontrolla. Si aspetta un momento, perché
  // dopo una conferma nostra l'elenco può rileggersi prima che il documento dica «fatto».
  const sparito = !!voci && !!giro?.corrente && !vivi.has(giro.corrente) && !giro.fatti.includes(giro.corrente);
  useEffect(() => {
    if (!sparito) return;
    const attesa = setTimeout(() => { avvisa.current?.(); setGiro((g) => (g ? { ...g, corrente: prossimo(g) } : g)); }, 1500);
    return () => clearTimeout(attesa);
  }, [sparito, prossimo]);
  const rimasti = giro ? resta(giro).length : 0;
  return {
    corrente: giro?.corrente ?? null, /** Com'era alla partenza: resta anche mentre l'elenco si rilegge. */ voce: giro?.corrente ? giro.voci.get(giro.corrente) ?? null : null, successivo: giro ? prossimo(giro) : null, avviato: rimasti > 0, saltati: giro ? giro.saltati.filter((id) => vivi.has(id)).length : 0,
    totale: giro?.coda.length ?? 0, verificati: giro ? giro.coda.length - rimasti : 0, rimasti, avvia, fatto, salta, interrompi, riprendi, chiudi,
  };
}
