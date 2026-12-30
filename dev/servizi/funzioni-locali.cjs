const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
// Al massimo due letture privilegiate in parallelo su tutto il laboratorio.
const queue = [];
let busy = 0;
async function slot(fn) {
  if (busy >= 2) await new Promise((resolve) => queue.push(resolve));
  else busy++;
  try {
    return await fn();
  } finally {
    if (queue.length) queue.shift()();
    else busy--;
  }
}
module.exports = async function funzioni(req, res, read, fn) {
  const send = (code, v) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(v));
  };
  if (req.method !== "POST") return send(405, {});
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return send(401, {});
  try {
    let raw = "";
    for await (const part of req) {
      raw += part;
      if (raw.length > 16000) return send(413, {});
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(400, {});
    }
    if (!body?.action) return send(400, {});
    const signal = AbortSignal.timeout(60000);
    const auth = await fetch("http://127.0.0.1:58981/user", {
      headers: { authorization },
      signal,
    });
    if (!auth.ok) return send(auth.status, { error: "Accesso non verificato" });
    const { id } = await auth.json();
    if (!uuid.test(id)) return send(401, {});
    const db = (...args) => slot(() => query(...args));
    async function query(path, method = "GET", data) {
      const r = await fetch("http://127.0.0.1:58982/" + path, {
        method,
        signal,
        headers: {
          authorization: "Bearer " + read("service_role"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      });
      const text = await r.text();
      if (!r.ok) {
        console.error(fn, path.split("?")[0], r.status, text.slice(0, 160));
        throw Error("db");
      }
      return text ? JSON.parse(text) : null;
    }
    if (fn === "manage-totp") {
      if (body.action !== "status")
        return send(501, {
          error: "Nel laboratorio è disponibile solo lo stato TOTP",
        });
      const [factors, codes, profiles] = await Promise.all([
        db("totp_secrets?select=is_verified,verified_at&user_id=eq." + id),
        db("totp_backup_codes?select=is_used&user_id=eq." + id),
        db("profiles?select=require_2fa&id=eq." + id),
      ]);
      return send(200, {
        enabled: !!factors[0]?.is_verified,
        verified_at: factors[0]?.verified_at ?? null,
        backup_codes_total: codes.length,
        backup_codes_remaining: codes.filter((c) => !c.is_used).length,
        require_2fa: !!profiles[0]?.require_2fa,
      });
    }
    if (body.action === "start") {
      const [profile] = await db("profiles?select=company_id&id=eq." + id);
      if (!profile?.company_id)
        return send(200, { session_id: null, skipped: true });
      const claims = JSON.parse(
        Buffer.from(authorization.split(".")[1], "base64url"),
      );
      if (claims.sub !== id || !uuid.test(claims.session_id))
        return send(401, {});
      const field = (k) =>
        typeof body[k] === "string" ? body[k].slice(0, 512) : null;
      const session_id = await db("rpc/registra_sessione_app", "POST", {
        p_user_id: id,
        p_company_id: profile.company_id,
        p_auth_session_id: claims.session_id,
        p_ip_address: "127.0.0.1",
        p_user_agent: field("user_agent"),
        p_device_type: field("device_type"),
        p_browser: field("browser"),
        p_os: field("os"),
      });
      return send(
        200,
        session_id ? { session_id } : { session_id: null, skipped: true },
      );
    }
    if (
      !uuid.test(body.session_id) ||
      !["end", "heartbeat"].includes(body.action)
    )
      return send(400, {});
    const now = new Date().toISOString();
    await db(
      "user_sessions?id=eq." +
        body.session_id +
        "&user_id=eq." +
        id +
        "&is_active=eq.true",
      "PATCH",
      body.action === "end"
        ? { is_active: false, ended_at: now }
        : { last_active_at: now },
    );
    send(200, { ok: true });
  } catch {
    send(502, { error: "Servizio locale non disponibile" });
  }
};
