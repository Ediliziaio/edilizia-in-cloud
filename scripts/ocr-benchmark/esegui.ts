/** Banco locale: riusa preparazione, prompt, normalizzatore e revisione del gestionale. */
import { resolve, dirname, join, relative, isAbsolute } from "node:path";
import { DDT_EXTRACTION_PROMPT, DDT_EXTRACTION_VERSION, normalizeDdtPayload } from "../../supabase/functions/_shared/estrazioneDdt.ts";
import { conRegoleDocumento } from "../../supabase/functions/_shared/documentoNonFidato.ts";
import { parteDocumentoDdt } from "../../supabase/functions/_shared/lettoreDdt.ts";
import { bytesToBase64 } from "../../supabase/functions/_shared/base64.ts";
import { tipoFileDdt } from "../../supabase/functions/_shared/tipoFileDdt.ts";
import { bmpInPng } from "../../supabase/functions/_shared/conversioneBmp.ts";
import { heicInJpeg } from "../../supabase/functions/_shared/conversioneHeic.ts";
import { leggiDocumentoVerificato, istruzioniRilettura } from "../../supabase/functions/_shared/letturaDocumentoVerificata.ts";
import { pagineDegliOriginali, partiPerRilettura } from "../../supabase/functions/_shared/partiRiletturaDocumento.ts";
import { puoInviare, riepilogoCampi, riepilogoCosti, valutaCampi, type AnnotazioneCampo } from "./metriche.ts";

interface Documento { id: string; path: string; sha256: string; annotazioni?: AnnotazioneCampo[]; revisioneUmana?: boolean; origineAnnotazioni?: string }
interface Manifesto { models: string[]; documents: Documento[] }
type Preparato = { documento: Documento; originale: { bytes: Uint8Array; mime: string; nome: string }; pagine: number; parte: Awaited<ReturnType<typeof parteDocumentoDdt>> };
type RisultatoBanco = Record<string, unknown> & { fingerprint: string; model: string; pages: number; esiti: ReturnType<typeof valutaCampi> };
const sha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(b)))].map(x => x.toString(16).padStart(2, "0")).join("");
const oggetto = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};

