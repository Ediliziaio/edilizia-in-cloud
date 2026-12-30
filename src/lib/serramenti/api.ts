/**
 * src/lib/serramenti/api.ts — API client modulo Preventivatore Serramenti
 *
 * Tutte le query rispettano il pattern Supabase con error handling esplicito.
 * Tabelle sr_* (mirror in src/types/serramenti.ts).
 */
import { registraMemoria } from "@/lib/memorieDaSvuotare";
import { supabase } from "@/integrations/supabase/client";
import { cambiaCampi, ritiraOffertaSeCambia } from "@/lib/moduli/modificaDopoInvio";
import { filtriRicercaContatti } from "@/lib/ricerca/ricercaContatti";
import { CAMPI_IMMAGINE_SERRAMENTI, normalizzaImmaginiModello } from "@/lib/storage/immaginiModelloPdf";
import { termineDiRicerca } from "@/lib/ricercaPostgrest";
import { readSrQuoteModelSnapshot, srModelProjectDefaults } from "./quoteModel";
import { schemaAnalisiIntervento } from "./analisiIntervento";
import { IVA_PREDEFINITA_PCT } from "@/lib/preventivi/ivaPredefinita";
import type {
  SrProgettoRow,
  SrSerramentoRow,
  SrAccessorioRow,
  SrMediaRow,
  SrCalcoloRisparmioRow,
  SrTemplatePdfRow,
  SrProgettoDetail,
  SrStatoProgetto,
} from "@/types/serramenti";

// ─── PROGETTI ───────────────────────────────────────────────────────────────

/**
 * Input creazione progetto: accetta TUTTI i campi del progetto, non solo i 4
 * essenziali. Bug fix: prima i campi cliente_indirizzo, cliente_telefono,
 * cliente_email, cap, provincia, ecc. inseriti nello Step 1 venivano persi
 * perché non passati a createProgetto.
 */
export type SrCreateProgettoInput = Partial<SrProgettoRow>;

