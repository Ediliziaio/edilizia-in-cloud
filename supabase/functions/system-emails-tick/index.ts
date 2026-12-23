/**
 * system-emails-tick — cron robusto per le email di sistema RITARDATE.
 *
 * Pattern identico a process-dunning: query deterministiche (via RPC) + invio
 * template registry + tabella anti-doppione (system_email_sends). Idempotente:
 * ogni (email_key, ref_id) parte una sola volta; se l'invio fallisce, il guard
 * viene rimosso così il run successivo ritenta.
 *
 * Job:
 *   - setup_incomplete (1.2): aziende create ~48h fa senza primo cantiere.
 *   - invite_reminder (3.2): inviti admin pendenti da ~48h, non accettati.
 *
 * Auth: x-cron-secret (scheduler, vedi _shared/cronAuth.ts) OPPURE JWT super_admin
 * (trigger manuale dalla dashboard). Schedulare ogni ora.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { renderEmailTemplate } from "../_shared/renderTemplate.ts";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
import { getPlatformSetting } from "../_shared/getPlatformSetting.ts";
import { cronSecretValido } from "../_shared/cronAuth.ts";
import { getCompanyAdminContact } from "../_shared/systemEmail.ts";
import { brandEmailBody } from "../_shared/brandEmailBody.ts";
import { type AttivitaAssegnata, dataItaliana, emailPiuAttivita, raggruppaPerPersona } from "./attivitaAssegnate.ts";

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  // ── Auth: cron secret oppure super_admin ───────────────────────────────────
  let authorized = false;
  if (cronSecretValido(req)) {
    authorized = true;
  } else {
    const authHeader = req.headers.get("Authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const { data: { user } } = await admin.auth.getUser(authHeader.replace("Bearer ", ""));
      if (user) {
        const { data: r } = await admin.from("user_roles")
          .select("role").eq("user_id", user.id).eq("role", "super_admin").maybeSingle();
        if (r) authorized = true;
      }
    }
  }
  if (!authorized) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  const siteUrl = ((await getPlatformSetting("site_url", "SITE_URL")) || Deno.env.get("SITE_URL") || "").replace(/\/$/, "");
  const result = { setup_incomplete: 0, invite_reminder: 0, purchase_confirmed: 0, invite_expired: 0, renewal_upcoming: 0, task_assigned: 0, casella_scollegata: 0, errors: [] as string[] };
  const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(n);

  // dedup-then-send: inserisce il guard PRIMA dell'invio (no doppioni in caso di
  // run concorrenti); se l'invio fallisce rimuove il guard (così si ritenta).
  async function guardedSend(
    emailKey: string,
    refId: string,
    companyId: string | null,
    recipient: string,
    render: () => Promise<{ subject: string; html: string; text: string }>,
  ): Promise<boolean> {
    if (!recipient) return false;
    const { data: ins, error: insErr } = await admin
      .from("system_email_sends")
      .insert({ email_key: emailKey, ref_id: refId, company_id: companyId, recipient })
      .select("id")
      .maybeSingle();
    if (insErr || !ins) return false; // conflitto (già inviato) o errore → skip
    try {
      const r = await render();
      const res = await sendEmailUnified({
        companyId, stream: "transactional", to: recipient,
        subject: r.subject, html: r.html, text: r.text,
        templateName: emailKey, skipCredits: true, adminClient: admin,
      });
      if (!res?.ok) throw new Error(`send status ${res?.status ?? "?"}`);
      return true;
    } catch (e) {
      await admin.from("system_email_sends").delete()
        .eq("email_key", emailKey).eq("ref_id", refId);
      result.errors.push(`${emailKey}:${refId}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  // ── Job A — Setup non completato +48h ───────────────────────────────────────
  try {
    const { data: cands, error } = await admin.rpc("system_emails_setup_incomplete_candidates", { p_min_hours: 48, p_max_hours: 96 });
    if (error) throw error;
    for (const c of (cands ?? []) as Array<{ company_id: string; company_name: string; admin_email: string; admin_name: string }>) {
      const ok = await guardedSend("setup_incomplete", c.company_id, c.company_id, c.admin_email, () =>
        renderEmailTemplate({
          templateName: "setup_incomplete",
          companyId: c.company_id,
          adminClient: admin,
          // email della piattaforma: logo e firma di Edilizia in Cloud, il nome
          // dell'azienda nel testo
          platformBranding: true,
          props: { recipientName: c.admin_name || "Admin", companyName: c.company_name, setupUrl: siteUrl ? `${siteUrl}/azienda` : "" },
        }),
      );
      if (ok) result.setup_incomplete++;
    }
  } catch (e) {
    result.errors.push(`setup_incomplete job: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ── Job B — Promemoria invito +48h ──────────────────────────────────────────
  try {
    const { data: cands, error } = await admin.rpc("system_emails_invite_reminder_candidates", { p_min_hours: 48, p_max_hours: 96 });
    if (error) throw error;
    for (const iv of (cands ?? []) as Array<{ invite_id: string; recipient_email: string; inviter_name: string; token: string }>) {
      const inviteUrl = siteUrl ? `${siteUrl}/admin/accept-invite?token=${iv.token}` : "";
      const recipientName = String(iv.recipient_email).split("@")[0] || "";
      const ok = await guardedSend("invite_reminder", iv.invite_id, null, iv.recipient_email, () =>
        renderEmailTemplate({
          templateName: "invite_reminder",
          companyId: null,
          adminClient: admin,
          props: { recipientName, inviterName: iv.inviter_name || "EdiliziaInCloud", inviteUrl },
        }),
      );
      if (ok) result.invite_reminder++;
    }
  } catch (e) {
    result.errors.push(`invite_reminder job: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ── Job C — Conferma acquisto (prima attivazione a pagamento) ───────────────
  try {
    const { data: cands, error } = await admin.rpc("system_emails_purchase_confirmed_candidates", { p_hours: 25 });
    if (error) throw error;
    for (const c of (cands ?? []) as Array<{ company_id: string; company_name: string; admin_email: string; admin_name: string; plan_name: string | null; price_monthly: number | null; price_yearly: number | null }>) {
      const monthly = Number(c.price_monthly ?? 0);
      const yearly = Number(c.price_yearly ?? 0);
      // Fallback "—": un placeholder non risolto resterebbe {{...}} in chiaro nell'email
      const amountFormatted = monthly > 0 ? eur(monthly) : yearly > 0 ? eur(yearly) : "—";
      const periodicity = monthly > 0 ? "mensile" : yearly > 0 ? "annuale" : "—";
      const ok = await guardedSend("purchase_confirmed", c.company_id, c.company_id, c.admin_email, () =>
        renderEmailTemplate({
          templateName: "purchase_confirmed",
          companyId: c.company_id,
          adminClient: admin,
          props: {
            recipientName: c.admin_name || "Admin",
            planName: c.plan_name || "il tuo piano",
            amountFormatted,
            periodicity,
            appUrl: siteUrl ? `${siteUrl}/azienda` : "",
          },
        }),
      );
      if (ok) result.purchase_confirmed++;
    }
  } catch (e) {
    result.errors.push(`purchase_confirmed job: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ── Job D — Invito scaduto (finestra ultime 25h) ────────────────────────────
  try {
    const now = new Date();
    const from = new Date(now.getTime() - 25 * 60 * 60 * 1000).toISOString();
    const { data: expired, error } = await admin
      .from("admin_invites")
      .select("id, email, invited_by, expires_at")
      .is("accepted_at", null)
      .gte("expires_at", from)
      .lt("expires_at", now.toISOString());
    if (error) throw error;
    for (const iv of (expired ?? []) as Array<{ id: string; email: string; invited_by: string | null }>) {
      let inviterName = "EdiliziaInCloud";
      if (iv.invited_by) {
        const { data: p } = await admin.from("profiles").select("first_name, last_name").eq("id", iv.invited_by).maybeSingle();
        const full = [p?.first_name, p?.last_name].filter(Boolean).join(" ").trim();
        if (full) inviterName = full;
      }
      const ok = await guardedSend("invite_expired", iv.id, null, iv.email, () =>
        renderEmailTemplate({
          templateName: "invite_expired",
          companyId: null,
          adminClient: admin,
          props: { recipientName: String(iv.email).split("@")[0] || "", inviterName },
        }),
      );
      if (ok) result.invite_expired++;
    }
  } catch (e) {
    result.errors.push(`invite_expired job: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ── Job E — Rinnovo in arrivo (D-3, finestra 2-4 giorni) ────────────────────
  try {
    const in2d = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    const in4d = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
    const { data: subs, error } = await admin
      .from("company_subscriptions")
      .select("company_id, plan_id, billing_period, current_period_end")
      .eq("status", "active")
      .gte("current_period_end", in2d)
      .lte("current_period_end", in4d);
    if (error) throw error;
    for (const s of (subs ?? []) as Array<{ company_id: string; plan_id: string | null; billing_period: string | null; current_period_end: string }>) {
      // ref_id = company+scadenza → una sola email per periodo di rinnovo
      const refId = `${s.company_id}:${String(s.current_period_end).slice(0, 10)}`;
      let amount = "—";
      if (s.plan_id) {
        const { data: plan } = await admin.from("subscription_plans").select("price_monthly, price_yearly").eq("id", s.plan_id).maybeSingle();
        const n = s.billing_period === "yearly" ? Number(plan?.price_yearly ?? 0) : Number(plan?.price_monthly ?? 0);
        if (n > 0) amount = eur(n);
      }
      // Titolare o amministratore: il «primo profilo per id» poteva essere un
      // cliente senza login (getUserById 404 ogni ora, email mai partita).
      const contatto = await getCompanyAdminContact(admin, s.company_id);
      if (!contatto) continue;
      const prof = { id: contatto.userId, first_name: contatto.firstName };
      const adminEmail = contatto.email;
      const renewalDate = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(s.current_period_end));
      const ok = await guardedSend("renewal_upcoming", refId, s.company_id, adminEmail, () =>
        renderEmailTemplate({
          templateName: "renewal_upcoming",
          companyId: s.company_id,
          adminClient: admin,
          props: {
            recipientName: prof.first_name || "Admin",
            renewalDate,
            amountFormatted: amount,
            ctaUrl: siteUrl ? `${siteUrl}/azienda/impostazioni/abbonamento` : "",
          },
        }),
      );
      if (ok) result.renewal_upcoming++;
    }
  } catch (e) {
    result.errors.push(`renewal_upcoming job: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ── Job F — Attività assegnate (sweep ultime 25h, dedup per task+assegnatario) ──
  // Le task nascono da insert frontend (nessuna edge fn sul percorso di scrittura):
  // sweep orario su updated_at. Il guard (task_assigned, taskId:assignee) garantisce
  // che ogni attività si annunci una volta sola, anche se viene modificata più volte.
  // Una email per persona e per giro, da Elastic Email col mittente dell'azienda:
  // sono avvisi dell'azienda ai suoi, non della piattaforma (22/12/2026).
  try {
    const from = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    const { data: tasks, error } = await admin
      .from("tasks")
      .select("id, title, due_date, company_id, created_by, assigned_to, created_at")
      .not("assigned_to", "is", null)
      .in("status", ["da_fare", "in_corso"])
      .gte("updated_at", from);
    if (error) throw error;
    for (const gruppo of raggruppaPerPersona((tasks ?? []) as AttivitaAssegnata[])) {
      const { data: prof } = await admin.from("profiles").select("id, first_name").eq("id", gruppo.assegnatario).maybeSingle();
      if (!prof) continue;
      const { data: ud } = await admin.auth.admin.getUserById(gruppo.assegnatario);
      const toEmail = ud?.user?.email;
      if (!toEmail) continue;

      // Guard prima dell'invio, tutto insieme: tornano solo le attività mai annunciate.
      const refDi = (t: AttivitaAssegnata) => `${t.id}:${gruppo.assegnatario}`;
      const { data: prese, error: errGuard } = await admin
        .from("system_email_sends")
        .upsert(
          gruppo.attivita.map((t) => ({ email_key: "task_assigned", ref_id: refDi(t), company_id: gruppo.companyId, recipient: toEmail })),
          { onConflict: "email_key,ref_id", ignoreDuplicates: true },
        )
        .select("ref_id");
      if (errGuard) {
        result.errors.push(`task_assigned guard: ${errGuard.message}`);
        continue;
      }
      const mie = new Set((prese ?? []).map((r: { ref_id: string }) => r.ref_id));
      const nuove = gruppo.attivita.filter((t) => mie.has(refDi(t)));
      if (nuove.length === 0) continue;

      try {
        const autori = [...new Set(nuove.map((t) => t.created_by))];
        let mittente: string | null = null;
        if (autori.length === 1 && autori[0]) {
          const { data: autore } = await admin.from("profiles").select("first_name, last_name").eq("id", autori[0]).maybeSingle();
          mittente = [autore?.first_name, autore?.last_name].filter(Boolean).join(" ").trim() || null;
        }
        const nome = prof.first_name || toEmail.split("@")[0];
        const url = siteUrl ? `${siteUrl}/azienda/attivita` : "";
        let email: { subject: string; html: string; text: string };
        if (nuove.length === 1) {
          email = await renderEmailTemplate({
            templateName: "task_assigned",
            companyId: gruppo.companyId,
            adminClient: admin,
            props: {
              recipientName: nome,
              senderName: mittente ?? "Un collega",
              taskName: nuove[0].title,
              dueDate: dataItaliana(nuove[0].due_date),
              ctaUrl: url,
            },
          });
        } else {
          const elenco = emailPiuAttivita({ nome, mittente, attivita: nuove, url });
          email = { subject: elenco.subject, ...(await brandEmailBody(admin, gruppo.companyId, elenco.html, elenco.subject)) };
        }
        const res = await sendEmailUnified({
          companyId: gruppo.companyId, stream: "transactional", viaMarketingProvider: true, to: toEmail,
          subject: email.subject, html: email.html, text: email.text,
          templateName: "task_assigned", skipCredits: true, adminClient: admin,
          metadata: { attivita: nuove.length },
        });
        if (!res?.ok) throw new Error(`send status ${res?.status ?? "?"}`);
        result.task_assigned++;
      } catch (e) {
        // Il guard si toglie, così il giro dopo ritenta. A blocchi: i ref_id vanno nell'URL.
        const refs = nuove.map(refDi);
        for (let i = 0; i < refs.length; i += 50) {
          await admin.from("system_email_sends").delete()
            .eq("email_key", "task_assigned").in("ref_id", refs.slice(i, i + 50));
        }
        result.errors.push(`task_assigned (${nuove.length} attività): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } catch (e) {
    result.errors.push(`task_assigned job: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ── Job — Casella email scollegata ─────────────────────────────────────────
  // Il token Gmail/Outlook scade e la sincronizzazione si ferma: il poller lo
  // registrava e basta. Il guasto e' dell'azienda — riconnettere richiede il
  // login Google di chi ha collegato la casella — quindi l'avviso va a LUI,
  // non al super-admin che non puo' farci niente.
  try {
    const { data: cands, error } = await admin.rpc("email_connessioni_da_avvisare", { p_min_ore: 6 });
    if (error) throw error;
    for (const c of (cands ?? []) as Array<{
      connection_id: string; company_id: string; company_name: string;
      destinatario: string; nome_destinatario: string; email_address: string;
      provider: string; motivo: string;
    }>) {
      // ref_id = connection_id + istante del guasto: se si riscollega e si
      // rompe di nuovo, e' un avviso nuovo e non un doppione soppresso.
      const ok = await guardedSend(
        "casella_scollegata",
        `${c.connection_id}:${new Date().toISOString().slice(0, 10)}`,
        c.company_id,
        c.destinatario,
        async () => {
          const provider = c.provider === "gmail" ? "Gmail" : "Outlook";
          return {
            subject: `La casella ${c.email_address} non e' piu' collegata`,
            html: `<div style="max-width:560px;margin:0 auto;padding:24px;font-family:sans-serif;">
              <h2 style="font-size:18px;color:#111827;">La sincronizzazione si e' interrotta</h2>
              <p style="font-size:14px;color:#374151;line-height:1.6;">Ciao ${c.nome_destinatario},<br>
              la casella <strong>${c.email_address}</strong> (${provider}) non e' piu' collegata a Edilizia in Cloud:
              <em>${c.motivo}</em>.</p>
              <p style="font-size:14px;color:#374151;line-height:1.6;">Finche' resta scollegata, le email in arrivo su
              quell'indirizzo <strong>non entrano</strong> nel gestionale: niente lettura automatica, niente allegati
              agganciati alle commesse, niente risposte alle richieste d'offerta.</p>
              <p style="font-size:14px;color:#374151;line-height:1.6;">Per rimetterla a posto basta ricollegarla dalle
              impostazioni: serve il tuo accesso ${provider}, per questo non possiamo farlo noi al posto tuo.</p>
              <div style="text-align:center;margin:28px 0;">
                <a href="${siteUrl ? `${siteUrl}/azienda/email` : "#"}"
                   style="display:inline-block;background:#1e40af;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">
                  Ricollega la casella
                </a>
              </div>
            </div>`,
            text: `Ciao ${c.nome_destinatario}, la casella ${c.email_address} (${provider}) non e' piu' collegata a Edilizia in Cloud: ${c.motivo}. Finche' resta scollegata le email in arrivo non entrano nel gestionale. Ricollegala dalle impostazioni: ${siteUrl ? `${siteUrl}/azienda/email` : ""}`,
          };
        },
      );
      if (ok) {
        await admin.rpc("email_connessione_avvisata", { p_connection_id: c.connection_id });
        result.casella_scollegata++;
      }
    }
  } catch (e) {
    result.errors.push(`casella_scollegata job: ${e instanceof Error ? e.message : String(e)}`);
  }

  return new Response(JSON.stringify({ ok: true, ...result }), {
    headers: { ...cors, "Content-Type": "application/json" },
  });
});

// redeploy 2026-06-25: propaga _shared email/branding (.it→.com + builder 58 email) — trigger CI HEAD~1 diff
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
