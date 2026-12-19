import { supabase } from "@/integrations/supabase/client";
import { computoFileType } from "./uploadFileType";
import { riduciFoto } from "@/lib/commesse/riduciFoto";
import { riconosciFile } from "@/lib/storage/fileRiservati";
import type { ComputoExtractionStatus, ComputoVoceEstratta } from "@/types/computo";

/**
 * La lettura sul server (`computo-ai-extract`): scansioni, PDF che non vengono
 * da PriMus, foto, vecchi .xls. Lo stesso giro di `useComputoExtract`, ma come
 * funzione: il popup «Importa voci» legge più file uno dopo l'altro e mostra
 * lo stato vero di ciascuno (pagine lette, analisi), letto dal database.
 */

export interface StatoServer {
  stato: ComputoExtractionStatus;
  /** «3/10 pagine lette; analisi delle voci…», quando la funzione lo scrive. */
  dettaglio?: string;
}

export interface OpzioniServer {
  companyId: string;
  userId: string;
  onStato: (s: StatoServer) => void;
  segnale?: AbortSignal;
  /** Solo per i test: l'attesa tra due letture dello stato. */
  intervalloMs?: number;
}

const interrotto = () => new DOMException("Lettura annullata.", "AbortError");

/** Invoca `computo-ai-extract` sulla riga appena creata e aspetta l'esito, con lo stesso polling per entrambe le sorgenti. */
async function estraiDallaRiga(rigaId: string, o: OpzioniServer): Promise<ComputoVoceEstratta[]> {
  // La funzione può rispondere tardi (o andare in timeout) anche dopo aver finito: conta lo stato salvato.
  let finita = false;
  const chiamata = supabase.functions.invoke("computo-ai-extract", { body: { computoUploadId: rigaId } })
    .finally(() => { finita = true; });
  chiamata.catch((): void => undefined);

  const attesa = o.intervalloMs ?? 2000;
  for (let giro = 0; ; giro++) {
    if (o.segnale?.aborted) throw interrotto();
    const { data } = await supabase.from("computo_uploads")
      .select("extraction_status, extraction_error, raw_extracted_json")
      .eq("id", rigaId).eq("company_id", o.companyId).maybeSingle();
    if (data) {
      const stato = data.extraction_status as ComputoExtractionStatus;
      const json = data.raw_extracted_json as { progress?: unknown } | null;
      o.onStato({ stato, dettaglio: typeof json?.progress === "string" ? json.progress : undefined });
      if (stato === "failed") throw new Error(data.extraction_error || "Il file non si è potuto leggere.");
      if (stato === "review" || stato === "completed") break;
    }
    // Funzione finita da un pezzo e stato fermo: non aspettare all'infinito.
    if (finita && giro > 30) throw new Error("La lettura si è fermata senza risultato: riprova.");
    if (giro > 900) throw new Error("La lettura sta durando troppo: riprova con un file più piccolo.");
    await new Promise(r => setTimeout(r, attesa));
  }

  const { data: voci, error } = await supabase.from("computo_voci_estratte").select("*")
    .eq("computo_upload_id", rigaId).order("ordine");
  if (error) throw new Error("Le voci lette non si sono potute scaricare: riprova.");
  return (voci ?? []) as ComputoVoceEstratta[];
}

const eHeic = (f: Pick<File, "name" | "type">) => /hei[cf]$/i.test(f.type) || /\.hei[cf]$/i.test(f.name);

export async function estraiSulServer(scelto: File, o: OpzioniServer): Promise<ComputoVoceEstratta[]> {
  // Il bucket `computi` non accetta HEIC: la foto dell'iPhone diventa JPEG qui
  // (Safari la sa aprire); dove il browser non ci riesce, lo si dice subito.
  let file = scelto;
  if (eHeic(scelto)) {
    file = (await riduciFoto(scelto)).file;
    if (eHeic(file)) throw new Error("Questa foto dell'iPhone non si apre in questo browser: condividila come JPG (o fai uno screenshot) e ricaricala.");
  }
  const fileType = computoFileType(file);
  o.onStato({ stato: "uploading" });
  const percorso = `${o.companyId}/${Date.now()}-${file.name.replace(/[^\w.\- ]+/g, "_")}`;
  const { error: erroreFile } = await supabase.storage.from("computi").upload(percorso, file);
  if (erroreFile) throw new Error("Il file non si è caricato: controlla la connessione e riprova.");
  if (o.segnale?.aborted) throw interrotto();

  const { data: riga, error: erroreRiga } = await supabase.from("computo_uploads").insert({
    company_id: o.companyId, uploaded_by: o.userId, file_name: file.name, file_type: fileType,
    file_size: file.size, storage_path: percorso, extraction_status: "uploading",
  }).select("id").single();
  if (erroreRiga || !riga) throw new Error("La lettura non è partita: riprova tra poco.");

  return estraiDallaRiga(riga.id, o);
}

/** Una foto o un allegato già caricato nella galleria del progetto (StepMedia), scelto per "Importa voci". */
export interface MediaGalleria {
  /** Percorso salvato in `<pfx>_progetti_media.url`: "progetti-media/<path>" o un indirizzo firmato/pubblico. */
  url: string;
  caption?: string | null;
}

/**
 * Come `estraiSulServer`, ma parte da una foto già nel bucket `progetti-media`
 * invece di un file scelto ora: nessun nuovo upload, nessuna copia di byte.
 */
export async function estraiDaGalleria(media: MediaGalleria, o: OpzioniServer): Promise<ComputoVoceEstratta[]> {
  const riferimento = riconosciFile(media.url);
  if (!riferimento) throw new Error("Riferimento alla foto non valido.");
  o.onStato({ stato: "uploading" });
  if (o.segnale?.aborted) throw interrotto();

  const nomeFile = riferimento.path.split("/").pop() || riferimento.path;
  const cartella = riferimento.path.split("/").slice(0, -1).join("/");
  const { data: elenco } = await supabase.storage.from(riferimento.bucket).list(cartella || undefined, { search: nomeFile });
  const dimensione = elenco?.find(e => e.name === nomeFile)?.metadata?.size ?? 0;
  const fileType = computoFileType({ name: nomeFile, type: "" });

  const { data: riga, error: erroreRiga } = await supabase.from("computo_uploads").insert({
    company_id: o.companyId, uploaded_by: o.userId,
    file_name: media.caption?.trim() || nomeFile, file_type: fileType, file_size: dimensione,
    storage_path: riferimento.path, source_bucket: riferimento.bucket, extraction_status: "uploading",
  }).select("id").single();
  if (erroreRiga || !riga) throw new Error("La lettura non è partita: riprova tra poco.");

  return estraiDallaRiga(riga.id, o);
}
