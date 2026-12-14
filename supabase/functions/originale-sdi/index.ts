import { requireAuth } from "../_shared/auth.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { puoLeggereDocumento } from "../_shared/permessoDocumentoFiscale.ts";
import { recuperaOriginaleSdi } from "../_shared/recuperaOriginaleSdi.ts";
import { indisponibile } from "../_shared/originaleSdi.ts";

Deno.serve(async (req) => {
  const headers = {
    ...getCorsHeaders(req),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (req.method === "OPTIONS") return new Response(null, { headers });
  const fail = (status: number) =>
    Response.json({ error: indisponibile }, { status, headers });
  if (req.method !== "POST") return fail(405);
  try {
    const { supabaseAdmin: db } = await requireAuth(req, headers);
    const { id, company_id } = await req.json();
    const token = req.headers.get("Authorization")?.replace(/^Bearer /, "");
    if (
      !token || typeof id !== "string" || typeof company_id !== "string" ||
      !await puoLeggereDocumento(token, id, req.headers.get("x-azienda-scheda"))
    ) return fail(403);
    const { data: d } = await db.from("documenti_fiscali").select(
      "id,company_id,tipo,numero,data_emissione,sdi_id_trasmissione,sdi_identificativo",
    ).eq("id", id).eq("company_id", company_id).is("deleted_at", null).single();
    if (!d) return fail(404);
    const { data: a } = await db.from("anagrafica_azienda").select(
      "partita_iva",
    ).eq("company_id", d.company_id).single();
    const f = await recuperaOriginaleSdi(db, d, a?.partita_iva?.trim());
    return new Response(f.bytes as BodyInit, {
      headers: {
        ...headers,
        "Content-Type": "application/octet-stream",
        "Content-Disposition": 'attachment; filename="' + f.nome + '"',
        "Access-Control-Expose-Headers": "Content-Disposition",
      },
    });
  } catch (e) {
    if (e instanceof Response) return e;
    return fail(409);
  }
});
