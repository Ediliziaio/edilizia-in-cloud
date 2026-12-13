import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/headers.ts";
import {
  chiamataInternaValida,
  rispostaNonAutorizzata,
} from "../_shared/chiamataInterna.ts";
import { callOpenAI } from "../whatsapp-ai-processor/openai.ts";
import {
  checkBudget,
  consumeBudget,
  estimateCostEur,
} from "../whatsapp-ai-processor/budget.ts";
import { SYSTEM_PROMPT_ASSISTENZA } from "./prompts/system_assistenza.ts";
import {
  automaticTopic,
  careMode,
  classification,
  detectTopic,
  minimized,
  replies,
  wantsStop,
  type Topic,
} from "../../../shared/whatsapp/customerCare.ts";
type DB = SupabaseClient;
const digits = (s: string | null) => s?.replace(/\D/g, "") ?? "";
async function eligible(
  db: DB,
  company: string,
  line: string,
  contact: string,
  to: string,
) {
  const [n, c] = await Promise.all([
    db
      .from("ai_whatsapp_numbers")
      .select("operational_settings")
      .eq("company_id", company)
      .eq("id", line)
      .eq("purpose", "assistenza")
      .eq("stato", "active")
      .is("deleted_at", null)
      .maybeSingle(),
    db
      .from("marketing_contacts")
      .select("phone,opt_out,optout_whatsapp,unsubscribed")
      .eq("company_id", company)
      .eq("id", contact)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);
  if (n.error || c.error) throw new Error("lookup");
  const person = c.data;
  if (
    !person ||
    person.opt_out ||
    person.optout_whatsapp ||
    person.unsubscribed ||
    !/^[1-9]\d{7,14}$/.test(to)
  )
    return "off";
  const phone = digits(person.phone);
  if (!phone || (phone !== to && "39" + phone !== to)) return "off";
  return careMode(n.data?.operational_settings);
}
async function classify(
  db: DB,
  company: string,
  id: string,
  text: string,
): Promise<Topic> {
  try {
    const budget = await checkBudget(db, company);
    if (!budget.ok) return "verifica";
    const r = await callOpenAI({
      task_kind: "assistenza_clienti",
      company_id: company,
      wa_message_id: id,
      model: budget.model_override || undefined,
      messages: [
        { role: "system", content: SYSTEM_PROMPT_ASSISTENZA },
        {
          role: "user",
          content: JSON.stringify({ messaggio: minimized(text) }),
        },
      ],
      temperature: 0,
      max_tokens: 50,
      json_mode: true,
    });
    await consumeBudget(
      db,
      company,
      estimateCostEur(
        r.model,
        r.usage?.prompt_tokens,
        r.usage?.completion_tokens,
      ),
    );
    return classification(r.choices[0]?.message.content ?? "");
  } catch {
    return "verifica";
  }
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS")
    return new Response(null, { headers: corsHeaders });
  if (!chiamataInternaValida(req)) return rispostaNonAutorizzata(corsHeaders);
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const body = await req.json().catch(() => null);
  const id = body?.message_id,
    line = body?.wa_number_id,
    contact = body?.contact_id;
  if (
    ![id, line, contact].every((v) => typeof v === "string" && v.length === 36)
  )
    return new Response(null, { status: 400 });
  const skip = () => Response.json({ ok: true, sent: false });
  try {
    const { data: m, error } = await supabase
      .from("whatsapp_messages")
      .select("company_id,content_text,message_type,from_phone,created_at")
      .eq("id", id)
      .eq("wa_number_id", line)
      .eq("contact_id", contact)
      .eq("direction", "inbound")
      .maybeSingle();
    if (error) throw error;
    if (!m || wantsStop(m.content_text ?? "")) return skip();
    const company = m.company_id,
      to = digits(m.from_phone);
    const mode = await eligible(supabase, company, line, contact, to);
    if (mode === "off") return skip();
    const seen = await supabase
      .from("wa_assistenza_turni")
      .select("message_id")
      .eq("message_id", id)
      .maybeSingle();
    if (seen.error) throw seen.error;
    if (seen.data) return skip();
    const rule = detectTopic(m.content_text ?? "", m.message_type);
    const auto =
      mode === "safe" &&
      m.message_type === "text" &&
      automaticTopic(rule, m.content_text ?? "");
    const topic =
      rule ?? (await classify(supabase, company, id, m.content_text));
    const claim = await supabase.rpc("wa_assistenza_registra", {
      p_id: id,
      p_topic: topic,
      p_auto: auto,
    });
    if (claim.error) throw claim.error;
    if (claim.data !== true || !auto) return skip();
    const snapshot = await supabase
      .from("wa_assistenza_turni")
      .update({
        response_text: replies[topic],
        response_version: "2026-12-13.1",
      })
      .eq("company_id", company)
      .eq("message_id", id)
      .eq("state", "pending");
    if (snapshot.error) throw snapshot.error;
    const finish = async (state: string, outbound_id: string | null = null) => {
      const result = await supabase
        .from("wa_assistenza_turni")
        .update({ state, outbound_id })
        .eq("message_id", id)
        .eq("company_id", company);
      if (result.error) throw result.error;
    };
    const latest = await supabase
      .from("whatsapp_messages")
      .select("id")
      .eq("company_id", company)
      .eq("wa_number_id", line)
      .eq("contact_id", contact)
      .gte("created_at", m.created_at)
      .neq("id", id)
      .limit(1);
    if (
      latest.error ||
      latest.data?.length ||
      !(Date.parse(m.created_at) > Date.now() - 10 * 60_000) ||
      (await eligible(supabase, company, line, contact, to)) !== "safe"
    ) {
      await finish("review");
      return skip();
    }
    const result = await supabase.functions.invoke("whatsapp-send", {
      body: {
        company_id: company,
        wa_number_id: line,
        contact_id: contact,
        to,
        type: "text",
        text: replies[topic],
        log_message: true,
        idempotency_key: "wa-care:" + id,
      },
    });
    const sent = !result.error && result.data?.success === true;
    await finish(
      sent ? "sent" : "failed",
      sent ? result.data.meta_message_id : null,
    );
    return Response.json({ ok: sent, sent }, { status: sent ? 200 : 502 });
  } catch {
    console.error("assistenza: elaborazione incompleta");
    return new Response(null, { status: 500 });
  }
});
