import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, origineAmmessa } from "../_shared/headers.ts";
import { checkRateLimit } from "../_shared/rateLimit.ts";
import { haFilmatoDemo } from "../../../shared/planimetrie/regiaSeedance.ts";
import { api, collegamento, pilota, richiesta } from "./protocollo.ts";

Deno.serve(async (req) => {
  const headers = {
    ...getCorsHeaders(req),
    "Cache-Control": "private, no-store",
  };
  const esito = (stato: string, status = 200) =>
    Response.json({ stato }, { status, headers });
  if (
    req.headers.get("origin") && !origineAmmessa(req.headers.get("origin")!)
  ) return esito("accesso", 403);
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (
    req.method !== "POST" ||
    !req.headers.get("Content-Type")?.startsWith("application/json")
  ) return esito("formato", 400);
  const Authorization = req.headers.get("authorization") ?? "";
  if (!/^Bearer [\w.-]+$/.test(Authorization)) return esito("accesso", 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization } },
    auth: { persistSession: false },
  });
  try {
    const { data: { user }, error } = await client.auth.getUser(
      Authorization.slice(7),
    );
    if (error || !user || user.is_anonymous) return esito("accesso", 401);
    const admin = await client.rpc("e_amministratore_di", {
      p_azienda: pilota,
    });
    const readOnly = await client.rpc("utente_sola_lettura", {
      p_company_id: pilota,
    });
    const blocco = await client.rpc("utente_bloccato");
    if (
      admin.data !== true || readOnly.data !== false || blocco.data !== false
    ) return esito("accesso", 403);
    const limit = await checkRateLimit({
      functionName: "planimetria-video",
      callerId: user.id,
      maxCalls: 24,
      windowSeconds: 60,
    });
    if (!limit.allowed) return esito("limite", 429);
    const stream = req.body?.getReader();
    if (!stream) return esito("formato", 400);
    const bytes = new Uint8Array(3100000);
    let length = 0;
    while (true) {
      const { value, done } = await stream.read();
      if (done) break;
      if (value.length + length > bytes.length) {
        await stream.cancel();
        return esito("formato", 413);
      }
      bytes.set(value, length);
      length += value.length;
    }
    let input;
    try {
      input = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
    } catch {
      return esito("formato", 400);
    }
    if (
      !input || typeof input.pianta !== "string" ||
      !Number.isSafeInteger(input.versione) ||
      !["crea", "stato", "scarica", "demo"].includes(input.azione)
    ) return esito("formato", 400);
    const plan = await client.from("planimetrie").select("id").eq(
      "company_id",
      pilota,
    ).eq("id", input.pianta)
      .eq("versione_corrente", input.versione).is("deleted_at", null).neq(
        "stato",
        "archiviata",
      ).maybeSingle();
    if (!plan.data) return esito("accesso", 403);
    const servizio = createClient(
      url,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    if (input.azione === "demo") {
      if (!haFilmatoDemo(plan.data.id, input.versione)) {
        return esito("accesso", 403);
      }
      const { data: file, error } = await servizio.storage
        .from("planimetria-video-demo").download("trilocale-v16-720p.mp4");
      if (error || !file?.size || file.type !== "video/mp4") {
        return esito("assente", 404);
      }
      return new Response(file, {
        headers: {
          ...headers,
          "Content-Type": "application/octet-stream",
          "Content-Disposition": "attachment; filename=trilocale-720p.mp4",
        },
      });
    }
    const key = Deno.env.get("OPENROUTER_API_KEY");
    if (!key) return esito("configurazione");
    const tabella = () => servizio.from("planimetria_video_pilota");
    const filtro = {
      company_id: pilota,
      autore: user.id,
      pianta: plan.data.id,
      versione: input.versione,
    };
    const salva = async (stato: string, polling?: string) => {
      const r = await tabella().update({
        stato,
        ...(polling ? { polling } : {}),
      }).match(filtro).select("stato").single();
      return r.data ? esito(stato) : esito("incerto");
    };
    const contatta = (link: string, body?: string) =>
      fetch(link, {
        method: body ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(30000),
        headers: {
          Authorization: "Bearer " + key,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body,
      });
    if (input.azione === "crea") {
      let payload;
      try {
        payload = richiesta(input);
      } catch {
        return esito("formato", 400);
      }
      // La chiave unica per azienda impedisce un secondo addebito anche da due sessioni.
      const inserita = await tabella().insert(filtro);
      if (inserita.error) {
        return esito(
          inserita.error.code === "23505" ? "prenotato" : "configurazione",
        );
      }
      try {
        const invio = await contatta(api, JSON.stringify(payload));
        if (!invio.ok) {
          return await salva(invio.status >= 500 ? "incerto" : "fallito");
        }
        return await salva(
          "attesa",
          collegamento((await invio.json()).polling_url),
        );
      } catch {
        return await salva("incerto");
      }
    }
    const r = await tabella().select("polling,stato").match(filtro)
      .maybeSingle();
    if (r.error) return esito("configurazione");
    if (!r.data) return esito("assente");
    if (!r.data.polling) {
      return esito(r.data.stato === "invio" ? "incerto" : r.data.stato);
    }
    const res = await contatta(collegamento(r.data.polling));
    if (!res.ok) return esito(res.status === 404 ? "scaduto" : "riprova");
    const job = await res.json();
    if (["failed", "cancelled", "expired"].includes(job.status)) {
      return await salva("fallito");
    }
    if (job.status !== "completed") return esito("attesa");
    const file = collegamento(job.unsigned_urls?.[0]);
    if (input.azione !== "scarica") return await salva("completato");
    const video = await contatta(file);
    if (
      !video.ok || !video.body ||
      !video.headers.get("content-type")?.startsWith("video/mp4")
    ) return esito("riprova");
    return new Response(video.body, {
      headers: {
        ...headers,
        "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment; filename=casa.mp4",
      },
    });
  } catch {
    return esito("riprova", 503);
  }
});
