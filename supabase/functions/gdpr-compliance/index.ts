import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { conMetriche } from "../_shared/withMetrics.ts";
import { amministraAzienda } from "../_shared/amministraAzienda.ts";
import { verificaPermessoAzienda } from "../_shared/permessoAzienda.ts";

/**
 * Nel file «Scarica i miei dati» ci sono anche i dati DELL'AZIENDA (commesse,
 * contatti, appuntamenti)? Solo se chi chiede è amministratore di QUESTA
 * azienda (o super admin) E ha «Esporta Clienti» (can_export_clients): la
 * regola con cui l'app consegna i contatti (registra_esportazione_crm).
 *
 * Nel dubbio (errore di lettura, azienda mancante) la risposta è no: restano
 * i dati personali di chi chiede.
 */
async function puoEsportareDatiAzienda(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  userId: string,
  companyId: string | null,
  isSuperAdmin: boolean,
): Promise<boolean> {
  if (!companyId) return false;
  try {
    if (!isSuperAdmin && !(await amministraAzienda(admin, userId, companyId))) return false;
    await verificaPermessoAzienda(admin, userId, companyId, ["can_export_clients"], "esportare i dati dei clienti");
    return true;
  } catch (e) {
    console.warn("[gdpr-compliance] dati dell'azienda esclusi dall'export:", (e as Error)?.message);
    return false;
  }
}

/** Le azioni della edge function che hanno un «nega» in Impostazioni → Sicurezza. */
const AZIONI_SICUREZZA: Record<string, number> = {
  get_consents: 1, get_requests: 1, update_consent: 2, request_export: 3,
};

