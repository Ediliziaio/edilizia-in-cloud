import { useQuery } from '@tanstack/react-query';
import { useEffectiveCompanyId } from '@/hooks/useEffectiveCompanyId';
import { documentiDb as db } from '@/lib/ddt/documentiPersistenti';
import { readAllOrderRows } from '@/lib/orders/listScope';
import { eNotaDiCredito } from '@/lib/fatturazione/noteDiCredito';
import { annullateNonRifatte, dettaglioAcquisti, totaliAcquisti, type OrdineImpegno, type CostoImpegno, type QuotaImpegno, type NotaImpegno } from '@/lib/orders/impegniAcquisti';

type QuotaDocumento = QuotaImpegno & {
  fattura: {
    id: string; numero_fattura: string | null; data_fattura: string | null;
    iva_totale: number | null; totale_documento: number | null; imponibile_totale: number | null; tipo_documento: string | null;
  } | null;
};

type OrdineDocumento = OrdineImpegno & { supplier_id:string|null; suppliers:{name:string|null;tipo?:string|null}|null; issue_date: string | null; oda_number: string | null };
export interface FontiImpegni {
  ordini: OrdineDocumento[];
  costi: CostoImpegno[];
  quote: QuotaDocumento[];
  documenti: (NotaImpegno & { tipo_documento: string | null; stato: string | null })[];
  altre: {company_cost_id: string; importo: number}[];
}

export function impegniDaFotografia(f: FontiImpegni) {
  const costi = f.costi.map(c => ({ ...c }));
  const note: NotaImpegno[] = [];
  collegaDocumenti(f.documenti, costi, note);
  return completaImpegni(f.ordini, costi, f.quote, note, f.altre.map(a => ({
    purchase_order_id: "", importo: a.importo,
    fattura: { stato: "contabilizzata", company_cost_id: a.company_cost_id },
  })));
}

/** Solo gli ODA della commessa aperta, paginati; nessuna lettura di tutte le aziende. */
export async function leggiImpegniAcquisti(companyId: string, orderId: string) {
  const ordini = await readAllOrderRows<OrdineDocumento>((from, to) => db.from('purchase_orders')
    .select('id,subtotal,issue_date,oda_number,supplier_id,suppliers(name,tipo)').eq('company_id', companyId).eq('order_id', orderId)
    .in('status', ['inviato', 'confermato', 'parziale', 'ricevuto']).order('id').range(from, to));
  const costi: CostoImpegno[] = [], quote: QuotaDocumento[] = [], note: NotaImpegno[] = [], quoteAltrove: QuotaImpegno[] = [];
  const propri = new Set(ordini.map(o => o.id));
  for (let i = 0; i < ordini.length; i += 100) {
    const ids = ordini.slice(i, i + 100).map(o => o.id);
    const [c, q] = await Promise.all([
      readAllOrderRows<CostoImpegno>((from, to) => db.from('company_costs').select('id,purchase_order_id,amount')
        .eq('company_id', companyId).is('annullato_il', null).in('purchase_order_id', ids).order('id').range(from, to)),
      readAllOrderRows<QuotaDocumento>((from, to) => db.from('fattura_ricevuta_ordini')
        .select('purchase_order_id,importo,fattura:fatture_ricevute!inner(id,numero_fattura,data_fattura,iva_totale,totale_documento,imponibile_totale,tipo_documento,stato,company_cost_id,costo:company_costs!fatture_ricevute_company_cost_id_fkey!inner(id))')
        .eq('company_id', companyId).is('fattura.costo.annullato_il', null).in('purchase_order_id', ids).order('id').range(from, to)),
    ]);
    costi.push(...c); quote.push(...q);
  }
  for (let i = 0; i < costi.length; i += 100) {
    const ids = costi.slice(i, i + 100).map(c => c.id);
    const [crediti, divise] = await Promise.all([
      // Note e fatture insieme: la data dice se una fattura annullata è stata rifatta.
      readAllOrderRows<NotaImpegno & { tipo_documento: string | null; stato: string | null }>((from, to) => db.from('fatture_ricevute')
        .select('company_cost_id,imponibile_totale,data_fattura,tipo_documento,stato').eq('company_id', companyId)
        .in('company_cost_id', ids)
        .order('id').range(from, to)),
      // Un costo già su un ordine la cui fattura è anche divisa a quote: servono tutte, pure
      // quelle di altre commesse, per non contare due volte lo stesso documento.
      readAllOrderRows<QuotaImpegno>((from, to) => db.from('fattura_ricevuta_ordini')
        .select('purchase_order_id,importo,fattura:fatture_ricevute!inner(stato,company_cost_id)')
        .eq('company_id', companyId).in('fattura.company_cost_id', ids).order('id').range(from, to)),
    ]);
    collegaDocumenti(crediti, costi, note);
    quoteAltrove.push(...divise.filter(q => !propri.has(q.purchase_order_id)));
  }
  return completaImpegni(ordini, costi, quote, note, quoteAltrove);
}

