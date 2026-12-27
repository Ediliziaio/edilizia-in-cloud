/**
 * ai-ddt-analyzer — Analisi AI di un DDT (Documento Di Trasporto) in entrata merce.
 *
 * Estrae da una foto/PDF del DDT: fornitore, numero/data documento e le righe
 * prodotto (descrizione, quantità, unità, prezzo, codice/barcode). Se viene passato
 * `warehouse_id`, fa anche il match server-side delle righe contro la giacenza
 * esistente (barcode → codice interno → nome) così il frontend pre-compila il carico.
 *
 * Pensato per essere RIUSABILE: la stessa funzione potrà essere chiamata in futuro
 * da WhatsApp Bot o da Silvio AI (basta passare file_base64 + company_id) per
 * registrare un arrivo merce inviando semplicemente la foto del DDT.
 *
 * Input:
 *   { file_base64: string, mime: string, company_id: uuid, warehouse_id?: uuid }
 *
 * Output:
 *   { success, extracted: { supplier_name, supplier_vat, ddt_number, ddt_date,
 *     items: [{ description, quantity, unit, unit_price, code, barcode }],
 *     confidenza_estrazione }, matches: [{ index, stock_item_id, matched_name,
 *     match_type }], ai_meta }
 */

import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { aiOcrComplete as aiRouterComplete } from "../_shared/modelloOcr.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { PROMPT_LETTORE_DDT as SYSTEM_PROMPT, parteFileDdt, improntaDdt } from "../_shared/lettoreDdt.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";
import { base64ToBytes } from "../_shared/base64.ts";
import { leggiJsonDalModello } from "../_shared/rispostaModello.ts";
import { istruzioniRilettura, leggiDocumentoVerificato, LetturaDocumentoIncompleta } from "../_shared/letturaDocumentoVerificata.ts";
import { pagineDegliOriginali, partiPerRilettura } from "../_shared/partiRiletturaDocumento.ts";
import { MODELLO_OCR as MODELLO_LETTURA_ACCURATA } from "../_shared/modelloOcr.ts";
import { DDT_EXTRACTION_VERSION } from "../_shared/estrazioneDdt.ts";
import { rimborsaAddebitoAi } from "../_shared/rimborsoAi.ts";
import { daVerificaDdt, ISTRUZIONI_VERIFICA_MAGAZZINO, perVerificaDdt } from "./adattatore.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;