export async function createProgetto(
  input: SrCreateProgettoInput,
  /** L'azienda in cui si sta lavorando (useEffectiveCompanyId). */
  companyIdEffettiva?: string | null,
): Promise<SrProgettoRow> {
  // L'azienda è quella aperta, non quella del profilo: un super admin entrato in
  // un'azienda non ne ha nessuna («Profilo senza azienda associata») e chi lavora
  // su più aziende creava il preventivo in quella di casa. Il profilo resta il
  // ripiego per chi chiama senza passarla.
  const userId = (await supabase.auth.getUser()).data.user?.id ?? null;
  let companyId = companyIdEffettiva ?? null;
  if (!companyId) {
    const { data: profile } = await supabase
      .from("profiles" as never)
      .select("company_id")
      .eq("id", userId ?? "")
      .maybeSingle();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    companyId = (profile as any)?.company_id ?? null;
  }
  if (!companyId) throw new Error("Nessuna azienda aperta: entra in un'azienda per creare il preventivo");
  const modelSnapshot = readSrQuoteModelSnapshot(input.modello_snapshot, companyId);
  // One INSERT persists the document and the quote atomically. No local-only association.
  if (modelSnapshot) input = { ...srModelProjectDefaults(modelSnapshot), ...input };

  // FIX integrazione · Leggi i default dal template aziendale (se esiste)
  // e pre-popola i campi `iva_percentuale`, `valido_fino_giorni`,
  // `fin_anticipo_pct` del nuovo progetto. Prima erano hardcoded a 10/15/40
  // ignorando le configurazioni dell'admin nel template editor.
  // L'utente può sempre sovrascrivere in StepEconomia. Se template assente
  // o errore di lettura, fallback ai valori storici (10/15/40).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: templateRow } = await (supabase as any)
    .from("sr_template_pdf")
    .select("iva_percentuale_default, valido_giorni_default, anticipo_pct_default")
    .eq("company_id", companyId)
    .maybeSingle();
  const ivaDefault = Number(templateRow?.iva_percentuale_default ?? IVA_PREDEFINITA_PCT);
  const validoGiorniDefault = Number(templateRow?.valido_giorni_default ?? 15);
  const anticipoPctDefault = Number(templateRow?.anticipo_pct_default ?? 40);

  // Whitelist dei campi insertabili (no id, created_at, code: gestiti da trigger)
  const insertable: Partial<SrProgettoRow> = {
    company_id: companyId,
    cliente_id: input.cliente_id ?? null,
    cliente_nome: input.cliente_nome ?? null,
    cliente_cognome: input.cliente_cognome ?? null,
    cliente_indirizzo: input.cliente_indirizzo ?? null,
    cliente_citta: input.cliente_citta ?? null,
    cliente_cap: input.cliente_cap ?? null,
    cliente_provincia: input.cliente_provincia ?? null,
    cliente_telefono: input.cliente_telefono ?? null,
    cliente_email: input.cliente_email ?? null,
    cliente_codice_fiscale: input.cliente_codice_fiscale ?? null,
    cliente_tipo: input.cliente_tipo === "azienda" || input.cliente_tipo === "pa" ? input.cliente_tipo : "privato",
    cliente_codice_univoco: input.cliente_codice_univoco ?? null,
    cliente_ragione_sociale: input.cliente_ragione_sociale ?? null,
    cliente_partita_iva: input.cliente_partita_iva ?? null,
    cointestatario_nome: input.cointestatario_nome ?? null,
    cointestatario_cognome: input.cointestatario_cognome ?? null,
    cointestatario_codice_fiscale: input.cointestatario_codice_fiscale ?? null,
    cointestatario_email: input.cointestatario_email ?? null,
    cointestatario_telefono: input.cointestatario_telefono ?? null,
    cantiere_indirizzo: input.cantiere_indirizzo ?? null,
    cantiere_citta: input.cantiere_citta ?? null,
    cantiere_cap: input.cantiere_cap ?? null,
    cantiere_provincia: input.cantiere_provincia ?? null,
    cantiere_piano: input.cantiere_piano ?? null,
    cantiere_condominio: input.cantiere_condominio ?? false,
    tipo_intervento: input.tipo_intervento ?? "sostituzione",
    intervento_titolo: input.intervento_titolo ?? null,
    intervento_sintesi: input.intervento_sintesi ?? null,
    materiale_principale: input.materiale_principale ?? null,
    ...(input.analisi_intervento != null ? { analisi_intervento: schemaAnalisiIntervento.parse(input.analisi_intervento) } : {}),
    esigenze: input.esigenze ?? [],
    soluzione: input.soluzione ?? [],
    perche_noi: input.perche_noi ?? null,
    incluso_investimento: input.incluso_investimento ?? null,
    testimonianze: input.testimonianze ?? [],
    prossimi_passi: input.prossimi_passi ?? null,
    note_interne: input.note_interne ?? null,
    sopralluogo_id: input.sopralluogo_id ?? null,
    opportunita_id: input.opportunita_id ?? null,
    // Consulente di default = utente che crea il preventivo. Permette di
    // pre-popolare il PDF con nome + foto profilo + ruolo senza richiedere
    // un secondo step "scegli consulente". Override possibile dopo via update.
    consulente_id: input.consulente_id ?? userId ?? null,
    // IVA dal template (default editor) o fallback 10% (aliquota ristrutturazione
    // edilizia, caso più comune per serramenti).
    iva_percentuale: ivaDefault,
    valido_fino_giorni: validoGiorniDefault,
    fin_anticipo_pct: anticipoPctDefault,
    stato: "bozza",
    ...(modelSnapshot ? { modello_snapshot: modelSnapshot, valido_fino_giorni: input.valido_fino_giorni ?? validoGiorniDefault } : {}),
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("sr_progetti")
    .insert(insertable)
    .select("*")
    .single();
  if (error) {
    console.error("[serramenti] createProgetto failed", error);
    throw new Error("Creazione progetto serramenti fallita");
  }
  return data as SrProgettoRow;
}

export async function listProgetti(opts?: { stato?: SrStatoProgetto; limit?: number; companyId?: string | null }) {
  // SELECT esteso: aggiunge campi usati dai filtri avanzati della lista
  // (commerciale, provincia, m², bonus, pagamento, link CRM/ordini).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase as any)
    .from("sr_progetti")
    .select([
      "id, code, stato",
      "cliente_id, cliente_nome, cliente_cognome",
      "cantiere_citta, cantiere_provincia, cantiere_zona_climatica, cantiere_condominio",
      "totale_min, totale_max, totale_serramenti, metri_quadri_totali",
      "tipo_intervento, materiale_principale",
      "consulente_id, consulenza_at",
      "detrazione_aliquota, schema_pagamento, fin_anticipo_pct",
      "opportunita_id, ordine_id, sopralluogo_id",
      "firmato_il",
      "created_at, updated_at",
      "pdf_url, pdf_generated_at",
    ].join(", "))
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (opts?.companyId) q = q.eq("company_id", opts.companyId);
  if (opts?.stato) q = q.eq("stato", opts.stato);
  if (opts?.limit) q = q.limit(opts.limit);
  const { data, error } = await q;
  if (error) {
    console.error("[serramenti] listProgetti failed", error);
    throw new Error("Errore caricamento progetti serramenti");
  }
  return (data ?? []) as SrProgettoRow[];
}

export async function getProgetto(id: string): Promise<SrProgettoDetail> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;
  const [
    { data: progetto, error: e1 },
    { data: serramenti, error: e2 },
    { data: accessori, error: e3 },
    { data: media, error: e4 },
    { data: risparmio, error: e5 },
    { data: manodopera, error: e6 },
  ] = await Promise.all([
    sb.from("sr_progetti").select("id,company_id,code,stato,created_by,created_at,updated_at,cliente_id,cliente_nome,cliente_cognome,cliente_indirizzo,cliente_citta,cliente_cap,cliente_provincia,cliente_telefono,cliente_email,cliente_codice_fiscale,cantiere_indirizzo,cantiere_citta,cantiere_cap,cantiere_provincia,cantiere_lat,cantiere_lng,cantiere_zona_climatica,cantiere_piano,cantiere_condominio,cantiere_vincoli,tipo_intervento,intervento_titolo,intervento_sintesi,materiale_principale,totale_serramenti,totale_accessori,metri_quadri_totali,esigenze,soluzione,perche_noi,incluso_investimento,testimonianze,prossimi_passi,totale_min,totale_max,iva_inclusa,iva_percentuale,sconto_percentuale,sconto_importo,fin_anticipo_pct,fin_piani,fin_tabella_id,varianti_attive,varianti,variante_selezionata,risparmio_calcolato,risparmio_eur_anno,detrazione_aliquota,detrazione_eur_totale,detrazione_eur_anno,payback_anni,co2_risparmiata_t_anno,consulente_id,consulenza_at,consulenza_luogo,crono_giorni_produzione,crono_giorni_posa,crono_giorni_collaudo,valido_fino_giorni,valido_fino_data,allow_self_signing,firmato_il,firma_cliente_url,referral_amount_eur,sopralluogo_id,sopralluogo_eseguito_il,opportunita_id,ordine_id,pdf_url,pdf_generated_at,pdf_html_url,note_interne,deleted_at,modello_snapshot,pagamento_milestones,discount_rule_id,fin_tabella_riga_id,schema_pagamento,note_cliente,parent_id,revision_number,prezzo_manuale,cointestatario_nome,cointestatario_cognome,cointestatario_codice_fiscale,cointestatario_email,cointestatario_telefono,analisi_intervento,condizioni_nel_pdf,condizioni_testo,cliente_tipo,cliente_ragione_sociale,cliente_partita_iva,cliente_codice_univoco,condizioni_origine,origine_preventivo_id,contratto_valori").eq("id", id).maybeSingle(),
    sb.from("sr_serramenti_progetto").select("*").eq("progetto_id", id).order("position"),
    sb.from("sr_accessori_progetto").select("*").eq("progetto_id", id).order("position"),
    sb.from("sr_progetti_media").select("*").eq("progetto_id", id).order("position"),
    sb.from("sr_calcolo_risparmio").select("*").eq("progetto_id", id).maybeSingle(),
    sb.from("sr_servizi_progetto").select("*").eq("progetto_id", id).order("position"),
  ]);

  if (e1 || !progetto) {
    console.error("[serramenti] getProgetto failed", e1);
    throw new Error("Progetto non trovato");
  }
  if (e2 || e3 || e4 || e6) {
    console.error("[serramenti] getProgetto related failed", e2 || e3 || e4 || e6);
    throw new Error("Errore caricamento dati progetto");
  }
  if (e5 && e5.code !== "PGRST116") {
    console.warn("[serramenti] getProgetto risparmio missing", e5);
  }

  // Re-sign delle signed URL dei media: garantisce che le foto cantiere
  // caricate >7gg fa restino visibili (le signed URL scadono con
  // SR_MEDIA_TTL_SEC=7gg). Per i record con `url` NON-http (es. path
  // di storage salvato erroneamente in passato — segnalato dall'utente
  // per la foto "PRIMA" del render) firmiamo qui.
  //
  // Due categorie:
  //   A) Media bucket sr-progetti (kind=situazione/render con storage_path
  //      "company_id/progetto_id/photos/..."): firma batch in 1 round-trip.
  //   B) Media legacy render-session (kind=situazione con storage_path
  //      "render-session:<id>:original" e url=path del bucket render-originals
  //      non firmato): firma individualmente via createRenderOriginalSignedUrl.
  const mediaList = (media ?? []) as SrMediaRow[];
  const mediaSrProgetti = mediaList.filter((m) =>
    m.storage_path && !m.storage_path.startsWith("render-session:"),
  );
  const mediaRenderLegacy = mediaList.filter((m) =>
    m.kind === "situazione"
    && m.storage_path?.startsWith("render-session:")
    && m.url
    && !m.url.startsWith("http"),
  );

  // A) Batch sign media bucket sr-progetti. Le firme durano 7 giorni: quelle
  // fatte da meno di un'ora si riusano, invece di rifirmare tutte le foto a
  // ogni rilettura del preventivo (e cambiare ogni volta il loro indirizzo).
  if (mediaSrProgetti.length > 0) {
    try {
      const tutti = mediaSrProgetti.map((m) => m.storage_path as string);
      const paths = tutti.filter((path) => !firmaRecente(`sr-progetti:${path}`));
      type EsitoFirme = { data: Array<{ signedUrl: string; error: string | null }> | null; error: unknown };
      const nienteDaFirmare: EsitoFirme = { data: [], error: null };
      const { data: signedList, error: signErr }: EsitoFirme = paths.length > 0
        ? await supabase.storage.from("sr-progetti").createSignedUrls(paths, SR_MEDIA_TTL_SEC)
        : nienteDaFirmare;
      if (!signErr && signedList) {
        signedList.forEach((s, i) => {
          if (s.signedUrl && !s.error) ricordaFirma(`sr-progetti:${paths[i]}`, s.signedUrl);
        });
        const urlByPath = new Map<string, string>();
        for (const path of tutti) {
          const firmata = firmaRecente(`sr-progetti:${path}`);
          if (firmata) urlByPath.set(path, firmata);
        }
        // Sostituisce l'url in memoria (NON salvato in DB: la signed URL
        // vale 7gg e si riusa per un'ora, poi si rifà). Lasciamo il DB pulito.
        mediaList.forEach((m) => {
          if (m.storage_path) {
            const fresh = urlByPath.get(m.storage_path);
            if (fresh) m.url = fresh;
          }
        });
      } else if (signErr) {
        console.warn("[serramenti] getProgetto batch sign media failed", signErr);
      }
    } catch (err) {
      console.warn("[serramenti] getProgetto media re-sign exception", err);
    }
  }

  // B) Re-sign legacy render-originals (foto PRIMA importate prima del
  // fix 3e7c4216 dove il `url` salvato era il path raw, non l'URL).
  // Una signed URL per ogni record (no batch API cross-bucket).
  if (mediaRenderLegacy.length > 0) {
    try {
      const { createRenderOriginalSignedUrl } = await import("@/lib/render/renderStorage");
      await Promise.all(mediaRenderLegacy.map(async (m) => {
        if (!m.url) return;
        try {
          const chiaveFirma = `render-originals:${m.url}`;
          const fresh = firmaRecente(chiaveFirma) ?? await createRenderOriginalSignedUrl(
            "render-originals", m.url, SR_MEDIA_TTL_SEC,
          );
          if (fresh) { ricordaFirma(chiaveFirma, fresh); m.url = fresh; }
        } catch (e) {
          console.warn("[serramenti] getProgetto legacy render orig sign failed", m.id, e);
        }
      }));
    } catch (err) {
      console.warn("[serramenti] getProgetto legacy render orig import failed", err);
    }
  }

  const serviziList = (manodopera ?? []) as import("@/types/serramenti").SrServizioRow[];
  return {
    progetto: progetto as SrProgettoRow,
    serramenti: (serramenti ?? []) as SrSerramentoRow[],
    accessori: (accessori ?? []) as SrAccessorioRow[],
    media: mediaList,
    risparmio: (risparmio ?? null) as SrCalcoloRisparmioRow | null,
    servizi: serviziList,
  };
}

