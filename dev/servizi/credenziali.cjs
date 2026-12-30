// Modulo server del gateway di prova. Non importare nel frontend.
const { randomBytes } = require("node:crypto");
module.exports = async function credenziali(req, res, read) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  const fine = (status, data = {}) => {
    res.writeHead(status);
    res.end(JSON.stringify(data));
  };
  if (
    req.method !== "POST" ||
    req.headers.origin !== "http://127.0.0.1:58985" ||
    !req.headers.authorization?.startsWith("Bearer ")
  )
    return fine(403);
  try {
    let body = "";
    for await (const buffer of req) {
      body += buffer;
      if (body.length > 1024) return fine(413);
    }
    const { chiave } = JSON.parse(body);
    if (typeof chiave !== "string" || !chiave || chiave.length > 100)
      return fine(400);
    const post = async (path, token, obj) => {
      for (let tentativo = 0; tentativo < 3; tentativo++) {
        if (res.destroyed) throw Error("interrotto");
        console.log("Portale locale", path, tentativo + 1);
        const r = await fetch("http://127.0.0.1:" + path, {
          method: "POST",
          redirect: "error",
          headers: { authorization: token, "content-type": "application/json" },
          body: JSON.stringify(obj),
          signal: AbortSignal.timeout(90000),
        });
        console.log("Portale locale", path, r.status);
        if (!r.ok) {
          const errore = await r.json().catch(() => ({}));
          if ([500, 502, 503, 504].includes(r.status) && tentativo < 2)
            continue;
          throw Error(
            errore.message === "Email occupata" ? "occupata" : "errore",
          );
        }
        return r.json();
      }
      throw Error("non disponibile");
    };
    const verifica = (collega = null) =>
      post("58982/rpc/accesso_servizi_partner", req.headers.authorization, {
        chiave,
        collega,
      });
    const { id, email } = await verifica();
    const admin = (path, args) =>
      post("58981/admin/" + path, "Bearer " + read("service_role"), args);
    const utente =
      id ||
      (
        await admin("users", {
          email,
          password: randomBytes(32).toString("base64url"),
          email_confirm: true,
          app_metadata: { eic_partner_locale: chiave },
        })
      ).id;
    if (!utente) return fine(502);
    const account = await verifica(utente);
    if (account.id !== utente || account.email !== email) return fine(409);
    const link = await admin("generate_link", { email, type: "recovery" });
    if (link.id !== utente || !link.hashed_token) return fine(502);
    return fine(200, { email, codice: link.hashed_token });
  } catch (e) {
    console.log("Errore portale locale", e.name);
    return fine(e.message === "occupata" ? 409 : 502);
  }
};
