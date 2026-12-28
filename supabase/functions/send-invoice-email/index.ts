import { assertEmailDocumentAction, emailAuthorizationResponse, emailAuthorizationResultResponse, EmailActionDenied, emailDocumentSourceVisible } from "../_shared/authorizationEmail.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
import { verifyCompanyAccess } from "../_shared/companyAuth.ts";
import { caricaIntestazioneAzienda } from "../_shared/datiSocietari.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
// Il luogo di consegna del DDT nell'allegato: shared/ddtLuogoConsegna.ts (28/12/2026).
import { allegatoFatturaPdf, datiPdfDaFatturaImportata, leggiLogoDocumento } from "../_shared/fatturaPdfAllegato.ts";
import { emailDocumentoHtml } from "../_shared/emailDocumentoHtml.ts";
import { messaggioEmail, oggettoEmail } from "../_shared/emailDocumentoTesto.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);




// La bolla stampa conducente, targa, P.IVA e indirizzo del vettore (shared/ddtTrasportoStampa.ts).
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);
    const userId = user.id;

    const { invoice_id, to_email, subject, message } = await req.json();
    if (!invoice_id || !to_email) return json({ error: "invoice_id and to_email required" }, 400);

    // Fetch invoice + lines
    const { data: invoice, error: invErr } = await supabase
      .from("invoices").select("*, invoice_lines(*)").eq("id", invoice_id).single();
    if (invErr || !invoice) return json({ error: "Invoice not found" }, 404);

    // Verify user belongs to this company
    try {
      await verifyCompanyAccess(supabase, userId, invoice.company_id);
    } catch {
      return json({ error: "Non autorizzato: accesso negato a questa fattura" }, 403);
    }

    const authorizeDocumentSend = async () => {
      try { await verifyCompanyAccess(supabase, userId, invoice.company_id); }
      catch { throw new EmailActionDenied(); }
      await assertEmailDocumentAction(supabase, invoice.company_id, user.id, "invoice", invoice.id, "email_documenti.1", () => emailDocumentSourceVisible(createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{
        global:{headers:{Authorization:`Bearer ${token}`,"x-azienda-scheda":invoice.company_id}},auth:{persistSession:false}
      }),invoice.company_id,"invoice",invoice.id));
      await assertEmailDocumentAction(supabase, invoice.company_id, user.id, "invoice", invoice.id, "email_documenti.2", () => emailDocumentSourceVisible(createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{
        global:{headers:{Authorization:`Bearer ${token}`,"x-azienda-scheda":invoice.company_id}},auth:{persistSession:false}
      }),invoice.company_id,"invoice",invoice.id));
    };
    try { await authorizeDocumentSend(); }
    catch (error) { return emailAuthorizationResponse(error, getCorsHeaders(req)); }

    // Fetch company
    // `companies` non ha address/city/zip: chiederli faceva fallire la lettura (400) e, senza
    // anagrafica, l'email e il PDF uscivano intestati «Azienda» (08/12/2026).
    const az = await caricaIntestazioneAzienda(supabase, invoice.company_id, "Azienda");
    const companyData: Record<string, unknown> = {
      name: az.nome, vat_number: az.partitaIva, fiscal_code: az.codiceFiscale,
      address: az.via, city: az.citta, zip: az.cap, phone: az.telefono, email: az.email, logo_url: az.logo,
      brand_primary_color: az.colore ?? null, brand_secondary_color: az.coloreSecondario ?? null,
    };
    // I dati fiscali veri dell'azienda stanno sull'anagrafica, non su `companies`:
    // leggendo solo quest'ultima, al cliente arrivava un'email intestata «Azienda».
    const { data: anagrafica } = await supabase
      .from("anagrafica_azienda").select("*").eq("company_id", invoice.company_id).maybeSingle();
    const datiDocumento = datiPdfDaFatturaImportata(
      invoice,
      invoice.invoice_lines || [],
      { ...companyData, ...(anagrafica ?? {}) },
    );

    // Qui non si allega l'XML trasmesso allo SDI, come fa invece `send-documento-email`:
    // una fattura importata da un altro gestionale non ha il file originale da noi — è
    // rimasto nel programma che l'ha emessa.
    // Il PDF della fattura, da allegare davvero: il messaggio precompilato dice al
    // cliente «in allegato trovate la fattura», e fino al 30/11/2026 non era vero.
    // Se la generazione fallisce l'email parte lo stesso, col solo riepilogo.
    const allegati: { filename: string; content: string; type: string }[] = [];
    try {
      const logo = await leggiLogoDocumento(
        supabase,
        anagrafica?.logo_url ?? (companyData as Record<string, unknown>).logo_url ?? null,
        Deno.env.get("SUPABASE_URL") ?? "",
      );
      allegati.push(await allegatoFatturaPdf(datiDocumento, logo));
    } catch (e) {
      console.error("send-invoice-email: PDF non allegato", e);
    }

    // Oggetto e messaggio: quelli scritti a mano, se no quelli dell'azienda, se no di serie.
    const segnaposto = {
      documento: datiDocumento.titolo,
      numero: datiDocumento.numero,
      data: datiDocumento.data,
      scadenza: datiDocumento.scadenza,
      totale: `€${(Number(invoice.total) || 0).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      cliente: datiDocumento.destinatario.nome,
      azienda: datiDocumento.emittente.nome,
    };
    const emailSubject = oggettoEmail(subject, anagrafica?.email_oggetto_default, segnaposto);
    const testoMessaggio = messaggioEmail(message, anagrafica?.email_messaggio_default, segnaposto);

    const emailHtml = emailDocumentoHtml(datiDocumento, {
      messaggio: testoMessaggio,
      allegati: allegati.map((a) => a.filename),
    });

    // Send via unified pipeline (tracks delivery, enforces per-plan quota,
    // deducts wallet on overage). Falls back automatically from transactional
    // to marketing provider if the transactional stream has no key configured.
    try { await authorizeDocumentSend(); }
    catch (error) { return emailAuthorizationResponse(error, getCorsHeaders(req)); }
    let result = await sendEmailUnified({
      beforeAttempt: authorizeDocumentSend,
      companyId:    invoice.company_id,
      stream:       "transactional",
      to:           [to_email],
      subject:      emailSubject,
      html:         emailHtml,
      templateName: "invoice_send",
      attachments:  allegati,
      adminClient:  supabase,
      metadata:     { invoice_id: invoice.id, document_type: invoice.document_type, allegati: allegati.map((a) => a.filename) },
    });

    if (!result.ok && String((result.body as any)?.error ?? "").toLowerCase().includes("no provider configured")) {
      // No transactional provider → retry via marketing stream
      try { await authorizeDocumentSend(); }
      catch (error) { return emailAuthorizationResponse(error, getCorsHeaders(req)); }
      result = await sendEmailUnified({
      beforeAttempt: authorizeDocumentSend,
        companyId:    invoice.company_id,
        stream:       "marketing",
        to:           [to_email],
        subject:      emailSubject,
        html:         emailHtml,
        templateName: "invoice_send",
        attachments:  allegati,
        adminClient:  supabase,
        metadata:     { invoice_id: invoice.id, document_type: invoice.document_type, fallback_stream: true, allegati: allegati.map((a) => a.filename) },
      });
    }

    const permissionResponse = emailAuthorizationResultResponse(result, getCorsHeaders(req));
    if (permissionResponse) return permissionResponse;
    if (!result.ok) {
      console.error("Email send failed:", result);
      const msg =
        result.status === 402
          ? "Crediti email insufficienti — ricarica il wallet per continuare a inviare fatture via email."
          : `Invio email fallito (status ${result.status})`;
      return json({ error: msg }, result.status === 402 ? 402 : 500);
    }

    // Log the send in billing_sync_log (legacy index for this invoice)
    await supabase.from("billing_sync_log").insert({
      company_id: invoice.company_id,
      invoice_id: invoice.id,
      provider: "email",
      direction: "push",
      action: "send_email",
      status: "success",
      response_payload: {
        to: to_email,
        subject: emailSubject,
        provider_message_id: result.providerMessageId ?? null,
        over_quota: result.overQuota ?? false,
        charged_eur: result.chargedEur ?? 0,
      } as any,
    });

    return json({
      success:      true,
      over_quota:   result.overQuota ?? false,
      charged_eur:  result.chargedEur ?? 0,
      is_free:      result.isFree ?? false,
      remaining:
        result.effectiveLimit === -1
          ? -1
          : Math.max(0, (result.effectiveLimit ?? 0) - (result.sentThisMonth ?? 0) - 1),
    });
  } catch (e) {
    console.error("send-invoice-email error:", e);
    return json({ error: String(e) }, 500);
  }
});
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