// Allowlist colonne `sr_progetti` aggiornabili da `updateProgetto`.
// Esclude id/company_id/created_by/created_at/code (read-only o gestiti
// dal sistema). Protegge contro write accidentali su campi virtuali o
// non-DB passati dal client.
const SR_PROGETTO_UPDATABLE_KEYS: ReadonlySet<keyof SrProgettoRow> = new Set([
  // Stato
  "stato", "updated_at",
  // Cliente
  "cliente_id", "cliente_nome", "cliente_cognome", "cliente_indirizzo",
  "cliente_citta", "cliente_cap", "cliente_provincia", "cliente_telefono",
  "cliente_email", "cliente_codice_fiscale", "cliente_tipo", "cliente_ragione_sociale", "cliente_partita_iva", "cliente_codice_univoco",
  "cointestatario_nome", "cointestatario_cognome", "cointestatario_codice_fiscale",
  "cointestatario_email", "cointestatario_telefono",
  // Cantiere
  "cantiere_indirizzo", "cantiere_citta", "cantiere_cap", "cantiere_provincia",
  "cantiere_lat", "cantiere_lng", "cantiere_zona_climatica", "cantiere_piano",
  "cantiere_condominio", "cantiere_vincoli",
  // Intervento
  "tipo_intervento", "intervento_titolo", "intervento_sintesi",
  "materiale_principale", "totale_serramenti", "totale_accessori",
  "metri_quadri_totali", "analisi_intervento",
  // Copy preventivo
  "esigenze", "soluzione", "perche_noi", "incluso_investimento",
  "testimonianze", "prossimi_passi",
  // Economia
  "totale_min", "totale_max", "iva_inclusa", "iva_percentuale",
  "sconto_percentuale", "sconto_importo", "prezzo_manuale", "fin_anticipo_pct", "fin_piani",
  "fin_tabella_id", "fin_tabella_riga_id", "discount_rule_id",
  "pagamento_milestones", "schema_pagamento",
  // Varianti
  "varianti_attive", "varianti", "variante_selezionata",
  // ROI
  "risparmio_calcolato", "risparmio_eur_anno", "detrazione_aliquota",
  "detrazione_eur_totale", "detrazione_eur_anno", "payback_anni",
  "co2_risparmiata_t_anno",
  // Consulenza
  "consulente_id", "consulenza_at", "consulenza_luogo",
  // Cronoprogramma
  "crono_giorni_produzione", "crono_giorni_posa", "crono_giorni_collaudo",
  // Validità
  "valido_fino_giorni", "valido_fino_data",
  // Microsito pubblico
  "public_token", "public_url", "allow_self_signing", "firmato_il",
  "firma_cliente_url",
  // Referral
  "referral_amount_eur",
  // Link
  "sopralluogo_id", "sopralluogo_eseguito_il", "opportunita_id", "ordine_id",
  // Output
  "pdf_url", "pdf_generated_at", "pdf_html_url",
  // Note
  "note_interne", "note_cliente",
]);

/**
 * Salva i campi del preventivo e restituisce la riga com'è rimasta nel database
 * (con quello che i trigger hanno deciso: data di modifica, modello congelato).
 * Chi salva la mette nei dati aperti invece di rileggere tutto il preventivo:
 * prima ogni salvataggio automatico costava altre sei letture (24/11/2026).
 * `null` quando non c'era niente da scrivere o la riga non è tornata indietro
 * (regole di accesso): lì chi chiama rilegge come prima.
 */
export async function updateProgetto(id: string, patch: Partial<SrProgettoRow>): Promise<SrProgettoRow | null> {
  if (patch.analisi_intervento != null) schemaAnalisiIntervento.parse(patch.analisi_intervento);
  // Allowlist: scarta silenziosamente le chiavi non in whitelist.
  // Protegge da:
  //   - campi virtuali (calcolati lato client, non esistono in DB)
  //   - typo di developer ("intervento_descr" vs "intervento_descrizione")
  //   - regressioni future (nuova prop UI propagata erroneamente al DB)
  //
  // Prima: `update(patch)` su tutto -> errore Supabase 42703 (column does
  // not exist) ad ogni save con un campo invalido, oppure scrittura di
  // colonne sensibili da bug client (es. id, company_id).
  const safePatch: Record<string, unknown> = {};
  for (const k of Object.keys(patch) as Array<keyof SrProgettoRow>) {
    if (SR_PROGETTO_UPDATABLE_KEYS.has(k)) {
      safePatch[k] = patch[k];
    }
  }
  if (Object.keys(safePatch).length === 0) return null;
  const verificaValutazione = Object.prototype.hasOwnProperty.call(safePatch, "analisi_intervento");
  await ritiraSeCambiaRiga("sr_progetti", id, safePatch);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const query = (supabase as any).from("sr_progetti").update(safePatch).eq("id", id).select("*");
  const { data, error } = await (verificaValutazione ? query.single() : query.maybeSingle());
  if (error) {
    console.error("[serramenti] updateProgetto failed", error);
    if (verificaValutazione && error.code === "PGRST116") throw new Error("Valutazione non salvata: preventivo non disponibile o accesso negato.");
    if (["42703", "PGRST204"].includes(error.code) && /analisi_intervento/.test(error.message))
      throw new Error("La valutazione prima/dopo richiede l'aggiornamento del database. La bozza resta disponibile localmente.");
    throw new Error("Salvataggio progetto fallito");
  }
  if (verificaValutazione && !data?.id) throw new Error("Valutazione non salvata: preventivo non disponibile o accesso negato.");
  return (data as SrProgettoRow | null) ?? null;
}

export async function deleteProgetto(id: string): Promise<void> {
  // Soft delete → Cestino (30 giorni, poi purge notturno definitivo)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("sr_progetti").update({ deleted_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error("Eliminazione progetto fallita");
}

// ─── SERRAMENTI (BOM) ───────────────────────────────────────────────────────

/**
 * Duplica un progetto come nuova revisione: clona riga progetto + serramenti +
 * accessori + servizi sotto un nuovo id.
 *
 * Strategia:
 *  - parent_id = primo preventivo della serie (duplicando la r2 nasce la r3)
 *  - revision_number = max(revision_number della serie) + 1
 *  - stato = "bozza" (la revisione parte sempre da bozza per editing)
 *  - code = ${codice del primo}-r${revision_number} (es. SF-260914-0001-r2)
 *  - PDF urls + ordine_id NON copiati (sono output, vanno rigenerati)
 *  - consulenza_at + valido_fino_data resetati (nuovo ciclo offerta)
 *  - link pubblico e firma NON copiati: il link è unico (la revisione ne riceve
 *    uno suo dal database) e la revisione non è firmata. Copiandolo, ogni
 *    revisione falliva con «duplicate key».
 *
 * Le righe figlie sono copiate con id nuovi; gli accessori seguono la loro
 * finestra nella revisione. Se una copia fallisce la revisione va nel cestino.
 */
/** Campi del preventivo che la revisione non eredita. */
const CAMPI_NON_COPIATI_IN_REVISIONE = new Set([
  "id", "code", "created_at", "updated_at", "updated_by", "deleted_at",
  "parent_id", "revision_number", "stato",
  "pdf_url", "pdf_generated_at", "pdf_html_url", "ordine_id",
  "consulenza_at", "valido_fino_data",
  "public_token", "public_url", "firmato_il", "firma_cliente_url",
]);

/**
 * `comeRevisione: false` = «Duplica» dall'elenco: una copia indipendente, con un numero tutto suo (lo dà il database,
 * come per ogni preventivo nuovo) e nessun legame col preventivo di partenza.
 */
