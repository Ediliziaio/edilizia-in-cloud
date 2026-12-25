import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { incassatoNelMese, type Pagamento } from "@/components/admin/settings/contiServizi";

/** Il mese scorso fino allo stesso giorno e alla stessa ora: un mese a metà non si confronta con uno intero. */
export function stessoPeriodoMeseScorso(oggi = new Date()) {
  const inizioMese = new Date(oggi.getFullYear(), oggi.getMonth(), 1);
  const dal = new Date(oggi.getFullYear(), oggi.getMonth() - 1, 1);
  const pari = new Date(oggi.getFullYear(), oggi.getMonth() - 1, oggi.getDate(), oggi.getHours(), oggi.getMinutes(), oggi.getSeconds());
  // Il 31 marzo si confronta con tutto febbraio, non col 3 marzo.
  return { dal, al: pari < inizioMese ? pari : new Date(inizioMese.getTime() - 1) };
}

const giorno = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** «+12%» rispetto a prima; niente se manca uno dei due numeri o se prima era zero (non c'è percentuale). */
export function variazioneSu(ora: number | null | undefined, prima: number | null | undefined) {
  if (ora == null || !prima) return undefined;
  const pct = Math.round(((ora - prima) / Math.abs(prima)) * 100);
  return { testo: pct === 0 ? "=" : `${pct > 0 ? "+" : ""}${pct.toLocaleString("it-IT")}%`, su: pct >= 0 };
}

/** I canali del mese scorso (servizi, add-on, render e AI) alla stessa data. Una fonte che non risponde resta vuota. */
export function useConfrontoRicavi(enabled: boolean) {
  return useQuery({
    queryKey: ["admin-fatturato-snapshot", "mese-scorso"],
    enabled,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { dal, al } = stessoPeriodoMeseScorso();
      const [servizi, extra] = await Promise.all([
        supabase.from("aedix_service_payments" as never).select("importo,data").gte("data" as never, giorno(dal)).lte("data" as never, giorno(al)).limit(5000),
        supabase.rpc("get_extra_services_economics" as never, { _from: dal.toISOString(), _to: al.toISOString() } as never),
      ]);
      const voci = extra.error ? null : ((extra.data as unknown as { servizi?: { key: string; revenue: number | null }[] } | null)?.servizi ?? []);
      const ricavoDi = (chiavi: string[]) => voci && voci.filter((x) => chiavi.includes(x.key)).reduce((t, x) => t + (Number(x.revenue) || 0), 0);
      return {
        al,
        servizi: servizi.error ? null : incassatoNelMese((servizi.data ?? []) as unknown as Pagamento[], giorno(dal).slice(0, 7)),
        addon: ricavoDi(["sms", "whatsapp", "email"]),
        renderAi: ricavoDi(["render", "ai"]),
      };
    },
  });
}

/** Quanto resta da incassare dagli abbonamenti, omaggi esclusi (importi in centesimi). */
export function useDaIncassare(enabled: boolean) {
  return useQuery({
    queryKey: ["admin-insoluti", "totale"],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("v_insoluti" as never).select("importo_dovuto,in_omaggio");
      if (error) throw error;
      const righe = ((data ?? []) as unknown as { importo_dovuto: number | null; in_omaggio: boolean | null }[]).filter((r) => !r.in_omaggio);
      return { cents: righe.reduce((t, r) => t + (Number(r.importo_dovuto) || 0), 0), aziende: righe.length };
    },
  });
}
