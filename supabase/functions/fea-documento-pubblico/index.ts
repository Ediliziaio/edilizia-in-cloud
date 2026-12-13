// Tocco del 31/10/2026: clausole del contratto di subappalto nuove (_shared/clausoleFirma.ts, testo standard
// di Dimora reso generico). Il deploy guarda solo la cartella della funzione: senza questa riga resterebbero le vecchie.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { missingCampoDocument, CAMPO_DOCUMENT_REQUIRED } from "../_shared/campoDocumentGuard.ts";
import { getBrandingForCompany } from "../_shared/getBranding.ts";
import { clausoleDellaFirma, informativaPrivacyDellaFirma } from "../_shared/clausoleFirma.ts";
import { mascheraTelefono } from "../_shared/telefonoE164.ts";
import { DICHIARAZIONE_VERSIONE, ipDellaRichiesta, statoIdentificazione, testoDichiarazione } from "../_shared/firmaAvanzata.ts";

function mascheraEmail(email: string | null | undefined): string | null {
  if (!email || !email.includes("@")) return null;
  const [u, d] = email.split("@");
  const testa = u.length <= 2 ? u[0] ?? "" : u.slice(0, 2);
  return `${testa}${"*".repeat(Math.max(2, Math.min(6, u.length - testa.length)))}@${d}`;
}