export async function duplicaProgetto(
  originalId: string,
  opzioni: { comeRevisione?: boolean } = {},
): Promise<{ newId: string; newCode: string; revision_number: number }> {
  const comeRevisione = opzioni.comeRevisione !== false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;
  const { data: orig, error: origErr } = await sb.from("sr_progetti").select("*").eq("id", originalId).maybeSingle();
  if (origErr || !orig) throw new Error("Progetto originale non trovato");

  // Le revisioni stanno tutte sotto il primo preventivo della serie.
  const radiceId: string = orig.parent_id ?? originalId;
  const { data: serie, error: serieErr } = await sb
    .from("sr_progetti")
    .select("id, code, revision_number")
    .or(`parent_id.eq.${radiceId},id.eq.${radiceId}`);
  if (serieErr) throw new Error(`Lettura revisioni fallita: ${serieErr.message}`);
  const righeSerie = (serie ?? []) as Array<{ id: string; code: string; revision_number: number | null }>;
  const nextRev = comeRevisione ? Math.max(1, ...righeSerie.map((r) => r.revision_number ?? 1)) + 1 : 1;
  const codiceRadice = righeSerie.find((r) => r.id === radiceId)?.code ?? orig.code;
  const newCode = `${codiceRadice}-r${nextRev}`;

  const copiabili = Object.fromEntries(
    Object.entries(orig as Record<string, unknown>).filter(([campo]) => !CAMPI_NON_COPIATI_IN_REVISIONE.has(campo)),
  );
  const { data: nuovo, error: nuovoErr } = await sb
    .from("sr_progetti")
    .insert(
      comeRevisione
        ? { ...copiabili, code: newCode, stato: "bozza", parent_id: radiceId, revision_number: nextRev }
        // Copia indipendente: niente codice (lo assegna il database), niente padre.
        // (e non resta sulla stessa opportunità: il suo valore sommerebbe due volte lo stesso preventivo).
        : { ...copiabili, opportunita_id: null, stato: "bozza", parent_id: null },
    )
    .select("id, code")
    .single();
  if (nuovoErr || !nuovo) throw new Error(`${comeRevisione ? "Creazione revisione" : "Duplicazione"} fallita: ${nuovoErr?.message}`);
  const newId = nuovo.id as string;

  const senzaCampiDelDatabase = (riga: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(riga).filter(([campo]) => campo !== "id" && campo !== "created_at" && campo !== "updated_at"));
  const leggi = async (tabella: string) => {
    const { data, error } = await sb.from(tabella).select("*").eq("progetto_id", originalId);
    if (error) throw new Error(`Lettura ${tabella} fallita: ${error.message}`);
    return (data ?? []) as Array<Record<string, unknown>>;
  };
  const inserisci = async (tabella: string, righe: Array<Record<string, unknown>>) => {
    if (righe.length === 0) return;
    const { error } = await sb.from(tabella).insert(righe);
    if (error) throw new Error(`Copia ${tabella} fallita: ${error.message}`);
  };

  try {
    const [serramenti, accessori, servizi] = await Promise.all([
      leggi("sr_serramenti_progetto"),
      leggi("sr_accessori_progetto"),
      leggi("sr_servizi_progetto"),
    ]);
    // Id nuovi decisi qui, così gli accessori seguono la loro finestra nella
    // revisione invece di restare legati a quelle del preventivo di partenza.
    const nuovoIdFinestra = new Map(serramenti.map((riga) => [riga.id as string, crypto.randomUUID()]));
    await inserisci("sr_serramenti_progetto", serramenti.map((riga) => ({
      ...senzaCampiDelDatabase(riga),
      id: nuovoIdFinestra.get(riga.id as string),
      progetto_id: newId,
    })));
    await Promise.all([
      inserisci("sr_accessori_progetto", accessori.map((riga) => ({
        ...senzaCampiDelDatabase(riga),
        progetto_id: newId,
        serramento_id: riga.serramento_id ? nuovoIdFinestra.get(riga.serramento_id as string) ?? null : null,
      }))),
      inserisci("sr_servizi_progetto", servizi.map((riga) => ({ ...senzaCampiDelDatabase(riga), progetto_id: newId }))),
    ]);
  } catch (e) {
    // Una revisione a metà (senza finestre o senza accessori) non deve restare in elenco.
    await sb.from("sr_progetti").update({ deleted_at: new Date().toISOString() }).eq("id", newId);
    throw e;
  }

  return { newId, newCode: comeRevisione ? newCode : String(nuovo.code ?? newCode), revision_number: nextRev };
}

/**
 * Se il cliente ha già in mano il preventivo, una posizione, un complemento o una posa che cambiano lo riportano
 * in bozza (18/12/2026): il vecchio link farebbe firmare il documento superato. `patch` null = riga tolta.
 */
async function ritiraSeCambiaRiga(tabella: string, id: string, patch: object | null): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: riga, error } = await (supabase as any).from(tabella).select("*").eq("id", id).maybeSingle();
  // Senza questa lettura non si sa se l'offerta cambia: meglio non salvare che lasciare attivo il vecchio link.
  if (error) throw new Error("Non riesco a controllare se il cliente ha già il preventivo: riprova.");
  const progetto = tabella === "sr_progetti" ? id : riga?.progetto_id;
  if (!riga?.company_id || !progetto || (patch && !cambiaCampi(riga, patch as Record<string, unknown>))) return;
  await ritiraOffertaSeCambia(riga.company_id, "sr", progetto, () => true);
}

export async function addSerramento(
  progetto_id: string,
  serramento: Partial<SrSerramentoRow>,
): Promise<SrSerramentoRow> {
  const { data: progetto } = await supabase
    .from("sr_progetti" as never)
    .select("company_id")
    .eq("id", progetto_id)
    .maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const companyId = (progetto as any)?.company_id;
  if (!companyId) throw new Error("Progetto non trovato");

  await ritiraOffertaSeCambia(companyId, "sr", progetto_id, () => true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("sr_serramenti_progetto")
    .insert({
      progetto_id,
      company_id: companyId,
      position: serramento.position ?? 0,
      tipologia: serramento.tipologia ?? "finestra_1anta",
      tipologia_label: serramento.tipologia_label ?? null,
      ambiente: serramento.ambiente ?? null,
      materiale: serramento.materiale ?? null,
      serie: serramento.serie ?? null,
      vetro: serramento.vetro ?? null,
      apertura: serramento.apertura ?? null,
      colore_interno: serramento.colore_interno ?? null,
      colore_esterno: serramento.colore_esterno ?? null,
      larghezza_mm: serramento.larghezza_mm ?? null,
      altezza_mm: serramento.altezza_mm ?? null,
      quantita: serramento.quantita ?? 1,
      metri_quadri: serramento.metri_quadri ?? null,
      prezzo_unitario: serramento.prezzo_unitario ?? null,
      prezzo_totale: serramento.prezzo_totale ?? null,
      // BUG FIX (segnalato dall'utente): aggiungendo dal listino il
      // family_id veniva passato ma NON salvato qui -> la riga era
      // persistita con family_id=null -> StepBom non riconosceva
      // "isFromListino" -> mostrava i campi Materiale/Serie/Vetro/Colore
      // e nascondeva la scheda tecnica della macrocategoria.
      family_id: serramento.family_id ?? null,
      listino_voce_id: serramento.listino_voce_id ?? null,
      supplier_catalog_id: serramento.supplier_catalog_id ?? null,
      supplier_product_line_id: serramento.supplier_product_line_id ?? null,
      ...(serramento.fornitura_listino ? { fornitura_listino: serramento.fornitura_listino } : {}),
      macrocategoria_override_id: serramento.macrocategoria_override_id ?? null,
      // Snapshot scelte assi (variabili prodotto) della family al momento
      // del preventivo. Mappa { axis_codice -> axis_value_id }. Default {}.
      valori_assi: serramento.valori_assi ?? {},
      // La voce scelta dentro ogni valore: il colore vero di «Colore Standard».
      scelte_assi: serramento.scelte_assi ?? {},
      disegno_config: serramento.disegno_config ?? null,
      note: serramento.note ?? null,
      // Default FALSE = posa inclusa (comportamento di default per articoli
      // del listino che hanno manodopera configurata). Il commerciale puo'
      // disattivarla in StepBom per casi "solo fornitura". Vedi migration
      // 20270513000000_sr_posa_esclusa.sql.
      posa_esclusa: serramento.posa_esclusa ?? false,
    })
    .select("*")
    .single();
  if (error) throw new Error("Aggiunta serramento fallita");
  return data as SrSerramentoRow;
}

/** Salva la posizione e la restituisce com'è rimasta nel database (`null` se non torna indietro): vedi updateProgetto. */
export async function updateSerramento(id: string, patch: Partial<SrSerramentoRow>): Promise<SrSerramentoRow | null> {
  await ritiraSeCambiaRiga("sr_serramenti_progetto", id, patch);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("sr_serramenti_progetto").update(patch).eq("id", id).select("*").maybeSingle();
  if (error) throw new Error("Modifica serramento fallita");
  return (data as SrSerramentoRow | null) ?? null;
}

/**
 * Elimina una posizione. Con `conAccessori` anche gli accessori collegati (la
 * tapparella di quella finestra): il database li lascerebbe scollegati, col
 * loro prezzo ancora nel preventivo. Le foto restano, senza collegamento.
 */
export async function deleteSerramento(id: string, opzioni: { conAccessori?: boolean } = {}): Promise<void> {
  await ritiraSeCambiaRiga("sr_serramenti_progetto", id, null);
  if (opzioni.conAccessori) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: erroreAccessori } = await (supabase as any)
      .from("sr_accessori_progetto").delete().eq("serramento_id", id);
    if (erroreAccessori) throw new Error("Eliminazione accessori collegati fallita");
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("sr_serramenti_progetto").delete().eq("id", id);
  if (error) throw new Error("Eliminazione serramento fallita");
}

