import { preparaJpeg } from "../_shared/scannerJpeg.ts";
import { dettaglioQuantita } from "../_shared/dettaglioQuantita.ts";
import { aiOcrComplete as aiRouterComplete } from "../_shared/modelloOcr.ts";
import {
  DDT_EXTRACTION_PROMPT,
  DDT_EXTRACTION_VERSION,
  normalizeDdtPayload,
} from "../_shared/estrazioneDdt.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { istruzioniRilettura, leggiDocumentoVerificato } from "../_shared/letturaDocumentoVerificata.ts";
import { pagineDegliOriginali, partiPerRilettura, type OriginaleLettura } from "../_shared/partiRiletturaDocumento.ts";
import { MODELLO_OCR as MODELLO_LETTURA_ACCURATA } from "../_shared/modelloOcr.ts";
import { rimborsaAddebitoAi } from "../_shared/rimborsoAi.ts";
import { percorsoStorageSicuro } from "../_shared/storageAmmesso.ts";
import { bytesToBase64 } from "../_shared/base64.ts";
import { parteDocumentoDdt } from "../_shared/lettoreDdt.ts";
import { tipoFileDdt } from "../_shared/tipoFileDdt.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";
import { avviaAttivitaAi } from "../_shared/aiAttivitaLive.ts";
import { preparaPdfWhatsApp } from "./pdfWhatsApp.ts";
import { datiBolla } from "../whatsapp-ai-processor/bolleInConversazione.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
export interface DocumentoFile {
  path: string;
  name: string;
  mime: string;
  size: number;
  prepared_path?: string;
  prepared_mime?: string;
  prepared_name?: string;
  bucket?: string;
  origine_pdf?: string;
}
export interface DocumentoJob {
  id: string;
  company_id: string;
  created_by: string | null;
  source: string;
  files: DocumentoFile[];
  file_hash: string;
  lease_id: string;
  attempts: number;
}

async function avvisoDestinazioneWhatsApp(db: SupabaseClient, job: DocumentoJob, result: Record<string, unknown>) {
  if (job.source !== "whatsapp") return null;
  const { indirizzo, riferimento } = datiBolla({ result });
  if (!indirizzo && !riferimento) return null;
  const { data: corrente, error } = await db.from("ddt_document_jobs").select("order_id, destinazione")
    .eq("id", job.id).eq("company_id", job.company_id).eq("lease_id", job.lease_id).maybeSingle();
  if (error || !corrente?.destinazione) return null;
  const esatto = (testo: string) => testo.replace(/[\\%_]/g, "\\$&");
  const [ordini, cantieri] = await Promise.all([
    riferimento && db.from("purchase_orders").select("order_id").eq("company_id", job.company_id)
      .ilike("oda_number", esatto(riferimento.slice(0, 80))).not("order_id", "is", null).limit(2),
    indirizzo && /\d/.test(indirizzo) && db.from("orders").select("id").eq("company_id", job.company_id)
      .ilike("indirizzo_lavori", esatto(indirizzo.slice(0, 320))).is("deleted_at", null).limit(2),
  ]);
  if ((ordini && !ordini.error && ordini.data?.length === 1 && ordini.data[0].order_id !== corrente.order_id) ||
    (cantieri && !cantieri.error && cantieri.data?.length === 1 && cantieri.data[0].id !== corrente.order_id)) {
    return "La bolla indica un cantiere diverso dalla destinazione scelta su WhatsApp. Verifica prima di registrare.";
  }
  return null;
}
/**
 * Gli errori per cui riprovare è inutile (11/11/2026): la carta non c'è, l'abbonamento
 * è sospeso, il credito AI dell'azienda è finito. Prima finivano tutti in «Lettura non
 * riuscita… puoi riprovare», che falliva sempre. Si riconoscono per nome della classe
 * (vedi _shared/erroriAi.ts), non con instanceof: il router nei test è finto.
 * Restituisce il messaggio da mostrare, oppure `null` se l'errore è un altro.
 */
