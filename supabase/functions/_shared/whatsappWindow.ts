// Customer Service Window (finestra 24h) di WhatsApp Business Platform.
//
// Regola Meta: un'azienda può inviare messaggi a TESTO LIBERO solo entro 24h
// dall'ultimo messaggio INBOUND del cliente. Fuori dalla finestra (o senza
// nessun inbound) è obbligatorio un TEMPLATE approvato: il testo libero viene
// rifiutato da Meta (errore 131047) e degrada la quality rating del numero.
//
// Qui determiniamo se la finestra è aperta guardando l'ultimo messaggio
// `direction = 'inbound'` per quel numero di telefono nell'azienda.

interface MinimalClient { rpc: (name: string, args: Record<string, unknown>) => any; }
export interface WhatsAppWindowStatus { open: boolean; lastInboundAt: string | null; }
function digits(phone: string | null | undefined): string { return (phone ?? "").replace(/[^0-9]/g, ""); }
/** The database filters the actual sender and recipient before selecting the latest inbound. */
export async function getWhatsAppWindowStatus(
  client: MinimalClient, companyId: string, phone: string,
  sender: { waNumberId?: string | null; senderPhone?: string | null } = {},
): Promise<WhatsAppWindowStatus> {
  const closed: WhatsAppWindowStatus = { open: false, lastInboundAt: null };
  if (!digits(phone) || (!sender.waNumberId && !sender.senderPhone)) return closed;
  try {
    const { data, error } = await client.rpc("whatsapp_window_status", {
      p_company_id: companyId, p_phone: digits(phone),
      p_wa_number_id: sender.waNumberId ?? null, p_sender_phone: sender.senderPhone ?? null,
    });
    if (error || !data || typeof data.open !== "boolean") return closed;
    const at = typeof data.lastInboundAt === "string" && Number.isFinite(Date.parse(data.lastInboundAt)) ? data.lastInboundAt : null;
    if (data.open && !at) return closed;
    return { open: data.open, lastInboundAt: at };
  } catch { return closed; }
}

export interface TemplatePayloadInput {
  name: string;
  language: string;
  /** Valori delle variabili {{1}}, {{2}}, … del body (in ordine). */
  variables?: string[];
}

/** Costruisce il payload Meta `type: template`. */
export function buildTemplatePayload(to: string, tpl: TemplatePayloadInput): Record<string, unknown> {
  const vars = (tpl.variables ?? []).filter((v) => v != null);
  const components = vars.length > 0
    ? [{ type: "body", parameters: vars.map((v) => ({ type: "text", text: String(v) })) }]
    : undefined;
  return {
    messaging_product: "whatsapp",
    to: digits(to),
    type: "template",
    template: {
      name: tpl.name,
      language: { code: tpl.language || "it" },
      ...(components ? { components } : {}),
    },
  };
}