// ─── ACCESSORI (BOM) ────────────────────────────────────────────────────────

async function aziendaDelPreventivo(progetto_id: string): Promise<string> {
  const { data: progetto } = await supabase
    .from("sr_progetti" as never)
    .select("company_id")
    .eq("id", progetto_id)
    .maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const companyId = (progetto as any)?.company_id;
  if (!companyId) throw new Error("Progetto non trovato");
  return companyId;
}

/**
 * I complementi nuovi, uno o più in una volta e tutti o nessuno: la tapparella
 * di una finestra, quella su tutte le finestre, i complementi di una finestra
 * duplicata.
 */
export async function addAccessori(
  progetto_id: string,
  accessori: Partial<SrAccessorioRow>[],
): Promise<SrAccessorioRow[]> {
  if (accessori.length === 0) return [];
  const companyId = await aziendaDelPreventivo(progetto_id);
  await ritiraOffertaSeCambia(companyId, "sr", progetto_id, () => true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("sr_accessori_progetto")
    .insert(accessori.map((accessorio) => nuovoAccessorio(progetto_id, companyId, accessorio)))
    .select("*");
  if (error) throw new Error("Aggiunta complementi fallita");
  return (data ?? []) as SrAccessorioRow[];
}

/** Le colonne di un complemento nuovo, una per una. */
function nuovoAccessorio(progetto_id: string, companyId: string, accessorio: Partial<SrAccessorioRow>) {
  return {
    progetto_id,
    company_id: companyId,
    position: accessorio.position ?? 0,
    tipo: accessorio.tipo ?? "avvolgibile",
    descrizione: accessorio.descrizione ?? null,
    quantita: accessorio.quantita ?? 1,
    // Misure: le colonne esistono dalla migrazione 20270312000000, ma mancavano
    // dall'INSERT e i complementi nascevano senza misure.
    larghezza_mm: accessorio.larghezza_mm ?? null,
    altezza_mm: accessorio.altezza_mm ?? null,
    // Il cassonetto si misura anche in profondità (migrazione 20280916970000).
    profondita_mm: accessorio.profondita_mm ?? null,
    prezzo_unitario: accessorio.prezzo_unitario ?? null,
    prezzo_totale: accessorio.prezzo_totale ?? null,
    listino_voce_id: accessorio.listino_voce_id ?? null,
    serramento_id: accessorio.serramento_id ?? null,
    note: accessorio.note ?? null,
    // Default FALSE = posa inclusa (vedi sr_serramenti_progetto).
    posa_esclusa: accessorio.posa_esclusa ?? false,
    // Collegamento listino (migration 20270513220000).
    // Quando family_id valorizzato, l'accessorio è clonato da un articolo
    // del listino → prezzo/modalita/variabili snapshottati per stabilità
    // del preventivo anche se il listino cambia in seguito.
    family_id: accessorio.family_id ?? null,
    valori_assi: accessorio.valori_assi ?? null,
    scelte_assi: accessorio.scelte_assi ?? {},
    modalita_prezzo: accessorio.modalita_prezzo ?? null,
    supplier_catalog_id: accessorio.supplier_catalog_id ?? null,
    supplier_product_line_id: accessorio.supplier_product_line_id ?? null,
  };
}

/** Salva il complemento e lo restituisce com'è rimasto nel database (`null` se non torna indietro): vedi updateProgetto. */
export async function updateAccessorio(id: string, patch: Partial<SrAccessorioRow>): Promise<SrAccessorioRow | null> {
  await ritiraSeCambiaRiga("sr_accessori_progetto", id, patch);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("sr_accessori_progetto").update(patch).eq("id", id).select("*").maybeSingle();
  if (error) throw new Error("Modifica accessorio fallita");
  return (data as SrAccessorioRow | null) ?? null;
}

export async function deleteAccessorio(id: string): Promise<void> {
  await ritiraSeCambiaRiga("sr_accessori_progetto", id, null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("sr_accessori_progetto").delete().eq("id", id);
  if (error) throw new Error("Eliminazione accessorio fallita");
}

/** L'anagrafica per il PDF: quella dell'azienda del preventivo, non dell'azienda aperta. */
export async function getAziendaPerPdf(companyId: string) {
  const { data, error } = await supabase
    .from("companies")
    .select("name, business_name, legal_address, legal_city, legal_postal_code, legal_province, phone, email, vat_number, logo_url, brand_logo_dark_url, brand_primary_color, brand_secondary_color, website, pec, recensioni_online")
    .eq("id", companyId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const indirizzo = [
    data.legal_address,
    [data.legal_postal_code, data.legal_city].filter(Boolean).join(" "),
    data.legal_province,
  ].filter(Boolean).join(", ");
  return {
    name: data.name,
    ragione_sociale: data.business_name ?? data.name,
    indirizzo: indirizzo || null,
    telefono: data.phone,
    email: data.email,
    partita_iva: data.vat_number,
    logo_url: data.logo_url,
    brand_logo_dark_url: (data as { brand_logo_dark_url?: string | null }).brand_logo_dark_url ?? null,
    brand_primary_color: (data as { brand_primary_color?: string | null }).brand_primary_color ?? null,
    brand_secondary_color: data.brand_secondary_color ?? null,
    // Sito e PEC compilati nell'anagrafica non arrivavano mai al piè di pagina del PDF.
    website: data.website,
    pec: data.pec,
    // Il voto su Google, Trustpilot… del Profilo azienda: la pagina «Dicono di noi».
    recensioni_online: (data as { recensioni_online?: unknown }).recensioni_online ?? [],
  };
}

// ─── TEMPLATE PDF (per azienda) ─────────────────────────────────────────────

export async function getTemplatePdf(companyId?: string, strict = false): Promise<SrTemplatePdfRow | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase as any).from("sr_template_pdf").select("*");
  // Filtra esplicitamente per company: senza questo il super_admin (che bypassa
  // il RLS) vedrebbe tutte le righe e maybeSingle() restituirebbe quella di EiC.
  if (companyId) q = q.eq("company_id", companyId);
  const { data, error } = await q.maybeSingle();
  if (error && error.code !== "PGRST116") {
    if (strict) throw new Error('Impossibile leggere il modello Serramenti aggiornato. Riprova.');
    console.error("[serramenti] getTemplatePdf failed", error);
    return null;
  }
  return data as SrTemplatePdfRow | null;
}

// ─── LISTINO MANODOPERA (tariffe_aziendali) ─────────────────────────────────

export interface TariffaMinimal {
  id: string;
  nome: string;
  descrizione: string | null;
  unita: string | null;
  /** Unità vera (la legacy `unita` non conosce gg/kg/a_corpo): leggere con unitaTariffa(). */
  unita_fatturazione?: string | null;
  prezzo_costo: number | null;
  /** Le altre due colonne del costo: leggere con costoTariffa() (lib/listino/costoTariffa). */
  costo_interno?: number | null;
  costo_default?: number | null;
  prezzo_vendita: number | null;
  categoria_prodotto: string | null;
  vertical_associato: string | null;
  /** Enum CHECK su tariffe_aziendali.tipo. Usato dal quick-add ServiziSection
   *  per mappare chip → tariffa configurata dall'azienda. */
  tipo: string | null;
}

export async function listTariffeManodopera(searchQuery?: string, companyId?: string | null): Promise<TariffaMinimal[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase as any)
    .from("tariffe_aziendali")
    // Tutte e tre le colonne del costo e l'unità vera (05/10/2026): con il solo
    // prezzo_costo le tariffe col costo in costo_interno risultavano a 0 €.
    .select("id, nome, descrizione, unita, unita_fatturazione, prezzo_costo, costo_interno, costo_default, prezzo_vendita, categoria_prodotto, vertical_associato, tipo, attiva")
    .eq("attiva", true)
    .order("nome", { ascending: true })
    // La posa inclusa su una family puo' puntare a una tariffa oltre le prime
    // 100 alfabetiche. Aumentiamo il cap per evitare ricalcoli a 0.
    .limit(1000);
  if (companyId) q = q.eq("company_id", companyId);
  const cerca = termineDiRicerca(searchQuery);
  if (cerca.length >= 2) {
    const t = `%${cerca}%`;
    q = q.or(`nome.ilike.${t},descrizione.ilike.${t},categoria_prodotto.ilike.${t}`);
  }
  const { data, error } = await q;
  if (error) {
    console.error("[serramenti] listTariffeManodopera failed", error);
    throw new Error("Errore caricamento tariffe manodopera");
  }
  return (data ?? []) as TariffaMinimal[];
}

