/**
 * rdo-ai-estrai-offerta — legge il preventivo del fornitore (PDF o foto) e
 * PROPONE i prezzi per la griglia di confronto della richiesta d'offerta.
 *
 * Propone, non scrive: il risultato torna al browser, una persona lo guarda
 * riga per riga e decide cosa applicare. La regola dell'area RDO resta:
 * l'AI non mette mai un prezzo nel database da sola, perche' un preventivo
 * letto male vale piu' danni di dieci minuti di digitazione — ma dieci minuti
 * di digitazione per tre fornitori a settimana sono ore, e QUELLE le puo'
 * fare la macchina, con l'umano a controllare.
 *
 * Le voci della richiesta viaggiano numerate (1..N), mai con gli UUID: il
 * modello abbina numeri, il server ritraduce in id. Un numero inventato cade
 * nel vuoto; un UUID inventato sembrerebbe vero.
 */
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { aiOcrComplete as aiRouterComplete } from "../_shared/modelloOcr.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { base64ToBytes, bytesToBase64 } from "../_shared/base64.ts";
import { sha256Hex } from "../_shared/improntaDocumento.ts";
import { tipoFileDdt } from "../_shared/tipoFileDdt.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";
import { jsonOErrore } from "../_shared/letturaAPagine.ts";
import { num } from "../_shared/controlliDocumento.ts";
import { clientDelChiamante, richiediRigaVisibile } from "../_shared/permessoChiamante.ts";

const TASK = "rdo_estrai_offerta";
const MAX_DOC_BYTES = 10 * 1024 * 1024;
const LIMITE_GIORNALIERO = 20;

interface RigaProposta {
  voce_numero: number | null;
  voce_documento: string;
  prezzo_unitario: number | null;
  sconto_percentuale: number;
  aliquota_iva: number;
  disponibile: boolean;
  confidenza: number;
  nota: string | null;
}

interface Proposta {
  righe: RigaProposta[];
  totale_documento: number | null;
  giorni_consegna: number | null;
  validita_offerta: string | null;
  condizioni_pagamento: string | null;
  note_generali: string | null;
}

const SYSTEM_PROMPT = `Sei un impiegato dell'ufficio acquisti di un'impresa edile italiana.
Leggi preventivi dei fornitori (PDF o foto) e ne estrai i prezzi, abbinandoli alle voci di una richiesta d'offerta.
Regole:
- Abbina ogni voce del documento alla voce della richiesta piu' vicina per significato (misure, materiale, dimensioni). Se nessuna corrisponde, voce_numero = null.
- I prezzi sono UNITARI e SENZA IVA, in euro. Se il documento mostra solo totali di riga, dividi per la quantita'.
- Se il fornitore scrive che un articolo non e' disponibile, disponibile = false e prezzo_unitario = null.
- confidenza (0-100): quanto sei sicuro DELL'ABBINAMENTO e della lettura del prezzo. Sotto 60 se hai dovuto interpretare.
- Non inventare MAI un prezzo: se non si legge, prezzo_unitario = null e nota che spiega.
- Date in formato YYYY-MM-DD. Numeri con il punto decimale.
Rispondi SOLO con il JSON richiesto, nessun altro testo.`;

