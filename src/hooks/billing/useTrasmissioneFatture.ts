import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { storniSdi } from "@/lib/fatturazione/storniSdi";
import type { StornoSdi } from "@/lib/fatturazione/sdiCassetto";
import type { FatturaCommessa } from "@/lib/orders/fattureCommessa";

type Invio = { id: string; sdi_id_trasmissione: string | null; trasmissione: string | null; updated_at: string | null; storno_sdi?: StornoSdi };
const LOTTO = 100;

/**
 * L'invio allo SDI delle fatture della commessa (22/12/2026). La funzione che legge i documenti
 * restituisce `sdi_stato` ma non l'identificativo della trasmissione: senza, una fattura appena
 * partita sembrerebbe «da inviare». Se la lettura non riesce i documenti restano com'erano e la
 * tabella dice «Emessa», non uno stato inventato.
 */
export function useTrasmissioneFatture(companyId: string | undefined, ordineId: string | undefined, documenti: FatturaCommessa[], attivo: boolean): FatturaCommessa[] {
  const ids = documenti.filter((d) => d.origine !== "importata").map((d) => d.id).sort();
  const conNote = documenti.some((d) => d.tipo === "nota_credito" || d.stato === "stornata" || (d.stornato ?? 0) > 0);
  const { data } = useQuery({
    queryKey: ["ordine-fatture", ordineId, companyId, "trasmissione", ids, conNote],
    enabled: attivo && !!companyId && !!ordineId && ids.length > 0,
    refetchInterval: 30_000,
    queryFn: async () => {
      const lotti = Array.from({ length: Math.ceil(ids.length / LOTTO) }, (_, i) => ids.slice(i * LOTTO, (i + 1) * LOTTO));
      const esiti = await Promise.all(lotti.map((lotto) => supabase.from("documenti_fiscali")
        .select("id, sdi_id_trasmissione, trasmissione, updated_at").eq("company_id", companyId!).in("id", lotto)));
      const errore = esiti.find((e) => e.error)?.error;
      if (errore) throw errore;
      const invii = esiti.flatMap((e) => (e.data ?? []) as Invio[]);
      // Solo se fra i documenti c'è una nota di credito: senza, non c'è niente di stornato.
      if (!conNote) return invii;
      const storni = await storniSdi(companyId!, ids);
      return invii.map((i) => ({ ...i, storno_sdi: storni.get(i.id) }));
    },
  });
  return useMemo(() => {
    if (!data?.length) return documenti;
    const perId = new Map(data.map((r) => [r.id, r]));
    return documenti.map((d) => {
      const invio = d.origine === "importata" ? undefined : perId.get(d.id);
      return invio ? { ...d, ...invio, trasmissione_letta: true } : d;
    });
  }, [data, documenti]);
}