// ─── Manodopera progetto (sr_servizi_progetto) ───────────────────────────

export async function addManodopera(
  progetto_id: string,
  m: Partial<import("@/types/serramenti").SrManodoperaRow>,
): Promise<import("@/types/serramenti").SrManodoperaRow> {
  const { data: prog } = await supabase
    .from("sr_progetti" as never)
    .select("company_id")
    .eq("id", progetto_id)
    .maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const companyId = (prog as any)?.company_id;
  if (!companyId) throw new Error("Progetto non trovato");

  const quantita = m.quantita ?? 1;
  const totCosto = m.prezzo_unitario_costo != null
    ? Number(m.prezzo_unitario_costo) * quantita : null;
  const totVendita = m.prezzo_unitario_vendita != null
    ? Number(m.prezzo_unitario_vendita) * quantita : null;

  await ritiraOffertaSeCambia(companyId, "sr", progetto_id, () => true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("sr_servizi_progetto")
    .insert({
      progetto_id,
      company_id: companyId,
      position: m.position ?? 0,
      tariffa_id: m.tariffa_id ?? null,
      variante_id: m.variante_id ?? null,
      descrizione: m.descrizione ?? "Posa serramenti",
      unita: m.unita ?? "cantiere",
      quantita,
      prezzo_unitario_costo: m.prezzo_unitario_costo ?? null,
      prezzo_unitario_vendita: m.prezzo_unitario_vendita ?? null,
      prezzo_totale_costo: totCosto,
      prezzo_totale_vendita: totVendita,
      note: m.note ?? null,
    })
    .select("*")
    .single();
  if (error) throw new Error("Aggiunta manodopera fallita");
  return data as import("@/types/serramenti").SrManodoperaRow;
}

export async function updateManodopera(
  id: string,
  patch: Partial<import("@/types/serramenti").SrManodoperaRow>,
): Promise<void> {
  // Ricalcolo totali se cambia qty o prezzi unitari
  if (patch.quantita !== undefined || patch.prezzo_unitario_costo !== undefined || patch.prezzo_unitario_vendita !== undefined) {
    // Devo recuperare i valori attuali per i campi non in patch
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: orig, error: readError } = await (supabase as any)
      .from("sr_servizi_progetto").select("quantita, prezzo_unitario_costo, prezzo_unitario_vendita").eq("id", id).maybeSingle();
    if (readError) throw new Error("Impossibile leggere il servizio: nessun importo modificato");
    if (!orig) throw new Error("Servizio non trovato: nessun importo modificato");
    // Un prezzo svuotato svuota anche il totale: con `??` si riprendeva quello
    // vecchio e il totale restava nel preventivo accanto a un prezzo vuoto.
    const q = patch.quantita ?? orig?.quantita ?? 1;
    const pc = patch.prezzo_unitario_costo !== undefined ? patch.prezzo_unitario_costo : orig?.prezzo_unitario_costo;
    const pv = patch.prezzo_unitario_vendita !== undefined ? patch.prezzo_unitario_vendita : orig?.prezzo_unitario_vendita;
    patch.prezzo_totale_costo = pc != null ? Number(pc) * q : null;
    patch.prezzo_totale_vendita = pv != null ? Number(pv) * q : null;
  }
  await ritiraSeCambiaRiga("sr_servizi_progetto", id, patch);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("sr_servizi_progetto").update(patch).eq("id", id);
  if (error) throw new Error("Modifica manodopera fallita");
}

export async function deleteManodopera(id: string): Promise<void> {
  await ritiraSeCambiaRiga("sr_servizi_progetto", id, null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("sr_servizi_progetto").delete().eq("id", id);
  if (error) throw new Error("Eliminazione manodopera fallita");
}

// ─── LISTINO GERARCHIA (macrocategorie → categorie → families) ──────────────

export interface ListinoMacrocategoria {
  id: string;
  nome: string;
  descrizione: string | null;
  icona: string | null;
  colore: string | null;
  immagine_url: string | null;
  verticali_abilitati: string[];
}

export interface ListinoCategoria {
  id: string;
  nome: string;
  descrizione: string | null;
  icona: string | null;
  colore: string | null;
  immagine_url: string | null;
  macrocategoria_id: string | null;
}

// ─── SCHEDA TECNICA: campi tipizzati per macrocategoria ──────────────────
//
// Ogni macrocategoria può definire un set di "campi descrittivi" tipizzati
// che vivono in `listino_macrocategoria_fields`. I valori per ogni articolo
// (famiglia) sono salvati in `article_families.custom_field_values` JSONB
// con chiave = `field_key`.
//
// Use case: "Infissi" ha campi {materiale_profilo, vetro, Uw, colori...},
// "Pannelli FV" ha {potenza_wp, efficienza, tecnologia_celle...}. Lo schema
// pilota sia il form di anagrafica famiglia che il rendering nel preventivo/PDF.

export type ListinoFieldType =
  | "text" | "textarea" | "number" | "select" | "multiselect" | "boolean" | "color";

export interface ListinoFieldOption {
  value: string;
  label: string;
}

export interface ListinoMacroField {
  id: string;
  macrocategoria_id: string;
  field_key: string;
  field_label: string;
  field_type: ListinoFieldType;
  field_unit: string | null;
  field_options: ListinoFieldOption[];
  field_placeholder: string | null;
  field_help: string | null;
  required: boolean;
  show_in_picker: boolean;
  show_in_pdf: boolean;
  sort_order: number;
}

/**
 * Carica la scheda tecnica (lista campi tipizzati) di una macrocategoria,
 * ordinata per sort_order. Restituisce array vuoto se la macro non ha schema.
 */
export async function listMacroFields(macroId: string): Promise<ListinoMacroField[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("listino_macrocategoria_fields")
    .select(`
      id, macrocategoria_id, field_key, field_label, field_type, field_unit,
      field_options, field_placeholder, field_help, required,
      show_in_picker, show_in_pdf, sort_order
    `)
    .eq("macrocategoria_id", macroId)
    .order("sort_order", { ascending: true });
  if (error) {
    console.error("[serramenti] listMacroFields failed", error);
    throw new Error("Errore caricamento scheda tecnica");
  }
  return (data ?? []) as ListinoMacroField[];
}

export async function createMacroField(
  input: Omit<ListinoMacroField, "id">,
): Promise<ListinoMacroField> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("listino_macrocategoria_fields")
    .insert(input)
    .select("*")
    .single();
  if (error) {
    console.error("[serramenti] createMacroField failed", error);
    throw new Error("Errore creazione campo scheda tecnica");
  }
  return data as ListinoMacroField;
}

export async function updateMacroField(
  id: string,
  patch: Partial<Omit<ListinoMacroField, "id" | "macrocategoria_id">>,
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("listino_macrocategoria_fields")
    .update(patch)
    .eq("id", id);
  if (error) {
    console.error("[serramenti] updateMacroField failed", error);
    throw new Error("Errore aggiornamento campo scheda tecnica");
  }
}

export async function deleteMacroField(id: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("listino_macrocategoria_fields")
    .delete()
    .eq("id", id);
  if (error) {
    console.error("[serramenti] deleteMacroField failed", error);
    throw new Error("Errore eliminazione campo scheda tecnica");
  }
}

/**
 * Bootstrap rapido: popola la scheda tecnica di una macro con i campi
 * standard del verticale indicato (serramentista | fotovoltaico | bagno |
 * tetti). Idempotente: campi già esistenti non vengono duplicati.
 * Ritorna il numero di campi effettivamente creati.
 */
