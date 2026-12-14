import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

// Un solo tentativo anche in caso di esito incerto. L'ufficio verifica prima di qualsiasi reinvio.
export async function centralinoWhatsApp(db: SupabaseClient) {
  let sent = 0,
    review = 0;
  const until = Date.now() + 12000;
  for (let i = 0; i < 15 && Date.now() < until; i++) {
    const { data: job, error } = await db.rpc("centralino_wa_claim");
    if (error) throw new Error("Coda avvisi non disponibile");
    if (!job) break;
    if (!job.id) continue;
    let ok = false;
    try {
      const { data, error: failed } = await db.functions.invoke(
        "whatsapp-send",
        {
          body: {
            company_id: job.company,
            contact_id: job.contact,
            wa_number_id: job.number,
            to: job.phone,
            type: "template",
            template: {
              name: job.template,
              language: job.language,
              variables: { "1": job.date, "2": job.time },
            },
            idempotency_key: "centralino:" + job.id,
            log_message: true,
          },
        },
      );
      ok = !failed && data?.success === true;
    } catch {
      ok = false;
    }
    const { error: write } = await db
      .from("centralino_wa_jobs")
      .update({ state: ok ? "sent" : "review" })
      .eq("id", job.id)
      .eq("state", "processing");
    if (write || !ok) review++;
    else sent++;
  }
  return { sent, review };
}
