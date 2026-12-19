import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
import { getBrandingForCompany } from "../_shared/getBranding.ts";
import { requireAuth, requireCompanyAccess, requireRole } from "../_shared/auth.ts";
import { richiediAmministratoreAzienda } from "../_shared/amministraAzienda.ts";
import { generateSecurePassword } from "../_shared/securePassword.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";

const html = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS")
    return new Response(null, { headers: getCorsHeaders(req) });

  const corsH = getCorsHeaders(req);

  try {
    const { userId, supabaseAdmin } = await requireAuth(req, corsH);
    await requireRole(supabaseAdmin, userId, ["super_admin", "company_admin"], corsH);

    const {
      contact_id,
      first_name,
      last_name,
      email,
      phone,
      address,
      fiscal_code, vat_number, campi_profilo = {},
      site_address,
      notes,
      company_id,
      // Nuovi campi (opzionali, retrocompatibili)
      is_business,
      business_name,
      city,
      postal_code,
      province,
      country,
      site_city,
      site_postal_code,
      site_province,
    } = await req.json();

    const trimFirst = String(first_name ?? "").trim();
    const trimLast = String(last_name ?? "").trim();
    const ragione = String(business_name ?? "").trim();
    if (!contact_id || !company_id || (!ragione && (!trimFirst || !trimLast)))
      return errorResponse("Indica nome e cognome oppure la ragione sociale.");
    if (!campi_profilo || typeof campi_profilo !== "object" || Array.isArray(campi_profilo))
      return errorResponse("Campi cliente non validi.");

    // Chi converte deve lavorare in QUESTA azienda: prima bastava essere
    // amministratore di un'azienda qualsiasi (23/09/2026). E ne dev'essere
    // amministratore: il ruolo sopra è globale, e chi qui è entrato come staff
    // convertiva comunque (26/09/2026).
    const accessoAzienda = await requireCompanyAccess(supabaseAdmin, userId, String(company_id), corsH);
    await richiediAmministratoreAzienda(supabaseAdmin, userId, String(company_id), corsH, accessoAzienda);

    const { data: aziendaPortale, error: aziendaError } = await supabaseAdmin
      .from("companies").select("name, customer_portal_enabled").eq("id", company_id).single();
    if (aziendaError || !aziendaPortale) return errorResponse("Impossibile verificare il portale clienti.", 503);
    const portaleAttivo = aziendaPortale.customer_portal_enabled === true;
    const indirizzo = String(email ?? "").trim().toLowerCase();
    if ((indirizzo || portaleAttivo) && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(indirizzo) || indirizzo.endsWith("@no-email.ediliziaincloud.local")))
      return errorResponse("Inserisci un indirizzo email valido.");
    const trimEmail = indirizzo || crypto.randomUUID() + "@no-email.ediliziaincloud.local";

    // Verifica che il contatto esista e appartenga all'azienda
    const { data: contact, error: cErr } = await supabaseAdmin
      .from("marketing_contacts")
      .select("id, company_id, customer_profile_id")
      .eq("id", contact_id)
      .single();

    if (cErr || !contact) return errorResponse("Contatto non trovato", 404);
    if (contact.company_id !== company_id) return errorResponse("Non autorizzato", 403);

    if (contact.customer_profile_id) {
      const { data: precedente, error } = await supabaseAdmin.from("profiles").select("id")
        .eq("company_id", company_id).eq("id", contact.customer_profile_id)
        .eq("marketing_contact_id", contact_id).is("deleted_at", null).maybeSingle();
      if (error || !precedente) return errorResponse("Collegamento esistente da verificare.", 409);
      return jsonResponse({success:true, already_linked:true, customer_id:precedente.id, contact_updated:true, password:null});
    }
    const { data: existing, error: verificaErrore } = await supabaseAdmin.from("profiles")
      .select("id").eq("email", trimEmail).eq("company_id", company_id).limit(1);
    if (verificaErrore) return errorResponse("Verifica duplicati non disponibile.", 503);
    if (existing?.length) return errorResponse("Esiste già un cliente con questa email.", 409);

    // Senza portale basta l'anagrafica: nessun account Auth né password.
    let newUserId = crypto.randomUUID();
    const password = portaleAttivo ? generateSecurePassword(12) : undefined;
    if (portaleAttivo) {
      const { data: authUser, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email: trimEmail, password, email_confirm: true,
        user_metadata: { first_name: trimFirst, last_name: trimLast },
      });
      if (authErr) return errorResponse("Impossibile creare l'accesso al portale: " + authErr.message);
      newUserId = authUser.user.id;
    }

    const { data: conferma, error: profileErr } = await supabaseAdmin.rpc("converti_contatto_atomico", {
      valori: campi_profilo,
      scheda: {
        id: newUserId,
        first_name: trimFirst,
        last_name: trimLast || ragione,
        email: trimEmail,
        phone: phone || null,
        address: address || null,
        fiscal_code: String(fiscal_code ?? "").replace(/\s+/g,"").toUpperCase() || null,
        vat_number: String(vat_number ?? "").replace(/\s+/g,"").toUpperCase().replace(/^IT(?=\d{11}$)/,"") || null,
        site_address: site_address || null,
        notes: notes || null,
        company_id,
        marketing_contact_id: contact_id,
        // Campi estesi (passati dal dialog aggiornato)
        is_business: is_business === true || !!ragione || !!vat_number,
        business_name: ragione || null,
        city: city || null,
        postal_code: postal_code || null,
        province: province ? String(province).toUpperCase().slice(0, 2) : null,
        country: country || null,
        site_city: site_city || null,
        site_postal_code: site_postal_code || null,
        site_province: site_province ? String(site_province).toUpperCase().slice(0, 2) : null,
        // Senza portale: solo anagrafica, nessun accesso.
        portal_disabled: !portaleAttivo,
        is_blocked: !portaleAttivo,
      },
    });
    if (profileErr || conferma !== newUserId) {
      // Un timeout può seguire un commit riuscito. Non eliminare mai un account collegato.
      const {data: salvato, error: lettura} = await supabaseAdmin.from("profiles").select("id").eq("id",newUserId).maybeSingle();
      if (!lettura && !salvato && portaleAttivo) {
        const {error: pulizia} = await supabaseAdmin.auth.admin.deleteUser(newUserId);
        if (pulizia) return errorResponse("Verificare l’accesso al portale prima di riprovare.", 500);
      }
      if (profileErr?.code === "23505") return errorResponse("Cliente già presente. Aggiorna la scheda.",409);
      if (profileErr?.message?.startsWith("Campo obbligatorio:")) return errorResponse(profileErr.message,422);
      return errorResponse("Collegamento non confermato. Aggiorna la scheda e riprova.", 503);
    }

    let inviato = false;
    // Step E — Email di benvenuto: solo col portale acceso, e mai con la password
    // dentro (regola «credenziali: sempre il link»): il link apre il login con
    // «Password dimenticata» già pronto, come in create-customer.
    if (portaleAttivo) {
      try {
        const branding = await getBrandingForCompany(supabaseAdmin, company_id);
        const nomeAzienda = aziendaPortale?.name || "la piattaforma";
        const linkImpostaPassword = `${branding.siteUrl}/login?reset=1&email=${encodeURIComponent(trimEmail)}`;
        const invio = await sendEmailUnified({
          companyId:    company_id,
          stream:       "transactional",
          to:           [trimEmail],
          subject:      `Benvenuto su ${nomeAzienda}`,
          html: `<html><body>
              <p>Ciao ${html(trimFirst || ragione)},</p>
              <p>Il tuo account è stato creato su <strong>${html(nomeAzienda)}</strong>.</p>
              <p>Il tuo nome utente è <strong>${html(trimEmail)}</strong>.</p>
              <p>Per scegliere la tua password apri questo link: riceverai subito un'email con il collegamento per impostarla.</p>
              <p><a href="${html(linkImpostaPassword)}">Imposta la password</a></p>
              <p style="color:#6b7280;font-size:13px">Se il pulsante non funziona copia questo indirizzo nel browser:<br>${html(linkImpostaPassword)}</p>
            </body></html>`,
          templateName: "contact_converted",
          skipCredits:  false,
          adminClient:  supabaseAdmin,
          metadata:     { contact_id, customer_id: newUserId },
        });
        inviato = invio?.ok === true;
      } catch (e) {
        console.error("Email benvenuto fallita:", e);
      }
    }

    return jsonResponse({
      success: true,
      customer_id: newUserId,
      password: null,
      welcome_email_sent: inviato,
      portal_account_created: portaleAttivo,
      contact_updated: true,
    });
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("convert-contact-to-customer error:", err);
    return errorResponse("Errore interno", 500);
  }
});
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