export async function seedMacroFieldsFromVertical(
  macroId: string,
  vertical: string,
): Promise<number> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc("seed_macro_fields_from_vertical", {
    p_macro_id: macroId,
    p_vertical: vertical,
  });
  if (error) {
    console.error("[serramenti] seedMacroFieldsFromVertical failed", error);
    throw new Error("Errore seed scheda tecnica");
  }
  return Number(data ?? 0);
}

// ─── LISTINO PRODOTTI (article_families + listino_griglia) ─────────────────

export interface ListinoFamily {
  id: string;
  nome: string;
  descrizione: string | null;
  immagine_url: string | null;
  vertical: string | null;
  prezzo_base_vendita: number | null;
  vat_rate: number | null;
  modalita_prezzo_base: string | null;
  macrocategoria_id?: string | null;
  categoria_id: string | null;
  // ─── Scheda tecnica (valori tipizzati dei campi definiti su macrocategoria) ─
  custom_field_values: Record<string, unknown>;
  // ─── Manodopera auto-link (configurata in FamilyEditor → Step Manodopera) ─
  manodopera_modalita: "tariffa" | "manuale" | "nessuna" | null;
  posa_tariffa_default_id: string | null;
  posa_quantita_default: number | null;
  posa_linked: boolean | null;
  manodopera_unita: string | null;
  manodopera_costo_acquisto: number | null;
  manodopera_prezzo_vendita: number | null;
  // ─── Prezzo da acquisto + ricarico (prezzo_base_mode = "acquisto_markup") ─
  prezzo_base_mode?: string | null;
  prezzo_base_acquisto?: number | null;
  sconto_fornitore_1?: number | null;
  sconto_fornitore_2?: number | null;
  markup_tipo?: string | null;
  markup_valore?: number | null;
}

export interface ListinoGrigliaItem {
  id: string;
  family_id: string;
  valore_x: number | null;
  valore_y: number | null;
  prezzo_vendita: number | null;
  prezzo_acquisto: number | null;
  supplier_catalog_id: string | null;
  supplier_product_line_id: string | null;
  note: string | null;
}

/**
 * Recupera famiglie listino per IDs noti (es. quelle referenziate dai
 * serramenti di un preventivo). Indipendente dal LIMIT 100 di
 * listListinoFamilies(): se l'utente ha 200 articoli nel listino e il
 * preventivo referenzia una famiglia oltre i primi 100 ordine alfabetico,
 * va recuperata esplicitamente. Senza questo, family resta undefined e
 * la riga appare come "off-listino" mostrando campi che non dovrebbe.
 */
export async function listListinoFamiliesByIds(ids: string[]): Promise<ListinoFamily[]> {
  if (!ids || ids.length === 0) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("article_families")
    .select(`
      id, nome, descrizione, immagine_url, vertical, prezzo_base_vendita, vat_rate,
      modalita_prezzo_base, macrocategoria_id, categoria_id, custom_field_values,
      manodopera_modalita, posa_tariffa_default_id, posa_quantita_default, posa_linked,
      manodopera_unita, manodopera_costo_acquisto, manodopera_prezzo_vendita,
      prezzo_base_mode, prezzo_base_acquisto, sconto_fornitore_1, sconto_fornitore_2, markup_tipo, markup_valore
    `)
    .in("id", ids);
  if (error) {
    console.error("[serramenti] listListinoFamiliesByIds failed", error);
    throw new Error("Errore caricamento famiglie listino");
  }
  return (data ?? []) as ListinoFamily[];
}

export async function listGrigliaByFamily(family_id: string): Promise<ListinoGrigliaItem[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("listino_griglia")
    .select("id, family_id, valore_x, valore_y, prezzo_vendita, prezzo_acquisto, supplier_catalog_id, supplier_product_line_id, note")
    .eq("family_id", family_id)
    .order("valore_x", { ascending: true })
    .order("valore_y", { ascending: true });
  if (error) {
    console.error("[serramenti] listGrigliaByFamily failed", error);
    throw new Error("Errore caricamento griglia prezzi");
  }
  return (data ?? []) as ListinoGrigliaItem[];
}

// ─── CRM CONTACTS (riuso marketing_contacts) ────────────────────────────────

export interface CrmContactMinimal {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  postal_code: string | null;
  company_name: string | null;
}

export async function listCrmContacts(
  searchQuery?: string,
  limit: number = 50,
  companyId?: string | null,
): Promise<CrmContactMinimal[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase as any)
    .from("marketing_contacts")
    .select("id, first_name, last_name, email, phone, address, city, province, postal_code, company_name")
    .order("last_activity_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (companyId) q = q.eq("company_id", companyId);
  q = q.is("deleted_at", null);
  if (searchQuery && searchQuery.trim().length >= 2) {
    for (const filtro of filtriRicercaContatti(searchQuery)) q = q.or(filtro);
  }
  const { data, error } = await q;
  if (error) {
    console.error("[serramenti] listCrmContacts failed", error);
    throw new Error("Errore caricamento contatti CRM");
  }
  return (data ?? []) as CrmContactMinimal[];
}

// ─── RENDER INFISSI ─────────────────────────────────────────────────────────

export interface RenderSessionMinimal {
  id: string;
  status: string;
  result_urls: string[] | null;
  original_photo_url: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: any;
  created_at: string;
}

export async function listRenderSessions(opts?: { limit?: number; companyId?: string | null }): Promise<RenderSessionMinimal[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase as any)
    .from("render_sessions")
    .select("id, status, result_urls, original_photo_url, config, created_at")
    .eq("status", "completed")
    .order("created_at", { ascending: false })
    .limit(opts?.limit ?? 30);
  if (opts?.companyId) q = q.eq("company_id", opts.companyId);
  const { data, error } = await q;
  if (error) {
    console.error("[serramenti] listRenderSessions failed", error);
    throw new Error("Errore caricamento render disponibili");
  }
  return ((data ?? []) as RenderSessionMinimal[]).filter(
    (r) => Array.isArray(r.result_urls) && r.result_urls.length > 0,
  );
}

/**
 * Importa un render esistente come media del progetto serramenti.
 * Crea una row in sr_progetti_media con kind='render', referenziando l'URL
 * direttamente da render_sessions (nessuna copia in storage perché il render
 * è già una risorsa firmata della stessa azienda).
 */
export async function importRender(input: {
  progetto_id: string;
  render_session_id: string;
  result_index?: number;
  caption?: string;
}): Promise<import("@/types/serramenti").SrMediaRow> {
  const { data: prog } = await supabase
    .from("sr_progetti" as never)
    .select("company_id")
    .eq("id", input.progetto_id)
    .maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const companyId = (prog as any)?.company_id;
  if (!companyId) throw new Error("Progetto non trovato");

  // Carico la session completa: serve `original_photo_url` per il "PRIMA".
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: rs, error: rsErr } = await (supabase as any)
    .from("render_sessions")
    .select("id, company_id, result_urls, original_photo_url, status")
    .eq("id", input.render_session_id)
    .maybeSingle();
  if (rsErr || !rs) throw new Error("Render non trovato");
  if (rs.company_id !== companyId) throw new Error("Render appartiene ad altra azienda");
  if (!Array.isArray(rs.result_urls) || rs.result_urls.length === 0) {
    throw new Error("Render senza immagini disponibili");
  }
  const idx = input.result_index ?? 0;
  const renderUrl = rs.result_urls[idx] ?? rs.result_urls[0];
  // BUG FIX (segnalato dall'utente: "il PRIMA non si vede"):
  // `render_sessions.original_photo_url` salva un STORAGE PATH del bucket
  // render-originals, NON un URL firmato. Se lo salvavamo direttamente
  // come `m.url`, il browser cercava di GET-arlo come URL HTTPS -> 404 ->
  // immagine rotta nel preventivo.
  //
  // Fix: firmiamo qui (TTL 7 giorni allineato con gli altri media). Se il
  // valore e' gia' un URL HTTPS (legacy/migrazione) lo lasciamo invariato.
  const originalPath: string | null = rs.original_photo_url ?? null;
  let originalUrl: string | null = null;
  if (originalPath) {
    if (originalPath.startsWith("http")) {
      originalUrl = originalPath;
    } else {
      try {
        const { createRenderOriginalSignedUrl } = await import("@/lib/render/renderStorage");
        originalUrl = await createRenderOriginalSignedUrl(
          "render-originals",
          originalPath,
          60 * 60 * 24 * 7, // 7 giorni
        );
      } catch (e) {
        console.warn("[serramenti] importRender: signed URL foto originale fallita", e);
        originalUrl = null;
      }
    }
  }

  // Insert del RENDER (dopo). Storage path = "render-session:<id>:<idx>"
  // (sentinel: l'edge function PDF saprà che è un riferimento esterno e
  // non tenterà di rinfrescare la signed URL sul bucket sr-progetti).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("sr_progetti_media")
    .insert({
      progetto_id: input.progetto_id,
      company_id: companyId,
      kind: "render",
      storage_path: `render-session:${rs.id}:${idx}`,
      url: renderUrl,
      caption: input.caption ?? null,
      posizione_pdf: "pag3_render",
      position: 0,
    })
    .select("*")
    .single();
  if (error) throw new Error("Aggiunta render al progetto fallita");

  // Insert anche della FOTO ORIGINALE (prima) come kind='situazione' se
  // presente. Il PDF la accoppia con il render via `hasPrimaDopo`
  // (vedi SerramentoPDF.tsx:1250-1252). Senza, viene mostrato solo il
  // "dopo" e l'utente non vede l'effetto "prima/dopo".
  // Idempotente: se la stessa session_id e' gia' stata importata, non
  // duplichiamo (check via storage_path sentinel).
  if (originalUrl) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing } = await (supabase as any)
      .from("sr_progetti_media")
      .select("id")
      .eq("progetto_id", input.progetto_id)
      .eq("storage_path", `render-session:${rs.id}:original`)
      .maybeSingle();
    if (!existing) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: errOrig } = await (supabase as any)
        .from("sr_progetti_media")
        .insert({
          progetto_id: input.progetto_id,
          company_id: companyId,
          kind: "situazione",
          storage_path: `render-session:${rs.id}:original`,
          url: originalUrl,
          caption: input.caption ? `${input.caption} (prima)` : "Foto situazione attuale",
          posizione_pdf: "pag3_situazione",
          position: 0,
        });
      if (errOrig) {
        // Non-fatale: il render principale e' stato salvato. Loggo soltanto.
        console.warn("[serramenti] importRender: salvataggio foto originale fallito", errOrig);
      }
    }
  }

  return data as import("@/types/serramenti").SrMediaRow;
}

