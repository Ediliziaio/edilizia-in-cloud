// Gateway solo loopback. Il browser non può scegliere host, percorso o ambiente.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const endpoint =
  "https://test.visurecamerali.openapi.it/ordinaria-societa-capitale";
function configurazione(read) {
  const env = process.env.OPENAPI_IT_TOKEN_SANDBOX?.trim();
  if (env) return { token: env, ambiente: true };
  try {
    return { token: read("openapi-sandbox"), ambiente: false };
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return { token: "", ambiente: false };
  }
}
function scrivi(cartella, token) {
  const tmp = path.join(cartella, ".openapi-" + randomUUID());
  try {
    fs.writeFileSync(tmp, token, { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, path.join(cartella, "openapi-sandbox"));
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
async function prova(token, request = fetch) {
  try {
    const r = await request(endpoint, {
      method: "GET",
      redirect: "error",
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) {
      await r.body?.cancel();
      return r.status === 401
        ? "rifiutato"
        : r.status === 403
          ? "negato"
          : r.status === 429
            ? "limite"
            : "risposta";
    }
    const j = await r.json();
    return j?.success === true && Array.isArray(j.data)
      ? "verificato"
      : "risposta";
  } catch (e) {
    return e.name === "TimeoutError" ? "timeout" : "rete";
  }
}
async function handler(req, res, read, cartella, request = fetch) {
  const fine = (stato, esito, dati = {}) => {
    res.writeHead(stato, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ esito, ...dati }));
  };
  if (
    req.method !== "POST" ||
    req.headers.host !== "127.0.0.1:58985" ||
    req.headers.origin !== "http://127.0.0.1:58985" ||
    !req.headers.authorization?.startsWith("Bearer ")
  )
    return fine(403, "accesso");
  try {
    let raw = "";
    for await (const b of req) {
      raw += b;
      if (raw.length > 12000) return fine(413, "formato");
    }
    const { azione, token: nuovo } = JSON.parse(raw);
    if (!["stato", "verifica", "salva", "rimuovi"].includes(azione))
      return fine(400, "formato");
    // Il parametro p_user_id di is_super_admin() assume auth.uid() dalla sessione.
    const ruolo = await request("http://127.0.0.1:58982/rpc/is_super_admin", {
      method: "POST",
      headers: {
        Authorization: req.headers.authorization,
        "Content-Type": "application/json",
      },
      body: "{}",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!ruolo.ok || (await ruolo.json()) !== true) return fine(403, "accesso");
    const { token, ambiente } = configurazione(read);
    const stato = { presente: !!token, ambiente };
    if (azione === "stato") return fine(200, "stato", stato);
    if (ambiente && azione !== "verifica") return fine(409, "ambiente", stato);
    if (azione === "rimuovi") {
      fs.rmSync(path.join(cartella, "openapi-sandbox"), { force: true });
      return fine(200, "rimosso", { presente: false, ambiente: false });
    }
    const candidato = azione === "salva" ? nuovo : token;
    if (
      typeof candidato !== "string" ||
      !/^[-A-Za-z0-9._~+/]{8,8192}={0,2}$/.test(candidato)
    )
      return fine(400, "formato", stato);
    const esito = await prova(candidato, request);
    if (esito !== "verificato" || azione === "verifica")
      return fine(200, esito, stato);
    scrivi(cartella, candidato);
    return fine(200, "salvato", { presente: true, ambiente: false });
  } catch {
    return fine(503, "locale");
  }
}
module.exports = { handler, configurazione, prova, endpoint };
