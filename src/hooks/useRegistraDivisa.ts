import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { allineaFattureInCloud } from "@/hooks/usePrimaNota";
import { quotePerServer, type Quota } from "@/lib/primaNota/quoteMovimento";
import { haOperazionePendente, OperazioneGiaRegistrata, preparaChiaveOperazione, recuperaOperazionePendente } from "@/lib/fatturazione/richiestaIncasso";
import { useLedgerAuthorization } from "@/hooks/useLedgerAuthorization";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface TestataDivisa {
  direction: "entrata" | "uscita";
  data: string;
  importo: number;
  descrizione: string;
  metodo?: string;
  riferimento?: string;
  account_label?: string;
  bank_account_id?: string | null;
  conto_liquidita_id?: string | null;
  note?: string;
  attachment_url?: string;
  attachment_name?: string;
}

/**
 * Registra un movimento diviso in quote: tutto o niente, nel database (prima_nota_registra_divisa).
 * Dopo, le fatture importate da Fatture in Cloud si allineano una per una, come fa l'incasso singolo.
 */
export function useRegistraDivisa(companyId: string | undefined, attore: string, transazione?: string) {
  const t = useT();
  const queryClient = useQueryClient();
  const ledger = useLedgerAuthorization();
  const scopedLedger = !transazione && ledger.scoped;
  const contesto = ["prima-nota-divisa", attore, companyId ?? "", transazione ?? ""];
  const verificaRichiesta = (p_richiesta: string) => scopedLedger
    ? supabase.rpc("authorization_ledger_recover_split" as never, { p_company: companyId, p_richiesta } as never)
    : supabase.rpc("recupera_prima_nota_divisa" as never, {
      p_company: companyId, p_tx: transazione ?? null, p_richiesta,
    } as never);
  const mutazione = useMutation({
    mutationFn: async (operazione: { testata: TestataDivisa; quote: Quota[] } | { recupera: true }) => {
      if (!companyId) throw new Error("Azienda non disponibile.");
      if (!transazione && !ledger.create) throw new Error(t("Non hai il permesso di consultare questa sezione."));
      if ("recupera" in operazione) {
        return { recupero: await recuperaOperazionePendente(contesto, verificaRichiesta) } as const;
      }
      const { testata, quote } = operazione;
      const p_quote = quotePerServer(quote);
      let pendente;
      try {
        pendente = await preparaChiaveOperazione(contesto, { testata, quote: p_quote }, verificaRichiesta);
      } catch (error) {
        if (error instanceof OperazioneGiaRegistrata) return { recupero: "registrato" } as const;
        throw error;
      }
      const argomenti = { p_company: companyId, p_testata: testata, p_quote, p_richiesta: pendente.id };
      const { data, error } = transazione
        ? await supabase.rpc("banca_registra_divisa" as never, { ...argomenti, p_tx: transazione } as never)
        : await supabase.rpc((scopedLedger ? "authorization_ledger_split" : "prima_nota_registra_divisa") as never, argomenti as never);
      if (error) throw error;
      const ricevuta = data as { gruppo_id?: string; gia_registrato?: boolean } | null;
      if (!ricevuta?.gruppo_id) throw new Error("Ricevuta del movimento diviso mancante. Verifica la registrazione precedente.");
      pendente.completa();
      const daAllineare = quote.flatMap(q => (q.tipo === "invoice" ? [q] : []));
      // Un replay potrebbe arrivare dopo l'allineamento già eseguito dal primo invio.
      if (ricevuta.gia_registrato) return { gruppo: ricevuta.gruppo_id, giaRegistrato: true, quote: quote.length, nonAllineate: daAllineare.length } as const;
      const esiti = await Promise.all(daAllineare.map(q => allineaFattureInCloud(
        q.documento.id, Number(q.importo), testata.data).catch(() => "non_allineata" as const)));
      return { gruppo: ricevuta.gruppo_id, giaRegistrato: false, quote: quote.length, nonAllineate: esiti.filter(e => e === "non_allineata").length } as const;
    },
    onSuccess: r => {
      if ("recupero" in r) {
        toast.info(r.recupero === "registrato" ? "Il movimento precedente risulta registrato. Verifica le quote in Prima Nota." : "Il movimento precedente non è stato registrato. Puoi inviare le quote.");
      } else if (r.giaRegistrato) {
        toast.info("Il movimento era già stato registrato.", r.nonAllineate ? { description: "Verifica l’allineamento delle fatture collegate a Fatture in Cloud." } : undefined);
      } else {
        toast.success(`Movimento registrato in ${r.quote} ${r.quote === 1 ? "quota" : "quote"}`,
          r.nonAllineate ? { description: `${r.nonAllineate} fatture di Fatture in Cloud vanno segnate anche lì.` } : undefined);
      }
      refreshFinancialQueries(queryClient);
      for (const k of [queryKeys.primaNota.all, queryKeys.invoices.all, queryKeys.scadenzario.all, queryKeys.cashflow.summary(companyId), queryKeys.cashflow.scadenze(companyId)]) {
        void queryClient.invalidateQueries({ queryKey: k });
      }
      void queryClient.invalidateQueries({ queryKey: ["prima-nota-documenti-aperti", companyId] });
      void queryClient.invalidateQueries({ queryKey: ["prima-nota-dipendenti", companyId] });
      void queryClient.invalidateQueries({ queryKey: ["bank-candidati"] });
      void queryClient.invalidateQueries({ queryKey: ["bank-workspace"] });
      void queryClient.invalidateQueries({ queryKey: ["fatture-ricevute"] });
      void queryClient.invalidateQueries({ queryKey: ["fatture-ricevute-pagamento"] });
    },
    onError: (e: Error) => toast.error("Errore nella registrazione del movimento", { description: e.message, duration: 12000 }),
  });
  return { ...mutazione, pendente: haOperazionePendente(contesto) };
}
