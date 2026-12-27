/**
 * ai-bank-statement-parser — Lettura AI di un estratto conto bancario (foto/PDF).
 *
 * Pensata per la TESORERIA MANUALE: le aziende che NON collegano la banca via
 * Open Banking possono caricare la foto/PDF dell'estratto conto e farne estrarre
 * i movimenti dall'AI. I movimenti riconosciuti tornano al frontend che li mostra
 * in anteprima e poi li inserisce in `bank_transactions` sul conto manuale scelto
 * (dedup su external_transaction_id lato client/hook).
 *
 * Riusabile: stesso pattern di ai-ddt-analyzer (vision + aiRouterComplete). Può
 * essere chiamata anche da WhatsApp/Silvio passando file_base64 + account_id.
 *
 * Input:
 *   { file_base64: string, mime_type?: string, mime?: string, account_id: uuid }
 *   (l'azienda viene derivata dall'account: nessun company_id da fidarsi lato client)
 *
 * Output:
 *   { transactions: [{ date: "YYYY-MM-DD", description: string, amount: number }],
 *     confidenza_estrazione, lettura: { pagine_mancanti, righe_scartate… }, quadratura, ai_meta }
 *   amount > 0 = entrata/accredito, amount < 0 = uscita/addebito.
 */

import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { aiOcrComplete as aiRouterComplete } from "../_shared/modelloOcr.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";
import { base64ToBytes } from "../_shared/base64.ts";
import { leggiAPagine, notaPagine, preparaPdfAPagine, riepilogoLettura, righeLette, sommaToken } from "../_shared/letturaAPagine.ts";
import { testoPerControllo, valoriAssenti } from "../_shared/controlliSenzaAi.ts";
import { movimentiLetti, quadraturaEstratto } from "../_shared/controlliEstrattoConto.ts";

const PAGINE_BLOCCO = 3;

const SYSTEM_PROMPT = `Sei un assistente esperto di contabilità italiana che legge gli ESTRATTI CONTO bancari (o liste movimenti) da foto o PDF.
Estrai TUTTI i movimenti in JSON STRUTTURATO. Non inventare: se data o importo non sono leggibili includi comunque la riga con quel valore null, così si sa che manca.

REGOLE FONDAMENTALI:
- "date": data contabile del movimento in formato ISO "YYYY-MM-DD". Gli estratti italiani usano spesso GG/MM/AAAA: convertila. Se manca l'anno usa quello indicato in intestazione.
- "amount": importo del movimento come NUMERO (punto come separatore decimale, niente simbolo €, niente separatore migliaia).
  * SEGNO OBBLIGATORIO: numero POSITIVO per ACCREDITI / ENTRATE / versamenti / bonifici in entrata (colonna "Avere", "Entrate", "Accrediti", "+").
  * numero NEGATIVO per ADDEBITI / USCITE / pagamenti / prelievi / commissioni (colonna "Dare", "Uscite", "Addebiti", "-").
  * Se l'estratto ha due colonne separate (dare/avere o entrate/uscite), deduci il segno dalla colonna in cui compare l'importo.
- "description": la causale/descrizione del movimento (beneficiario, causale, riferimento). Massimo 300 caratteri. Se assente usa "Movimento".
- IGNORA righe che non sono movimenti: saldo iniziale, saldo finale, totali, intestazioni di colonna, riepiloghi.
- Il "saldo progressivo" NON è un movimento: non estrarlo come riga.
- Includi UNA riga per ogni singolo movimento elencato, nell'ordine in cui appaiono.

- "saldo_iniziale" e "saldo_finale": i saldi del PERIODO dell'estratto, con segno (negativo se a debito), solo se stampati in queste pagine. Un "riporto" di pagina non è un saldo del periodo: null.
- "periodo": le date di inizio e fine dell'estratto come stampate, altrimenti null.

OUTPUT JSON ESATTO (nessun markdown, nessun testo fuori dal JSON):
{
  "transactions": [
    { "date": "YYYY-MM-DD", "description": "string", "amount": number }
  ],
  "saldo_iniziale": number | null,
  "saldo_finale": number | null,
  "periodo": "string | null",
  "confidenza_estrazione": "alta" | "media" | "bassa"
}`;