export function messaggioBloccoLettura(e: unknown): string | null {
  const nome = e instanceof Error ? e.name : "";
  const testo = e instanceof Error ? e.message : String(e ?? "");
  const perUtente = erroreAiPerUtente(e);
  // Prima l'abbonamento: da quando erroriAi lo mappa anche lui su payment_method_required
  // (11/11/2026), guardato dopo avrebbe detto «richiede una carta» a chi la carta ce l'ha.
  if (nome === "AiRouterError" && /^Abbonamento sospeso/i.test(testo))
    return "La lettura automatica è ferma perché l'abbonamento è sospeso o scaduto: rinnovalo in Impostazioni → Abbonamento. Intanto compila la bolla a mano.";
  if (perUtente?.body.code === "payment_method_required")
    return "La lettura automatica richiede una carta registrata (Impostazioni → Abbonamento). Intanto compila la bolla a mano.";
  if (perUtente?.body.code === "insufficient_credits")
    return "Credito AI esaurito: ricaricalo per riattivare la lettura automatica. Intanto compila la bolla a mano.";
  return null;
}
const impronta = async (bytes: Uint8Array) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
    ),
  )
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
export async function processaDocumento(
  db: any,
  id?: string,
): Promise<{ id?: string; stato: string }> {
  const { data: jobs, error: claimError } = await db.rpc(
    "ddt_documento_prendi",
    { p_id: id ?? null },
  );
  if (claimError) throw claimError;
  const j: DocumentoJob | undefined = jobs?.[0];
  if (!j) return { stato: "nessun_lavoro" };
  const scadenza = Date.now() + 135_000;
  const attivita = avviaAttivitaAi(db, {
    companyId: j.company_id, userId: j.created_by, flusso: "ddt", fase: "prepara_documento",
    assistente: j.source === "whatsapp" ? "WhatsApp" : null, bollaId: j.id,
  });
  try {
    if (!Array.isArray(j.files) || !j.files.length || j.files.length > 12)
      throw new Error("File del documento non validi");
    const contenuti: any[] = [];
    const originali: OriginaleLettura[] = [];
    let pdfWhatsApp: Uint8Array | undefined;
    const hashes: string[] = [];
    let totale = 0;
    let totalePreparato = 0;
    for (const f of j.files) {
      const bucket = f.bucket ?? "ddt-documenti";
      if (
        !["ddt-documenti", "whatsapp-media"].includes(bucket) ||
        !percorsoStorageSicuro(f.path) ||
        !f.path.startsWith(`${j.company_id}/`)
      )
        throw new Error("Percorso non autorizzato");
      if (
        bucket === "ddt-documenti" &&
        !f.path.startsWith(`${j.company_id}/${j.created_by}/${j.id}/`)
      )
        throw new Error("Documento fuori dalla propria cartella");
      const originale = await db.storage.from(bucket).download(f.path);
      if (originale.error || !originale.data)
        throw new Error("Originale non disponibile");
      const originalBytes = new Uint8Array(await originale.data.arrayBuffer());
      const mimeOriginale = tipoFileDdt(originalBytes);
      if (!mimeOriginale)
        throw new Error("Il file non è una foto o un PDF valido");
      totale += originalBytes.byteLength;
      if (totale > 18 * 1024 * 1024)
        throw new Error("Documento oltre 18 MB: dividi il file");
      hashes.push(await impronta(originalBytes));
      let bytes = originalBytes;
      let mime = mimeOriginale;
      let nome = f.name;
      if (f.prepared_path && f.prepared_path !== f.path) {
        if (
          !percorsoStorageSicuro(f.prepared_path) ||
          f.prepared_path.slice(0, f.prepared_path.lastIndexOf("/")) !==
            f.path.slice(0, f.path.lastIndexOf("/"))
        )
          throw new Error("Conversione fuori dalla cartella del documento");
        const preparato = await db.storage
          .from(bucket)
          .download(f.prepared_path);
        if (preparato.error || !preparato.data)
          throw new Error("Copia per la lettura non disponibile");
        bytes = new Uint8Array(await preparato.data.arrayBuffer());
        mime = f.prepared_mime ?? "image/jpeg";
        nome = f.prepared_name ?? `${f.name}.jpg`;
      } else if (/hei[cf]/i.test(mime) || /\.hei[cf]$/i.test(nome)) {
        const { heicInJpeg } = await import("../_shared/conversioneHeic.ts");
        bytes = await heicInJpeg(bytes);
        mime = "image/jpeg";
        nome = f.name.replace(/\.hei[cf]$/i, "") + ".jpg";
        const preparedPath = `${f.path}.lettura.jpg`;
        const { error: uploadError } = await db.storage
          .from(bucket)
          .upload(preparedPath, bytes, { contentType: mime, upsert: false });
        if (
          uploadError &&
          !/already exists|duplicate/i.test(uploadError.message) &&
          String(uploadError.statusCode) !== "409"
        )
          throw new Error("Salvataggio temporaneamente non disponibile");
        f.prepared_path = preparedPath;
        f.prepared_mime = mime;
        f.prepared_name = nome;
      }
      if (mime === "image/bmp") {
        const { bmpInPng } = await import("../_shared/conversioneBmp.ts");
        bytes = await bmpInPng(bytes);
        mime = "image/png";
        nome = nome.replace(/\.bmp$/i, "") + ".png";
        const preparedPath = `${f.path}.lettura.png`;
        const { error: uploadError } = await db.storage.from(bucket).upload(preparedPath, bytes, { contentType: mime, upsert: false });
        if (uploadError && !/already exists|duplicate/i.test(uploadError.message) && String(uploadError.statusCode) !== "409") throw new Error("Salvataggio temporaneamente non disponibile");
        f.prepared_path = preparedPath; f.prepared_mime = mime; f.prepared_name = nome;
      }
      const effettivo = tipoFileDdt(bytes);
      if (!effettivo || effettivo !== mime)
        throw new Error("Il formato dichiarato non corrisponde al documento");
      totalePreparato += bytes.byteLength;
      if (
        bytes.byteLength > 18 * 1024 * 1024 ||
        totalePreparato > 24 * 1024 * 1024 ||
        ![
          "application/pdf",
          "image/jpeg",
          "image/png",
          "image/webp",
          "image/bmp",
        ].includes(mime)
      )
        throw new Error("Formato non leggibile");
      // Una foto WhatsApp non è passata nello scanner del browser. Conserviamo
      // l'impronta e il file ricevuto, elaborando soltanto la copia in memoria.
      if (j.source === "whatsapp" && mime === "image/jpeg" && !f.prepared_path && j.files.length === 1) {
        bytes = await preparaJpeg(bytes);
      }
      originali.push({ bytes, mime, nome });
      if (j.source === "whatsapp" && j.files.length === 1 && mime === "application/pdf" && !f.origine_pdf) {
        pdfWhatsApp = bytes;
        continue;
      }
      contenuti.push(
        {
          type: "text",
          text: `Pagina/allegato ${contenuti.length / 2 + 1}: ${nome}`,
        },
        await parteDocumentoDdt({ bytes, base64: bytesToBase64(bytes), mime, fileName: nome }),
      );
    }
    if (
      (await impronta(new TextEncoder().encode(hashes.join(":")))) !==
      j.file_hash
    )
      throw new Error("L’originale non corrisponde al documento acquisito");
    if (pdfWhatsApp) {
      const esitoPdf = await preparaPdfWhatsApp(db, j, pdfWhatsApp);
      if (esitoPdf === "split" || esitoPdf === "lease_scaduta") {
        if (esitoPdf === "split") attivita.chiudi("completata", "terminata");
        return { id: j.id, stato: esitoPdf };
      }
      if (esitoPdf === "da_controllare") {
        const { data, error } = await db.from("ddt_document_jobs").update({
          status: "review", result: null, lease_id: null, lease_until: null, updated_at: new Date().toISOString(),
          last_error: "Controlla quali pagine appartengono alla stessa bolla. Il PDF originale è conservato.",
        }).eq("id", j.id).eq("lease_id", j.lease_id).eq("status", "processing").select("id");
        if (error) throw error;
        if (data?.length) attivita.chiudi("in_attesa", "da_smistare");
        return { id: j.id, stato: data?.length ? "review" : "lease_scaduta" };
      }
      contenuti.push({ type: "text", text: `Documento ${j.files[0].name}` },
        await parteDocumentoDdt({ bytes: pdfWhatsApp, base64: bytesToBase64(pdfWhatsApp), mime: "application/pdf", fileName: j.files[0].name }));
    }
    const pagineAttese = await pagineDegliOriginali(originali);
    const verifica = await attivita.misura("documento_in_lettura", () => leggiDocumentoVerificato<Awaited<ReturnType<typeof aiRouterComplete>>>({
      tipo: "ddt", pagineAttese, scadenza,
      rimborsa: (r, motivo) => rimborsaAddebitoAi(db, { ledgerId: r.ledgerId, motivo }),
      leggi: async passo => {
        const dettagli = passo.tentativo ? await dettaglioQuantita(originali, passo) : [];
        const selezionate = passo.tentativo ? await partiPerRilettura(originali, passo.pagine) : [];
        return aiRouterComplete({
          supabase: db, taskKey: "pdf_vision_extract", companyId: j.company_id,
          userId: j.created_by ?? undefined,
          idempotencyKey: `ddt_persistente_${j.company_id}_${j.file_hash}:${DDT_EXTRACTION_VERSION}:${passo.tentativo}`,
          messages: [
            { role: "system", content: conRegoleDocumento(DDT_EXTRACTION_PROMPT) },
            { role: "user", content: [
              { type: "text", text: "Queste pagine sono state caricate insieme: verifica se appartengono allo stesso documento o se sono versioni discordanti. Leggi le righe senza sommare documenti diversi e conserva annotazioni e riferimenti. Numera le posizioni nel file consecutivamente anche fra allegati, separatamente dalla numerazione stampata." },
              ...(selezionate.length ? selezionate : contenuti),
              ...dettagli,
              ...(passo.tentativo ? [{ type: "text", text: istruzioniRilettura(passo) }] : []),
            ] },
          ],
          turnControl: passo.controlloTempo,
      ...(passo.tentativo ? { forceModel: MODELLO_LETTURA_ACCURATA, disableModelFallback: true } : {}),
          params: { temperature: 0, max_tokens: passo.tentativo && passo.modalita === "completa" ? 16000 : 10000,
            timeoutMs: Math.max(1, Math.min(passo.timeoutMs, scadenza - Date.now())) },
          responseFormat: { type: "json_object" },
        });
      },
    }));
    const ai = verifica.risposta;
    const risultato = normalizeDdtPayload(verifica.dati);
    const avviso = await avvisoDestinazioneWhatsApp(db, j, risultato);
    attivita.passo("salvataggio", ai.modelUsed);
    const { data: updated, error } = await db
      .from("ddt_document_jobs")
      .update({
        status: "review",
        files: j.files,
        result: risultato,
        last_error: avviso,
        lease_id: null,
        lease_until: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", j.id)
      .eq("lease_id", j.lease_id)
      .eq("status", "processing")
      .select("id");
    if (error) throw error;
    if (updated?.length) attivita.chiudi("in_attesa", "lettura_pronta");
    return { id: j.id, stato: updated?.length ? "review" : "lease_scaduta" };
  } catch (e) {
    const blocco = messaggioBloccoLettura(e);
    const recuperabile = !blocco && /timeout|AI turn limit: time|429|tempor|502|503|504|fetch|network/i.test(
      String((e as Error)?.message ?? e),
    );
    const riprova = recuperabile && j.attempts < 5;
    const { error } = await db
      .from("ddt_document_jobs")
      .update({
        status: riprova ? "queued" : "error",
        last_error:
          blocco ??
          "Lettura non riuscita. L’originale è conservato: puoi riprovare o farlo verificare all’ufficio.",
        lease_id: null,
        lease_until: null,
        retry_at: new Date(
          Date.now() + Math.min(300, 15 * 2 ** j.attempts) * 1000,
        ).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", j.id)
      .eq("lease_id", j.lease_id)
      .eq("status", "processing");
    if (error) throw error;
    if (riprova) attivita.chiudi("in_attesa", "lettura_da_riprovare");
    console.error(
      JSON.stringify({
        fn: "ddt-documenti-processa",
        job: j.id,
        error: e instanceof Error ? e.name : "lettura",
      }),
    );
    return { id: j.id, stato: riprova ? "queued" : "error" };
  } finally {
    attivita.chiudi("errore", "errore");
  }
}
