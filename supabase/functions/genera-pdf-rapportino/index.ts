/** POST { rapportino_id }. Operational report, private assets, immutable editions. */
// 10/11/2026: il piè proprio di Impresa Vulcano (EB Garamond, quattro righe centrate) entra anche in rapportino e
// fine lavori, vedi render.ts. Il commento serve anche a far ripubblicare la funzione al CI.
// 10/11/2026 (secondo giro): logo grande della veste nella testata (Vulcano, il logo largo non si leggeva) e niente
// «0 h dichiarate» sulle fasi senza ore, vedi render.ts e model.ts.
// 10/11/2026 (terzo giro): rapportino e fine lavori nello stile unico dei documenti (_shared/stileDocumenti.ts):
// logo a sinistra su bianco senza fascia né riquadro, titolo a destra, filetto d'accento, sezioni, tabelle, riquadri e
// piè uguali agli altri documenti. Vedi render.ts.
// 22/12/2026: pallini, «≥» ed emoji non escono più come «?», righe alternate visibili, vedi render.ts.
// 15/11/2026: nuove sezioni «Mezzi e attrezzature» (mezzi_usati) e «Sottofasi» in ogni fase. Vedi render.ts.
import { normalizzaModelloPdf } from "../_shared/modelliPdfOperativi.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth } from "../_shared/auth.ts";
import { getBrandingForCompany } from "../_shared/getBranding.ts";
import { fetchWithTimeout } from "../_shared/fetchWithTimeout.ts";
import { dayBounds, reportAsset, rows, text, type RecordData } from "./model.ts";
import { renderRapportino } from "./render.ts";

