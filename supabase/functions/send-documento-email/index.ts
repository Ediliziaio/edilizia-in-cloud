import { assertEmailDocumentAction, emailAuthorizationResponse, emailAuthorizationResultResponse, EmailActionDenied } from "../_shared/authorizationEmail.ts";
import { recuperaOriginaleSdi } from "../_shared/recuperaOriginaleSdi.ts";
import { indisponibile } from "../_shared/originaleSdi.ts";
// 30/11/2026: l'email del documento porta finalmente il documento. Fino a oggi partiva
// col solo riepilogo HTML e il cliente non trovava niente in allegato (Impresa Vulcano,
// due fatture spedite il 30/11 e due clienti che hanno chiamato). Vedi _shared/fatturaPdfAllegato.ts.
import { puoGestireDocumento } from "../_shared/permessoDocumentoFiscale.ts";
// Il luogo di consegna del DDT nell'allegato: shared/ddtLuogoConsegna.ts (28/12/2026).
import { allegatoFatturaPdf, datiPdfDaDocumento, leggiLogoDocumento } from "../_shared/fatturaPdfAllegato.ts";
import { emailDocumentoHtml } from "../_shared/emailDocumentoHtml.ts";
import { messaggioEmail, oggettoEmail } from "../_shared/emailDocumentoTesto.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
import { rifiutoEmailCerto } from "../_shared/emailProvider.ts";
import { verifyCompanyAccess } from "../_shared/companyAuth.ts";
import { getCorsHeaders } from "../_shared/headers.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const TIPO_LABELS: Record<string, string> = {
  fattura: "Fattura", fattura_pa: "Fattura PA", proforma: "Proforma",
  nota_credito: "Nota di Credito", nota_debito: "Nota di Debito",
  ddt: "DDT", parcella: "Parcella", preventivo: "Preventivo",
  fattura_accompagnatoria: "Fattura Accompagnatoria",
  fattura_riepilogativa: "Fattura Riepilogativa", autofattura: "Autofattura",
  reverse_charge_interno: "Integrazione TD16", integrazione_servizi_estero: "Autofattura TD17",
  integrazione_beni_ue: "Integrazione TD18", integrazione_beni_extra_ue: "Integrazione TD19",
};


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

    const { documento_id, to_email: destinatario, subject, message, request_id } = await req.json();
    const to_email = typeof destinatario === "string" ? destinatario.trim() : "";
    if (!documento_id || !to_email) return json({ error: "documento_id and to_email required" }, 400);
    if (request_id != null && (typeof request_id !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(request_id))) {
      return json({ error: "Identificativo invio non valido." }, 400);
    }

    // Fetch document
    const { data: doc, error: docErr } = await supabase
      .from("documenti_fiscali").select("*").eq("id", documento_id).single();
    if (docErr || !doc) return json({ error: "Documento non trovato" }, 404);

    // Verify access
    try {
      await verifyCompanyAccess(supabase, user.id, doc.company_id);
    } catch {
      return json({ error: "Non autorizzato" }, 403);
    }
    if (!(await puoGestireDocumento(token, doc.company_id, doc.tipo, req.headers.get("x-azienda-scheda")))) {
      return json({ error: "Per spedire un documento serve il permesso «Fatturazione»." }, 403);
    }

    const authorizeDocumentSend = async () => {
      try { await verifyCompanyAccess(supabase, user.id, doc.company_id); }
      catch { throw new EmailActionDenied(); }
      if (!(await puoGestireDocumento(token, doc.company_id, doc.tipo, req.headers.get("x-azienda-scheda")))) throw new EmailActionDenied();
      await assertEmailDocumentAction(supabase, doc.company_id, user.id, "fiscal", doc.id, "email_documenti.1", async () => true);
      await assertEmailDocumentAction(supabase, doc.company_id, user.id, "fiscal", doc.id, "email_documenti.2", async () => true);
    };
    try { await authorizeDocumentSend(); }
    catch (error) { return emailAuthorizationResponse(error, getCorsHeaders(req)); }

    // Fetch company profile
    // Dalla scheda azienda i due colori: li usa temaFattura se la fattura non ha un colore suo.
    const [{ data: company }, { data: marchio }] = await Promise.all([
      supabase.from("anagrafica_azienda").select("*").eq("company_id", doc.company_id).single(),
      supabase.from("companies").select("brand_primary_color, brand_secondary_color").eq("id", doc.company_id).maybeSingle(),
    ]);
    const companyData = { ...(company || {}), ...(marchio || {}) };

    const tipo = doc.tipo as string;
    const docLabel = TIPO_LABELS[tipo] || "Documento";
    const requestId = request_id ?? crypto.randomUUID();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(
      JSON.stringify([to_email.toLowerCase(), subject || "", message || ""]),
    ));
    const richiesta = {
      p_azienda: doc.company_id, p_documento: doc.id, p_richiesta: requestId,
      p_impronta: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    };
    const { data: stato, error: erroreRichiesta } = await supabase.rpc("documento_email_richiesta", richiesta);
    if (erroreRichiesta) throw erroreRichiesta;
    if (stato?.stato === "diversa") {
      return json({ error: "Questa richiesta è già stata usata con un destinatario o testo diverso." }, 409);
    }
    if (stato?.stato !== "inoltra") return json(stato ?? { stato: "incerto" });

    const registraEsito = async (esito: Record<string, unknown>) => {
      const { error } = await supabase.rpc("documento_email_richiesta", { ...richiesta, p_esito: esito });
      if (error) console.warn("send-documento-email: esito non salvato", error.message);
    };
    // ── Gli allegati: il documento in PDF e, se c'è, l'XML trasmesso allo SDI ──
    // Il PDF è la copia di cortesia (gli stessi dati della stampa dall'app). Se
    // la generazione fallisce l'email parte lo stesso, ma lo diciamo nel registro:
    // meglio una mail col solo riepilogo che una fattura che non parte.
    // Gli stessi dati per il PDF e per il testo dell'email: una fonte sola, così il
    // corpo del messaggio e il documento allegato non raccontano cose diverse.
    const datiDocumento = datiPdfDaDocumento(doc, companyData);
    // Oggetto e messaggio: quelli scritti nella finestra d'invio, se no quelli che
    // l'azienda ha salvato in Impostazioni → Fatturazione, se no quelli di serie.
    const segnaposto = {
      documento: datiDocumento.titolo,
      numero: datiDocumento.numero,
      data: datiDocumento.data,
      scadenza: datiDocumento.scadenza,
      totale: (datiDocumento.totali.find((v) => v.tipo === "finale") ?? datiDocumento.totali.at(-1))
        ? `€${(datiDocumento.totali.find((v) => v.tipo === "finale") ?? datiDocumento.totali.at(-1)!).importo
          .toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : "",
      cliente: datiDocumento.destinatario.nome,
      azienda: datiDocumento.emittente.nome,
    };
    const emailSubject = oggettoEmail(subject, companyData.email_oggetto_default, segnaposto);
    const testoMessaggio = messaggioEmail(message, companyData.email_messaggio_default, segnaposto);
    const allegati: { filename: string; content: string; type: string }[] = [];
    let allegatoErrore: string | null = null;
    try {
      // Il logo dell'azienda in testata, come nella copia che si stampa dall'app.
      const logo = await leggiLogoDocumento(
        supabase,
        companyData.logo_url ?? null,
        Deno.env.get("SUPABASE_URL") ?? "",
      );
      allegati.push(await allegatoFatturaPdf(datiDocumento, logo));
    } catch (e) {
      allegatoErrore = String(e);
      console.error("send-documento-email: PDF non allegato", e);
    }
    if (doc.sdi_id_trasmissione || doc.sdi_identificativo || doc.sdi_file_xml_url || ["inviata_sdi","consegnata","accettata"].includes(doc.stato)) {
      try {
        const { nome, bytes } = await recuperaOriginaleSdi(supabase, doc, companyData.partita_iva?.trim());
        let binario = "";
        for (let i=0;i<bytes.length;i+=0x8000) binario+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
        allegati.push({filename:nome,content:btoa(binario),type:/\.p7m$/i.test(nome)?"application/pkcs7-mime":"application/xml"});
      } catch {
        await registraEsito({stato:"rifiutato",error:indisponibile});
        return json({stato:"rifiutato",error:indisponibile},409);
      }
    }

    const metadata = {
      documento_id: doc.id,
      tipo: doc.tipo,
      documento_email_request_id: requestId,
      allegati: allegati.map((a) => a.filename),
      ...(allegatoErrore ? { allegato_errore: allegatoErrore } : {}),
    };
    const idempotencyKey = `documento-email/${doc.id}/${requestId}`;
    const emailHtml = emailDocumentoHtml(datiDocumento, {
      messaggio: testoMessaggio,
      allegati: allegati.map((a) => a.filename),
    });

    // Send via unified pipeline (quota-aware + auto-logged).
    try { await authorizeDocumentSend(); }
    catch (error) { await registraEsito({ stato: "rifiutato", error: error instanceof Error ? error.message : "Operazione email non autorizzata" }); return emailAuthorizationResponse(error, getCorsHeaders(req)); }
    let result = await sendEmailUnified({
      beforeAttempt: authorizeDocumentSend,
      companyId:    doc.company_id,
      stream:       "transactional",
      to:           [to_email],
      subject:      emailSubject,
      html:         emailHtml,
      templateName: "documento_send",
      attachments:  allegati,
      adminClient:  supabase,
      metadata,
      idempotencyKey,
    });

    if (!result.ok && String((result.body as any)?.error ?? "").toLowerCase().includes("no provider configured")) {
      try { await authorizeDocumentSend(); }
      catch (error) { await registraEsito({ stato: "rifiutato", error: error instanceof Error ? error.message : "Operazione email non autorizzata" }); return emailAuthorizationResponse(error, getCorsHeaders(req)); }
      result = await sendEmailUnified({
      beforeAttempt: authorizeDocumentSend,
        companyId:    doc.company_id,
        stream:       "marketing",
        to:           [to_email],
        subject:      emailSubject,
        html:         emailHtml,
        templateName: "documento_send",
        attachments:  allegati,
        adminClient:  supabase,
        metadata:     { ...metadata, fallback_stream: true },
        idempotencyKey,
      });
    }

    const permissionResponse = emailAuthorizationResultResponse(result, getCorsHeaders(req));
    if (permissionResponse) {
      await registraEsito({stato:"rifiutato",error:"Operazione email non autorizzata o permessi non verificabili"});
      return permissionResponse;
    }
    if (!result.ok) {
      console.error("Email send failed:", result);
      if (!rifiutoEmailCerto(result)) {
        await registraEsito({ stato: "incerto" });
        return json({ stato: "incerto" });
      }
      const msg =
        result.status === 402
          ? "Crediti email insufficienti — ricarica il wallet per continuare."
          : `Invio email rifiutato (status ${result.status})`;
      await registraEsito({ stato: "rifiutato", error: msg });
      return json({ stato: "rifiutato", error: msg }, result.status === 402 ? 402 : 422);
    }

    const esito = {
      stato: "inviato",
      success: true,
      over_quota: result.overQuota ?? false,
      charged_eur: result.chargedEur ?? 0,
      is_free: result.isFree ?? false,
    };
    await registraEsito(esito);

    // Registro tecnico della fatturazione. L'email è partita: un
    // errore del registro non deve dire il contrario, o la si rispedisce pagandola due volte.
    const { error: errRegistro } = await supabase.from("billing_sync_log").insert({
      company_id: doc.company_id,
      documento_fiscale_id: doc.id,
      provider: "email",
      direction: "push",
      action: "send_documento_email",
      status: "success",
      response_payload: {
        to: to_email,
        subject: emailSubject,
        provider_message_id: result.providerMessageId ?? null,
        request_id: requestId,
        over_quota: result.overQuota ?? false,
        charged_eur: result.chargedEur ?? 0,
      } as any,
    });
    if (errRegistro) console.warn("send-documento-email: registro non scritto", errRegistro.message);

    return json(esito);
  } catch (e) {
    console.error("send-documento-email error:", e);
    return json({ error: String(e) }, 500);
  }
});
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
