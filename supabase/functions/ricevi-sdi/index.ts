// 07/12/2026: le righe delle fatture ricevute portano il loro tipo (_shared/tipoRigaFattura.ts; falsi positivi corretti in serata).
// supabase/functions/ricevi-sdi/index.ts
// Edge Function per ricevere fatture passive dal SDI (via webhook Aruba o upload manuale)
// Parsea XML FatturaPA, estrae i dati e salva in fatture_ricevute.
//
// Dal 24/09/2026 lettura e salvataggio stanno in _shared (fatturaRicevutaXml.ts
// e salvaFatturaRicevuta.ts): li usa anche openapi-fatture-ricevute, e le due
// strade devono registrare la stessa fattura allo stesso modo.
//
// Dal 24/09/2026 il caricamento a mano accetta anche le fatture firmate
// (.p7m): arriva il file intero in base64 (originale_base64) e l'XML lo si
// ricava qui, così quello che si registra è il contenuto del file che si
// conserva, non quello che dice il browser.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { LettoreXmlMinimo } from "../_shared/xmlMinimo.ts";
import { corsHeaders } from "../_shared/headers.ts";
import { verifyCompanyAccess } from "../_shared/companyAuth.ts";
import { puoCaricareFatturaRicevuta } from "../_shared/permessoDocumentoFiscale.ts";
import type { LettoreXml } from "../_shared/fatturapaReader.ts";
import { leggiFatturaRicevuta } from "../_shared/fatturaRicevutaXml.ts";
import { avvisaFatturaRicevuta, salvaFattureDelFile } from "../_shared/salvaFatturaRicevuta.ts";
import { base64ToBytes } from "../_shared/base64.ts";
import { fileOriginale, xmlDaFile } from "../_shared/ricevuteOpenapi.ts";

const lettore = (): LettoreXml => new LettoreXmlMinimo();

