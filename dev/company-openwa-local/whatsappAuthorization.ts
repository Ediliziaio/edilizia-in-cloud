/** Local records remain local; current permission decisions come from the
 * verified user's own hosted reader. No hosted writes or service credentials. */
export function localWhatsAppRpc(
  local: any,
  reader: any,
  actor: string,
  company: string,
) {
  return async (name: string, args: Record<string, unknown> = {}) => {
    if (
      ![
        "authorization_whatsapp_action_check",
        "authorization_whatsapp_openwa_attempt",
        "authorization_whatsapp_job_check",
      ].includes(name)
    ) return local.rpc(name, args);
    try {
      if (args._actor !== actor || args._company !== company) {
        return {
          data: name === "authorization_whatsapp_action_check"
            ? { allowed: false, granted: false }
            : false,
          error: null,
        };
      }
      const check = async (action: number, read = false) => {
        const r = await reader.rpc("authorization_whatsapp_self_check", {
          _company: company,
          _action: action,
          _read: read,
        });
        if (
          r.error || !r.data || typeof r.data.allowed !== "boolean" ||
          typeof r.data.granted !== "boolean"
        ) throw Error("Local WhatsApp policy unavailable");
        return r.data;
      };
      if (name === "authorization_whatsapp_action_check") {
        return {
          data: await check(Number(args._action), args._read === true),
          error: null,
        };
      }
      const job = name === "authorization_whatsapp_job_check";
      if (!(await check(2)).allowed || job && !(await check(3)).allowed) {
        return { data: false, error: null };
      }
      const id = job ? args._job : args._message,
        table = job ? "company_openwa_jobs" : "company_openwa_messages";
      const r = await local.from(table).select("*").eq("id", id).eq(
        "company_id",
        company,
      ).maybeSingle();
      if (r.error) throw r.error;
      const row = r.data;
      if (
        !row || row[job ? "actor_id" : "commercial_actor_id"] !== actor ||
        row.status !== (job ? "processing" : "sending") ||
        !job && row.direction !== "outbound"
      ) return { data: false, error: null };
      const session = await local.from("company_openwa_sessions").select(
        "revoked_at,revocation_pending",
      ).eq("id", row.session_id).eq("company_id", company).maybeSingle();
      if (session.error) throw session.error;
      if (
        !session.data || session.data.revoked_at ||
        session.data.revocation_pending
      ) return { data: false, error: null };
      const source = await local.rpc("commercial_openwa_context_allowed", {
        p_actor_id: actor,
        p_company_id: company,
        p_kind: job ? "job" : "message",
        p_id: id,
      });
      if (source.error) throw source.error;
      return { data: source.data === true, error: null };
    } catch {
      return {
        data: null,
        error: {
          message: "Local WhatsApp policy/source unavailable",
          code: "503",
        },
      };
    }
  };
}