function norm(s: unknown): string {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

Deno.serve(async (req: Request) => {
  const scadenza = Date.now() + 135_000;
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }
  const cors = getCorsHeaders(req);

  try {
    if (req.method !== "POST") {
      return errorResponse("Metodo non consentito", 405, cors);
    }

    const { userId, supabaseAdmin } = await requireAuth(req, cors);

    const body = await req.json().catch(() => ({}));
    const { file_base64, mime, image_url, company_id, warehouse_id, file_name } = body as {
      file_name?: string;
      file_base64?: string;
      mime?: string;
      image_url?: string;
      company_id?: string;
      warehouse_id?: string;
    };

    if (!company_id) return errorResponse("company_id obbligatorio", 400, cors);
    await requireCompanyAccess(supabaseAdmin, userId, company_id, cors, { soloInterni: true });
    const paymentBlock = await gateAiPayment(supabaseAdmin, company_id, cors);
    if (paymentBlock) return paymentBlock;
    if (!file_base64 && !image_url) {
      return errorResponse("file_base64 o image_url obbligatorio", 400, cors);
    }

    if (file_base64 && file_base64.length > 24 * 1024 * 1024) return errorResponse("DDT troppo grande (max 18 MB)", 413, cors);
    const fileContent = parteFileDdt({ base64: file_base64, url: image_url, mime, fileName: file_name });
    const fingerprint = file_base64
      ? await improntaDdt(file_base64)
      : image_url!;
    const idempotencyKey = await buildStableAiIdempotencyKey("ddt_ocr", [
      company_id,
      userId,
      mime ?? null,
      fingerprint,
    ]);

    const mimeRisolto = fileContent.type === "file" ? "application/pdf" : mime?.split(";")[0].trim().toLowerCase() || "image/jpeg";
    // Gli URL restano al provider: nessun fetch server verso indirizzi scelti dal chiamante.
    const originali = file_base64 ? [{ bytes: base64ToBytes(file_base64), mime: mimeRisolto, nome: file_name || "ddt" }] : [];
    const pagineAttese = originali.length ? await pagineDegliOriginali(originali) : null;
    const verifica = await leggiDocumentoVerificato<Awaited<ReturnType<typeof aiRouterComplete>>>({
      tipo: "ddt", pagineAttese, scadenza,
      rimborsa: (r, motivo) => rimborsaAddebitoAi(supabaseAdmin, { ledgerId: r.ledgerId, motivo }),
      leggi: async passo => {
        const selezionate = passo.tentativo && originali.length ? await partiPerRilettura(originali, passo.pagine) : [];
        const ai = await aiRouterComplete({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        supabase: supabaseAdmin as any,
        taskKey: "ddt_ocr",
        messages: [
          { role: "system", content: conRegoleDocumento(SYSTEM_PROMPT + ISTRUZIONI_VERIFICA_MAGAZZINO) },
          {
            role: "user",
            content: [
              { type: "text", text: "Estrai fornitore, numero/data DDT e tutte le righe prodotto da questo documento di trasporto." },
              ...(selezionate.length ? selezionate : [fileContent]),
              ...(passo.tentativo ? [{ type: "text", text: istruzioniRilettura(passo) }] : []),
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ] as any,
          },
        ],
        turnControl: passo.controlloTempo,
        ...(passo.tentativo ? { forceModel: MODELLO_LETTURA_ACCURATA, disableModelFallback: true } : {}),
        params: { temperature: 0, max_tokens: passo.tentativo && passo.modalita === "completa" ? 16000 : 10000,
          timeoutMs: Math.max(1, Math.min(passo.timeoutMs, scadenza - Date.now())) },
        responseFormat: { type: "json_object" },
        companyId: company_id,
        userId,
        idempotencyKey: `${idempotencyKey}:${DDT_EXTRACTION_VERSION}:${passo.tentativo}`,
      });
        const parsed = leggiJsonDalModello(ai.content);
        return parsed ? { ...ai, content: JSON.stringify(perVerificaDdt(parsed)) } : ai;
      },
    });
    const aiResult = verifica.risposta;
    const extracted: AnyObj = daVerificaDdt(verifica.dati);

    const items: AnyObj[] = Array.isArray(extracted.items) ? extracted.items : [];

    // ── Match server-side contro la giacenza del magazzino (se passato) ──
    // Per ogni riga estratta proviamo: barcode → codice interno → nome (fuzzy).
    // Restituiamo stock_item_id quando troviamo, così il frontend collega la riga
    // a un articolo esistente invece di crearne uno nuovo.
    type StockHit = { id: string; name: string | null; tracking_mode: string | null };
    type Match = { index: number; stock_item_id: string | null; matched_name: string | null; tracking_mode: string | null; match_type: string };
    const matches: Match[] = items.map((_, i): Match => ({ index: i, stock_item_id: null, matched_name: null, tracking_mode: null, match_type: "none" }));

    if (warehouse_id && items.length > 0) {
      const { data: stock } = await supabaseAdmin
        .from("warehouse_stock")
        .select("id, name, internal_code, barcode, tracking_mode")
        .eq("company_id", company_id)
        .eq("warehouse_id", warehouse_id)
        .limit(5000);
      const rows = (stock ?? []) as Array<{ id: string; name: string | null; internal_code: string | null; barcode: string | null; tracking_mode: string | null }>;

      const byBarcode = new Map<string, StockHit>();
      const byCode = new Map<string, StockHit>();
      const byName = new Map<string, StockHit>();
      for (const r of rows) {
        const hit: StockHit = { id: r.id, name: r.name, tracking_mode: r.tracking_mode };
        if (r.barcode) byBarcode.set(String(r.barcode).trim(), hit);
        if (r.internal_code) byCode.set(norm(r.internal_code), hit);
        if (r.name) byName.set(norm(r.name), hit);
      }

      items.forEach((it, i) => {
        const bc = it.barcode ? String(it.barcode).trim() : "";
        const code = norm(it.code);
        const nm = norm(it.description);
        let hit: StockHit | undefined;
        let type = "none";
        if (bc && byBarcode.has(bc)) { hit = byBarcode.get(bc); type = "barcode"; }
        else if (code && byCode.has(code)) { hit = byCode.get(code); type = "code"; }
        else if (nm && byName.has(nm)) { hit = byName.get(nm); type = "name"; }
        else if (nm) {
          // fuzzy: nome giacenza contenuto nella descrizione (o viceversa), min 4 char
          for (const [k, v] of byName) {
            if (k.length >= 4 && (nm.includes(k) || k.includes(nm))) { hit = v; type = "name_fuzzy"; break; }
          }
        }
        if (hit) {
          matches[i] = { index: i, stock_item_id: hit.id, matched_name: hit.name, tracking_mode: hit.tracking_mode, match_type: type };
        }
      });
    }

    return jsonResponse({
      success: true,
      extracted,
      matches,
      ai_meta: {
        model_used: aiResult.modelUsed,
        tokens: verifica.tentativi.reduce((s, r) => s + (r.totalTokens ?? 0), 0),
        cost_billed_eur: verifica.tentativi.reduce((s, r) => s + (r.rimborsato || r.chargeSkipped ? 0 : r.costBilledEur ?? 0), 0),
        letture: verifica.tentativi.length,
      },
    }, 200, cors);
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof LetturaDocumentoIncompleta) return errorResponse(err.message, 502, cors);
    const noto = erroreAiPerUtente(err);
    if (noto) return jsonResponse(noto.body, noto.status, getCorsHeaders(req));
    return errorResponse(`Errore interno: ${err instanceof Error ? err.message : String(err)}`, 500, getCorsHeaders(req));
  }
});

// 11/11/2026: ripubblicata per _shared/erroriAi.ts — anche «Abbonamento sospeso o scaduto» risponde 402 payment_method_required col testo vero.

// 18/11/2026: ripubblicata per _shared/documentoNonFidato.ts (niente falso avviso «istruzioni rivolte all'AI») e _shared/estrazioneDdt.ts (niente numero d'esempio copiabile).
