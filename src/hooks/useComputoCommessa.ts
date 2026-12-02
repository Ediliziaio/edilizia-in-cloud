import { stageCommercialUpload } from "@/lib/commercial/storage";
/**
 * Computo metrico della commessa: il caricamento (PDF PriMus / XPWE / Excel),
 * lo stato di lettura, le voci con le righe di misura e i dati da lavoro pubblico.
 * Chi vede o modifica la commessa vede o modifica il suo computo (i permessi li
 * passa la scheda: canViewOrders / canEditOrders).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { computoFileType } from "@/lib/computo/uploadFileType";
import { MESSAGGIO_DCF } from "@/lib/computo/xpwe";
import type { VoceComputo } from "@/lib/computo/alberoComputo";
import type { ControlloTotali } from "@/lib/computo/computoStrutturato";
import type { VoceImportata } from "@/lib/computo/importaVoci";
import { improntaVoci, metodoLettura, rigaDaVoce, tipoArchivio, tipoFileComputo, titoloComputo, type FileOrigine } from "@/lib/computo/computoDaVoci";

export type StatoComputo = "bozza" | "verificato" | "contrattuale" | "archiviato";
type FonteVarianteComputo = { bozzaId:string; planimetriaId:string; versione:number; varianteId:string };

export interface ComputoCommessa {
  id: string;
  titolo: string | null;
  file_name: string;
  file_type: string;
  stato: StatoComputo;
  extraction_status: string;
  extraction_error: string | null;
  extraction_method: string | null;
  progresso: string | null;
  oggetto_lavori: string | null;
  committente: string | null;
  totale_dichiarato: number | null;
  totale_calcolato: number | null;
  controllo_totali: ControlloTotali | null;
  lavoro_pubblico: boolean;
  stazione_appaltante: string | null;
  cig: string | null;
  cup: string | null;
  ribasso_percentuale: number | null;
  oneri_sicurezza: number | null;
  created_at: string | null;
  updated_at?: string | null;
  provenienze_importazione?: { ordine: number; documento_ref: string; posizione_ref: string;
    provenienza_documentale?: import("@/lib/computo/importaVoci").ProvenienzaDocumentaleImportazione }[] | null;
  variante_di: string | null;
  numero_variante: number | null;
  motivo_variante: string | null;
  contrattuale_dal: string | null;
  fonte_variante?: FonteVarianteComputo | null;
  ripartito?: boolean;
  ripartizione_origine_id?: string | null;
}

// Stringa non letterale: il tipo della select resta quello dichiarato sotto (ComputoCommessa).
const COLONNE: string = "id, titolo, file_name, file_type, stato, extraction_status, extraction_error, extraction_method, progresso:raw_extracted_json->>progress, fonte_variante:raw_extracted_json->variante, oggetto_lavori, committente, totale_dichiarato, totale_calcolato, controllo_totali, lavoro_pubblico, stazione_appaltante, cig, cup, ribasso_percentuale, oneri_sicurezza, created_at, updated_at, provenienze_importazione:raw_extracted_json->_importazione_commessa_v1->provenienze, variante_di, numero_variante, motivo_variante, contrattuale_dal";
const IN_CORSO = ["uploading", "extracting_text", "analyzing_ai", "validating"];
export const computoInLettura = (c: Pick<ComputoCommessa, "extraction_status"> | null | undefined) => !!c && IN_CORSO.includes(c.extraction_status);
export const computoLetto = (c: Pick<ComputoCommessa, "extraction_status"> | null | undefined) => !!c && ["review", "completed"].includes(c.extraction_status);

export function useComputiCommessa(orderId: string | undefined, companyId: string | undefined) {
  return useQuery({
    queryKey: ["computo-commessa", orderId, companyId],
    enabled: !!orderId && !!companyId,
    queryFn: async () => {
      const leggi = (colonne: string) => supabase.from("computo_uploads").select(colonne)
        .eq("order_id", orderId!).eq("company_id", companyId!).order("created_at", { ascending: false });
      const risposta = await leggi(`${COLONNE}, ripartito, ripartizione_origine_id`);
      const { data, error } = risposta.error?.code === "42703" ? await leggi(COLONNE) : risposta;
      if (error) throw error;
      return (data ?? []) as unknown as ComputoCommessa[];
    },
    refetchInterval: query => (query.state.data ?? []).some(c => computoInLettura(c)) ? 2000 : false,
  });
}

/** Voci con le righe di misura, a pagine da mille (PostgREST non ne dà di più per volta). */
export function useVociComputo(uploadId: string | undefined, abilitato: boolean) {
  return useQuery({
    queryKey: ["computo-commessa-voci", uploadId],
    enabled: !!uploadId && abilitato,
    queryFn: async () => {
      const tutte: VoceComputo[] = [];
      for (let da = 0; ; da += 1000) {
        const { data, error } = await supabase.from("computo_voci_estratte")
          .select("id, ordine, numero_ordine, codice_voce, codice_tariffa, codice_prezzario, descrizione_breve, descrizione_estesa, unita_misura, quantita, prezzo_unitario_computo, importo_computo, super_categoria, categoria, sotto_categoria, is_sicurezza, is_detrazione, a_corpo, warnings, is_modified, is_included, quadro_voce, voce_origine_id, nuovo_prezzo, misure:computo_voci_misure(id, ordine, descrizione, parti_uguali, lunghezza, larghezza, altezza_peso, quantita, formula, planimetria_id, planimetria_versione, planimetria_chiavi)")
          .eq("computo_upload_id", uploadId!).order("ordine").order("id").range(da, da + 999);
        if (error) throw error;
        tutte.push(...((data ?? []) as unknown as VoceComputo[]).map(v => ({ ...v, misure: [...(v.misure ?? [])].sort((a, b) => a.ordine - b.ordine) })));
        if (!data || data.length < 1000) break;
      }
      return tutte;
    },
  });
}

