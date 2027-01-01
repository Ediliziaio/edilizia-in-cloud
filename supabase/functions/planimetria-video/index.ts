import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, origineAmmessa } from "../_shared/headers.ts";
import { checkRateLimit } from "../_shared/rateLimit.ts";
import {
  haFilmatoDemo,
  leggiRegia,
  promptCinema,
} from "../../../shared/planimetrie/regiaSeedance.ts";
import {
  api,
  collegamento,
  daFotografia,
  pilota,
  richiesta,
} from "./protocollo.ts";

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
      !["crea", "stato", "scarica", "demo", "tariffa"].includes(input.azione)
    ) return esito("formato", 400);
    const plan = await client.from("planimetrie").select("id,company_id").eq(
      "id",
      input.pianta,
    )
      .eq("versione_corrente", input.versione).is("deleted_at", null).neq(
        "stato",
        "archiviata",
      ).maybeSingle();
    if (!plan.data) return esito("accesso", 403);
    const azienda = plan.data.company_id;
    const fotografica = input.studio === true &&
      input.modello === "seedance-2.6-foto";
    if (azienda !== pilota && (!fotografica || input.azione === "demo")) {
      return esito("accesso", 403);
    }
    const admin = await client.rpc("e_amministratore_di", {
      p_azienda: azienda,
    });
    const readOnly = await client.rpc("utente_sola_lettura", {
      p_company_id: azienda,
    });
    const blocco = await client.rpc("utente_bloccato");
    if (
      admin.data !== true || readOnly.data !== false || blocco.data !== false
    ) return esito("accesso", 403);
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
    const cinema = input.studio === true;
    const demoTour = fotografica && input.tour === true && azienda === pilota &&
      plan.data.id === "569bf876-4c71-44d1-bc69-e4a6db283159" &&
      input.versione === 7 &&
      typeof input.locale === "string" &&
      ["l1", "l2", "l3"].includes(input.locale);
    const modello = demoTour ? "seedance-2.6-" + input.locale : input.modello;
    if (
      cinema && !demoTour &&
      !["seedance-2.6", "seedance-2.6-flash", "seedance-2.6-foto"].includes(
        modello,
      )
    ) {
      return esito("formato", 400);
    }
    const tabella = () =>
      servizio.from(
        cinema ? "planimetria_clip_cinema" : "planimetria_video_pilota",
      );
    const filtro = {
      company_id: azienda,
      autore: user.id,
      pianta: plan.data.id,
      versione: input.versione,
      ...(cinema ? { modello } : {}),
    };
    let id = "";
    const salva = async (stato: string, polling?: string, saldo = false) => {
      if (cinema && stato === "fallito") {
        const rimborso = await servizio.rpc("annulla_clip_cinema", {
          clip: id,
        });
        return esito(
          rimborso.error ? "incerto" : saldo ? "saldo_provider" : "fallito",
        );
      }
      const r = await tabella().update({
        stato,
        ...(polling ? { polling } : {}),
      }).match(cinema ? { ...filtro, id } : filtro).select("stato").single();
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
    const provaTour = demoTour && input.formato === "16:9" &&
      Date.now() < Date.parse("2027-01-02T00:00:00Z");
    if (demoTour && !provaTour && ["crea", "tariffa"].includes(input.azione)) {
      return esito("configurazione");
    }
    const prova = provaTour ||
      input.tour !== true && fotografica && azienda === pilota &&
        plan.data.id === "569bf876-4c71-44d1-bc69-e4a6db283159" &&
        input.versione === 7 && input.formato === "16:9" &&
        Date.now() < Date.parse("2027-01-02T00:00:00Z");
    const prezzo = prova ? 0 : Number(
      Deno.env.get(
        "EIC_VIDEO_CREDITI_" +
          (fotografica ? "FOTO" : modello?.endsWith("flash") ? "FLASH" : "PRO"),
      ),
    );
    if (input.azione === "tariffa") {
      if (
        !cinema || !Number.isInteger(prezzo) || prezzo < Number(!prova) ||
        prezzo > 100
      ) return esito("configurazione");
      return Response.json({ crediti: prezzo, prova }, { headers });
    }
    if (input.azione === "crea") {
      let payload;
      try {
        if (provaTour) {
          const { data: session } = await servizio.from(
            "render_stanza_sessions",
          ).select("config").eq("company_id", azienda).eq("created_by", user.id)
            .eq("id", input.richiesta).eq("status", "completed").maybeSingle();
          const ref = session?.config?.planimetria;
          if (
            !ref || !session.config.regia_tour ||
            ref.planimetria_id !== plan.data.id ||
            ref.locale_id !== input.locale || ref.livello_id !== "pt" ||
            ref.ambito !== "fatto" || ref.versione !== 7
          ) return esito("accesso", 403);
        }
        if (fotografica) {
          payload = await daFotografia(input, prova && !provaTour);
          if (provaTour) payload.resolution = "720p";
        } else {
          payload = richiesta(input);
          payload.model = "bytedance/" + modello;
          payload.prompt = promptCinema(
            input.movimento,
            leggiRegia(input.regia),
          );
          payload.resolution = "1080p";
        }
      } catch {
        return esito(prova ? "foto" : "formato", prova ? 200 : 400);
      }
      // Le vecchie versioni possono scaricare la clip pilota ma non prenotarne altre.
      if (!cinema) return esito("configurazione");
      if (
        !Number.isInteger(prezzo) || prezzo < Number(!prova) || prezzo > 100 ||
        input.prova !== prova || input.crediti !== prezzo ||
        typeof input.richiesta !== "string"
      ) return esito("configurazione");

      if (input.reinvio === true) {
        if (!provaTour) return esito("configurazione");
        // Solo un rifiuto prima della presa in carico. Aggiornamento atomico anche con due schede.
        const retry = await tabella().update({
          stato: "invio",
          reinvio_demo_at: new Date().toISOString(),
        }).match({
          ...filtro,
          chiave: input.richiesta,
          crediti: 0,
          stato: "fallito",
        })
          .is("polling", null).is("reinvio_demo_at", null).select("id")
          .maybeSingle();
        if (!retry.data) return esito("prenotato");
        id = retry.data.id;
      } else {
        const inserita = await servizio.rpc("prenota_clip_cinema", {
          azienda,
          utente: user.id,
          documento: plan.data.id,
          revisione: input.versione,
          motore: modello,
          prezzo,
          richiesta: input.richiesta,
        });
        if (inserita.error || !inserita.data) {
          return esito(
            inserita.error?.code === "23505"
              ? "prenotato"
              : inserita.error?.message === "saldo"
              ? "saldo"
              : "configurazione",
          );
        }
        id = inserita.data;
      }
      try {
        const invio = await contatta(api, JSON.stringify(payload));
        if (!invio.ok) {
          console.warn("Video HTTP", invio.status);
          const rifiuto = [400, 401, 402, 403, 413, 422, 429].includes(
            invio.status,
          );
          return await salva(
            rifiuto ? "fallito" : "incerto",
            undefined,
            invio.status === 402 && input.tour === true,
          );
        }
        return await salva(
          "attesa",
          collegamento((await invio.json()).polling_url),
        );
      } catch {
        return await salva("incerto");
      }
    }
    if (
      input.tour === true &&
      (!fotografica || typeof input.richiesta !== "string")
    ) return esito("formato", 400);
    const r = await tabella().select("*").match({
      ...filtro,
      ...(input.tour === true ? { chiave: input.richiesta } : {}),
    }).order("creato", {
      ascending: false,
    }).limit(1).maybeSingle();
    if (r.error) return esito("configurazione");
    if (!r.data) return esito("assente");
    if (cinema) id = r.data.id;
    if (r.data.stato === "fallito") {
      return esito(
        provaTour && r.data.polling === null && r.data.reinvio_demo_at === null
          ? "rifiutato"
          : "fallito",
      );
    }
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
