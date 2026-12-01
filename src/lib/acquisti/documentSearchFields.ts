import type { PurchaseOrder } from '@/hooks/usePurchaseOrders';
import type { SupplierRfq } from '@/hooks/useSupplierRfqs';
export type PurchasingSearchUnits = readonly (readonly unknown[])[];

/** Explicit fields only; no prices, IDs, whole-record serialization or merged products. */
export function purchaseOrderSearchFields(order: PurchaseOrder, lines: PurchasingSearchUnits = []): readonly unknown[] {
  const details = order.document_details && typeof order.document_details === 'object' && !Array.isArray(order.document_details) ? order.document_details : {};
  return [[order.oda_number, order.notes, order.internal_notes, order.supplier_reference, order.delivery_address,
    order.suppliers?.name, order.suppliers?.email, order.orders?.order_code, order.orders?.description,
    order.warehouses?.name,
    ...['destinatarioNome','destinatarioEmail','destinatarioIndirizzo','destinatarioPartitaIva','referente','referenteEmail','referenteTelefono','referenteConsegna','noteConsegna','condizioni','codiceCliente'].map(key => details[key]),
  ], ...lines];
}
export function rfqSearchFields(rfq: SupplierRfq, lines: PurchasingSearchUnits = []): readonly unknown[] {
  return [[rfq.rfq_number, rfq.titolo, rfq.descrizione, rfq.note, rfq.motivazione_scelta, rfq.orders?.order_code, rfq.orders?.work_address], ...lines];
}
