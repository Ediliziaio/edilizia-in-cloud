import type { Json, TablesUpdate } from "@/integrations/supabase/types";
import type { DocumentoOperativo } from "@/lib/documentiOperativi/modello";

type DestinazioneOda = NonNullable<DocumentoOperativo["destinazioneTipo"]>;
const destinazioneScritta = (json?: Json | null): DestinazioneOda | null => {
  const tipo = json && typeof json === "object" && !Array.isArray(json) ? json.destinazioneTipo : null;
  return tipo === "cantiere" || tipo === "magazzino" || tipo === "ritiro" || tipo === "altro" ? tipo : null;
};

/** Dove l'ordine dice di consegnare: quello scritto sul documento, altrimenti quello che dicono i suoi collegamenti. */
export function destinazioneOda(ordine: { document_details?: Json | null; delivery_warehouse_id?: string | null; order_id?: string | null; delivery_address?: string | null }): DestinazioneOda {
  return destinazioneScritta(ordine.document_details)
    ?? (ordine.delivery_warehouse_id ? "magazzino" : ordine.order_id ? "cantiere" : ordine.delivery_address ? "altro" : "magazzino");
}

/** Solo dati della copia: quantità, prezzi, stato e collegamenti restano nelle colonne dell'ordine. */
export function applicaDettagliOda(base: DocumentoOperativo, json?: Json | null): DocumentoOperativo {
  if (!json || typeof json !== "object" || Array.isArray(json)) return base;
  const testo = (key: string, fallback?: string | null) => typeof json[key] === "string" ? json[key] as string : fallback;
  const tipo = json.tipo === "servizi" || json.tipo === "materiali" ? json.tipo : base.tipo;
  const destinazione = destinazioneScritta(json) ?? base.destinazioneTipo;
  return {
    ...base, tipo, destinazioneTipo: destinazione,
    destinatario: {nome:testo("destinatarioNome",base.destinatario.nome) || "",email:testo("destinatarioEmail",base.destinatario.email),indirizzo:testo("destinatarioIndirizzo",base.destinatario.indirizzo),partitaIva:testo("destinatarioPartitaIva",base.destinatario.partitaIva)},
    referente:testo("referente",base.referente),referenteEmail:testo("referenteEmail",base.referenteEmail),referenteTelefono:testo("referenteTelefono",base.referenteTelefono),
    referenteConsegna:testo("referenteConsegna",base.referenteConsegna),noteConsegna:testo("noteConsegna",base.noteConsegna),condizioni:testo("condizioni",base.condizioni),codiceCliente:testo("codiceCliente",base.codiceCliente),
    noteNelMessaggio:typeof json.noteNelMessaggio === "boolean" ? json.noteNelMessaggio : base.noteNelMessaggio,
    inversioneContabile:typeof json.inversioneContabile === "boolean" ? json.inversioneContabile : base.inversioneContabile,
    clausolaInversione:json.clausolaInversione === "a" || json.clausolaInversione === "a-ter" ? json.clausolaInversione : base.clausolaInversione,
  };
}

export function aggiornamentoDettagliOda(d: DocumentoOperativo, internalNotes: string, paymentMethod?: string | null): TablesUpdate<"purchase_orders"> {
  return {
    issue_date:d.data!, expected_delivery_date:d.consegna || null, supplier_reference:d.riferimento?.trim() || null,
    delivery_address:d.luogo?.trim() || null, delivery_warehouse_id:d.destinazioneTipo === "magazzino" ? d.magazzinoId || null : null,
    ...(paymentMethod !== undefined ? {payment_method:paymentMethod?.trim() || null} : {}),
    payment_terms:d.pagamento?.trim() || null, notes:d.note?.trim() || null, internal_notes:internalNotes.trim() || null,
    document_details:{tipo:d.tipo,destinatarioNome:d.destinatario.nome,destinatarioEmail:d.destinatario.email ?? null,destinatarioIndirizzo:d.destinatario.indirizzo ?? null,destinatarioPartitaIva:d.destinatario.partitaIva ?? null,
      referente:d.referente ?? null,referenteEmail:d.referenteEmail ?? null,referenteTelefono:d.referenteTelefono ?? null,
      destinazioneTipo:d.destinazioneTipo ?? null,referenteConsegna:d.referenteConsegna ?? null,noteConsegna:d.noteConsegna ?? null,condizioni:d.condizioni ?? null,codiceCliente:d.codiceCliente ?? null,noteNelMessaggio:!!d.noteNelMessaggio,inversioneContabile:!!d.inversioneContabile,clausolaInversione:d.inversioneContabile ? d.clausolaInversione ?? null : null},
  };
}
