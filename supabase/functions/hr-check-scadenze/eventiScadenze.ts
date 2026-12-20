// Eventi per le automazioni costruiti dalle scadenze (mezzi, documenti dell'azienda,
// sicurezza). Funzioni pure, in un file a parte perché si possano provare da sole.

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const [y, m, g] = d.split("-");
  return `${g}/${m}/${y}`;
}

export type EventoScadenza = { company_id: string; trigger_event: string; entity_id: string; entity_type: string; payload: Record<string, unknown> };

export function eventoScadenzaMezzo(s: { company_id: string; mezzo_id: string; mezzo_nome: string; targa: string | null; riferimento_id: string; categoria: string; titolo: string | null; data_scadenza: string | null; contatore_scadenza: number | null; contatore_attuale: number | null; contatore_unita: string; stato: string }, etichetta: string): EventoScadenza {
  return {
    company_id: s.company_id, trigger_event: "vehicle_deadline_expiring", entity_id: s.mezzo_id, entity_type: "mezzo",
    payload: {
      mezzo_id: s.mezzo_id, riferimento_id: s.riferimento_id, categoria: s.categoria, stato: s.stato,
      "mezzo.nome": s.mezzo_nome, "mezzo.targa": s.targa ?? "",
      "scadenza.categoria": etichetta, "scadenza.titolo": s.titolo ?? "",
      "scadenza.data": s.data_scadenza ? fmtDate(s.data_scadenza) : "",
      "scadenza.contatore": s.contatore_scadenza, "scadenza.contatore_attuale": s.contatore_attuale,
      "scadenza.unita": s.contatore_unita,
    },
  };
}

export function eventoScadenzaDocumentoAzienda(s: { id: string; company_id: string; titolo: string; categoria: string; ente: string | null; numero: string | null; data_scadenza: string; giorni_mancanti: number | null; stato: string }, etichetta: string): EventoScadenza {
  return {
    company_id: s.company_id, trigger_event: "company_document_expiring", entity_id: s.company_id, entity_type: "company",
    payload: {
      documento_id: s.id, categoria: s.categoria, stato: s.stato,
      "documento.titolo": s.titolo, "documento.categoria": etichetta,
      "documento.ente": s.ente ?? "", "documento.numero": s.numero ?? "",
      "documento.scadenza": fmtDate(s.data_scadenza), "documento.giorni_rimanenti": s.giorni_mancanti,
    },
  };
}

export function eventoScadenzaSicurezza(s: { company_id: string; order_id: string | null; order_code: string | null; client_name: string | null; origine: string; riferimento_id: string; tipo: string | null; subappaltatore_id: string | null; subappaltatore: string | null; data_scadenza: string; giorni_mancanti: number | null; stato: string }, cosa: string): EventoScadenza {
  // Col cantiere il record del flusso è la commessa; senza, l'azienda.
  return {
    company_id: s.company_id, trigger_event: "safety_deadline_expiring",
    entity_id: s.order_id ?? s.company_id, entity_type: s.order_id ? "order" : "company",
    payload: {
      riferimento_id: s.riferimento_id, origine: s.origine, tipo: s.tipo ?? "altro", stato: s.stato,
      // «categoria» è la chiave che legge il filtro «Tipo» del trigger
      categoria: s.tipo ?? "altro",
      order_id: s.order_id, subappaltatore_id: s.subappaltatore_id,
      "scadenza.cosa": cosa, "scadenza.data": fmtDate(s.data_scadenza), "scadenza.giorni_rimanenti": s.giorni_mancanti,
      "scadenza.ditta": s.subappaltatore ?? "", "cantiere.codice": s.order_code ?? "", "cantiere.cliente": s.client_name ?? "",
    },
  };
}