export async function eseguiBenchmark(args: string[] = Deno.args, richiedi: typeof fetch = fetch) {
  const opzione = (nome: string, fallback: string) => args.find(v => v.startsWith(`--${nome}=`))?.split("=").slice(1).join("=") ?? fallback;
  const manifestoPath = opzione("manifest", "");
  if (!manifestoPath) throw new Error("Specifica --manifest=percorso.json. Senza --execute non vengono effettuate chiamate.");
  const esecuzione = args.includes("--execute");
  const budget = Number(opzione("budget-usd", "5")), riserva = Number(opzione("riserva-usd", "0.50"));
  const limite = Number(opzione("max-calls", "12")), maxDocumenti = Number(opzione("max-documents", "6"));
  if (!puoInviare([], limite, budget, riserva) || !Number.isSafeInteger(maxDocumenti) || maxDocumenti < 1) throw new Error("Limiti del banco non validi");
  const manifesto = JSON.parse(await Deno.readTextFile(manifestoPath)) as Manifesto;
  if (!Array.isArray(manifesto.models) || !manifesto.models.length || manifesto.models.length > 4
    || manifesto.models.some(m => typeof m !== "string" || !/^[a-z0-9][a-z0-9/_.:-]{1,199}$/i.test(m))
    || new Set(manifesto.models).size !== manifesto.models.length
    || !Array.isArray(manifesto.documents) || !manifesto.documents.length) throw new Error("Manifesto non valido");
  const prompt = conRegoleDocumento(DDT_EXTRACTION_PROMPT);
  const promptHash = await sha(new TextEncoder().encode(prompt));
  const sorgenti = ["estrazioneDdt.ts", "letturaDocumentoVerificata.ts", "controlliDocumento.ts", "partiRiletturaDocumento.ts", "lettoreDdt.ts", "documentoTestoPrima.ts", "documentoNonFidato.ts"];
  const codici = await Promise.all(sorgenti.map(nome => Deno.readTextFile(new URL(`../../supabase/functions/_shared/${nome}`, import.meta.url))));
  for (const nome of ["integritaDdt.ts", "numeri.ts", "evidenze.ts"]) codici.push(await Deno.readTextFile(new URL(`../../shared/documenti/${nome}`, import.meta.url)));
  const pipelineHash = await sha(new TextEncoder().encode(JSON.stringify(codici)));
  const preparati: Preparato[] = [];
  for (const d of manifesto.documents.slice(0, maxDocumenti)) {
    if (typeof d.id !== "string" || !/^[a-z0-9_-]{1,80}$/i.test(d.id) || typeof d.path !== "string" || !/^[a-f0-9]{64}$/i.test(d.sha256)) throw new Error("Documento manifesto non valido");
    d.sha256 = d.sha256.toLowerCase();
    if (preparati.some(p => p.documento.id === d.id)) throw new Error("ID documento duplicato");
    // Verifica anche le annotazioni prima del primo invio a pagamento.
    valutaCampi({}, d.annotazioni ?? []);
    const path = resolve(dirname(resolve(manifestoPath)), d.path);
    const dimensione = (await Deno.stat(path)).size;
    if (dimensione <= 0 || dimensione > 18 * 1024 * 1024) throw new Error(`Dimensione non ammessa: ${d.id}`);
    let bytes: Uint8Array = await Deno.readFile(path), mime = tipoFileDdt(bytes);
    if (await sha(bytes) !== d.sha256.toLowerCase()) throw new Error(`Originale cambiato: ${d.id}`);
    if (mime === "image/heic") { bytes = await heicInJpeg(bytes); mime = "image/jpeg"; }
    if (mime === "image/bmp") { bytes = await bmpInPng(bytes); mime = "image/png"; }
    if (!mime || !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(mime) || bytes.length > 18 * 1024 * 1024) throw new Error(`Formato non valido: ${d.id}`);
    const nome = `documento-${d.id}.${mime === "application/pdf" ? "pdf" : mime.split("/")[1]}`;
    const originale = { bytes, mime, nome }, pagine = await pagineDegliOriginali([originale]);
    if (!pagine || pagine > 10) throw new Error(`Pagine non verificabili o oltre il limite del banco: ${d.id}`);
    const parte = await parteDocumentoDdt({ bytes, base64: bytesToBase64(bytes), mime, fileName: nome });
    preparati.push({ documento: d, originale, pagine, parte });
  }
  if (!esecuzione) {
    console.log(JSON.stringify({ dryRun: true, version: DDT_EXTRACTION_VERSION, promptHash, pipelineHash, documents: preparati.length,
      pages: preparati.reduce((s, p) => s + p.pagine, 0), models: manifesto.models, maxCalls: limite, budgetUsd: budget,
      annotatedFields: preparati.reduce((s, p) => s + (p.documento.annotazioni?.length ?? 0), 0), newAiCalls: 0 }));
    return;
  }
  const key = Deno.env.get("OPENROUTER_API_KEY");
  if (!key) throw new Error("OPENROUTER_API_KEY non configurata: nessuna chiamata eseguita");
  const out = resolve(opzione("out", ".tmp/ocr-benchmark-locale")), tmp = resolve(".tmp"), rel = relative(tmp, out);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("Le ricevute private devono restare in una sottocartella di .tmp");
  await Deno.mkdir(out, { recursive: true, mode: 0o700 });
  const outReale = await Deno.realPath(out), relativoReale = relative(await Deno.realPath(tmp), outReale);
  if (!relativoReale || relativoReale.startsWith("..") || isAbsolute(relativoReale)) throw new Error("La cartella ricevute non può rimandare fuori da .tmp");
  await Deno.chmod(outReale, 0o700);
  const privato = async (path: string) => {
    try {
      const info = await Deno.lstat(path);
      if (info.isSymlink || !info.isFile) throw new Error("Percorso ricevute non sicuro");
      await Deno.chmod(path, 0o600);
    } catch (e) { if (!(e instanceof Deno.errors.NotFound)) throw e; }
  };
  const lockPath = join(out, "banco.lock"), lock = await Deno.open(lockPath, { createNew: true, write: true, mode: 0o600 });
  const costi: Array<number | null> = [];
  try {
    // Il catalogo serve a rifiutare nomi inesistenti senza sostituire il modello richiesto.
    const catalogoResponse = await richiedi("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(20_000) });
    if (!catalogoResponse.ok) throw new Error("Catalogo modelli non disponibile");
    const catalogo = await catalogoResponse.json();
    const ids = new Set((Array.isArray(catalogo.data) ? catalogo.data : []).map((m: { id: string }) => m.id));
    if (manifesto.models.some(m => !ids.has(m))) throw new Error("Un modello del manifesto non è disponibile: nessuna sostituzione automatica");
    const journalPath = join(out, "tentativi.jsonl");
    await privato(journalPath);
    let precedente = "";
    try { precedente = await Deno.readTextFile(journalPath); } catch (e) { if (!(e instanceof Deno.errors.NotFound)) throw e; }
    const storico = precedente.split("\n").filter(Boolean).map(r => JSON.parse(r));
    const tentativi = new Map<string, number | null>();
    for (const r of storico) tentativi.set(r.id, typeof r.costUsd === "number" && Number.isFinite(r.costUsd) && r.costUsd >= 0 ? r.costUsd : null);
    costi.push(...tentativi.values());
    const annotazioni: Record<string, unknown[]> = {}, letture: RisultatoBanco[] = [], omessi = [];
    for (const p of preparati) for (const model of manifesto.models) {
      const fingerprint = await sha(new TextEncoder().encode(JSON.stringify(["banco-wrapper-v1", DDT_EXTRACTION_VERSION, p.documento.sha256, model, promptHash, pipelineHash])));
      const resultPath = join(out, `${fingerprint}.json`);
      await privato(resultPath);
      try {
        const cached = JSON.parse(await Deno.readTextFile(resultPath));
        if (cached.fingerprint !== fingerprint || cached.version !== DDT_EXTRACTION_VERSION || cached.pipelineHash !== pipelineHash
          || cached.model !== model || cached.sha256 !== p.documento.sha256 || cached.pages !== p.pagine || !Array.isArray(cached.chiamate)) throw new Error("Ricevuta cache non coerente con la pipeline corrente");
        cached.esiti = valutaCampi(cached.dati ?? {}, p.documento.annotazioni ?? []);
        cached.manualReviewExpected = p.documento.revisioneUmana ?? null;
        cached.annotationOrigin = p.documento.origineAnnotazioni ?? null;
        cached.costs = riepilogoCosti([...tentativi.entries()].filter(([id]) => id.startsWith(`${fingerprint}-`)).map(([, cost]) => cost));
        cached.costoNotoPerPaginaUsd = cached.costs.costoNotoUsd / p.pagine;
        letture.push(cached); continue;
      }
      catch (e) { if (!(e instanceof Deno.errors.NotFound)) throw e; }
      if (!puoInviare(costi, limite, budget, riserva) || tentativi.has(`${fingerprint}-0`)) {
        omessi.push({ documentId: p.documento.id, model, reason: "limite_o_tentativo_da_riconciliare" });
        continue; // Nessuna chiamata: non è un errore OCR e resta eseguibile a un resume consentito.
      }
      const iniziato = Date.now(), chiamate: Array<Record<string, unknown>> = [];
      let dati: Record<string, unknown> | null = null, errore: string | null = null;
      try {
        const letta = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: p.pagine, leggi: async passo => {
          if (!puoInviare(costi, limite, budget, riserva)) throw new Error("Limite chiamate/budget o costo ignoto: invio sospeso");
          const callId = `${fingerprint}-${passo.tentativo}`;
          if (tentativi.has(callId)) throw new Error("Tentativo già avviato: riconcilia la ricevuta senza ripetere la chiamata");
          const selezionate = passo.tentativo === 1 && passo.pagine.length ? await partiPerRilettura([p.originale], passo.pagine) : [];
          const parti = selezionate.length ? selezionate : [p.parte];
          const testo = passo.tentativo ? istruzioniRilettura(passo) : "Estrai questo documento usando il contratto DDT. Verifica natura, copertura e dati senza inventarli.";
          const indice = costi.length;
          costi.push(null); tentativi.set(callId, null);
          const scrivi = async (r: unknown) => { await Deno.writeTextFile(journalPath, JSON.stringify(r) + "\n", { append: true, mode: 0o600 }); };
          await scrivi({ id: callId, state: "started", costUsd: null, at: new Date().toISOString() });
          const start = Date.now();
          const response = await richiedi("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "EiC OCR local validation" },
            body: JSON.stringify({ model, messages: [{ role: "system", content: prompt }, { role: "user", content: [{ type: "text", text: testo }, ...parti] }],
              temperature: 0, max_tokens: 10000, response_format: { type: "json_object" }, provider: { allow_fallbacks: false }, usage: { include: true } }),
            signal: AbortSignal.timeout(passo.timeoutMs),
          });
          const raw = await response.json(), usage = oggetto(raw.usage);
          const cost = typeof usage.cost === "number" && Number.isFinite(usage.cost) && usage.cost >= 0 ? usage.cost : null;
          costi[indice] = cost; tentativi.set(callId, cost);
          const ricevuta = { id: callId, state: "finished", modelRequested: model, modelActual: raw.model ?? null, generationId: raw.id ?? null,
            costUsd: cost, usage, httpStatus: response.status, elapsedMs: Date.now() - start, at: new Date().toISOString() };
          chiamate.push({ ...ricevuta, rawContent: raw.choices?.[0]?.message?.content ?? null,
            finishReason: raw.choices?.[0]?.finish_reason ?? null });
          await scrivi(ricevuta); // Il registro di spesa non duplica il contenuto del documento.
          if (!response.ok || raw.error) throw new Error(`Provider HTTP ${response.status}: vedi ricevuta privata`);
          if (raw.model !== model) throw new Error("Modello effettivo diverso da quello richiesto: risultato non valutato");
          return { content: raw.choices?.[0]?.message?.content, rawResponse: { choices: raw.choices } };
        } });
        dati = normalizeDdtPayload(letta.dati);
      } catch (e) { errore = e instanceof Error ? e.message : "Errore di lettura"; }
      const esiti = valutaCampi(dati ?? {}, p.documento.annotazioni ?? []);
      (annotazioni[model] ??= []).push(...esiti);
      const costiDocumento = riepilogoCosti([...tentativi.entries()].filter(([id]) => id.startsWith(`${fingerprint}-`)).map(([, cost]) => cost));
      const risultato = { fingerprint, documentId: p.documento.id, sha256: p.documento.sha256, promptHash, pipelineHash, version: DDT_EXTRACTION_VERSION,
        model, pages: p.pagine, elapsedMs: Date.now() - iniziato, dati, errore, chiamate, esiti,
        costs: costiDocumento, costoNotoPerPaginaUsd: costiDocumento.costoNotoUsd / p.pagine,
        annotationOrigin: p.documento.origineAnnotazioni ?? null,
        manualReviewExpected: p.documento.revisioneUmana ?? null,
        reviewRequiredObserved: dati ? oggetto(dati.revisione).completa !== true : null,
        manualReviewObserved: dati ? oggetto(dati.revisione).modalita === "manuale" : null };
      await Deno.writeTextFile(resultPath, JSON.stringify(risultato, null, 2), { mode: 0o600 });
      letture.push(risultato);
      if (riepilogoCosti(costi).costiIgnoti) break;
    }
    // Rivaluta anche le ricevute riusate: i denominatori non devono dipendere dal resume.
    for (const model of manifesto.models) annotazioni[model] = letture.filter(r => r.model === model).flatMap(r => r.esiti ?? []);
    const summary = { version: DDT_EXTRACTION_VERSION, promptHash, pipelineHash, results: letture.length, skipped: omessi, costs: riepilogoCosti(costi),
      costsByModelForCurrentResults: Object.fromEntries(manifesto.models.map(model => {
        const risultati = letture.filter(r => r.model === model), ids = new Set(risultati.map(r => r.fingerprint));
        const costi = [...tentativi.entries()].filter(([id]) => ids.has(id.slice(0, 64))).map(([, cost]) => cost);
        const riassunto = riepilogoCosti(costi), pagine = risultati.reduce((s, r) => s + Number(r.pages ?? 0), 0);
        return [model, { ...riassunto, documents: risultati.length, pages: pagine,
          costoNotoPerDocumentoUsd: risultati.length ? riassunto.costoNotoUsd / risultati.length : null,
          costoNotoPerPaginaUsd: pagine ? riassunto.costoNotoUsd / pagine : null }];
      })),
      metrics: Object.fromEntries(manifesto.models.map(m => [m, riepilogoCampi(annotazioni[m] as ReturnType<typeof valutaCampi>)])),
      note: "Accuratezza soltanto sui campi annotati; riserva di spesa prudenziale, nessuna scrittura nel gestionale o sui crediti aziendali." };
    await privato(join(out, "summary.json"));
    await Deno.writeTextFile(join(out, "summary.json"), JSON.stringify(summary, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ results: summary.results, costs: summary.costs, metrics: summary.metrics }));
  } finally { lock.close(); await Deno.remove(lockPath); }
}

if (import.meta.main) await eseguiBenchmark();