Deno.serve(conMetriche("gdpr-compliance", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceRoleKey);

  try {
    const body = await req.json();
    const { action, ...params } = body;

    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return errorResponse("Non autorizzato", 401);

    const { data: profile } = await admin
      .from("profiles")
      .select("company_id, first_name, last_name")
      .eq("id", user.id)
      .single();

    // Super admins may not have a company_id — allow them through
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
    const isSuperAdmin = roles?.some((r: any) => r.role === "super_admin");

    if (!profile?.company_id && !isSuperAdmin) return errorResponse("Profilo non trovato", 403);
    const companyId = profile?.company_id || null;

    // I «nega» di Impostazioni → Sicurezza (20290914260000): consultare la propria
    // privacy, gestire i consensi, chiedere l'esportazione personale. Se la funzione
    // non c'è ancora (migrazione non applicata) si prosegue; ogni altro errore ferma.
    const azioneSicurezza = AZIONI_SICUREZZA[action as string];
    if (azioneSicurezza && companyId && !isSuperAdmin) {
      const { data: negata, error: errNegata } = await admin.rpc("authorization_sicurezza_negata", {
        _user: user.id, _company: companyId, _action: azioneSicurezza,
      });
      if (errNegata && errNegata.code !== "PGRST202" && errNegata.code !== "42883") {
        console.error("[gdpr-compliance] controllo dei permessi d'azione non riuscito:", errNegata.message);
        return errorResponse("Controllo dei permessi non riuscito, riprova tra poco", 503);
      }
      if (negata === true) return errorResponse("Questa operazione di privacy non ti è consentita.", 403);
    }

    switch (action) {
      // ── Request Data Export ──
      case "request_export": {
        // Check for existing pending request
        const { data: existing } = await admin
          .from("gdpr_data_requests")
          .select("id")
          .eq("user_id", user.id)
          .eq("request_type", "export")
          .eq("status", "pending")
          .maybeSingle();

        if (existing) return errorResponse("Hai già una richiesta di export in corso", 400);

        // I dati dell'azienda escono solo per chi li può già esportare dall'app.
        const conDatiAzienda = await puoEsportareDatiAzienda(admin, user.id, companyId, !!isSuperAdmin);

        const { data: request, error } = await admin.from("gdpr_data_requests").insert({
          company_id: companyId,
          user_id: user.id,
          request_type: "export",
          status: "processing",
        }).select().single();

        if (error) throw error;

        // Collect user data: i dati PERSONALI di chi chiede, sempre.
        const exportData: Record<string, unknown> = {};
        exportData.ambito = conDatiAzienda
          ? "Dati personali e dati dell'azienda (commesse, contatti, appuntamenti)"
          : "Dati personali. I dati dell'azienda (commesse, contatti, appuntamenti) non sono inclusi: li esporta l'amministratore con il permesso «Esporta Clienti».";

        // Profile
        const { data: profileData } = await admin.from("profiles").select("*").eq("id", user.id).single();
        exportData.profile = profileData;

        // Activity log
        const { data: activities } = await admin.from("company_activity_log").select("action, target_type, details, created_at").eq("company_id", companyId).eq("user_id", user.id).limit(500);
        exportData.activity_log = activities;

        // Consents
        const { data: consents } = await admin.from("gdpr_consents").select("*").eq("user_id", user.id);
        exportData.consents = consents;

        // I dati dell'azienda: solo amministratore (o super admin) con «Esporta Clienti».
        let numeroContatti = 0;
        let numeroCommesse = 0;
        let numeroAppuntamenti = 0;
        if (conDatiAzienda) {
          // Orders
          const { data: orders } = await admin.from("orders").select("id, order_code, description, total_amount, created_at, status").eq("company_id", companyId);
          exportData.orders = orders;
          numeroCommesse = orders?.length ?? 0;

          // Contacts (if marketing)
          const { data: contacts } = await admin.from("marketing_contacts").select("*").eq("company_id", companyId).limit(500);
          exportData.contacts = contacts;
          numeroContatti = contacts?.length ?? 0;

          // Appointments
          const { data: appointments } = await admin.from("appointments").select("id, title, appointment_date, status").eq("company_id", companyId).limit(500);
          exportData.appointments = appointments;
          numeroAppuntamenti = appointments?.length ?? 0;
        }

        // Il registro PRIMA di consegnare il file, come per le esportazioni
        // del CRM (registra_esportazione_crm): se non si scrive, il file non
        // parte. Con i dati dell'azienda è un'esportazione di contatti
        // (crm_exported, che il titolare cerca nel registro); senza, è la
        // copia dei dati personali.
        const { error: registroError } = await admin.from("user_audit_log").insert({
          company_id: companyId,
          actor_id: user.id,
          target_user_id: user.id,
          action: conDatiAzienda ? "crm_exported" : "personal_data_exported",
          details: conDatiAzienda
            ? {
              oggetto: "contatti",
              formato: "json",
              righe: numeroContatti,
              filtri: {
                origine: "Scarica i miei dati",
                commesse: numeroCommesse,
                appuntamenti: numeroAppuntamenti,
              },
              request_id: request.id,
            }
            : { origine: "Scarica i miei dati", dati_azienda_inclusi: false, request_id: request.id },
        });
        if (registroError) throw registroError;

        // Convert to JSON string
        const jsonContent = JSON.stringify(exportData, null, 2);
        const fileName = `gdpr-export-${user.id.substring(0, 8)}-${Date.now()}.json`;

        // Upload to storage (create bucket if needed)
        const bucketName = "gdpr-exports";
        await admin.storage.createBucket(bucketName, { public: false, fileSizeLimit: 52428800 }).catch(() => {});

        const { error: uploadError } = await admin.storage
          .from(bucketName)
          .upload(`${companyId}/${fileName}`, new Blob([jsonContent], { type: "application/json" }), {
            contentType: "application/json",
          });

        if (uploadError) throw uploadError;

        // Create signed URL (valid 24h)
        const { data: urlData } = await admin.storage
          .from(bucketName)
          .createSignedUrl(`${companyId}/${fileName}`, 86400);

        // Update request
        await admin.from("gdpr_data_requests").update({
          status: "completed",
          download_url: urlData?.signedUrl,
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          processed_at: new Date().toISOString(),
          processed_by: user.id,
        }).eq("id", request.id);

        // Audit log
        await admin.from("gdpr_audit_log").insert({
          company_id: companyId,
          user_id: user.id,
          action: "data_export_completed",
          details: { request_id: request.id, file_name: fileName, dati_azienda_inclusi: conDatiAzienda },
        });

        // Email "export pronto" al richiedente col link firmato (best-effort)
        if (urlData?.signedUrl && user.email) {
          try {
            const { sendSystemEmail } = await import("../_shared/systemEmail.ts");
            await sendSystemEmail(admin, {
              templateName: "gdpr_export",
              companyId,
              to: user.email,
              userId: user.id,
              dedupeKey: `gdpr:${request.id}`,
              props: {
                recipientName: profile?.first_name || user.email.split("@")[0],
                url: urlData.signedUrl,
                exportDaysLeft: "1",
              },
            });
          } catch (mailErr) {
            console.warn("[gdpr-compliance] email gdpr_export fallita:", (mailErr as Error)?.message);
          }
        }

        return jsonResponse({ success: true, download_url: urlData?.signedUrl, expires_in_hours: 24 });
      }

      // ── Request Account Deletion ──
      case "request_deletion": {
        const { reason } = params;

        const { data: existing } = await admin
          .from("gdpr_data_requests")
          .select("id")
          .eq("user_id", user.id)
          .eq("request_type", "deletion")
          .in("status", ["pending", "processing"])
          .maybeSingle();

        if (existing) return errorResponse("Hai già una richiesta di cancellazione in corso", 400);

        const { data: request, error } = await admin.from("gdpr_data_requests").insert({
          company_id: companyId,
          user_id: user.id,
          request_type: "deletion",
          status: "pending",
          reason: reason || null,
        }).select().single();

        if (error) throw error;

        // Audit log
        await admin.from("gdpr_audit_log").insert({
          company_id: companyId,
          user_id: user.id,
          action: "deletion_requested",
          details: { request_id: request.id, reason },
        });

        return jsonResponse({ success: true, request_id: request.id });
      }

      // ── Process Deletion (admin only) ──
      case "process_deletion": {
        const { request_id, approve } = params;

        // Check if user is admin
        const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
        const isAdmin = roles?.some(r => r.role === "super_admin" || r.role === "company_admin");
        if (!isAdmin) return errorResponse("Solo gli amministratori possono processare le richieste", 403);

        const requestQuery = admin
          .from("gdpr_data_requests")
          .select("*")
          .eq("id", request_id);

        // company_admin can only process requests within their own company
        const isSuperAdminForDeletion = roles?.some((r: any) => r.role === "super_admin");
        if (!isSuperAdminForDeletion) {
          requestQuery.eq("company_id", companyId);
        }

        const { data: request } = await requestQuery.single();

        if (!request) return errorResponse("Richiesta non trovata", 404);

        if (approve) {
          // Anonymize profile data
          await admin.from("profiles").update({
            first_name: "DELETED",
            last_name: "USER",
            phone: null,
            avatar_url: null,
          }).eq("id", request.user_id);

          // Delete user from auth
          await admin.auth.admin.deleteUser(request.user_id);

          await admin.from("gdpr_data_requests").update({
            status: "completed",
            processed_at: new Date().toISOString(),
            processed_by: user.id,
          }).eq("id", request_id);

          await admin.from("gdpr_audit_log").insert({
            company_id: companyId,
            user_id: user.id,
            action: "deletion_completed",
            details: { request_id, target_user_id: request.user_id },
          });
        } else {
          await admin.from("gdpr_data_requests").update({
            status: "rejected",
            processed_at: new Date().toISOString(),
            processed_by: user.id,
          }).eq("id", request_id);

          await admin.from("gdpr_audit_log").insert({
            company_id: companyId,
            user_id: user.id,
            action: "deletion_rejected",
            details: { request_id, target_user_id: request.user_id },
          });
        }

        return jsonResponse({ success: true });
      }

      // ── Update Consent ──
      case "update_consent": {
        const { consent_type, granted } = params;
        if (!consent_type) return errorResponse("consent_type richiesto", 400);

        const now = new Date().toISOString();
        const consentData = {
          company_id: companyId,
          user_id: user.id,
          consent_type,
          granted: !!granted,
          granted_at: granted ? now : null,
          revoked_at: granted ? null : now,
          updated_at: now,
        };

        const { error } = await admin.from("gdpr_consents").upsert(consentData, {
          onConflict: "company_id,user_id,consent_type",
        });

        if (error) throw error;

        // Audit
        await admin.from("gdpr_audit_log").insert({
          company_id: companyId,
          user_id: user.id,
          action: granted ? "consent_granted" : "consent_revoked",
          details: { consent_type },
        });

        return jsonResponse({ success: true });
      }

      // ── Get My Consents ──
      case "get_consents": {
        const { data, error } = await admin
          .from("gdpr_consents")
          .select("*")
          .eq("user_id", user.id)
          .eq("company_id", companyId);

        if (error) throw error;
        return jsonResponse(data);
      }

      // ── Get My Requests ──
      case "get_requests": {
        const { data, error } = await admin
          .from("gdpr_data_requests")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false });

        if (error) throw error;
        return jsonResponse(data);
      }

      // ── Admin: Get All Requests ──
      case "admin_get_requests": {
        const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
        const isAdmin = roles?.some(r => r.role === "super_admin" || r.role === "company_admin");
        if (!isAdmin) return errorResponse("Accesso negato", 403);

        const query = admin
          .from("gdpr_data_requests")
          .select("*, profiles:user_id(first_name, last_name)")
          .order("created_at", { ascending: false });

        // Super admin sees all; company admin sees own company
        const isSuperAdmin = roles?.some(r => r.role === "super_admin");
        if (!isSuperAdmin) {
          query.eq("company_id", companyId);
        }

        const { data, error } = await query.limit(100);
        if (error) throw error;
        return jsonResponse(data);
      }

      // ── Admin: Audit Log ──
      case "get_audit_log": {
        const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
        const isAdmin = roles?.some(r => r.role === "super_admin" || r.role === "company_admin");
        if (!isAdmin) return errorResponse("Accesso negato", 403);

        const isSuperAdmin = roles?.some(r => r.role === "super_admin");
        let query = admin
          .from("gdpr_audit_log")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200);

        if (!isSuperAdmin) {
          query = query.eq("company_id", companyId);
        }

        const { data, error } = await query;
        if (error) throw error;
        return jsonResponse(data);
      }

      // ── Admin: Export Company Data (GDPR) ──
      case "admin_export_company_data": {
        if (!isSuperAdmin) return errorResponse("Solo i super admin possono eseguire questa operazione", 403);
        const { company_id } = body;
        if (!company_id) return errorResponse("company_id richiesto", 400);

        const [company, users, orders, customers] = await Promise.all([
          admin.from("companies").select("*").eq("id", company_id).single(),
          admin.from("profiles").select("id,first_name,last_name,email,created_at").eq("company_id", company_id),
          admin.from("orders").select("id", { count: "exact", head: true }).eq("company_id", company_id),
          // I clienti sono profili col ruolo «customer»: una tabella customers non esiste.
          admin.from("profiles").select("id, user_roles!inner(role)", { count: "exact", head: true })
            .eq("company_id", company_id).eq("user_roles.role", "customer"),
        ]);
        // Un export GDPR con i dati mancanti sembrerebbe completo: meglio nessun export.
        const lettureFallite = [company, users, orders, customers].flatMap((r) => r.error ? [r.error.message] : []);
        if (lettureFallite.length) throw new Error(`Export non completo: ${lettureFallite.join("; ")}`);

        const exportData = {
          export_date: new Date().toISOString(),
          company: company.data,
          users: (users.data ?? []).map((u) => ({
            id: u.id,
            full_name: [u.first_name, u.last_name].filter(Boolean).join(" ") || null,
            email: u.email,
            created_at: u.created_at,
          })),
          orders_count: orders.count ?? 0,
          customers_count: customers.count ?? 0,
          note: "Export GDPR generato da SuperAdmin AEDIX",
        };

        const corsH = getCorsHeaders(req);
        return new Response(JSON.stringify(exportData, null, 2), {
          headers: {
            ...corsH,
            "Content-Type": "application/json",
            "Content-Disposition": `attachment; filename="gdpr-export-${company_id}.json"`,
          },
        });
      }

      default:
        return errorResponse("Azione non supportata", 400);
    }
  } catch (e) {
    console.error("gdpr-compliance error:", e);
    return errorResponse(e.message || "Errore interno", 500);
  }
}));
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