export function useCaricaComputo(orderId: string, companyId: string, userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, titolo }: { file: File; titolo: string }) => {
      if (!userId) throw new Error("Accesso scaduto: rientra e riprova.");
      if (/\.dcf$/i.test(file.name)) throw new Error(MESSAGGIO_DCF);
      const fileType = computoFileType(file);
      if (fileType === "image") throw new Error("Per il computo di commessa carica il PDF di PriMus, l'XPWE o l'Excel: una foto non basta per le misure.");
      if (file.size > 50 * 1024 * 1024) throw new Error("File troppo grande: massimo 50 MB.");
      const storagePath = `${companyId}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
      await stageCommercialUpload({companyId,bucket:"computi",path:storagePath,sourceType:"order",sourceId:orderId});
      const { error: errUpload } = await supabase.storage.from("computi").upload(storagePath, file);
      if (errUpload) throw new Error(`Caricamento non riuscito: ${errUpload.message}`);
      const { data: riga, error } = await supabase.from("computo_uploads").insert({
        company_id: companyId, uploaded_by: userId, order_id: orderId, titolo: titolo.trim() || file.name.replace(/\.[^.]+$/, ""),
        file_name: file.name, file_type: fileType, file_size: file.size, storage_path: storagePath,
        extraction_status: "uploading", stato: "bozza",
      }).select("id").single();
      if (error) throw new Error(`Salvataggio non riuscito: ${error.message}`);
      await qc.invalidateQueries({ queryKey: ["computo-commessa", orderId] });
      // La lettura può durare: se la chiamata scade, lo stato lo dice comunque il polling.
      const { error: errFn } = await supabase.functions.invoke("computo-ai-extract", { body: { computoUploadId: riga.id } });
      if (errFn) {
        const { data: salvato } = await supabase.from("computo_uploads").select("extraction_status, extraction_error").eq("id", riga.id).single();
        if (salvato?.extraction_status === "failed") throw new Error(salvato.extraction_error || "Lettura del computo non riuscita.");
      }
      return riga.id;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["computo-commessa", orderId] });
      qc.invalidateQueries({ queryKey: ["computo-commessa-voci"] });
    },
  });
}

/**
 * Rilegge un computo la cui lettura è fallita (11/11/2026): stesso caricamento, stesso
 * file, nessun nuovo upload. Serve soprattutto dopo un blocco tolto (carta registrata,
 * abbonamento rinnovato, crediti ricaricati): la funzione accetta un computo `failed`.
 * Se il blocco c'è ancora, il 402 riapre la finestra giusta (lib/creditoEsaurito).
 */
export function useRiprovaLetturaComputo(orderId: string, companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (computoUploadId: string) => {
      const { error: errFn } = await supabase.functions.invoke("computo-ai-extract", { body: { computoUploadId } });
      if (errFn) {
        // La chiamata può scadere anche a lettura finita: conta lo stato salvato.
        const { data: salvato } = await supabase.from("computo_uploads").select("extraction_status, extraction_error")
          .eq("id", computoUploadId).eq("company_id", companyId).single();
        if (salvato?.extraction_status === "failed") throw new Error(salvato.extraction_error || "Lettura del computo non riuscita.");
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["computo-commessa", orderId] });
      qc.invalidateQueries({ queryKey: ["computo-commessa-voci"] });
    },
  });
}

export type ModificaComputo = Partial<Pick<ComputoCommessa, "stato" | "titolo" | "lavoro_pubblico" | "stazione_appaltante" | "cig" | "cup" | "ribasso_percentuale">>;

export function useModificaComputo(orderId: string, companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, modifica }: { id: string; modifica: ModificaComputo }) => {
      const { error } = await supabase.from("computo_uploads").update(modifica).eq("id", id).eq("company_id", companyId);
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["computo-commessa", orderId] }),
  });
}

/** Lavori o somme a disposizione, per una o più voci (un capitolo intero in una volta). */
export function useClassificaVoci(uploadId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, sezione }: { ids: string[]; sezione: "lavori" | "somme_a_disposizione" | null }) => {
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await supabase.from("computo_voci_estratte").update({ quadro_voce: sezione }).in("id", ids.slice(i, i + 200));
        if (error) throw new Error(error.message);
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["computo-commessa-voci", uploadId] }),
  });
}

/** Sblocco del contrattuale: solo con «Ordini e Commesse» e il motivo (lo controlla e lo registra il database). */
export function useSbloccaComputo(orderId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, motivo }: { id: string; motivo: string }) => {
      const { error } = await supabase.rpc("computo_sblocca_contrattuale", { p_upload_id: id, p_motivo: motivo });
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["computo-commessa", orderId] }),
  });
}

/** Scarta un computo ancora in bozza (le voci e le misure se ne vanno con lui). */
export function useScartaComputo(orderId: string, companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("computo_uploads").delete().eq("id", id).eq("company_id", companyId).eq("stato", "bozza");
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["computo-commessa", orderId] }),
  });
}

/**
 * Il computo letto e riveduto in «Importa voci» diventa il computo della commessa
 * (14/11/2026, «Genera dal computo» dei materiali): file nel bucket `computi`, riga in
 * `computo_uploads` con `order_id`, voci e misure. Se lo stesso elenco di voci è già
 * caricato nella commessa (stessa impronta) si riusa quello: nessun doppione.
 * Il computo sostituito, se non è una bozza, si archivia (non si cancella), come prima.
 */
export interface ComputoDaSalvare {
  voci: VoceImportata[];
  file: { file: File; formato: string; via: "browser" | "server" }[];
  totaleDocumento: number | null;
  sostituisce?: Pick<ComputoCommessa, "id" | "stato"> & { updated_at?: string | null } | null;
  /** Senza file (il computo del preventivo): il nome da mostrare. */
  titolo?: string;
  /** Da dove vengono le voci, se non da un file letto qui. */
  origine?: string;
  /** Una bozza nativa già salvata e la variante da cui è nata. */
  fonteVariante?: FonteVarianteComputo;
}

/**
 * Salva il computo letto come computo della commessa: la usa «Genera dal computo» e, dal 17/11/2026, la
 * creazione della commessa da un computo caricato in «Carica contratto» (così non si ricarica due volte).
 */
type RicevutaImportazione = { request: string; identita: string; versione: string | null; percorsi: (string | null)[]; preparati: boolean };
type EsitoImportazioneAtomica = { id: string; riusato: boolean; righe: number; misure: number; impronta: string };
type RpcImportazione = (nome: "computo_importa_commessa_atomico", parametri: {
  p_order: string; p_company: string; p_request: string; p_testata: unknown; p_righe: ReturnType<typeof rigaDaVoce>[];
  p_sostituisce: string | null; p_versione_sostituita: string | null;
}) => PromiseLike<{ data: EsitoImportazioneAtomica | null; error: { code?: string; message: string } | null }>;

// Il browser può bloccare sessionStorage in modalità privata: il retry nella pagina resta sicuro.
const ricevuteImportazioneInMemoria = new Map<string, RicevutaImportazione>();
function ricordaRicevuta(chiave: string, ricevuta: RicevutaImportazione) {
  ricevuteImportazioneInMemoria.set(chiave, ricevuta);
  try { sessionStorage.setItem(chiave, JSON.stringify(ricevuta)); } catch { /* Il server verifica comunque contenuto e UUID. */ }
}
async function sha256Dati(dati: BufferSource): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", dati))).map(b => b.toString(16).padStart(2, "0")).join("");
}
async function sha256File(file: File): Promise<string> {
  const dati = typeof file.arrayBuffer === "function" ? await file.arrayBuffer() : await new Promise<ArrayBuffer>((resolve, reject) => {
    const lettore = new FileReader();
    lettore.onload = () => resolve(lettore.result as ArrayBuffer);
    lettore.onerror = () => reject(new Error(`Impossibile verificare il file originale ${file.name}`));
    lettore.readAsArrayBuffer(file);
  });
  return sha256Dati(dati);
}

export async function salvaComputoImportato(orderId: string, companyId: string, userId: string | undefined,
  { voci, file, totaleDocumento, sostituisce, titolo, origine, fonteVariante }: ComputoDaSalvare): Promise<{ id: string; riusato: boolean; nonArchiviati: string[] }> {
  if (!userId) throw new Error("Accesso scaduto: rientra e riprova.");
  if (!voci.length) throw new Error("Nessuna voce da salvare.");
  const righe = voci.map(rigaDaVoce);
  const origini: FileOrigine[] = [];
  for (const f of file) origini.push({ nome: f.file.name, formato: f.formato, via: f.via, dimensione: f.file.size, sha256: await sha256File(f.file) });
  const provenienze = voci.map((v, ordine) => ({ ordine, documento_ref: v.origine,
    posizione_ref: v.numero?.trim() || String(ordine + 1), ...(v.provenienza_documentale ? { provenienza_documentale: v.provenienza_documentale } : {}) }));
  // Il digest è un indice locale per riprendere la stessa richiesta: il server valida di nuovo tutto.
  const identita = JSON.stringify({ righe, origini, totaleDocumento, sostituisce: sostituisce ? { id: sostituisce.id, stato: sostituisce.stato, versione: sostituisce.updated_at ?? null } : null,
    titolo, origine, fonteVariante, provenienze });
  const bytes = new TextEncoder().encode(identita);
  const digest = await sha256Dati(bytes);
  const chiave = `computo-importazione-v1:${userId}:${companyId}:${orderId}:${digest}`;
  let precedente = ricevuteImportazioneInMemoria.get(chiave);
  try {
    const conservata = sessionStorage.getItem(chiave);
    precedente = conservata ? JSON.parse(conservata) as RicevutaImportazione : precedente;
  } catch { /* Storage bloccato o corrotto: usa il journal della pagina. */ }
  const valida = precedente && precedente.identita === digest && /^[0-9a-f-]{36}$/i.test(precedente.request)
    && Array.isArray(precedente.percorsi) && precedente.percorsi.length === file.length;
  const ricevuta: RicevutaImportazione = valida ? precedente! : {
    request: crypto.randomUUID(), identita: digest, versione: sostituisce?.updated_at ?? null,
    percorsi: origini.map((): null => null), preparati: false,
  };
  ricordaRicevuta(chiave, ricevuta);
  if (!ricevuta.preparati) {
    if (sostituisce && !ricevuta.versione) {
      const { data: vecchio, error } = await supabase.from("computo_uploads").select("updated_at, stato")
        .eq("id", sostituisce.id).eq("company_id", companyId).eq("order_id", orderId).single();
      if (error || !vecchio || vecchio.stato !== sostituisce.stato) throw new Error("Il computo da sostituire è cambiato: aggiorna prima di importare.");
      ricevuta.versione = vecchio.updated_at;
      ricordaRicevuta(chiave, ricevuta);
    }
    for (let i = 0; i < file.length; i++) {
      if (ricevuta.percorsi[i]) continue;
      const f = file[i], tipo = tipoArchivio(f.file.name);
      if (tipo) {
        const p = `${companyId}/${ricevuta.request}/${i}-${f.file.name.replace(/[^\w.-]+/g, "_")}`;
        await stageCommercialUpload({companyId,bucket:"computi",path:p,sourceType:"order",sourceId:orderId});
        const { error } = await supabase.storage.from("computi").upload(p, f.file, { contentType: tipo });
        // Un retry può ritrovare il proprio oggetto dopo una risposta di upload persa.
        if (!error || ("statusCode" in error && String(error.statusCode) === "409")) ricevuta.percorsi[i] = p;
      }
      ricordaRicevuta(chiave, ricevuta);
    }
    ricevuta.preparati = true;
    ricordaRicevuta(chiave, ricevuta);
  }
  const primo = origini[0];
  const testata = { titolo: titolo ?? titoloComputo(origini), file_name: origini.map(o => o.nome).join(", ").slice(0, 500) || titolo || "computo",
    file_type: primo ? tipoFileComputo(primo.nome) : "pdf", file_size: origini.reduce((s, o) => s + o.dimensione, 0),
    storage_path: ricevuta.percorsi.find(Boolean) ?? "", extraction_method: primo ? metodoLettura(primo) : "xlsx_parse",
    totale_dichiarato: totaleDocumento, origine: origine ?? "genera-materiali", variante: fonteVariante ?? null,
    file: origini.map((o, i) => ({ ...o, percorso: ricevuta.percorsi[i] })), provenienze, impronta_client: improntaVoci(voci, true),
    impronta_legacy: fonteVariante ? `${fonteVariante.bozzaId}:${improntaVoci(voci, true)}` : improntaVoci(voci) };
  const { data, error } = await (supabase.rpc as unknown as RpcImportazione)("computo_importa_commessa_atomico", {
    p_order: orderId, p_company: companyId, p_request: ricevuta.request, p_testata: testata, p_righe: righe,
    p_sostituisce: sostituisce?.id ?? null, p_versione_sostituita: ricevuta.versione,
  });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") throw new Error("Importazione atomica non ancora attivata sul server: nessun computo salvato. Applica prima la relativa proposta SQL.");
    throw new Error(`Computo non salvato: ${error.message}`);
  }
  if (!data?.id || typeof data.riusato !== "boolean") throw new Error("Risposta di importazione incerta: riprova gli stessi dati per recuperare la ricevuta.");
  // Conserviamo la ricevuta anche dopo il successo: un secondo invio verifica il replay sul server.
  return { id: data.id, riusato: data.riusato, nonArchiviati: origini.filter((_, i) => !ricevuta.percorsi[i]).map(o => o.nome) };
}

export function useSalvaComputoImportato(orderId: string, companyId: string, userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dati: ComputoDaSalvare) => salvaComputoImportato(orderId, companyId, userId, dati),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["computo-commessa", orderId] });
      qc.invalidateQueries({ queryKey: ["computo-commessa-voci"] });
    },
  });
}