Deno.serve(async (req: Request) => {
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
    const { file_base64, mime_type, mime, image_url, account_id } = body as {
      file_base64?: string;
      mime_type?: string;
      mime?: string;
      image_url?: string;
      account_id?: string;
    };

    if (!account_id) return errorResponse("account_id obbligatorio", 400, cors);
    if (!file_base64 && !image_url) {
      return errorResponse("file_base64 o image_url obbligatorio", 400, cors);
    }

    // ── Deriva l'azienda dal conto (non ci fidiamo di un company_id lato client) ──
    const { data: account, error: accErr } = await supabaseAdmin
      .from("bank_accounts")
      .select("id, company_id, is_manual")
      .eq("id", account_id)
      .maybeSingle();
    if (accErr) return errorResponse("Errore lettura conto", 500, cors);
    if (!account?.company_id) return errorResponse("Conto non trovato", 404, cors);

    const company_id = account.company_id as string;
    await requireCompanyAccess(supabaseAdmin, userId, company_id, cors, { soloInterni: true });
    const paymentBlock = await gateAiPayment(supabaseAdmin, company_id, cors);
    if (paymentBlock) return paymentBlock;

    const effMime = (mime_type || mime || "application/pdf").split(";")[0].trim().toLowerCase();
    const isPdf = effMime === "application/pdf";
    const fileContent = file_base64
      ? `data:${effMime};base64,${file_base64}`
      : image_url!;
    const fingerprint = file_base64
      // L'intestazione può essere identica in estratti diversi: l'identità deve
      // comprendere anche i movimenti nelle pagine successive, non solo il prefisso.
      ? await buildStableAiIdempotencyKey("bank_stmt_file", [file_base64])
      : image_url!;
    const idempotencyKey = await buildStableAiIdempotencyKey("bank_statement_ocr", [
      company_id,
      account_id,
      userId,
      effMime,
      fingerprint,
      ...(isPdf ? ["pdf-file-v2"] : []),
    ]);

    const pdf = isPdf && file_base64 ? await preparaPdfAPagine(base64ToBytes(file_base64), PAGINE_BLOCCO) : null;
    const esito = await leggiAPagine({
      pagine: pdf?.pagine ?? null,
      pagineBlocco: PAGINE_BLOCCO,
      elenco: "transactions",
      alternativa: "movimenti",
      parallelo: Math.min(5, pdf?.insieme ?? 1),
      // Le pagine dopo la prima non ripetono l'anno: senza, «12/03» non è una data.
      contesto: (d) => typeof d.periodo === "string" && d.periodo.trim() ? `Periodo dell'estratto conto: ${d.periodo.trim().slice(0, 80)}.` : null,
      leggi: async (b) => {
        const contenuto = pdf && b.dal !== null ? `data:application/pdf;base64,${await pdf.parte(b.dal, b.al)}` : fileContent;
        return await aiRouterComplete({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          supabase: supabaseAdmin as any,
          taskKey: "bank_statement_ocr",
          messages: [
            { role: "system", content: conRegoleDocumento(SYSTEM_PROMPT) },
            {
              role: "user",
              content: [
                { type: "text", text: `Estrai tutti i movimenti (data, descrizione, importo con segno) da questo estratto conto.${notaPagine(b, pdf?.pagine ?? null)}` },
                isPdf
                  ? { type: "file", file: { filename: "estratto-conto.pdf", file_data: contenuto } }
                  : { type: "image_url", image_url: { url: contenuto } },
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
              ] as any,
            },
          ],
          params: { temperature: 0.05, max_tokens: 10000, timeoutMs: b.timeoutMs },
          responseFormat: { type: "json_object" },
          companyId: company_id,
          userId,
          idempotencyKey: `${idempotencyKey}${b.suffisso}`,
        });
      },
    });

    const { movimenti: transactions, scartate } = movimentiLetti(righeLette(esito, "transactions"));
    // Coi soli movimenti di metà documento i saldi non possono tornare: si dice cosa manca, non che i conti sono sbagliati.
    const completa = !esito.pagineMancanti.length && !esito.parziale;
    const quadratura = completa ? quadraturaEstratto(esito.blocchi.map((b) => b.dati), transactions) : null;
    // Se i saldi tornano gli importi sono giusti; altrimenti si cercano nel testo del PDF.
    const testo = isPdf && file_base64 && transactions.length && !quadratura?.quadra ? await testoPerControllo(base64ToBytes(file_base64), pdf?.pagine) : null;
    const assenti = testo ? valoriAssenti(transactions.map((m) => ({ riga: m.description, valore: m.amount })), testo) : null;
    const confidenze = esito.blocchi.map((b) => b.dati.confidenza_estrazione);

    return jsonResponse({
      transactions,
      confidenza_estrazione: ["bassa", "media", "alta"].find((c) => confidenze.includes(c)) ?? null,
      lettura: { ...riepilogoLettura(esito, scartate), controlli: { importi_da_verificare: assenti ?? [] } },
      quadratura,
      ai_meta: {
        model: esito.risposte[0]?.modelUsed ?? null,
        tokens: sommaToken(esito.risposte).totale,
        count: transactions.length,
      },
    }, 200, cors);
  } catch (e) {
    // requireAuth / requireCompanyAccess lanciano una Response già formattata.
    if (e instanceof Response) return e;
    const msg = e instanceof Error ? e.message : String(e);
    const noto = erroreAiPerUtente(e);
    if (noto) return jsonResponse(noto.body, noto.status, getCorsHeaders(req));
    return errorResponse(`Errore interno: ${msg}`, 500, getCorsHeaders(req));
  }
});

// 11/11/2026: ripubblicata per _shared/erroriAi.ts — anche «Abbonamento sospeso o scaduto» risponde 402 payment_method_required col testo vero.

// 18/11/2026: ripubblicata per _shared/documentoNonFidato.ts (niente falso avviso «istruzioni rivolte all'AI») e _shared/estrazioneDdt.ts (niente numero d'esempio copiabile).