// ─── MEDIA ──────────────────────────────────────────────────────────────────

const SR_MEDIA_TTL_SEC = 60 * 60 * 24 * 7;

/** Le firme delle foto fatte da poco, per percorso: valgono 7 giorni, si riusano per un'ora. */
const FIRME_FOTO = new Map<string, { url: string; fatta: number }>();
const FIRMA_RIUSABILE_MS = 60 * 60 * 1000;
const FIRME_FOTO_MAX = 500;
registraMemoria(() => FIRME_FOTO.clear());

function firmaRecente(chiave: string): string | null {
  const voce = FIRME_FOTO.get(chiave);
  return voce && Date.now() - voce.fatta < FIRMA_RIUSABILE_MS ? voce.url : null;
}

function ricordaFirma(chiave: string, url: string): void {
  if (FIRME_FOTO.has(chiave) && firmaRecente(chiave) === url) return;
  if (FIRME_FOTO.size >= FIRME_FOTO_MAX) {
    const piuVecchia = FIRME_FOTO.keys().next();
    if (!piuVecchia.done) FIRME_FOTO.delete(piuVecchia.value);
  }
  FIRME_FOTO.set(chiave, { url, fatta: Date.now() });
}

export interface UploadMediaInput {
  progetto_id: string;
  kind: import("@/types/serramenti").SrMediaKind;
  caption?: string | null;
  posizione_pdf?: string | null;
  serramento_id?: string | null;
  position?: number;
}

export async function uploadMedia(file: File, opts: UploadMediaInput): Promise<import("@/types/serramenti").SrMediaRow> {
  // 1) Ottieni company_id dal progetto
  const { data: prog } = await supabase
    .from("sr_progetti" as never)
    .select("company_id")
    .eq("id", opts.progetto_id)
    .maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const companyId = (prog as any)?.company_id;
  if (!companyId) throw new Error("Progetto non trovato");

  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "bin";
  const filename = `${crypto.randomUUID()}.${ext}`;
  const storagePath = `${companyId}/${opts.progetto_id}/photos/${filename}`;

  const { error: uploadErr } = await supabase.storage
    .from("sr-progetti")
    .upload(storagePath, file, { contentType: file.type, upsert: false });
  if (uploadErr) {
    console.error("[serramenti] uploadMedia storage failed", uploadErr);
    throw new Error("Upload file fallito");
  }

  // Signed URL
  const { data: signed } = await supabase.storage
    .from("sr-progetti")
    .createSignedUrl(storagePath, SR_MEDIA_TTL_SEC);
  const url = signed?.signedUrl ?? "";

  // 2) Insert row
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("sr_progetti_media")
    .insert({
      progetto_id: opts.progetto_id,
      company_id: companyId,
      kind: opts.kind,
      storage_path: storagePath,
      url,
      caption: opts.caption ?? null,
      posizione_pdf: opts.posizione_pdf ?? null,
      serramento_id: opts.serramento_id ?? null,
      position: opts.position ?? 0,
    })
    .select("*")
    .single();
  if (error) {
    // Rollback storage
    try { await supabase.storage.from("sr-progetti").remove([storagePath]); }
    catch (e) { console.warn("[serramenti] uploadMedia rollback failed", e); }
    throw new Error("Registrazione media fallita");
  }
  return data as import("@/types/serramenti").SrMediaRow;
}

export async function deleteMedia(id: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: existing } = await (supabase as any)
    .from("sr_progetti_media").select("storage_path").eq("id", id).maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const storagePath = (existing as any)?.storage_path;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("sr_progetti_media").delete().eq("id", id);
  if (error) throw new Error("Eliminazione media fallita");
  if (storagePath) {
    try {
      const { error: rmErr } = await supabase.storage.from("sr-progetti").remove([storagePath]);
      if (rmErr) console.warn("[serramenti] deleteMedia cleanup failed", storagePath, rmErr);
    } catch (e) {
      console.warn("[serramenti] deleteMedia exception", e);
    }
  }
}

// ─── EDGE FUNCTIONS ─────────────────────────────────────────────────────────

export async function generaPdf(
  progetto_id: string,
): Promise<{ html_url: string; public_url: string | null; duration_ms: number; pages_count: number | null }> {
  // La pagina di firma usa il modello congelato nel preventivo quando c'è
  // (sr-genera-pdf): niente più blocco per i preventivi fatti con un modello.
  const { data, error } = await supabase.functions.invoke("sr-genera-pdf", {
    body: { progetto_id },
  });
  if (error) {
    console.error("[serramenti] generaPdf failed", error);
    throw new Error("Generazione PDF fallita");
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = data as any;
  if (!r?.ok) throw new Error(r?.error ?? "Generazione PDF fallita");
  return {
    html_url: r.html_url,
    public_url: r.public_url ?? null,
    duration_ms: r.duration_ms,
    pages_count: r.pages_count ?? null,
  };
}

export async function importDaSopralluogo(input: {
  progetto_id: string;
  sopralluogo_id: string;
  replace?: boolean;
}): Promise<{ imported_count: number; accessori_imported: number }> {
  const { data, error } = await supabase.functions.invoke("sr-import-da-sopralluogo", {
    body: input,
  });
  if (error) {
    console.error("[serramenti] importDaSopralluogo failed", error);
    throw new Error("Import da sopralluogo fallito");
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = data as any;
  if (!r?.ok) throw new Error(r?.error ?? "Import fallito");
  return { imported_count: r.imported_count, accessori_imported: r.accessori_imported };
}

export async function upsertTemplatePdf(patch: Partial<SrTemplatePdfRow>, companyId: string): Promise<void> {
  if (!companyId) throw new Error("Profilo senza azienda");
  // Un link firmato a un'immagine dell'azienda torna percorso prima di finire nel
  // modello: una scheda aperta da prima dell'aggiornamento, o un link incollato,
  // riporterebbero la scadenza (vedi supabase/functions/_shared/immaginiModelloPdf.ts).
  const riga = normalizzaImmaginiModello({ ...patch, company_id: companyId }, CAMPI_IMMAGINE_SERRAMENTI, companyId);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("sr_template_pdf")
    .upsert(riga, { onConflict: "company_id" });
  if (error) {
    console.error("[serramenti] upsertTemplatePdf failed", error);
    throw new Error("Salvataggio template fallito");
  }
}
