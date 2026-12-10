// src/lib/fatturazione/generatePDF.ts
// Client-side helper to call the generate-native-pdf edge function

import { supabase } from "@/integrations/supabase/client";
import { stampaPreventivoNativo } from "@/lib/fotovoltaico/htmlToPdf";

/** L'HTML del documento, come lo compone la funzione generate-native-pdf. */
async function htmlDocumento(documentoId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke("generate-native-pdf", {
    body: { documento_id: documentoId },
    timeout: 30_000,
  });

  if (error) {
    // Extract detailed error from response context
    const detail = error.context ? await error.context.json?.().catch((): null => null) : null;
    throw new Error(detail?.error || error.message || "Errore nella generazione del PDF");
  }

  if (!data?.html) {
    throw new Error("Nessun contenuto PDF generato");
  }
  return data.html as string;
}

/**
 * Il PDF vero del documento: lo stesso file che il cliente riceve in allegato
 * (30/11/2026). Lo genera il server con `formato: "pdf"`, così quello che scarichi e
 * quello che spedisci sono lo stesso documento, non due rese che somigliano.
 */
export async function pdfDocumentoBlob(documentoId: string): Promise<{ blob: Blob; nome: string }> {
  const { data, error } = await supabase.functions.invoke("generate-native-pdf", {
    body: { documento_id: documentoId, formato: "pdf" },
    timeout: 60_000,
  });
  if (error) {
    const detail = error.context ? await error.context.json?.().catch((): null => null) : null;
    throw new Error(detail?.error || error.message || "Errore nella generazione del PDF");
  }
  const base64 = data?.pdf_base64 as string | undefined;
  if (!base64) throw new Error("Il server non ha restituito il PDF");
  const binario = atob(base64);
  const byte = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) byte[i] = binario.charCodeAt(i);
  return { blob: new Blob([byte], { type: "application/pdf" }), nome: String(data?.filename ?? "documento.pdf") };
}

/** Scarica il PDF del documento: lo stesso file che parte in allegato al cliente. */
export async function scaricaPdfDocumento(documentoId: string, nomeFile?: string): Promise<void> {
  const { blob, nome } = await pdfDocumentoBlob(documentoId);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeFile ? `${nomeFile}.pdf` : nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Apre il PDF del documento in una scheda: sempre lo stesso file dell'allegato. */
export async function apriPdfDocumento(documentoId: string): Promise<void> {
  const scheda = window.open("", "_blank");
  if (!scheda) {
    throw new Error("Il browser ha bloccato la nuova scheda: consenti i popup per questo sito, oppure usa «Stampa».");
  }
  try {
    const { blob } = await pdfDocumentoBlob(documentoId);
    scheda.location.href = URL.createObjectURL(blob);
  } catch (e) {
    scheda.close();
    throw e;
  }
}

/**
 * Apre il dialogo di stampa del documento (da lì: stampante o «Salva come PDF»).
 *
 * Il PDF esce pulito, senza data, titolo, indirizzo dell'app e «1/1» che il
 * browser aggiunge di suo: la pagina della funzione ha margine di stampa zero
 * e Chrome, senza margine, non offre «Intestazioni e piè di pagina»
 * (generate-native-pdf/documentoHtml.ts, _shared/documentoFiscaleVista.ts).
 * È la stessa stampa nativa del preventivo fotovoltaico: niente motore di resa
 * sul server, testo vero e selezionabile.
 *
 * Stampa nativa del browser su un iframe nascosto (come i preventivi): testo vero
 * e senza popup. Prima si apriva una nuova scheda: con i popup bloccati (frequente)
 * l'utente si ritrovava un file .html al posto del PDF e non capiva come vedere
 * la fattura.
 */
export async function downloadNativePDF(documentoId: string, filename?: string): Promise<void> {
  const html = await htmlDocumento(documentoId);
  await stampaPreventivoNativo(html, filename ? `Fattura ${filename}` : `Documento ${documentoId}`);
}

/**
 * «Apri PDF»: il documento in una scheda a parte, da guardare (senza stampare).
 * La scheda si apre subito, dentro il clic, e si riempie dopo: così il browser non
 * la scambia per un popup.
 */
export async function apriDocumentoInScheda(documentoId: string): Promise<void> {
  const scheda = window.open("", "_blank");
  if (!scheda) {
    throw new Error("Il browser ha bloccato la nuova scheda: consenti i popup per questo sito, oppure usa «Stampa».");
  }
  try {
    const html = await htmlDocumento(documentoId);
    scheda.document.open();
    scheda.document.write(html);
    scheda.document.close();
  } catch (e) {
    scheda.close();
    throw e;
  }
}

/**
 * Generates and uploads the PDF, returning the storage URL.
 */
export async function uploadNativePDF(documentoId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke("generate-native-pdf", {
    body: { documento_id: documentoId, upload: true },
  });

  if (error) {
    const detail = error.context ? await error.context.json?.().catch((): null => null) : null;
    throw new Error(detail?.error || error.message || "Errore nell'upload del PDF");
  }

  return data?.pdf_url ?? "";
}
