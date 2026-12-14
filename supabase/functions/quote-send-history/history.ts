export type Log = {
  id: string;
  recipient: string;
  status: string;
  sent_at: string;
  template_type: string;
  metadata: {
    quote_sender_name?: string;
    quote_revision?: number;
    cointestatario?: boolean;
    signature_request_id?: string;
  } | null;
};
export type Firma = { id: string; signer_email: string; created_by: string };
export type Evento = { request_id: string; created_at: string };
export type Profilo = {
  id: string;
  first_name: string | null;
  last_name: string | null;
};

export function nome(profili: Profilo[], id: string) {
  const p = profili.find((r) => r.id === id);
  return [p?.first_name, p?.last_name].filter(Boolean).join(" ").trim() || null;
}

export function cronologia(
  log: Log[],
  firme: Firma[],
  eventi: Evento[],
  profili: Profilo[],
) {
  // Un invito storico è attribuibile solo con una richiesta e un evento di invio
  // confermato. Mai ricavare il mittente dal commerciale assegnato.
  const compatibili = (r: Log) =>
    eventi.filter((e) => {
      const f = firme.find((x) => x.id === e.request_id);
      return f && r.template_type === "quote_signature" &&
        f.signer_email.trim().toLowerCase() ===
          r.recipient.trim().toLowerCase() &&
        (r.metadata?.signature_request_id
          ? r.metadata.signature_request_id === e.request_id
          : Math.abs(Date.parse(e.created_at) - Date.parse(r.sent_at)) <=
            10000);
    });
  const righe = log.map((r) => {
    const m = r.metadata;
    const esito =
      ["sent", "delivered", "opened", "clicked", "failed", "bounced", "queued"]
          .includes(r.status)
        ? r.status
        : "unknown";
    let mittente = typeof m?.quote_sender_name === "string"
      ? m.quote_sender_name.trim() || null
      : null;
    if (
      !mittente &&
      ["sent", "delivered", "opened", "clicked", "bounced"].includes(esito)
    ) {
      const possibili = compatibili(r);
      if (
        possibili.length === 1 &&
        log.filter((x) => compatibili(x).includes(possibili[0])).length === 1
      ) {
        const firma = firme.find((f) => f.id === possibili[0].request_id);
        if (firma) mittente = nome(profili, firma.created_by);
      }
    }
    return {
      id: r.id,
      quando: r.sent_at,
      esito,
      mittente,
      destinatario: r.recipient,
      tipo: r.template_type === "quote_pdf_semplice"
        ? "PDF"
        : m?.cointestatario
        ? "Firma · cointestatario"
        : "Firma",
      versione: typeof m?.quote_revision === "number" ? m.quote_revision : null,
    };
  });
  return righe;
}
