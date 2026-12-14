import { corpoErroreEdge } from "@/lib/fea/erroreEdge";

const incerto =
  "Invio da verificare. Controlla la posta inviata e chiedi conferma prima di inviare di nuovo.";

export async function verificaInvioEmail(data: unknown, errore: unknown) {
  const esito = (errore ? await corpoErroreEdge(errore) : data) as {
    ok?: boolean;
    error?: string;
    commercial_delivery_unknown?: boolean;
  } | null;
  if (!errore && esito?.ok === true) return;
  const motivo = String(esito?.error ?? "");
  if (
    esito?.commercial_delivery_unknown ||
    /smtp_acceptance_unknown|provider_accepted_but_local_mark_failed/.test(motivo)
  ) {
    throw new Error(incerto);
  }
  if (/max_attempts_exceeded/.test(motivo)) {
    throw new Error(
      "Tre tentativi esauriti. Verifica prima la consegna con il destinatario. Per riprovare prepara un nuovo messaggio.",
    );
  }
  if (/smtp_timeout|mail_write_timeout|mail_write_stalled|smtp_connection_closed/.test(motivo)) {
    throw new Error(
      "La connessione al server di posta si è interrotta. Verifica la posta inviata prima di riprovare.",
    );
  }
  if (/smtp_rcpt_rejected/.test(motivo)) {
    throw new Error("Il server ha rifiutato il destinatario. Verifica l’indirizzo.");
  }
  if (
    /invalid_grant|smtp_unexpected: 535|credentials_not_found|oauth_connection_id missing/.test(motivo)
  ) {
    throw new Error("Ricollega la casella del mittente dalle impostazioni email.");
  }
  if (/Fonte email|access denied|già in invio/.test(motivo)) {
    throw new Error("Verifica i permessi sulla casella e che il messaggio non sia già in invio.");
  }
  throw new Error(incerto);
}
