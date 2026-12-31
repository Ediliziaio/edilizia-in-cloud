import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireRole } from "../_shared/auth.ts";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
import { isNativeProvider, sendViaNativeSender } from "../_shared/outreachMailboxSend.ts";
import { htmlToPlainText, renderTemplate, contactToVars, hashSeed } from "../_shared/outreach-template.ts";

/**
 * outreach-send-single — il SUPER_ADMIN invia UNA email al volo da una casella
 * del pool cold (oltre alle sequenze). Usa sendEmailUnified (stream marketing +
 * senderOverride = casella scelta), aggiorna il contatore giornaliero della
 * casella e registra l'invio in outreach_send_queue (storico). Richiede le
 * tabelle outreach_* (migrazione 20270815000000).
 */

const PLATFORM_COMPANY = "00000000-0000-0000-0000-000000000001";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });
  const corsH = getCorsHeaders(req);

  try {
    const { userId, supabaseAdmin: admin } = await requireAuth(req, corsH);
    await requireRole(admin, userId, ["super_admin"], corsH);

    const body = await req.json().catch(() => ({}));
    const senderId = String(body?.sender_account_id || "");
    const to = String(body?.to || "").trim().toLowerCase();
    const subject = String(body?.subject || "");
    const html = String(body?.html || "");
    const contactId = body?.contact_id ? String(body.contact_id) : null;
    if (!senderId || !to || !html) return errorResponse("Campi mancanti (casella, destinatario, corpo)", 400, corsH);

    if (!/^[^\s@,;<>*]+@[^\s@,;<>*]+\.[^\s@,;<>*]+$/.test(to)) {
      return errorResponse("Indica un solo indirizzo email valido.", 400, corsH);
    }

    const { data: sender, error: sErr } = await admin
      .from("outreach_sender_accounts")
      .select("id,email,display_name,status,daily_sent,daily_sent_date,provider,smtp_host,smtp_port,smtp_secure,smtp_username,secret_ref,oauth_connection_id")
      .eq("id", senderId).maybeSingle();
    if (sErr) throw sErr;
    if (!sender) return errorResponse("Casella mittente non trovata", 404, corsH);
    if (sender.status === "disabled" || sender.status === "paused") {
      return errorResponse("La casella è in pausa o disabilitata", 409, corsH);
    }

    // Anche digitando l'indirizzo senza selezionare la scheda, rispetta
    // le esclusioni del dominio e le disiscrizioni della rubrica di piattaforma.
    const [domini, disiscritti] = await Promise.all([
      admin.from("outreach_suppression").select("value").eq("scope", "domain")
        .eq("value", to.split("@")[1]).limit(1),
      admin.from("marketing_contacts").select("id").eq("company_id", PLATFORM_COMPANY)
        .or("optout_email.eq.true,opt_out.eq.true,unsubscribed.eq.true").ilike("email", to.replace(/[\\%_]/g, "\\$&")).limit(1),
    ]);
    if (!domini.data || domini.error || !disiscritti.data || disiscritti.error) {
      return errorResponse("Verifica delle esclusioni non disponibile. Riprova più tardi.", 503, corsH);
    }
    if (domini.data.length) return errorResponse("Dominio escluso dall’outreach.", 409, corsH);
    if (disiscritti.data.length) return errorResponse("Il destinatario ha disattivato le email.", 409, corsH);

    // Personalizzazione: se è collegato un contatto, sostituiamo {{first_name}} &
    // co. PRIMA dell'invio. Senza questo, i chip variabile del compositore
    // arrivavano LETTERALI al prospect ("Ciao {{first_name}}").
    let vars: ReturnType<typeof contactToVars> = {};
    if (contactId) {
      const { data: contact, error: contactError } = await admin
        .from("marketing_contacts")
        .select("first_name,last_name,company_name,email,phone,province,region,website,optout_email,unsubscribed,opt_out")
        .eq("company_id", PLATFORM_COMPANY).is("deleted_at", null).eq("id", contactId).maybeSingle();
      if (contactError) return errorResponse("Verifica del contatto non disponibile.", 503, corsH);
      if (!contact || contact.optout_email || contact.unsubscribed || contact.opt_out || contact.email?.trim().toLowerCase() !== to) {
        return errorResponse("Contatto non disponibile o indirizzo cambiato. Controlla la rubrica.", 409, corsH);
      }
      vars = contactToVars(contact);
    }
    const seed = hashSeed(to);
    const renderedSubject = renderTemplate(subject, vars, { seed });
    const renderedHtml = renderTemplate(html, vars, { seed });

    // Invio: caselle native (gmail/outlook/smtp) dal LORO provider; Elastic
    // Email legacy via sendEmailUnified.
    const from = sender.display_name ? `${sender.display_name} <${sender.email}>` : sender.email;
    let res: { ok: boolean; body?: unknown; providerMessageId?: string | null };
    if (isNativeProvider(sender.provider)) {
      const r = await sendViaNativeSender(admin, sender, {
        companyId: PLATFORM_COMPANY, to, subject: renderedSubject, html: renderedHtml, text: htmlToPlainText(renderedHtml),
        fromName: sender.display_name ?? null, replyTo: sender.email,
        metadata: { outreach_single: true, sender_account_id: sender.id, by: userId },
      });
      res = { ok: r.ok, body: r.error ?? r.body, providerMessageId: r.messageId };
    } else {
      const u = await sendEmailUnified({
        companyId: PLATFORM_COMPANY,
        stream: "marketing",
        to,
        subject: renderedSubject,
        html: renderedHtml,
        // part text/plain (multipart/alternative): meno spam-score della HTML-only.
        text: htmlToPlainText(renderedHtml),
        senderOverride: { from, replyTo: sender.email, source: "outreach_single" },
        adminClient: admin,
        metadata: { outreach_single: true, sender_account_id: sender.id, by: userId },
      });
      res = { ok: !(u && u.ok === false), body: u?.body, providerMessageId: u?.providerMessageId ?? null };
    }
    if (!res.ok) {
      return errorResponse(`Invio non riuscito: ${typeof res.body === "string" ? res.body : JSON.stringify(res.body)}`, 502, corsH);
    }

    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    // Contatore atomico (stessa RPC del dispatcher): un invio manuale non deve
    // perdere o sovrascrivere gli incrementi del tick in corso.
    await admin.rpc("outreach_prenota_invio", { p_sender_id: sender.id, p_today: today, p_cap: 1_000_000 });

    // storico nello stesso registro della coda (col testo effettivamente inviato)
    await admin.from("outreach_send_queue").insert({
      company_id: PLATFORM_COMPANY, contact_id: contactId, sender_account_id: sender.id,
      channel: "email", to_email: to, subject: renderedSubject, body: renderedHtml,
      status: "sent", sent_at: now.toISOString(),
      // Un invio a mano a un contatto è comunque uno sconosciuto in più
      // raggiunto oggi da questa casella: conta nel tetto dei nuovi.
      primo_contatto: true,
    });

    return jsonResponse({ ok: true, from }, 200, corsH);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error("outreach-send-single error:", e);
    return errorResponse("Errore interno del server", 500, corsH);
  }
});
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
