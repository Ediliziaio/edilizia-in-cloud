import { useQuery } from "@tanstack/react-query";
import { documentiDb } from "@/lib/ddt/documentiPersistenti";
import type { RataOda } from "@/lib/orders/odaContabilita";
import { lordoQuotaRicezione } from "@/lib/orders/quoteRicezioniOda";

interface Costo {
  id: string;
  amount: number | string;
  is_paid: boolean | null;
  due_date: string | null;
  paid_date: string | null;
  quota?: number;
}

interface Fattura {
  id: string;
  numero_fattura: string | null;
  data_fattura: string | null;
  totale_documento: number | string | null;
  stato: string | null;
  tipo_documento: string | null;
  company_cost_id: string | null;
  imponibile_totale: number | string | null;
  righe?: unknown;
}

/** Costi, fatture e rate di un ordine: la leggono la scheda Contabilità e la fascia in testa alla pagina. */
export function useContabilitaOda(odaId: string, stato: string, abilitata = true) {
  return useQuery({
    queryKey: ["oda-contabilita", odaId],
    queryFn: async () => {
      const [costiRes, fattureRes, quoteRes, ricezioniRes] = await Promise.all([
        documentiDb
          .from("company_costs")
          .select("id, amount, is_paid, due_date, paid_date")
          .eq("purchase_order_id", odaId)
          .is("annullato_il", null),
        documentiDb
          .from("fatture_ricevute")
          .select("id, numero_fattura, data_fattura, totale_documento, stato, tipo_documento, company_cost_id, imponibile_totale")
          .eq("purchase_order_id", odaId),
        // Le fatture divise tra più ordini: qui conta solo la quota di questo.
        documentiDb
          .from("fattura_ricevuta_ordini")
          .select("importo, fattura:fatture_ricevute(id, numero_fattura, data_fattura, totale_documento, imponibile_totale, stato, tipo_documento, company_cost_id, righe)")
          .eq("purchase_order_id", odaId),
        documentiDb.rpc("oda_fatture_ricezioni_riepilogo", { p_oda: odaId }),
      ]);
      // Un errore di lettura NON deve diventare "nessun costo registrato":
      // la card affermerebbe con sicurezza il contrario del vero.
      if (costiRes.error) throw costiRes.error;
      if (fattureRes.error) throw fattureRes.error;
      if (quoteRes.error) throw quoteRes.error;
      if (ricezioniRes.error) throw ricezioniRes.error;
      if (!Array.isArray(ricezioniRes.data)) throw new Error("Riepilogo fatture non disponibile");
      const idsRicezioni = new Set<string>();
      for (const q of ricezioniRes.data) {
        if (!q || typeof q.fattura_id !== "string" || !q.fattura_id || idsRicezioni.has(q.fattura_id) || q.imponibile == null || !Number.isFinite(Number(q.imponibile)) || Number(q.imponibile) < 0 || typeof q.da_verificare !== "boolean") throw new Error("Riepilogo fatture non valido");
        idsRicezioni.add(q.fattura_id);
      }
      const quoteRaw = ((quoteRes.data ?? []) as Array<{
        importo: number | string;
        fattura: Fattura | null;
      }>).filter((q) => q.fattura && !['annullata', 'scartata', 'rifiutata'].includes(q.fattura.stato ?? ''));
      const quote: Array<Fattura & { quota: number }> = [];
      let daVerificare = false;
      const documentiDaVerificare = new Map<string, { id: string; numero: string | null; iva: boolean; rettifica: boolean }>();
      const segnalaDocumento = (fattura: Fattura, iva: boolean, rettifica: boolean) => {
        const precedente = documentiDaVerificare.get(fattura.id);
        documentiDaVerificare.set(fattura.id, { id: fattura.id, numero: fattura.numero_fattura, iva: iva || !!precedente?.iva, rettifica: rettifica || !!precedente?.rettifica });
      };
      for (const q of quoteRaw) {
        const fattura = q.fattura!;
        const netto = Number(q.importo);
        const base = fattura.imponibile_totale == null ? null : Math.abs(Number(fattura.imponibile_totale));
        const lordo = lordoQuotaRicezione(netto, base, fattura.totale_documento == null ? null : Math.abs(Number(fattura.totale_documento)), fattura.righe);
        if (lordo == null) { daVerificare = true; segnalaDocumento(fattura, true, false); continue; }
        quote.push({ ...fattura, quota: netto / base!, imponibile_totale: netto, totale_documento: lordo });
      }
      // Anche una quota non valorizzabile ha precedenza sul collegamento in
      // testata: non mostrare l'intero documento come se appartenesse all'ODA.
      const idsQuote = new Set(quoteRaw.map((q) => q.fattura!.id));
      const giaPresenti = new Set([...((fattureRes.data ?? []) as Fattura[]).map((f) => f.id), ...idsQuote]);
      const attribuzioni = (ricezioniRes.data as Array<{ fattura_id: string; imponibile: number | string; da_verificare: boolean }>).filter((q) => !giaPresenti.has(q.fattura_id));
      const indirette: Array<Fattura & { quota: number }> = [];
      if (attribuzioni.length) {
        const res = await documentiDb.from("fatture_ricevute").select("id, numero_fattura, data_fattura, totale_documento, stato, tipo_documento, company_cost_id, imponibile_totale, righe").in("id", attribuzioni.map((q) => q.fattura_id));
        if (res.error) throw res.error;
        const documenti = (res.data ?? []) as Fattura[];
        if (documenti.length !== new Set(attribuzioni.map((q) => q.fattura_id)).size) throw new Error("Fatture collegate non disponibili");
        for (const q of attribuzioni) {
          const fattura = documenti.find((f) => f.id === q.fattura_id)!;
          const netto = Number(q.imponibile);
          const base = fattura.imponibile_totale == null ? null : Math.abs(Number(fattura.imponibile_totale));
          const lordo = lordoQuotaRicezione(netto, base, fattura.totale_documento == null ? null : Math.abs(Number(fattura.totale_documento)), fattura.righe);
          if (q.da_verificare || lordo == null) { daVerificare = true; segnalaDocumento(fattura, lordo == null, q.da_verificare); continue; }
          indirette.push({ ...fattura, imponibile_totale: netto, totale_documento: lordo, quota: netto / base! });
        }
      }
      const quoteAttribuite = [...quote, ...indirette];
      const costi = ((costiRes.data ?? []) as Costo[]).map((c) => {
        const collegate = quoteAttribuite.filter(q => q.company_cost_id === c.id);
        const documentoIntero = ((fattureRes.data ?? []) as Fattura[]).some(f => f.company_cost_id === c.id && !idsQuote.has(f.id) && !['annullata', 'scartata', 'rifiutata'].includes(f.stato ?? ''));
        if (!collegate.length || documentoIntero) return c;
        const quota = Math.min(1, collegate.reduce((somma, q) => somma + q.quota, 0));
        return { ...c, quota, amount: Number(c.amount) * quota };
      });
      const quoteMancanti = quoteAttribuite.filter(q => q.company_cost_id && !costi.some(c => c.id === q.company_cost_id));
      if (quoteMancanti.length) {
        const res = await documentiDb.from('company_costs')
          .select('id, amount, is_paid, due_date, paid_date').is('annullato_il', null)
          .in('id', [...new Set(quoteMancanti.map(q => q.company_cost_id))]);
        if (res.error) throw res.error;
        for (const c of (res.data ?? []) as Costo[]) {
          const quota = Math.min(1, quoteMancanti.filter(q => q.company_cost_id === c.id).reduce((s, q) => s + q.quota, 0));
          costi.push({ ...c, quota, amount: Number(c.amount) * quota });
        }
      }
      // Le scadenze vere (RiBa, acconto e saldo) stanno nelle rate dei costi.
      let rate: RataOda[] = [];
      if (costi.length > 0) {
        const rateRes = await documentiDb
          .from("rate_fornitori")
          .select("company_cost_id, numero, scadenza, importo, metodo, stato")
          .in("company_cost_id", costi.map((c) => c.id));
        if (rateRes.error) throw rateRes.error;
        rate = ((rateRes.data ?? []) as (RataOda & { company_cost_id: string })[]).map(r => ({
          ...r, importo: Number(r.importo) * (costi.find(c => c.id === r.company_cost_id)?.quota ?? 1),
        }));
      }
      return {
        costi,
        // Se un documento storico compare in entrambi i collegamenti, la
        // ripartizione esplicita prevale sul totale dell'intera fattura.
        fatture: [...new Map([...indirette, ...((fattureRes.data ?? []) as Fattura[]).filter(f => !idsQuote.has(f.id)), ...quote]
          .filter(f => !['annullata', 'scartata', 'rifiutata'].includes(f.stato ?? ''))
          .map(f => [f.id, f])).values()],
        rate,
        daVerificare,
        documentiDaVerificare: [...documentiDaVerificare.values()],
      };
    },
    enabled: abilitata && !!odaId && stato !== "bozza" && stato !== "annullato",
  });
}
