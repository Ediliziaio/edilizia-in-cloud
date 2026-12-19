import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";

// L'app apre la pagina FEA. L'invio del codice avviene solo dopo il consenso sulla pagina.
Deno.serve(async (req) => {
  const headers = { ...getCorsHeaders(req), "Cache-Control": "no-store" };
  const fail = (status = 403) =>
    Response.json({
      error: "Firma non disponibile. Riapri la richiesta e verifica i dati.",
    }, { headers, status });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return fail(405);
  const authorization = req.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return fail(401);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const { data: { user }, error: authError } = await client.auth.getUser(
      authorization.slice(7),
    );
    if (authError || !user?.email_confirmed_at || !user.email) return fail(401);
    const { contratto, richiesta, sha, nome, azione = "firma" } = await req
      .json();
    if (!["pdf", "firma"].includes(azione)) return fail(400);
    if (
      (azione === "firma" &&
        (typeof nome !== "string" || nome.trim().length < 3 ||
          nome.length > 120 ||
          /[<>\r\n]/.test(nome))) ||
      typeof sha !== "string" || !/^[a-f0-9]{64}$/.test(sha) ||
      ![contratto, richiesta].every((id) =>
        typeof id === "string" && /^[a-f0-9-]{36}$/.test(id)
      )
    ) return fail(400);
    const { data: righe, error } = await client.rpc("confronti_sal_app", {
      p_contratto: contratto,
      p_app: true,
    });
    const voce = Array.isArray(righe) &&
      righe.find((r) =>
        r.id === richiesta && r.verbale && r.sha === sha && r.path &&
        !r.risposta
      );
    if (error || !voce) return fail();
    const admin = createClient(
      url,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    const { data: scambio } = await admin.from("confronto_sal_ditta").select(
      "autore",
    ).eq("id", richiesta)
      .eq("destinatario", user.id).eq("verbale", voce.verbale).eq(
        "contratto",
        contratto,
      ).is("ritirato", null).is("risposto", null).single();
    if (!scambio) return fail();
    const { data: verbale } = await admin.from("sal_sub_verbali").select(
      "company_id,accettato_il",
    ).eq("id", voce.verbale)
      .eq("contratto_id", contratto).eq("pdf_sha256", sha).eq(
        "pdf_path",
        voce.path,
      ).single();
    if (!verbale || verbale.accettato_il) return fail();
    const company = verbale.company_id;
    const { data: lettura } = await client.rpc("utente_sola_lettura", {
      p_company_id: company,
    });
    if (lettura !== false) return fail();
    // Il bucket privato consente solo letture server. Il percorso arriva dalla RPC autenticata.
    const { data: condiviso, error: erroreAccesso } = await client.rpc(
      "pdf_verbale_condiviso",
      { p_path: voce.path },
    );
    if (erroreAccesso || condiviso !== true) return fail();
    const { data: file } = await admin.storage.from("verbali-sal-sub")
      .download(voce.path);
    if (!file || file.size > 30 * 1024 * 1024) return fail();
    const bytes = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    if (
      Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0"))
          .join("") !== sha ||
      new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-"
    ) return fail(409);
    if (azione === "pdf") {
      return new Response(bytes, {
        headers: {
          ...headers,
          "Content-Type": "application/octet-stream",
          "Content-Disposition": "attachment; filename=verbale-sal.pdf",
        },
      });
    }
    const { data: precedente, error: err } = await admin.from(
      "signature_requests",
    ).select(
      "id,status,expires_at,signer_email,signer_name,token,documento_hash",
    )
      .eq("company_id", company).eq("confronto_sal_ditta_id", richiesta).order(
        "created_at",
        { ascending: false },
      ).limit(1).maybeSingle();
    if (
      err || precedente?.status === "signed" || precedente?.status === "refused"
    ) return fail(409);
    if (precedente && ["pending", "otp_verified"].includes(precedente.status)) {
      if (Date.parse(precedente.expires_at) > Date.now()) {
        if (
          precedente.signer_email !== user.email ||
          precedente.signer_name !== nome.trim() ||
          precedente.documento_hash !== sha
        ) return fail(409);
        return Response.json({ token: precedente.token }, { headers });
      }
      const { error: expired } = await admin.from("signature_requests").update({
        status: "expired",
      }).eq("id", precedente.id).in("status", ["pending", "otp_verified"]);
      if (expired) return fail(409);
    }
    const { data: config, error: errConfig } = await admin.from(
      "fea_configurazione",
    ).select("livello_firma").eq("company_id", company).maybeSingle();
    if (errConfig) return fail(503);
    const id = crypto.randomUUID(),
      token = crypto.randomUUID().replaceAll("-", ""),
      path = company + "/richieste/" + id + ".pdf";
    const bucket = admin.storage.from("quote-pdfs");
    const { error: upload } = await bucket.upload(path, bytes, {
      contentType: "application/pdf",
      upsert: false,
    });
    if (upload) return fail(503);
    const { error: insert } = await admin.from("signature_requests").insert({
      id,
      company_id: company,
      tipo_documento: "verbale_sub",
      tipo_firmatario: "b2b",
      created_by: scambio.autore,
      signer_name: nome.trim(),
      signer_email: user.email,
      livello_firma: config?.livello_firma ?? "semplice",
      categoria: "verbale_sal_ditta",
      status: "pending",
      documento_path: path,
      documento_hash: sha,
      confronto_sal_ditta_id: richiesta,
      token,
      expires_at: new Date(Date.now() + 86400000).toISOString(),
    });
    if (insert) {
      // In caso di risposta incerta conservare il PDF se risulta già collegato.
      const check = await admin.from("signature_requests").select("id").eq(
        "id",
        id,
      ).maybeSingle();
      if (!check.error && !check.data) await bucket.remove([path]);
      return fail(409);
    }
    return Response.json({ token }, { headers });
  } catch {
    return fail(500);
  }
});