function buildPrompt(
  fornitoreNome: string,
  rfqNumber: string,
  voci: Array<{ numero: number; descrizione: string; quantita: number; um: string }>,
): string {
  return `Il documento allegato e' il preventivo di "${fornitoreNome}" in risposta alla nostra richiesta d'offerta ${rfqNumber}.

VOCI DELLA NOSTRA RICHIESTA (abbina a queste, usando "voce_numero"):
${JSON.stringify(voci, null, 2)}

FORMATO OUTPUT OBBLIGATORIO (solo JSON):
{
  "righe": [
    {
      "voce_numero": <numero della voce richiesta, o null se la voce del documento non corrisponde a nessuna>,
      "voce_documento": "<descrizione come scritta nel documento>",
      "prezzo_unitario": <numero o null>,
      "sconto_percentuale": <numero, 0 se assente>,
      "aliquota_iva": <numero, 22 se non indicata>,
      "disponibile": <true|false>,
      "confidenza": <0-100>,
      "nota": "<dubbi o particolarita', o null>"
    }
  ],
  "totale_documento": <totale del preventivo se indicato, o null>,
  "giorni_consegna": <numero o null>,
  "validita_offerta": "<YYYY-MM-DD o null>",
  "condizioni_pagamento": "<testo o null>",
  "note_generali": "<condizioni rilevanti (trasporto, minimi d'ordine...), o null>"
}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }
  const corsH = getCorsHeaders(req);

  try {
    const { userId, supabaseAdmin } = await requireAuth(req, corsH);
    const body = await req.json().catch(() => ({}));
    const rfqSupplierId: string | undefined = body?.rfq_supplier_id;
    const documentBase64: string | undefined = body?.document_base64;
    const usaAllegatoEmail: boolean = body?.use_email_attachment === true;

    if (!rfqSupplierId) return errorResponse("rfq_supplier_id richiesto", 400, corsH);

    // ── Riga fornitore + richiesta + voci ─────────────────────────────
    const { data: rs, error: rsErr } = await supabaseAdmin
      .from("supplier_rfq_suppliers")
      .select("id, rfq_id, company_id, email_inbox_id, suppliers(name), supplier_rfqs(rfq_number, titolo)")
      .eq("id", rfqSupplierId)
      .single();
    if (rsErr || !rs) return errorResponse("Fornitore della richiesta non trovato", 404, corsH);

    await requireCompanyAccess(supabaseAdmin, userId, rs.company_id, corsH);
    await richiediRigaVisibile(clientDelChiamante(req, rs.company_id), "supplier_rfq_suppliers", rs.id, "Fornitore della richiesta non trovato", corsH);

    const { data: itemsLetti } = await supabaseAdmin
      .from("supplier_rfq_items")
      .select("id, descrizione, quantita, unita_misura, posizione")
      .eq("rfq_id", rs.rfq_id)
      .order("posizione");
    const items = (itemsLetti ?? []) as Array<{ id: string; descrizione: string | null; quantita: number | null; unita_misura: string | null }>;
    if (items.length === 0) {
      return errorResponse("La richiesta non ha voci: aggiungile prima di leggere il preventivo", 400, corsH);
    }

    // ── Tetto giornaliero per azienda (stessa logica della Verifica AI) ─
    const oggi = new Date().toISOString().slice(0, 10);
    const { count: usiOggi } = await supabaseAdmin
      .from("ai_call_ledger")
      .select("id", { count: "exact", head: true })
      .eq("company_id", rs.company_id)
      .eq("task_key", TASK)
      .eq("status", "success")
      .gte("created_at", `${oggi}T00:00:00Z`);
    if ((usiOggi ?? 0) >= LIMITE_GIORNALIERO) {
      return errorResponse(`Limite giornaliero raggiunto (${LIMITE_GIORNALIERO} letture/giorno). Riprova domani.`, 429, corsH);
    }

    // Carta e abbonamento qui; saldo e budget li controlla il router prima di chiamare il modello.
    const paymentBlock = await gateAiPayment(supabaseAdmin, rs.company_id, corsH);
    if (paymentBlock) return paymentBlock;

    // ── Il documento: caricato ora, oppure l'allegato dell'email ──────
    let base64 = documentBase64 ?? "";
    let nomeFile = "documento caricato";

    if (!base64 && usaAllegatoEmail) {
      if (!rs.email_inbox_id) {
        return errorResponse("Nessuna email agganciata a questo fornitore", 400, corsH);
      }
      const { data: allegatiLetti } = await supabaseAdmin
        .from("email_attachments")
        .select("filename, mime_type, storage_path, size_bytes")
        .eq("inbox_id", rs.email_inbox_id);
      // Meglio un PDF di una foto: e' il preventivo vero, non la firma in calce.
      const allegati = (allegatiLetti ?? []) as Array<{ filename: string | null; mime_type: string | null; storage_path: string; size_bytes: number | null }>;
      const buono = allegati
        .filter((a) => /pdf|image/.test(a.mime_type ?? ""))
        .sort((a, b) => (a.mime_type === "application/pdf" ? -1 : 1) - (b.mime_type === "application/pdf" ? -1 : 1))[0];
      if (!buono) {
        return errorResponse("L'email agganciata non ha allegati leggibili (PDF o immagini)", 400, corsH);
      }
      if ((buono.size_bytes ?? 0) > MAX_DOC_BYTES) {
        return errorResponse("Allegato troppo grande (max 10MB)", 400, corsH);
      }
      const { data: blob, error: dlErr } = await supabaseAdmin.storage
        .from("email-attachments")
        .download(buono.storage_path);
      if (dlErr || !blob) return errorResponse("Allegato non scaricabile dallo storage", 502, corsH);
      base64 = bytesToBase64(await blob.arrayBuffer());
      nomeFile = buono.filename ?? nomeFile;
    }

    if (!base64) return errorResponse("Nessun documento: carica un file o usa l'allegato email", 400, corsH);
    if (base64.length > MAX_DOC_BYTES * 1.34) {
      return errorResponse("Documento troppo grande (max 10MB)", 400, corsH);
    }

    // Il tipo lo dicono i byte: una foto PNG dichiarata JPEG veniva rifiutata dal modello.
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(base64.replace(/^data:[^,]*,/, ""));
    } catch {
      return errorResponse("Il file non è leggibile. Carica un PDF o una foto.", 400, corsH);
    }
    let mime = tipoFileDdt(bytes);
    const impronta = await sha256Hex(bytes);
    if (mime === "image/heic") {
      const { heicInJpeg } = await import("../_shared/conversioneHeic.ts");
      bytes = await heicInJpeg(bytes);
      mime = "image/jpeg";
    } else if (mime === "image/bmp") {
      const { bmpInPng } = await import("../_shared/conversioneBmp.ts");
      bytes = await bmpInPng(bytes);
      mime = "image/png";
    }
    if (!mime || !["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(mime)) {
      return errorResponse("Carica un PDF o una foto JPEG, PNG, WebP o HEIC.", 400, corsH);
    }
    const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;

    // ── Prompt ────────────────────────────────────────────────────────
    const voci = items.map((it, idx) => ({
      numero: idx + 1,
      descrizione: String(it.descrizione ?? ""),
      quantita: Number(it.quantita) || 1,
      um: String(it.unita_misura ?? "pz"),
    }));
    const fornitoreNome = (rs.suppliers as { name?: string } | null)?.name ?? "Fornitore";
    const rfqInfo = rs.supplier_rfqs as { rfq_number?: string } | null;

    const aiResult = await aiRouterComplete({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase: supabaseAdmin as any,
      taskKey: TASK,
      messages: [
        { role: "system", content: conRegoleDocumento(SYSTEM_PROMPT) },
        {
          role: "user",
          content: [
            { type: "text", text: buildPrompt(fornitoreNome, rfqInfo?.rfq_number ?? "", voci) },
            mime === "application/pdf"
              ? { type: "file", file: { filename: "offerta.pdf", file_data: dataUrl } }
              : { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
          ],
        },
      ],
      params: { temperature: 0, max_tokens: 12000, timeoutMs: 110_000 },
      responseFormat: { type: "json_object" },
      companyId: rs.company_id,
      userId,
      // Anche le voci fanno parte della richiesta: cambiate quelle, è un'altra lettura.
      idempotencyKey: await buildStableAiIdempotencyKey(TASK, [rs.company_id, userId, rfqSupplierId, impronta, voci]),
    });
    const grezza = jsonOErrore(aiResult) as Partial<Proposta>;

    const lette = (Array.isArray(grezza.righe) ? grezza.righe : []).filter((r) => r && typeof r === "object");
    const righe = lette.map((r) => {
      const prezzo = num(r.prezzo_unitario);
      // Dubbi che si vedono senza AI: la riga resta, ma sotto il 60% parte deselezionata e una persona la guarda.
      const doppia = typeof r.voce_numero === "number" && lette.filter((x) => x.voce_numero === r.voce_numero).length > 1;
      const dubbio = prezzo !== null && prezzo < 0 ? "Prezzo negativo: controlla sul documento."
        : doppia ? "Più righe del documento abbinate alla stessa voce: scegli quella giusta." : null;
      const confidenza = Math.max(0, Math.min(100, num(r.confidenza) ?? 0));
      const idx = typeof r.voce_numero === "number" ? r.voce_numero - 1 : -1;
      const item = idx >= 0 && idx < items.length ? items[idx] : null;
      return {
        rfq_item_id: item?.id ?? null,
        voce_richiesta: item?.descrizione ?? null,
        voce_documento: String(r.voce_documento ?? ""),
        prezzo_unitario: prezzo !== null && prezzo < 0 ? null : prezzo,
        sconto_percentuale: num(r.sconto_percentuale) ?? 0,
        aliquota_iva: num(r.aliquota_iva) ?? 22,
        disponibile: r.disponibile !== false,
        confidenza: dubbio ? Math.min(50, confidenza) : confidenza,
        dubbio,
        nota: [dubbio, r.nota].filter(Boolean).join(" ") || null,
      };
    });

    return jsonResponse({
      ok: true,
      file: nomeFile,
      righe,
      totale_documento: num(grezza.totale_documento),
      giorni_consegna: num(grezza.giorni_consegna),
      validita_offerta: grezza.validita_offerta ?? null,
      condizioni_pagamento: grezza.condizioni_pagamento ?? null,
      note_generali: grezza.note_generali ?? null,
      tokens: aiResult.totalTokens,
    }, 200, corsH);
  } catch (err) {
    if (err instanceof Response) return err;
    const noto = erroreAiPerUtente(err);
    if (noto) return jsonResponse(noto.body, noto.status, corsH);
    const msg = err instanceof Error ? err.message : "Errore interno";
    console.error("[rdo-ai-estrai-offerta]", msg);
    return errorResponse(msg, 500, corsH);
  }
});