Deno.serve(async (req: Request) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return errorResponse("Metodo non consentito", 405, cors);
  try {
    const { userId, supabaseAdmin: admin } = await requireAuth(req, cors);
    const { rapportino_id: id } = await req.json();
    if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return errorResponse("Identificativo rapportino non valido", 400, cors);
    const baseUrl = Deno.env.get("SUPABASE_URL")!;
    // Company membership alone must not let a worker export a colleague's report.
    // 23/11/2026: si chiede alla VISTA, non alla tabella. Dal 12/11 la regola restrittiva office_financial_select
    // nasconde campo_rapportini a chi non ha i diritti d'ufficio: ogni operaio riceveva 403 sul proprio rapportino
    // e il PDF non nasceva più (Demo 2: 14 su 24 nell'ultimo mese). La vista applica le stesse regole sulle righe.
    const caller = createClient(baseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization")! } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    // 23/11/2026: lettura dalle viste *_visibili per gli operai (ripubblicata dopo il giro CI saltato).
    const { data: allowed, error: accessError } = await caller.from("campo_rapportini_visibili").select("id").eq("id", id).maybeSingle();
    if (accessError || !allowed) return errorResponse("Rapportino non disponibile o non autorizzato", 403, cors);
    const { data: rap, error: reportError } = await admin.from("campo_rapportini")
      .select("*, autore:profiles!campo_rapportini_user_id_fkey(first_name, last_name), ordine:orders!campo_rapportini_order_id_fkey(order_code, description, client_name, work_address, indirizzo_lavori)")
      .eq("id", id).single();
    if (reportError || !rap) return errorResponse("Rapportino non trovato", 404, cors);
    const { data: profile } = await admin.from("profiles").select("company_id").eq("id", userId).single();
    // Preserve the existing tenant boundary; do not introduce new role exceptions.
    if (!profile || profile.company_id !== rap.company_id) return errorResponse("Non autorizzato", 403, cors);
    const [{ data: company, error: companyError }, branding] = await Promise.all([
      admin.from("companies").select("name, business_name, logo_url, brand_primary_color, brand_secondary_color, legal_address, legal_city, legal_postal_code, legal_province, email, phone, vat_number").eq("id", rap.company_id).single(),
      getBrandingForCompany(admin, rap.company_id),
    ]);
    if (companyError || !company) return errorResponse("Dati azienda non disponibili", 500, cors);
    const warnings: string[] = [];
    let phases: RecordData[] = [];
    // Inserito dall'ufficio: nel documento si legge chi l'ha fatto davvero.
    if (rap.ufficio_created_by) {
      const { data: chi } = await admin.from("profiles").select("first_name, last_name").eq("id", rap.ufficio_created_by).maybeSingle();
      const nome = [chi?.first_name, chi?.last_name].filter(Boolean).join(" ").trim();
      if (nome) (rap as Record<string, unknown>).inserito_da = nome;
    }
    const phaseIds = rows(rap.fasi_lavorate).map(p => text(p.phase_id)).filter(Boolean);
    if (phaseIds.length && rap.order_id) {
      const { data, error } = await admin.from("order_work_phases").select("id, name").eq("order_id", rap.order_id).in("id", phaseIds);
      if (error) warnings.push("Nomi delle lavorazioni non disponibili: sono riportati i riferimenti registrati.");
      else phases = data ?? [];
    }
    // Sottofasi: nome e unità (dalle voci della sottofase) di quelle che il rapportino tocca.
    const subphases = new Map<string, { nome: string; unita: string | null; position: number | null; quantita: number | null }>();
    // Solo le fasi già verificate su questa commessa (`phases`), mai gli id scritti nel rapportino.
    const fasiVerificate = phases.map(p => text(p.id)).filter(Boolean);
    if (fasiVerificate.length && rows(rap.fasi_lavorate).some(p => p.sottofasi_fatte || p.sottofasi_avanzate || p.sottofasi_lavorate)) {
      // `quantita_contratto` serve a scrivere «6 di 26 cad» invece di «6 cad»: senza, il numero del
      // rapportino non si confronta con niente, e il PDF dice meno di quello che si legge a schermo.
      const { data: sotto, error } = await admin.from("order_work_subphases").select("id, name, position, quantita_contratto, unita_contratto").in("phase_id", fasiVerificate);
      if (error) warnings.push("Nomi delle sottofasi non disponibili.");
      const elenco = (sotto ?? []) as { id: string; name: string; position: number | null; quantita_contratto: number | null; unita_contratto: string | null }[];
      const ids = elenco.map(s => s.id);
      const { data: voci } = ids.length ? await admin.from("order_work_phase_voci").select("subphase_id, unita").in("subphase_id", ids) : { data: [] };
      const unita = new Map(((voci ?? []) as { subphase_id: string; unita: string | null }[]).filter(v => v.unita).map(v => [v.subphase_id, v.unita as string]));
      for (const s of elenco) subphases.set(s.id, {
        nome: s.name, unita: unita.get(s.id) ?? s.unita_contratto ?? null, position: s.position,
        quantita: s.quantita_contratto == null ? null : Number(s.quantita_contratto),
      });
    }
    // Il previsto del computo per ogni materiale citato: serve a scrivere «20 di 300 sacchi».
    // Si chiedono solo le righe materiale della commessa, con colonne esplicite e nessun prezzo.
    const materiali = new Map<string, { nome: string; quantita: number | null; unita: string | null }>();
    if (rap.order_id && rows(rap.materiali_usati).length) {
      const { data: righe, error } = await admin.from("order_items")
        .select("id, name, quantity, unita_misura, stock_item_id").eq("order_id", rap.order_id);
      if (error) warnings.push("Quantità previste dei materiali non disponibili: restano quelle dichiarate.");
      for (const r of (righe ?? []) as { id: string; name: string | null; quantity: number | null; unita_misura: string | null; stock_item_id: string | null }[]) {
        const nota = { nome: r.name ?? "", quantita: r.quantity == null ? null : Number(r.quantity), unita: r.unita_misura };
        // La riga si ritrova per id, per articolo di magazzino e per nome: il rapportino può averla
        // citata in uno qualunque dei tre modi (vedi chiaveMateriale).
        for (const k of [`voce:${r.id}`, r.stock_item_id ? `magazzino:${r.stock_item_id}` : "", r.name ? `nome:${r.name.toLowerCase()}` : ""]) {
          if (k && !materiali.has(k)) materiali.set(k, nota);
        }
      }
    }
    let punches: RecordData[] = [];
    const bounds = dayBounds(text(rap.data_lavoro));
    if (bounds && rap.user_id && rap.order_id) {
      // Read events under caller RLS. This adds no new privilege for time records.
      const { data, error } = await caller.from("campo_timbrature").select("tipo, timestamp_evento")
        .eq("company_id", rap.company_id).eq("user_id", rap.user_id).eq("order_id", rap.order_id)
        .gte("timestamp_evento", bounds.start).lt("timestamp_evento", bounds.end)
        .order("timestamp_evento", { ascending: true });
      if (error) warnings.push("Timbrature non disponibili in questa edizione: le ore restano dichiarate.");
      else punches = data ?? [];
    }
    const loadImage = async (ref: string, kind: "photo" | "signature" | "logo") => {
      const asset = reportAsset(ref, rap.company_id, baseUrl);
      if (asset) {
        const { data, error } = await admin.storage.from(asset.bucket).download(asset.path);
        if (error || !data || data.size > 12 * 1024 * 1024) return null;
        return new Uint8Array(await data.arrayBuffer());
      }
      // Work photos/signatures must be tenant-scoped storage objects. No arbitrary fetch.
      if (kind !== "logo") return null;
      try {
        const url = new URL(ref);
        if (url.protocol !== "https:" || ![new URL(baseUrl).origin, "https://app.ediliziaincloud.com"].includes(url.origin)) return null;
        const response = await fetchWithTimeout(ref, { timeoutMs: 8000, redirect: "error" });
        if (!response.ok || Number(response.headers.get("content-length")) > 2 * 1024 * 1024) return null;
        const data = new Uint8Array(await response.arrayBuffer());
        return data.length <= 2 * 1024 * 1024 ? data : null;
      } catch { return null; }
    };
    // Il viaggio del rapportino del trasporto (24/11/2026): luoghi, mezzo, DDT, km e ore. Niente prezzi.
    const { data: viaggi, error: viaggiError } = await admin.from("rapportino_voci_libere")
      .select("viaggio").eq("rapportino_id", id).not("viaggio", "is", null).order("created_at", { ascending: true });
    if (viaggiError) warnings.push("Dati del viaggio non disponibili in questa edizione.");
    const tipoModello = rap.lavoro_completato === true ? "fine_lavori" : "rapportino";
    const { data: modello, error: modelloError } = await admin.from("company_document_templates").select("config").eq("company_id", rap.company_id).eq("document_type", tipoModello).maybeSingle();
    if (modelloError) return errorResponse("Modello PDF non disponibile: riprova la generazione.", 500, cors);
    const generatedAt = new Date().toISOString();
    const revision = Date.now().toString(36) + "-" + crypto.randomUUID().slice(0, 8);
    const result = await renderRapportino({ report: rap, company: { ...company, name: company.business_name || company.name }, branding: { ...branding, logoUrl: company.logo_url || undefined, primaryColor: company.brand_primary_color || branding.primaryColor, secondaryColor: company.brand_secondary_color }, phases, punches, warnings, revision, generatedAt, modelloPdf: normalizzaModelloPdf(tipoModello, modello?.config), subphases, materiali, viaggi: viaggi ?? [] }, loadImage);
    // Every edition has its own object; previous exports are never overwritten.
    // v4 = documento a blocchi (schede per fase). Cambiare il numero fa rigenerare, alla prima apertura, i PDF già fatti.
    const path = rap.company_id + "/" + id + "/rapportino-v4-" + revision + ".pdf";
    const { error: uploadError } = await admin.storage.from("campo-rapportini").upload(path, result.bytes, { contentType: "application/pdf", upsert: false });
    if (uploadError) return errorResponse("Impossibile salvare il PDF. Il rapportino rimane salvato: riprova.", 500, cors);
    // Canonical legacy-compatible locator; opening still requires a signed URL.
    const { data: urlData } = admin.storage.from("campo-rapportini").getPublicUrl(path);
    const pdfUrl = urlData.publicUrl;
    if (!rap.updated_at) return errorResponse("Versione del rapportino non disponibile", 409, cors);
    const { data: updated, error: updateError } = await admin.from("campo_rapportini").update({ pdf_url: pdfUrl })
      .eq("id", id).eq("company_id", rap.company_id).eq("updated_at", rap.updated_at).select("id").maybeSingle();
    if (updateError) return errorResponse("PDF creato ma non collegato al rapportino. Riprova.", 500, cors);
    if (!updated) return errorResponse("Il rapportino è cambiato durante la generazione. Rigenera il PDF aggiornato.", 409, cors);
    return jsonResponse({ pdf_url: pdfUrl, revision, warnings: result.warnings, page_count: result.pageCount }, 200, cors);
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("genera-pdf-rapportino:", error);
    return errorResponse("Generazione PDF non riuscita. Il rapportino rimane salvato: riprova.", 500, cors);
  }
});