// ─── Main Handler ────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  try {
    const contentType = req.headers.get("content-type") ?? "";

    // Two modes:
    // 1. Webhook from SDI provider (XML body + signature)
    // 2. Manual upload from authenticated user (JSON with xml_content + company_id)

    if (contentType.includes("application/xml") || contentType.includes("text/xml")) {
      // ── MODE 1: Webhook (XML body) ──
      const secret = Deno.env.get("BILLING_WEBHOOK_SECRET");
      if (!secret) {
        return new Response("Server configuration error", { status: 500 });
      }

      const signature = req.headers.get("x-webhook-signature") || req.headers.get("x-signature");
      if (!signature) {
        return new Response("Unauthorized: missing signature", { status: 401 });
      }

      const xmlBody = await req.text();

      // HMAC verification
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey(
        "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
      );
      const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(xmlBody));
      const expectedSig = Array.from(new Uint8Array(sigBuf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      if (signature !== expectedSig) {
        return new Response("Unauthorized: invalid signature", { status: 401 });
      }

      const parsed = leggiFatturaRicevuta(xmlBody, lettore());
      if (!parsed) {
        await supabase.from("sdi_log").insert({
          company_id: null as unknown as string,
          evento: "ricevi_sdi_parse_failed",
          messaggio: "XML body non parsabile in webhook handler",
          xml_content: xmlBody.slice(0, 5000),
        }).then(() => {}, () => {});
        return new Response("Bad request: invalid XML", { status: 400 });
      }

      // Find company by P.IVA del cessionario (l'azienda che riceve la fattura)
      const destPiva = parsed.cessionario_piva;
      const destCf = parsed.cessionario_cf;

      // Match per P.IVA del cessionario, con fallback al Codice Fiscale (cessionari
      // identificati solo da CF). maybeSingle + limit(1): niente 500 se due aziende
      // condividono/typo la stessa P.IVA.
      let azienda: { company_id: string } | null = null;
      if (destPiva) {
        const { data } = await supabase.from("anagrafica_azienda")
          .select("company_id").eq("partita_iva", destPiva).limit(1).maybeSingle();
        azienda = data ?? null;
      }
      if (!azienda && destCf) {
        const { data } = await supabase.from("anagrafica_azienda")
          .select("company_id").eq("codice_fiscale", destCf).limit(1).maybeSingle();
        azienda = data ?? null;
      }

      if (!azienda) {
        // Log: nessuna azienda trovata per questo destinatario
        await supabase.from("sdi_log").insert({
          company_id: null as unknown as string,
          evento: "fattura_ricevuta_no_match",
          messaggio: `Destinatario non trovato (P.IVA ${destPiva || "—"} / CF ${destCf || "—"})`,
          xml_content: xmlBody.slice(0, 5000),
        }).then(() => {}, () => {});
        return new Response("OK", { status: 200 });
      }

      // Doppione (id SDI o fornitore + numero + data), file, riga: una strada sola.
      // Il webhook arriva quando lo SDI consegna: quell'istante è la data di
      // ricezione che decide il periodo di detrazione dell'IVA. Il caricamento a
      // mano, più sotto, non la conosce e la lascia vuota.
      const esito = await salvaFattureDelFile(supabase, { companyId: azienda.company_id, xml: xmlBody, ricevutaIl: new Date().toISOString() }, parsed,
        (i) => leggiFatturaRicevuta(xmlBody, lettore(), i));
      if (esito.errore) throw new Error(esito.errore);
      if (esito.doppione) {
        // Anche la corsa concorrente (23505) è un doppione: 200, così il
        // provider non ritenta all'infinito.
        return new Response(JSON.stringify({ success: true, duplicate: true, id: esito.id }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Log. Niente documento_id: in sdi_log punta a documenti_fiscali (le
      // emesse), e l'id di una ricevuta faceva fallire la riga in silenzio.
      await supabase.from("sdi_log").insert({
        company_id: azienda.company_id,
        evento: "fattura_ricevuta",
        sdi_id: parsed.sdi_id_trasmissione,
        messaggio: `Fattura ricevuta da ${parsed.cedente_ragione_sociale} - ${parsed.numero_fattura}`,
        xml_content: xmlBody.slice(0, 5000),
      });

      // ── Notifica in-app agli admin dell'azienda ──
      if (esito.id) await avvisaFatturaRicevuta(supabase, azienda.company_id, esito.id, parsed, 1 + esito.altre);

      return new Response(
        JSON.stringify({ success: true, id: esito.id }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } else {
      // ── MODE 2: Upload manuale (JSON body con JWT auth) ──
      const authHeader = req.headers.get("Authorization");
      if (!authHeader?.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Non autorizzato" }), {
          status: 401,
          headers: corsHeaders,
        });
      }

      const token = authHeader.replace("Bearer ", "");
      const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
      if (authErr || !user) {
        return new Response(JSON.stringify({ error: "Non autorizzato" }), {
          status: 401,
          headers: corsHeaders,
        });
      }

      const corpo = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      const company_id = typeof corpo?.company_id === "string" ? corpo.company_id : "";
      const originaleBase64 = typeof corpo?.originale_base64 === "string" ? corpo.originale_base64 : "";
      let xml = typeof corpo?.xml_content === "string" ? corpo.xml_content : "";
      if ((!xml && !originaleBase64) || !company_id) {
        return new Response(
          JSON.stringify({ error: "xml_content (o originale_base64) e company_id obbligatori" }),
          { status: 400, headers: corsHeaders }
        );
      }

      // SECURITY: company_id arriva dal body — verifica che l'utente appartenga
      // a quell'azienda prima di scrivere fatture/storage (anti cross-tenant).
      try {
        await verifyCompanyAccess(supabase, user.id, company_id);
      } catch {
        return new Response(JSON.stringify({ error: "Accesso negato a questa azienda" }), {
          status: 403,
          headers: corsHeaders,
        });
      }
      if (!(await puoCaricareFatturaRicevuta(token, company_id, req.headers.get("x-azienda-scheda")))) {
        return new Response(JSON.stringify({ error: "Per caricare una fattura ricevuta serve il permesso su fatture, costi o commesse." }), { status: 403, headers: corsHeaders });
      }

      // Il file firmato: si apre la busta qui, e si conserva così com'è.
      let originale: Uint8Array | null = null;
      if (originaleBase64) {
        let dati: Uint8Array = new Uint8Array();
        try {
          dati = base64ToBytes(originaleBase64);
        } catch { /* resta vuoto: sotto diventa un 422 */ }
        const dentro = dati.length > 0 ? xmlDaFile(dati) : null;
        if (!dentro) {
          return new Response(
            JSON.stringify({ error: "Il file firmato non contiene una fattura elettronica leggibile." }),
            { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        xml = dentro;
        originale = fileOriginale(dati);
      }

      const parsed = leggiFatturaRicevuta(xml, lettore());
      if (!parsed) {
        return new Response(
          JSON.stringify({ error: "Il file non è una fattura elettronica leggibile (mancano fornitore, numero o data)." }),
          { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Senza nome del file: quello scelto dall'utente può ripetersi fra due
      // fatture diverse, il percorso si fa da fornitore, numero e data.
      // Tutte le fatture del file, non solo la prima (lotti, 01/11/2026).
      const esito = await salvaFattureDelFile(supabase, { companyId: company_id, xml, originale }, parsed,
        (i) => leggiFatturaRicevuta(xml, lettore(), i));
      if (esito.errore) throw new Error(esito.errore);
      if (esito.doppione) {
        return new Response(JSON.stringify({ success: true, duplicate: true, completed: !!esito.completata, id: esito.id }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(
        JSON.stringify({ success: true, id: esito.id, parsed }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  } catch (e) {
    console.error("ricevi-sdi error:", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: corsHeaders,
    });
  }
});
