import { useState } from "react";
import { OdaPaymentsDialog, type SpesaFornitura } from "./OdaPaymentsDialog";
/**
 * Cosa e' successo a questo ordine dopo la merce: il costo e la fattura.
 *
 * Il legame ordine -> costo -> fattura esiste sul database (company_costs
 * .purchase_order_id, fatture_ricevute.purchase_order_id) ma non si vedeva da
 * nessuna parte, quindi in pratica non serviva a niente. Qui si legge in tre
 * righe se la fornitura e' stata contabilizzata, se e' arrivata la fattura e
 * se la fattura combacia con l'ordine.
 */
import { useQuery } from "@tanstack/react-query";
import { Wallet, FileText, AlertTriangle, CheckCircle2, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QuoteCard } from "@/components/marketing/preventivi/ui/builderUI";
import { documentiDb } from "@/lib/ddt/documentiPersistenti";
import { formatCurrency } from "@/lib/formatters";
import { etichettaMetodoCosto } from "@/lib/costi/metodiPagamento";
import { consegnatoFatturatoOda, contabilitaOda, quantitaFornitura, type RataOda, type RigaOdaConsegna } from "@/lib/orders/odaContabilita";
import { lordoQuotaRicezione } from "@/lib/orders/quoteRicezioniOda";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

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

const dataIt = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

