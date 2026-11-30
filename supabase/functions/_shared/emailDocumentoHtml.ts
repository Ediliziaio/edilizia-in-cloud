/**
 * Il testo dell'email con cui la fattura arriva al cliente (30/11/2026).
 *
 * Il titolare, vedendo la prima prova: «la parte blu in alto non mi piace, voglio una
 * cosa semplice con l'allegato, oppure il riepilogo con i dati — scadenza, importo e le
 * lavorazioni della fattura». Quindi: niente fascia scura in testata, il nome vero
 * dell'azienda (non «Azienda»), il messaggio di chi scrive, un riquadro con scadenza,
 * totale e come si paga, le lavorazioni riga per riga e la riga che dice cosa c'è in
 * allegato.
 *
 * I dati sono gli stessi del PDF (`fatturaPdfAllegato.ts`): una sola fonte, così il
 * corpo dell'email e il documento allegato non possono raccontare cose diverse.
 */

import type { FatturaPdfDati } from "./fatturaPdfAllegato.ts";

const esc = (s: unknown): string =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface OpzioniEmailDocumento {
  /** Il messaggio scritto da chi spedisce (o quello predefinito dell'azienda). */
  messaggio?: string | null;
  /** I nomi dei file allegati, per la riga «In allegato…». */
  allegati?: string[];
  /** Il colore d'accento del documento. */
  accento?: string;
}

/** La voce in evidenza: la stessa che il documento mostra in testata. */
function totaleFinale(d: FatturaPdfDati): string {
  return d.evidenza.etichetta || "Totale";
}

function importoFinale(d: FatturaPdfDati): string {
  return d.evidenza.importo;
}

export function emailDocumentoHtml(d: FatturaPdfDati, opz: OpzioniEmailDocumento = {}): string {
  const accento = opz.accento || d.tema.accentoTesto || "#1E3A5F";
  const titolo = `${d.titolo} N° ${d.numero || "—"}`;
  const allegati = (opz.allegati ?? []).filter(Boolean);

  const righeHtml = d.righe.map((r) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #eceef1;font-size:14px;color:#1f2933;">
        ${esc(r.descrizione).replace(/\n/g, "<br>")}
      </td>
      <td style="padding:10px 0 10px 12px;border-bottom:1px solid #eceef1;font-size:13px;color:#6b7280;white-space:nowrap;text-align:right;">
        ${esc(r.quantita)}${r.unita ? ` ${esc(r.unita)}` : ""}
      </td>
      <td style="padding:10px 0 10px 12px;border-bottom:1px solid #eceef1;font-size:14px;color:#1f2933;white-space:nowrap;text-align:right;font-weight:600;">
        ${esc(r.importo)}
      </td>
    </tr>`).join("");

  const riquadro = (voce: string, valore: string, forte = false) => `
    <tr>
      <td style="padding:3px 0;font-size:14px;color:#6b7280;">${esc(voce)}</td>
      <td style="padding:3px 0;font-size:${forte ? "16px" : "14px"};color:#1f2933;text-align:right;${forte ? "font-weight:700;" : ""}">${esc(valore)}</td>
    </tr>`;

  const dati = [
    riquadro("Data", d.data),
    d.scadenza ? riquadro("Scadenza", d.scadenza) : "",
    riquadro(totaleFinale(d), importoFinale(d), true),
  ].join("");

  return `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titolo)}</title></head>
<body style="margin:0;padding:0;background:#f5f6f8;font-family:-apple-system,'Segoe UI','Helvetica Neue',Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6f8;padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;background:#ffffff;border:1px solid #e3e6eb;border-radius:10px;">

  <!-- Si comincia dal saluto: niente fascia colorata né intestazioni sopra (il
       titolare, 30/11/2026: «la parte blu in alto non mi piace, deve iniziare
       proprio con Gentile»). Chi scrive si legge nell'oggetto e nel piè. -->
  <tr><td style="padding:26px 28px 0;">
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#1f2933;">Gentile <strong>${esc(d.destinatario.nome)}</strong>,</p>
    <p style="margin:0;font-size:15px;line-height:1.6;color:#374151;white-space:pre-line;">${
      opz.messaggio
        ? esc(opz.messaggio)
        : `in allegato trova la ${esc(d.titolo.toLowerCase())} N° ${esc(d.numero)}${d.scadenza ? `, con scadenza ${esc(d.scadenza)}` : ""}. Di seguito il riepilogo.`
    }</p>
  </td></tr>

  <!-- Scadenza e importo -->
  <tr><td style="padding:18px 28px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f8fa;border-radius:8px;">
      <tr><td style="padding:14px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${dati}</table></td></tr>
    </table>
  </td></tr>

  ${d.righe.length > 0 ? `
  <!-- Le lavorazioni -->
  <tr><td style="padding:22px 28px 0;">
    <p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${esc(accento)};">Lavorazioni</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tbody>${righeHtml}</tbody>
    </table>
  </td></tr>` : ""}

  ${d.pagamento ? `
  <!-- Come si paga -->
  <tr><td style="padding:20px 28px 0;">
    <p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${esc(accento)};">Pagamento</p>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#374151;">${
      [d.pagamento.metodo, ...d.pagamento.righe, ...d.pagamento.rate.map((r) => `${r.etichetta} · ${r.scadenza} · ${r.importo}`)]
        .filter(Boolean).map((r) => esc(r)).join("<br>")
    }</p>
  </td></tr>` : ""}

  ${allegati.length > 0 ? `
  <tr><td style="padding:20px 28px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px dashed #d8dce2;border-radius:8px;">
      <tr><td style="padding:12px 16px;font-size:14px;color:#374151;">
        In allegato a questa email: <strong>${allegati.map((a) => esc(a)).join("</strong>, <strong>")}</strong>
      </td></tr>
    </table>
  </td></tr>` : ""}

  <!-- Piè -->
  <tr><td style="padding:22px 28px 24px;">
    <p style="margin:0;padding-top:14px;border-top:1px solid #eceef1;font-size:12px;line-height:1.6;color:#9aa1ab;">
      ${esc(d.emittente.nome)}${d.emittente.righe.length > 0 ? ` · ${esc(d.emittente.righe[0])}` : ""}<br>
      ${d.emittente.righe.slice(1).map((r) => esc(r)).join(" · ")}
    </p>
  </td></tr>

</table>
</td></tr>
</table>
</body></html>`;
}
