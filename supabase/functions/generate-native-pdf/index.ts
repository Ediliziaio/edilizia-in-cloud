import { puoGestireDocumento, puoLeggereDocumento } from "../_shared/permessoDocumentoFiscale.ts";
import { authorizeFiscalExport } from "../_shared/authorizationBilling.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyCompanyAccess } from "../_shared/companyAuth.ts";
import { errorResponse, getCorsHeaders } from "../_shared/headers.ts";
import { getBrandingForCompany } from "../_shared/getBranding.ts";
import { logoDiRiserva } from "../_shared/logoAzienda.ts";
// La pagina del documento (contenuto e aspetto) sta in documentoHtml.ts; il luogo di consegna del DDT in
// shared/ddtLuogoConsegna.ts (28/12/2026: a mano o scelto dai suggerimenti usciva «Consegna: —»).
import { documentoHtml } from "./documentoHtml.ts";
import { allegatoFatturaPdf, datiPdfDaDocumento, leggiLogoDocumento } from "../_shared/fatturaPdfAllegato.ts";

// La bolla stampa conducente, targa, P.IVA e indirizzo del vettore (shared/ddtTrasportoStampa.ts).
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Non autorizzato" }), { status: 401, headers: getCorsHeaders(req) });
    }

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "Non autorizzato" }), { status: 401, headers: getCorsHeaders(req) });
    }
    const userId = user.id;

    // `formato: "pdf"` restituisce il PDF vero (base64), lo stesso file che parte in
    // allegato al cliente: il titolare, 30/11/2026, «deve essere lo stesso, non un altro».
    const { documento_id, upload, formato } = await req.json();
    if (!documento_id) {
      return new Response(JSON.stringify({ error: "documento_id obbligatorio" }), { status: 400, headers: getCorsHeaders(req) });
    }

    // Load document
    const { data: doc, error: docErr } = await supabase
      .from("documenti_fiscali")
      .select("*")
      .eq("id", documento_id)
      .single();

    if (docErr || !doc) {
      return new Response(JSON.stringify({ error: "Documento non trovato" }), { status: 404, headers: getCorsHeaders(req) });
    }

    // Verify user belongs to this company
    try {
      await verifyCompanyAccess(supabase, userId, doc.company_id);
    } catch {
      return new Response(JSON.stringify({ error: "Non autorizzato: accesso negato a questo documento" }), { status: 403, headers: getCorsHeaders(req) });
    }

    // Il PDF segue le regole di lettura; salvarlo nell'archivio chiede «Fatturazione».
    const permesso = upload ? await puoGestireDocumento(token, doc.company_id, doc.tipo, req.headers.get("x-azienda-scheda")) : await puoLeggereDocumento(token, documento_id, req.headers.get("x-azienda-scheda"));
    if (!(await authorizeFiscalExport(supabase,userId,doc.company_id,doc.id,"fiscal",permesso,upload===true))) {
      return new Response(JSON.stringify({ error: "Non autorizzato: serve il permesso per vedere i documenti fiscali" }), { status: 403, headers: getCorsHeaders(req) });
    }

    // Load azienda
    const { data: azienda } = await supabase
      .from("anagrafica_azienda")
      .select("*")
      .eq("company_id", doc.company_id)
      .single();

    if (!azienda) {
      return new Response(JSON.stringify({ error: "Anagrafica azienda non configurata" }), { status: 400, headers: getCorsHeaders(req) });
    }

    // Il logo dell'anagrafica vince; vuoto vale quello aziendale (_shared/logoAzienda.ts).
    const { data: profiloAzienda } = await supabase
      .from("companies")
      .select("logo_url, brand_primary_color, brand_secondary_color")
      .eq("id", doc.company_id)
      .maybeSingle();
    azienda.logo_url = logoDiRiserva(azienda.logo_url, profiloAzienda?.logo_url);
    // I due colori di «Marchio e colori»: li usa temaFattura se la fattura non ha un colore suo.
    azienda.brand_primary_color = profiloAzienda?.brand_primary_color ?? null;
    azienda.brand_secondary_color = profiloAzienda?.brand_secondary_color ?? null;

    // Branding dinamico
    const branding = await getBrandingForCompany(supabase, doc.company_id);
    const brandFooter = branding.hidePoweredBy
      ? `Documento generato da ${branding.platformName}`
      : `Documento generato da ${branding.platformName}`;

    const html = documentoHtml(doc, azienda, { brandFooter });

    // Upload if requested
    if (upload) {
      const filePath = `${doc.company_id}/${doc.id}/fattura.html`;
      const { error: uploadErr } = await supabase.storage
        .from("documenti-fiscali")
        .upload(filePath, new Blob([html], { type: "text/html" }), { upsert: true });

      if (uploadErr) {
        console.error("Upload error:", uploadErr);
        return errorResponse("Non è stato possibile archiviare il documento. Riprova.", 502, getCorsHeaders(req));
      }

      const { data: collegato, error: updateError } = await supabase
        .from("documenti_fiscali")
        .update({ pdf_url: filePath })
        .eq("id", doc.id)
        .select("id")
        .maybeSingle();
      if (updateError || !collegato) {
        console.error("Collegamento del documento non confermato:", doc.id, updateError);
        return errorResponse("Archiviazione del documento non confermata. Riprova.", 503, getCorsHeaders(req));
      }

      return new Response(JSON.stringify({ html, pdf_url: filePath }), {
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    if (formato === "pdf") {
      const logo = await leggiLogoDocumento(supabase, azienda.logo_url ?? null, Deno.env.get("SUPABASE_URL") ?? "");
      const allegato = await allegatoFatturaPdf(datiPdfDaDocumento(doc, azienda), logo);
      return new Response(JSON.stringify({ pdf_base64: allegato.content, filename: allegato.filename }), {
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ html }), {
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("generate-native-pdf error:", e);
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: getCorsHeaders(req) });
  }
});