export function OdaAccountingCard({
  odaId,
  totaleOrdine,
  stato,
  righe,
}: {
  odaId: string;
  totaleOrdine: number;
  stato: string;
  /** Le righe dell'ordine, per il confronto fra arrivato e fatturato. */
  righe?: RigaOdaConsegna[];
}) {
  const t = useT();
  const [pagamentiAperti, setPagamentiAperti] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({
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
    enabled: !!odaId && stato !== "bozza" && stato !== "annullato",
  });

  // Sulle bozze non c'e' niente da contabilizzare: mostrare due righe vuote
  // sarebbe solo rumore.
  if (stato === "bozza" || stato === "annullato") return null;

  if (isLoading) return <QuoteCard title={t("Contabilità")} icon={<Wallet className="h-4 w-4"/>}><p role="status" className="text-sm text-slate-500">{t("Caricamento dati contabili…")}</p></QuoteCard>;
  if (isError) return <QuoteCard title={t("Contabilità")} icon={<Wallet className="h-4 w-4"/>}><p role="alert" className="text-sm text-red-700">{t("Dati contabili non disponibili. Non è possibile verificare costi e fatture.")}</p><Button size="sm" variant="outline" className="mt-3" onClick={()=>void refetch()}>{t("Riprova")}</Button></QuoteCard>;

  const costi = data?.costi ?? [];
  const fatture = data?.fatture ?? [];
  const totaleCosti = costi.reduce((s, c) => s + Number(c.amount || 0), 0);
  const nonPagati = costi.filter((c) => !c.is_paid).length;
  const conto = contabilitaOda(totaleOrdine, fatture, data?.rate ?? []);
  const arrivo = righe?.length ? consegnatoFatturatoOda(righe, conto.fatturato) : null;
  const quantita = quantitaFornitura(righe ?? []);
  const spese: SpesaFornitura[] = costi.map(c => ({ id: c.id, quota: c.quota }));

  return (
    <>
    {pagamentiAperti && <OdaPaymentsDialog odaId={odaId} spese={spese} onClose={() => setPagamentiAperti(false)} />}
    <QuoteCard title={t("Contabilità")} icon={<Wallet className="h-4 w-4" />}>
      <div className="space-y-2.5 text-sm">
        {data?.daVerificare && <div role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {data.documentiDaVerificare.some(d => d.iva) && <p>{t("La quota IVA di una fattura non è determinabile dai dati disponibili. Apri il documento e controlla aliquote e ripartizione tra ordini.")}</p>}
          {data.documentiDaVerificare.some(d => d.rettifica) && <p>{t("La valorizzazione o le quantità di una ricezione richiedono verifica. Apri la fattura e controlla il collegamento al DDT e le quantità.")}</p>}
          <ul className="mt-2 space-y-1">
            {data.documentiDaVerificare.map(d => <li key={d.id}><a className="font-medium underline underline-offset-2" href={`/azienda/documenti/fatture-ricevute?fattura=${encodeURIComponent(d.id)}`}>{d.numero ? t("Apri fattura {numero}", { numero: d.numero }) : t("Apri fattura ricevuta")}</a></li>)}
          </ul>
        </div>}
        {quantita.righe > 0 && <div className="rounded-lg border bg-muted/20 p-3" aria-label={t("Quantità della fornitura")}>
          <p className="font-medium">{quantita.completa ? t("Quantità complete") : t("{complete} di {righe} righe complete", { complete: quantita.complete, righe: quantita.righe })}</p>
          {quantita.unita.map(q => <p key={q.um} className="mt-1 text-xs text-muted-foreground">
            {t("{ordinate} {um} ordinati · {ricevute} ricevuti · {residue} da ricevere", { ordinate: q.ordinate.toLocaleString(intlCampo(), { useGrouping: true }), um: q.um, ricevute: q.ricevute.toLocaleString(intlCampo(), { useGrouping: true }), residue: q.residue.toLocaleString(intlCampo(), { useGrouping: true }) })}
          </p>)}
        </div>}
        <div className="flex items-start justify-between gap-3">
          <span className="text-slate-500">{t("Costo registrato")}</span>
          {data?.daVerificare ? (
            <span className="text-right text-amber-700 text-xs">{t("Da verificare")}</span>
          ) : costi.length > 0 ? (
            <button type="button" onClick={()=>setPagamentiAperti(true)} className="text-right group">
              <span className="font-semibold text-slate-900 group-hover:text-orange-600 inline-flex items-center gap-1">
                <ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100" aria-hidden="true" />
                {formatCurrency(totaleCosti)}
              </span>
              <span className="block text-[11px] text-slate-500">
                {nonPagati > 0 ? t("{n} da pagare", { n: nonPagati }) : t("pagato")}
              </span>
            </button>
          ) : fatture.length > 0 ? (
            <span className="text-right text-slate-400 text-xs">{t("Non ancora contabilizzata")}</span>
          ) : (
            <span className="text-right text-slate-400 text-xs max-w-[60%]">
              {t("Nessuno: l'ordine è ancora un impegno finché non si registra un costo o una fattura")}
            </span>
          )}
        </div>

        <div className="flex items-start justify-between gap-3">
          <span className="text-slate-500">{t("Fatturato IVA compresa")}</span>
          {data?.daVerificare ? (
            <span className="text-right text-amber-700 text-xs">{t("Da verificare")}</span>
          ) : fatture.length > 0 ? (
            <button type="button" disabled={!costi.length} onClick={()=>setPagamentiAperti(true)} className="text-right group">
              <span className="font-semibold text-slate-900 group-hover:text-orange-600 inline-flex items-center gap-1">
                <ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100" aria-hidden="true" />
                {formatCurrency(conto.fatturato)}
              </span>
              <span className="block text-[11px] text-slate-500">
                {fatture.length === 1
                  ? t("n. {numero} del {data}", { numero: fatture[0].numero_fattura ?? "—", data: dataIt(fatture[0].data_fattura) })
                  : t("{n} documenti", { n: fatture.length })}
              </span>
            </button>
          ) : (
            <span className="text-right text-slate-400 text-xs">{t("Non ancora arrivata")}</span>
          )}
        </div>

        {!data?.daVerificare && costi.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="w-full h-8"
            onClick={() => setPagamentiAperti(true)}
          >
            <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
            {t("Pagamenti e residuo")}
          </Button>
        )}

        {!data?.daVerificare && costi.length>1 && <p className="text-xs text-muted-foreground">{t("{n} spese collegate: apri il riepilogo per scegliere la fattura e vedere tutti i residui.", { n: costi.length })}</p>}

        {!data?.daVerificare && conto.prossima && (
          <div className="flex items-start justify-between gap-3">
            <span className="text-slate-500">{t("Prossima uscita")}</span>
            <span className="text-right">
              <span className="font-semibold text-slate-900">{formatCurrency(conto.prossima.importo)}</span>
              <span className="block text-[11px] text-slate-500">
                {[
                  conto.prossima.scadenza ? t("il {data}", { data: dataIt(conto.prossima.scadenza) }) : t("senza data"),
                  etichettaMetodoCosto(conto.prossima.rate[0]?.metodo),
                  conto.rateAperte.length > 1 ? t("{n} rate da pagare", { n: conto.rateAperte.length }) : null,
                ].filter(Boolean).join(" · ")}
              </span>
            </span>
          </div>
        )}

        {arrivo && (arrivo.consegnato > 0 || arrivo.righeSenzaPrezzo > 0) && (
          <div className="flex items-start justify-between gap-3">
            <span className="text-slate-500">{t("Ricevuto ai prezzi dell’ODA")}</span>
            <span className="text-right">
              <span className="font-semibold text-slate-900">{arrivo.consegnato > 0 ? formatCurrency(arrivo.consegnato) : t("Da valorizzare")}</span>
              <span className="block text-[11px] text-slate-500">
                {t("IVA compresa · le differenze di prezzo non indicano merce mancante")}
                {arrivo.righeSenzaPrezzo > 0 ? ` · ${t(arrivo.righeSenzaPrezzo === 1 ? "{n} riga senza prezzo" : "{n} righe senza prezzo", { n: arrivo.righeSenzaPrezzo })}` : ""}
              </span>
            </span>
          </div>
        )}

        {!data?.daVerificare && conto.stato === "eccede" && (
          <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 mt-0.5" />
            <span>
              {t("Fatturati")} <strong>{formatCurrency(conto.eccedenza)}</strong> {t("in più dell'ordine ({totale}), IVA compresa.", { totale: formatCurrency(totaleOrdine) })}{quantita.completa ? t(" Le quantità sono complete: controlla prezzi ed eventuali spese aggiuntive.") : t(" Controlla prezzi e quantità separatamente.")}
            </span>
          </div>
        )}
        {!data?.daVerificare && conto.stato === "parziale" && (
          <p className="flex items-start gap-1.5 text-xs text-slate-600">
            <FileText className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
            <span>
              {t("Restano da fatturare")} <strong>{formatCurrency(conto.residuo)}</strong> {t("su {totale}: un acconto, una consegna parziale o fatture ancora da arrivare.", { totale: formatCurrency(totaleOrdine) })}
            </span>
          </p>
        )}
        {!data?.daVerificare && conto.stato === "combacia" && (
          <p className="flex items-center gap-1.5 text-xs text-emerald-600 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5" /> {t("Fatture e ordine combaciano")}
          </p>
        )}

        {!data?.daVerificare && costi.length === 0 && fatture.length === 0 && !!righe?.length && quantita.unita.every(q => q.ricevute === 0) && (
          <p className="flex items-start gap-1.5 text-[11px] text-slate-400 pt-1">
            <FileText className="h-3 w-3 shrink-0 mt-0.5" />
            {t("Finché non arrivano merce e fattura, questo ordine è un impegno: non pesa ancora sui costi né sulla cassa.")}
          </p>
        )}
      </div>
    </QuoteCard>
    </>
  );
}