function collegaDocumenti(crediti: FontiImpegni["documenti"], costi: CostoImpegno[], note: NotaImpegno[]) {
  for (const f of crediti) {
    if (eNotaDiCredito(f.tipo_documento)) { note.push(f); continue; }
    const c = f.stato === 'contabilizzata' ? costi.find(x => x.id === f.company_cost_id) : undefined;
    if (c) (c.fatture ??= []).push({ data: f.data_fattura ?? null, imponibile: f.imponibile_totale });
  }
}

function completaImpegni(ordini: OrdineDocumento[], costi: CostoImpegno[], quote: QuotaDocumento[], note: NotaImpegno[], quoteAltrove: QuotaImpegno[]) {
  // Una fattura può coprire più ODA della stessa commessa. Conserva una sola
  // quota di commessa per documento, separata dai costi dei singoli ordini.
  const perFattura = new Map<string, number>();
  const perOrdine = new Map<string, NonNullable<QuotaDocumento["fattura"]>[]>();
  for (const q of quote) {
    const f = q.fattura;
    if (f?.stato !== "contabilizzata" || !f.company_cost_id) continue;
    perFattura.set(f.id, (perFattura.get(f.id) ?? 0) + Math.round(Number(q.importo) * 100));
    const lista = perOrdine.get(q.purchase_order_id) ?? [];
    lista.push(f);
    perOrdine.set(q.purchase_order_id, lista);
  }
  const dettaglio = dettaglioAcquisti(ordini, costi, [...quote, ...quoteAltrove], note).map(o => ({
    ...o,
    costiDiretti: costi.filter(c => c.purchase_order_id === o.id).map(c => c.id),
    fatture: (perOrdine.get(o.id) ?? []).map(f => ({
      id: f.id, numero: f.numero_fattura, data: f.data_fattura, tipo: f.tipo_documento,
      iva: f.iva_totale, imponibile: f.imponibile_totale, totale: f.totale_documento, quota: perFattura.get(f.id)! / 100,
    })),
  }));
  return {
    dettaglio, ...totaliAcquisti(dettaglio),
    annullate: annullateNonRifatte(ordini, costi, [...quote, ...quoteAltrove], note)
      .map(a => ({ ...a, numero: ordini.find(o => o.id === a.id)?.oda_number ?? null })),
    dateOrdini: ordini.flatMap(o => o.issue_date ? [o.issue_date] : []),
  };
}

export function useImpegniAcquisti(orderId: string, enabled: boolean, ambito?: string, foto?: ReturnType<typeof completaImpegni>) {
  const companyId = useEffectiveCompanyId();
  const q = useQuery({
    queryKey: ['commessa-impegni-acquisti', companyId, orderId, ...(ambito ? [ambito] : [])],
    enabled: enabled && !foto && !!companyId && !!orderId,
    staleTime: 60_000,
    queryFn: () => leggiImpegniAcquisti(companyId!, orderId),
  });
  return foto ? { ...q, data: foto, isSuccess: true as const, isPending: false, isLoading: false, isError: false } : q;
}