Deno.serve(async (req: Request) => {
  const corsH = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsH });
  }

  const errore = (status: number, message: string) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { ...corsH, "Content-Type": "application/json" },
    });

  try {
    const body = await req.json();
    const { token } = body;

    if (!token) {
      return errore(400, "token obbligatorio");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Carica sigReq via token. I link costruiti con quotes.signature_token
    // (uuid, quindi con i trattini) devono trovare la richiesta il cui token è
    // la stessa stringa senza trattini.
    const tokenPulito = String(token).trim();
    if (!/^[A-Za-z0-9-]{8,80}$/.test(tokenPulito)) {
      return errore(400, "token non valido");
    }
    const variantiToken = Array.from(new Set([tokenPulito, tokenPulito.replace(/-/g, "")]));
    const { data: sigReq, error: fetchErr } = await supabaseAdmin
      .from("signature_requests")
      .select("id, status, tipo_documento, tipo_firmatario, signer_name, signer_email, expires_at, otp_scadenza, sessione_id, order_id, quote_id, fv_progetto_id, contratto_subappalto_id, appalto_sal_id, sal_id, odv_id, company_id, signed_at, categoria, signer_phone, otp_canale, signed_pdf_path, documento_path, livello_firma, gruppo_firma_id, clausole_da_approvare")
      .in("token", variantiToken)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (fetchErr || !sigReq) {
      return errore(404, "Link di firma non trovato o scaduto");
    }

    // Guardia stato: link non più utilizzabile (annullato, scaduto o rifiutato).
    // NB: 'signed' è gestito subito dopo con schermata di conferma dedicata.
    if (sigReq.status === "expired" || sigReq.status === "cancelled") {
      return errore(410, "Questo link di firma non è più valido: è scaduto o è stato annullato.");
    }
    if (sigReq.status === "refused") {
      return errore(410, "Questo documento è stato rifiutato e non è più firmabile.");
    }

    // Guardia scadenza server-side: se la data di scadenza è passata e il documento
    // non è stato firmato, il link è scaduto (410) — non aprire il documento.
    if (
      sigReq.status !== "signed" &&
      sigReq.expires_at &&
      new Date(sigReq.expires_at) < new Date()
    ) {
      // Allinea lo stato in DB (best-effort) così i controlli successivi sono coerenti.
      await supabaseAdmin
        .from("signature_requests")
        .update({ status: "expired" })
        .eq("id", sigReq.id)
        .neq("status", "signed");
      return errore(410, "Link di firma scaduto");
    }

    // Preventivo cointestato: l'altro intestatario e se ha già firmato (solo nome e stato).
    let altriFirmatari: Array<{ nome: string; firmato: boolean }> = [];
    if (sigReq.gruppo_firma_id) {
      const { data: altri } = await supabaseAdmin
        .from("signature_requests")
        .select("signer_name, status, ordine_firmatario")
        .eq("gruppo_firma_id", sigReq.gruppo_firma_id)
        .neq("id", sigReq.id)
        .order("ordine_firmatario");
      altriFirmatari = (altri ?? []).map((a: { signer_name: string | null; status: string }) => ({
        nome: a.signer_name ?? "Cointestatario", firmato: a.status === "signed",
      }));
    }

    // Già firmato: non esporre l'intero flusso, solo i dati per la conferma
    if (sigReq.status === "signed") {
      let pdfFirmatoUrl: string | null = null;
      let signedPath = sigReq.signed_pdf_path;
      if (sigReq.tipo_documento === "fv" && !signedPath?.endsWith("-completo.pdf")) {
        try {
          const { assicuraPdfFirmato } = await import("../_shared/pdfFirmato.ts");
          signedPath = (await assicuraPdfFirmato(supabaseAdmin, sigReq.id)).path;
        } catch {
          // Never offer the old certificate alone as the complete FV document.
          signedPath = null;
        }
      }
      if (signedPath?.startsWith(`${sigReq.company_id}/`)) {
        const { data: file } = await supabaseAdmin.storage.from("quote-pdfs")
          .createSignedUrl(signedPath, 3600, { download: "documento-firmato.pdf" });
        pdfFirmatoUrl = file?.signedUrl ?? null;
      }
      return new Response(
        JSON.stringify({
          already_signed: true,
          signed_at: sigReq.signed_at ?? null,
          tipo_documento: sigReq.tipo_documento ?? "order",
          signer_name: sigReq.signer_name,
          pdf_firmato_url: pdfFirmatoUrl,
          altri_firmatari: altriFirmatari,
        }),
        { status: 200, headers: { ...corsH, "Content-Type": "application/json" } }
      );
    }

    if (missingCampoDocument(sigReq.tipo_documento, sigReq.categoria)) {
      return errore(422, CAMPO_DOCUMENT_REQUIRED);
    }
    // Nome azienda
    const { data: company } = await supabaseAdmin
      .from("companies")
      .select("name, phone, email")
      .eq("id", sigReq.company_id)
      .single();

    const branding = await getBrandingForCompany(supabaseAdmin, sigReq.company_id);
    const azienda_nome = company?.name ?? branding.platformName;

    // Carica dettagli documento in base al tipo
    let documento_titolo = "Documento";
    let pdf_url: string | null = null;
    let titolo: string | null = null;
    let importo_totale: number | null = null;

    const tipo = sigReq.tipo_documento ?? "order";

    if (tipo === "sessione" && sigReq.sessione_id) {
      const { data: sessione } = await supabaseAdmin
        .from("documento_sessioni")
        .select("nome, pdf_url")
        .eq("id", sigReq.sessione_id)
        .single();
      if (sessione) {
        documento_titolo = sessione.nome;
        pdf_url = sessione.pdf_url ?? null;
      }
    } else if (tipo === "quote" && sigReq.quote_id) {
      const { data: quote } = await supabaseAdmin
        .from("quotes")
        .select("title, quote_number, pdf_storage_path, total")
        .eq("id", sigReq.quote_id)
        .single();
      if (quote) {
        documento_titolo = `Preventivo ${quote.quote_number}`;
        titolo = quote.title ?? null;
        importo_totale = quote.total != null ? Number(quote.total) : null;
        // Il PDF congelato all'invio: senza, il cliente firmava senza vedere il documento.
        if (quote.pdf_storage_path) {
          const { data: firmato } = await supabaseAdmin.storage
            .from("quote-pdfs")
            .createSignedUrl(quote.pdf_storage_path, 3600);
          pdf_url = firmato?.signedUrl ?? null;
        }
      }
    } else if (tipo === "fv" && sigReq.fv_progetto_id) {
      const { data: progetto } = await supabaseAdmin
        .from("fv_progetti")
        .select("numero, pdf_vendita_url")
        .eq("id", sigReq.fv_progetto_id)
        .single();
      if (progetto) {
        documento_titolo = `Preventivo fotovoltaico ${progetto.numero ?? ""}`.trim();
        if (progetto.pdf_vendita_url) {
          const { data: firmato } = await supabaseAdmin.storage
            .from("fv-progetti")
            .createSignedUrl(progetto.pdf_vendita_url, 3600);
          pdf_url = firmato?.signedUrl ?? null;
        }
      }
    } else if (tipo === "order" && sigReq.order_id) {
      const { data: order } = await supabaseAdmin
        .from("orders")
        .select("order_code, description")
        .eq("id", sigReq.order_id)
        .single();
      if (order) {
        documento_titolo = `Ordine ${order.order_code}`;
      }
    } else if (tipo === "odv" && sigReq.odv_id) {
      // Lavori extra e varianti (06/11/2026): prima diceva solo «Variante», senza numero né importo.
      const { data: v } = await supabaseAdmin
        .from("ordini_variazione")
        .select("numero_odv, titolo, impatto_economico, order_id")
        .eq("id", sigReq.odv_id)
        .maybeSingle();
      documento_titolo = v?.numero_odv ? `Lavori extra n. ${v.numero_odv}` : "Lavori extra";
      titolo = v?.titolo ?? null;
      // La pagina scrive «IVA inclusa»: qui si manda quello che il cliente paga davvero, non
      // l'imponibile della variante (06/11/2026). Con IVA 0 (reverse charge) i due coincidono.
      if (v) {
        const netto = Number(v.impatto_economico) || 0;
        const { data: o } = await supabaseAdmin.from("orders").select("vat_rate").eq("id", v.order_id).maybeSingle();
        const aliquota = Number(o?.vat_rate);
        importo_totale = Number.isFinite(aliquota) && aliquota > 0
          ? Math.round(netto * (1 + aliquota / 100) * 100) / 100
          : netto;
      }
    } else if (tipo === "odv") {
      documento_titolo = "Lavori extra";
    } else if (tipo === "sal" && sigReq.sal_id) {
      const { data: s } = await supabaseAdmin.from("sal_records").select("numero_sal, importo_totale").eq("id", sigReq.sal_id).maybeSingle();
      if (s) {
        documento_titolo = `Verbale SAL n. ${s.numero_sal}`;
        importo_totale = Number(s.importo_totale) || 0;
      }
    } else if (tipo === "rendiconto" && sigReq.appalto_sal_id) {
      const { data: s } = await supabaseAdmin.from("appalto_sal").select("numero, periodo_dal, periodo_al, totale, pdf_path").eq("id", sigReq.appalto_sal_id).maybeSingle();
      if (s) {
        documento_titolo = `Rendiconto n. ${s.numero}`;
        titolo = `Dal ${String(s.periodo_dal).split("-").reverse().join("/")} al ${String(s.periodo_al).split("-").reverse().join("/")}`;
        importo_totale = Number(s.totale) || 0;
        if (s.pdf_path) {
          const { data: file } = await supabaseAdmin.storage.from("quote-pdfs").createSignedUrl(s.pdf_path, 3600);
          pdf_url = file?.signedUrl ?? null;
        }
      }
    } else if (tipo === "subappalto" && sigReq.contratto_subappalto_id) {
      const { data: contratto } = await supabaseAdmin
        .from("contratti_subappalto")
        .select("numero_contratto, descrizione_lavori, importo_contrattuale, oneri_sicurezza, pdf_path")
        .eq("id", sigReq.contratto_subappalto_id)
        .single();
      if (contratto) {
        documento_titolo = `Contratto di subappalto${contratto.numero_contratto ? ` ${contratto.numero_contratto}` : ""}`;
        titolo = contratto.descrizione_lavori ?? null;
        importo_totale = (Number(contratto.importo_contrattuale) || 0) + (Number(contratto.oneri_sicurezza) || 0);
        if (contratto.pdf_path) {
          const { data: file } = await supabaseAdmin.storage.from("quote-pdfs").createSignedUrl(contratto.pdf_path, 3600);
          pdf_url = file?.signedUrl ?? null;
        }
      }
    }

    // Dal 22/10/2026 chi firma vede la copia congelata all'invio, non la fonte viva.
    if (sigReq.documento_path) {
      const { data: copia } = await supabaseAdmin.storage.from("quote-pdfs").createSignedUrl(sigReq.documento_path, 3600);
      pdf_url = copia?.signedUrl ?? null;
    }

    // Firma avanzata: al primo documento con l'azienda chi firma si identifica.
    const avanzata = sigReq.livello_firma === "avanzata";
    const identita = avanzata ? await statoIdentificazione(supabaseAdmin, sigReq.company_id, sigReq.signer_email) : null;

    // Per B2C: carica fea_configurazione
    let b2c_testo_recesso: string | null = null;
    let b2c_clausole: unknown[] | null = null;

    if (sigReq.tipo_firmatario === "b2c") {
      const { data: feaConfig } = await supabaseAdmin
        .from("fea_configurazione")
        .select("testo_recesso_b2c, clausole_vess")
        .eq("company_id", sigReq.company_id)
        .single();

      if (feaConfig) {
        b2c_testo_recesso = feaConfig.testo_recesso_b2c ?? null;
      }
    }

    // Le clausole da approvare a parte (art. 1341 c.c.) valgono per ogni firmatario
    // di un contratto, non solo per i privati.
    const clausole1341 = await clausoleDellaFirma(supabaseAdmin, sigReq);
    const informativa_privacy = await informativaPrivacyDellaFirma(supabaseAdmin, sigReq);
    if (sigReq.tipo_firmatario === "b2c") b2c_clausole = clausole1341;

    // Audit log link_aperto
    await supabaseAdmin.from("fea_audit_log").insert({
      request_id: sigReq.id,
      company_id: sigReq.company_id,
      evento: "link_aperto",
      ip: ipDellaRichiesta(req),
      user_agent: req.headers.get("user-agent") ?? null,
    });

    // Costruisci e ritorna payload FEASessionePubblica
    const payload = {
      request_id: sigReq.id,
      tipo_documento: tipo,
      tipo_firmatario: sigReq.tipo_firmatario,
      signer_name: sigReq.signer_name,
      azienda_nome,
      documento_titolo,
      pdf_url,
      status: sigReq.status,
      expires_at: sigReq.expires_at,
      signed_at: sigReq.signed_at ?? null,
      b2c_testo_recesso,
      b2c_clausole,
      clausole_1341: clausole1341,
      // Da accettare con una spunta prima di firmare un contratto.
      informativa_privacy,
      // Dettagli che il cliente vuole vedere prima di firmare
      titolo,
      importo_totale,
      azienda_telefono: company?.phone ?? null,
      azienda_email: company?.email ?? null,
      // Email a cui arriva il codice, mascherata (m***o@esempio.it)
      signer_email_mascherata: mascheraEmail(sigReq.signer_email),
      // Il codice è arrivato anche via SMS a questo numero (solo se l'SMS è davvero partito)
      signer_telefono_mascherato: sigReq.otp_canale === "sms" ? mascheraTelefono(sigReq.signer_phone) : null,
      livello_firma: avanzata ? "avanzata" : "semplice",
      // Documento d'identità da caricare (se l'azienda non l'ha già fatto) e condizioni da accettare.
      identificazione_richiesta: !!identita?.serveDocumento,
      dichiarazione_richiesta: !!identita?.serveDichiarazione,
      dichiarazione_fea: identita?.serveDichiarazione
        ? { versione: DICHIARAZIONE_VERSIONE, testo: testoDichiarazione(azienda_nome, branding.siteUrl) }
        : null,
      altri_firmatari: altriFirmatari,
      // Se un OTP è ancora valido, la pagina salta l'invio e mostra subito i 6 campi
      otp_valido_fino: sigReq.otp_scadenza && new Date(sigReq.otp_scadenza) > new Date(Date.now() + 30_000)
        ? sigReq.otp_scadenza
        : null,
    };

    return new Response(
      JSON.stringify(payload),
      { status: 200, headers: { ...corsH, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("fea-documento-pubblico error:", err);
    return new Response(
      JSON.stringify({ error: "Errore interno del server" }),
      { status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
    );
  }
});
// Ripubblicata il 24/10/2026 con la firma del cointestatario.
