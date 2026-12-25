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
import { useContabilitaOda } from "@/hooks/useContabilitaOda";
import { Wallet, FileText, AlertTriangle, CheckCircle2, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QuoteCard } from "@/components/marketing/preventivi/ui/builderUI";
import { formatCurrency } from "@/lib/formatters";
import { etichettaMetodoCosto } from "@/lib/costi/metodiPagamento";
import { consegnatoFatturatoOda, contabilitaOda, quantitaFornitura, type RigaOdaConsegna } from "@/lib/orders/odaContabilita";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const dataIt = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

export function OdaAccountingCard({
  odaId,
  totaleOrdine,
  stato,
  righe,
  mostraQuantita = true,
}: {
  odaId: string;
  totaleOrdine: number;
  stato: string;
  /** Le righe dell'ordine, per il confronto fra arrivato e fatturato. */
  righe?: RigaOdaConsegna[];
  /** Falso dove le quantità sono già scritte in testa alla pagina. */
  mostraQuantita?: boolean;
}) {
  const t = useT();
  const [pagamentiAperti, setPagamentiAperti] = useState(false);
  const { data, isLoading, isError, refetch } = useContabilitaOda(odaId, stato);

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
        {data?.daVerificare && <div role="status" className="rounded-md border border-orange-200 bg-card p-3 text-xs">
          {data.documentiDaVerificare.some(d => d.iva) && <p>{t("La quota IVA di una fattura non è determinabile dai dati disponibili. Apri il documento e controlla aliquote e ripartizione tra ordini.")}</p>}
          {data.documentiDaVerificare.some(d => d.rettifica) && <p>{t("La valorizzazione o le quantità di una ricezione richiedono verifica. Apri la fattura e controlla il collegamento alla bolla e le quantità.")}</p>}
          <ul className="mt-2 space-y-1">
            {data.documentiDaVerificare.map(d => <li key={d.id}><a className="font-medium underline underline-offset-2" href={`/azienda/documenti/fatture-ricevute?fattura=${encodeURIComponent(d.id)}`}>{d.numero ? t("Apri fattura {numero}", { numero: d.numero }) : t("Apri fattura ricevuta")}</a></li>)}
          </ul>
        </div>}
        {mostraQuantita && quantita.righe > 0 && <div className="rounded-lg border bg-muted/20 p-3" aria-label={t("Quantità della fornitura")}>
          <p className="font-medium">{quantita.completa ? t("Quantità complete") : t("{complete} di {righe} righe complete", { complete: quantita.complete, righe: quantita.righe })}</p>
          {quantita.unita.map(q => <p key={q.um} className="mt-1 text-xs text-muted-foreground">
            {t("{ordinate} {um} ordinati · {ricevute} ricevuti · {residue} da ricevere", { ordinate: q.ordinate.toLocaleString(intlCampo(), { useGrouping: true }), um: q.um, ricevute: q.ricevute.toLocaleString(intlCampo(), { useGrouping: true }), residue: q.residue.toLocaleString(intlCampo(), { useGrouping: true }) })}
          </p>)}
        </div>}
        <div className="flex items-start justify-between gap-3">
          <span className="text-slate-500">{t("Costo registrato")}</span>
          {data?.daVerificare ? (
            <span className="text-right text-orange-800 text-xs">{t("Da verificare")}</span>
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
            <span className="text-right text-orange-800 text-xs">{t("Da verificare")}</span>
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
            <CheckCircle2 className="h-3.5 w-3.5" />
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
          <div className="flex gap-2 rounded-md border border-orange-200 bg-card px-2.5 py-2 text-xs">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-orange-600 mt-0.5" />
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
