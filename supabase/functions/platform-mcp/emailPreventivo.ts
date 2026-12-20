import { clienteUtente } from "./aziendaTools.ts";
import { type KeyCtx, type ToolDef, ToolError } from "./lib.ts";
import { preparaPdfIntervento } from "./pdfChat.ts";
import { revisionePreventivo } from "./revisionePreventivo.ts";

type SceltaPreventivo = {
  modello: { id: string; modulo: string; nome: string; chiave: string };
  pref: string;
};
export function emailPreventivo(
  scegli: (ctx: KeyCtx, chiave: unknown) => SceltaPreventivo,
): ToolDef[] {
  const caselle = (ctx: KeyCtx) =>
    clienteUtente(ctx).from("v_email_oauth_connections_meta")
      .select("id,email_address,provider").eq("company_id", ctx.company_id).eq(
        "user_id",
        ctx.created_by,
      ).eq("status", "active");
  const uuid = { type: "string", format: "uuid" };
  const fields = {
    casella_id: uuid,
    progetto_id: uuid,
    chiave: { type: "string", minLength: 1, maxLength: 500 },
    revisione: { type: "string", pattern: "^[a-f0-9]{64}$" },
    destinatario: { type: "string", maxLength: 254 },
    oggetto: { type: "string", minLength: 1, maxLength: 200 },
    testo: { type: "string", minLength: 1, maxLength: 20000 },
  };
  return [{
    name: "caselle_email_personali",
    scope: "email:read",
    description:
      "Elenca solo le caselle attive dell’utente collegato in questa azienda. Se ci sono più mittenti chiedi quale usare.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    handler: async (_, ctx) => {
      const { data, error } = await caselle(ctx).order("email_address");
      if (error || !data) {
        throw new ToolError("Caselle personali non disponibili.");
      }
      return {
        caselle: data.map(({ id, email_address, provider }) => ({
          casella_id: id,
          email: email_address,
          provider,
        })),
      };
    },
  }, {
    name: "bozza_email_preventivo",
    scope: "quotes:write",
    conferma: true,
    description:
      "Salva in Posta → Bozze un messaggio con il PDF del preventivo specializzato. Nessun invio o programmazione. Usa caselle_email_personali e la revisione di dettaglio_preventivo_intervento. Mostra mittente, destinatario, testo e preventivo prima della conferma. Non accetta URL o file esterni.",
    inputSchema: {
      type: "object",
      properties: fields,
      required: Object.keys(fields),
      additionalProperties: false,
    },
    handler: async (admin, ctx, a) => {
      const { modello, pref } = scegli(ctx, a.chiave);
      const db = clienteUtente(ctx),
        cid = ctx.company_id!,
        id = String(a.progetto_id);
      const to = String(a.destinatario).trim(),
        subject = String(a.oggetto).trim(),
        body = String(a.testo).trim();
      if (
        !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(to) ||
        /[\r\n\0]/.test(String(a.destinatario) + String(a.oggetto)) ||
        !subject || !body || body.includes("\0")
      ) {
        throw new ToolError("Verifica indirizzo singolo, oggetto e testo.");
      }
      const { data: account, error } = await caselle(ctx).eq("id", a.casella_id)
        .maybeSingle();
      if (error || !account) {
        throw new ToolError("Casella non attiva o non tua.");
      }
      const { bytes, originale } = await preparaPdfIntervento(
        admin,
        ctx,
        modello,
        pref,
        id,
        false,
        String(a.revisione),
      );
      const filename = originale ? "preventivo-firmato.pdf" : "preventivo.pdf";
      const path = ctx.created_by + "/tmp/" + crypto.randomUUID() + "-" +
        filename;
      const bucket = db.storage.from("email-attachments");
      const file = await bucket.upload(path, bytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      if (file.error) {
        throw new ToolError("Allegato non salvato. Nessuna bozza creata.");
      }
      const html = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(
        />/g,
        "&gt;",
      ).split(/\r?\n/).map((line) => "<p>" + (line || "<br/>") + "</p>").join(
        "",
      );
      const draftId = crypto.randomUUID();
      try {
        const latest = await revisionePreventivo(db, cid, pref, id, modello);
        const current = await caselle(ctx).eq("id", account.id).maybeSingle();
        if (
          latest.revisione !== a.revisione || current.error ||
          current.data?.email_address !== account.email_address
        ) {
          throw new ToolError(
            "Preventivo o casella modificati. Ricontrolla prima di salvare.",
          );
        }
      } catch (e) {
        await bucket.remove([path]);
        throw e;
      }
      const { data: bozza, error: err } = await db.from("email_outbox").insert({
        id: draftId,
        user_id: ctx.created_by,
        company_id: cid,
        oauth_connection_id: account.id,
        to_emails: [to],
        cc_emails: [],
        bcc_emails: [],
        subject,
        body_text: body,
        body_html: html,
        attachments: [{
          filename,
          size: bytes.length,
          mime: "application/pdf",
          storage_path: path,
        }],
        status: "draft",
      }).select("id").single();
      if (err || bozza?.id !== draftId) {
        // Un timeout non prova che l'inserimento sia fallito. Non togliere il PDF a una bozza già salvata.
        const check = await db.from("email_outbox").select("id").eq(
          "id",
          draftId,
        ).eq("company_id", cid).eq("user_id", ctx.created_by).maybeSingle();
        if (check.error || !check.data) {
          if (!check.error && err?.code?.startsWith("23")) {
            await bucket.remove([path]);
          }
          throw new ToolError(
            "Salvataggio non confermato. Controlla Posta → Bozze prima di riprovare.",
          );
        }
      }
      return {
        outbox_id: draftId,
        progetto_id: id,
        stato: "bozza",
        inviata: false,
        mittente: account.email_address,
        destinatario: to,
        allegato: filename,
        revisione: a.revisione,
      };
    },
  }];
}
