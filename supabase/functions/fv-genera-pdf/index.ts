import { potenzaBatterieFv } from "../_shared/fvSimulazioneEnergetica.ts";
import {voceExtraKitFv, conDescrizioniFv, descrizioneClienteFv} from "../_shared/fvListino.ts";
// 10/11/2026: ripubblicata per _shared/quoteTemplateComposer, contrattoStandard e punteggiatura (niente doppio punto).
// 10/11/2026: il piè di Impresa Vulcano con le righe dell'esempio del titolare (fvHtmlTemplate). Rimpicciolito lo stesso giorno. Questo commento fa ripubblicare la funzione.
import {riferimentoClienteEconomia} from "../_shared/fvEconomiaAzienda.ts";
import {economiaAziendaPerDocumento} from "../_shared/fvEconomiaAziendaDocumento.ts";
import type {TabellaNoleggio} from "../_shared/noleggioOperativo.ts";
/**
 * Edge Function: fv-genera-pdf v2 (Reonic-killer)
 *
 * Genera l'HTML completo del preventivo Fotovoltaico v2 (pagine
 * professionali) e lo salva in Supabase Storage. Il client può quindi
 * aprirlo nel browser e stamparlo come PDF tramite Ctrl+P (CSS @page A4
 * + print-color-adjust:exact garantiscono fedeltà 1:1 al riferimento).
 *
 * Architettura:
 *   - Recupera dati progetto + componenti + manodopera + servizi + calcolo
 *     finanziario + dati azienda (fully-typed)
 *   - Calcola energy flows + costi 20 anni + CO2 + bolletta prima/dopo
 *   - Renderizza il template HTML configurabile con SVG inline
 *   - Salva in storage `fv-progetti/<company>/<id>/preventivo.html`
 *   - Aggiorna progetto.pdf_vendita_url con il path
 *   - Logga in fv_pdf_generation_log per audit
 *
 * Body: { progetto_id: string, tipo: 'vendita' | 'tecnico' | 'mobile' }
 *   tipo='vendita' → HTML completo configurabile (default)
 *   tipo='tecnico' → mantenuto per back-compat (genera anche lui HTML)
 *   tipo='mobile'  → idem
 *
 * Output: { url, size_bytes, pages_count, duration_ms, format: 'html' }
 *
 * Redeploy-marker: questa function include `_shared/fvHtmlTemplate.ts`
 * (cover PDF con preset 1-click + layout: posizione verticale testo, font,
 * overlay style, decorazione; USP "Perché scegliere noi" in pageGaranzie +
 * cronoprogramma personalizzato in pageIter). La CI rileva i cambi solo nella
 * dir propria della function ed ESCLUDE `_shared/`: quando cambia solo il
 * template condiviso, basta un bump qui per far ridistribuire la function.
 * 25/10/2026: i colori del tema si applicano sul documento senza le foto base64 (una passata, non undici).
 * 26/10/2026: il piano di posa usa le misure del pannello scelto (_shared/fvPianoTetto.ts).
 * 26/10/2026: foto più leggere nel documento (viste satellitari in JPEG, foto del deposito ridimensionate).
 */

import { caricaDatiSocietari, righeSocietarie } from "../_shared/datiSocietari.ts";
import { modelloFotovoltaico } from "../_shared/modelloFotovoltaico.ts";
import { leggiDisegnoCommerciale, pannelliDaRivedere } from "../_shared/fvDisegnoCommerciale.ts";
import { preventivoSenzaMappa } from "../_shared/fvModalitaProgettazione.ts";
import { vistePdfTetto } from "../_shared/fvVistePdf.ts";
import { inquadraturaSatellitePdf, type SatelliteDocumentoFv } from "../_shared/fvSatelliteDocumento.ts";
import { PIANO_ALTEZZA, PIANO_LARGHEZZA, PIANO_ZOOM, leggiPiano } from "../_shared/fvPianoTetto.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { campiNonValidi, valoriConNoti, valoriPerIlDocumento } from "../_shared/campiContratto.ts";
import { buildMergeContext, substituteMergeTags } from "../_shared/quoteTemplateComposer.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { getPlatformSetting } from "../_shared/getPlatformSetting.ts";
import { preventivoFirmaAttiva } from "../_shared/preventivoFirmaAttiva.ts";
import {
  BADGE_GARANZIE_FV,
  getFvPdfRenderedPagesCount,
  FOTO_DI_SERIE_FV,
  fotoDeiBlocchiFv,
  fotoDellePagineFv,
  renderFvPdfHtml, contestoCondizioniFv,
  type FvPdfTemplateData,
} from "../_shared/fvHtmlTemplate.ts";
import { eFotoDiSerie } from "../_shared/blocchiPreventivo.ts";
import { scontoDaApprovareFv } from "../_shared/fvSconto.ts";
import { verificaPermessoAzienda } from "../_shared/permessoAzienda.ts";
import { tranchePagamento } from "./tranche.ts";
import { finanziatoConAnticipo, flussiDelDocumentoFv, type FvProfiloAutoconsumo } from "../_shared/fvCalcoli.ts";
import { coloriFotovoltaico } from "../_shared/temaColori.ts";
import { condizioniStandard } from "../_shared/condizioniStandard.ts";
import { haTesto, perLaFirma } from "../_shared/condizioniDelPreventivo.ts";
import { condizioniDelPreventivoDalServer } from "../_shared/condizioniArchivio.ts";
import { CAMPI_IMMAGINE_FOTOVOLTAICO, firmaImmaginiModello, firmatarioStorage } from "../_shared/immaginiModelloPdf.ts";
import { logoDiRiserva } from "../_shared/logoAzienda.ts";
import {
  assertFvPdfQueryOk,
  mapFvManodoperaRowsToPdfServices,
  safeFvPdfStorageSegment,
} from "../_shared/fvPdfGenerationUtils.ts";

interface Payload {
  progetto_id: string;
  tipo?: "vendita" | "tecnico" | "mobile";
  /** Layout reale pannelli (coordinate Google Solar API) — opzionale; passato dal
   *  wizard per la vista zenitale reale nel PDF. Se assente, si usa il mock. */
  layout_pannelli?: Array<{
    centro_lat: number;
    centro_lng: number;
    orientamento?: "LANDSCAPE" | "PORTRAIT";
    segment_index?: number;
  }> | null;
  /** Orientamento prevalente reale (etichetta "SE 152°") + inclinazione falda. */
  azimut?: string | null;
  inclinazione_tetto?: number | null;
  /**
   * Le condizioni contrattuali ci vanno comunque, qualunque cosa dica il preventivo: lo chiede chi prepara il
   * documento da mandare in FIRMA, perché il preventivo firmato è il contratto (27/10/2026).
   */
  con_condizioni?: boolean;
  /**
   * Il PDF vero a destra del wizard (07/11/2026): la pagina si restituisce e basta — niente storage, niente
   * aggiornamento del progetto, niente registro. Il wizard la chiede dopo ogni salvataggio, non a ogni tasto.
   */
  solo_anteprima?: boolean;
  verifica_documento?: boolean;
}

type FvListinoMacroForPdf =
  NonNullable<NonNullable<FvPdfTemplateData["template"]>["listino_macrocategorie_fv"]>[number] & {
    verticali_abilitati?: string[] | null;
  };

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** fv_progetti.iva_aliquota è una frazione (0.1000 = 10%). Il PDF scriveva
 *  sempre «IVA 10%», anche sui progetti con un'aliquota diversa. */
function aliquotaIva(valore: unknown): number {
  const n = Number(valore);
  if (valore == null || valore === "" || !Number.isFinite(n) || n < 0) return 10;
  return Math.round((n <= 1 ? n * 100 : n) * 100) / 100;
}

import { problemiConsumiFv, leggiAnalisiConsumi, riepilogoBollette } from "../_shared/fvBollette.ts";
Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return errorResponse("Method not allowed", 405, corsHeaders);

  const t0 = Date.now();
  // deno-lint-ignore no-explicit-any
  let supabaseAdmin: any = null;
  let userId: string | null = null;
  let payloadProgettoId: string | null = null;
  let payloadTipo: string = "vendita";
  let soloAnteprima = false;

  try {
    const auth = await requireAuth(req, corsHeaders);
    userId = auth.userId;
    supabaseAdmin = auth.supabaseAdmin;

    const p = (await req.json()) as Payload;
    if (!p.progetto_id) return errorResponse("progetto_id mancante", 400, corsHeaders);
    payloadProgettoId = p.progetto_id;
    payloadTipo = p.tipo ?? "vendita";
    soloAnteprima = p.solo_anteprima === true;
    const verificaDocumento = !soloAnteprima || p.verifica_documento === true;
    if (!["vendita", "tecnico", "mobile"].includes(payloadTipo)) {
      return errorResponse("tipo non valido", 400, corsHeaders);
    }

    // ── Caricamento dati ──────────────────────────────────────────────────
    // Step 1: progetto (per ottenere company_id)
    // Sprint 4: include finanziamento_* columns per PDF rata reale
    const { data: prog, error: progErr } = await supabaseAdmin
      .from("fv_progetti")
      .select(
        "id, company_id, numero, titolo, archetipo, indirizzo, comune, provincia, cap, latitudine, longitudine, tipologia_immobile, prima_casa, consumo_annuo_kwh, costo_kwh_attuale, profilo_consumo, fonte_dati_tetto, qualita_dati_tetto, imagery_date, ore_sole_annue, superficie_tetto_disponibile_mq, perdita_ombreggiamento_pct, numero_pannelli_scelti, potenza_kwp, con_accumulo, capacita_accumulo_kwh, con_ottimizzatori, produzione_annua_kwh, autoconsumo_pct, prezzo_vendita_iva_inclusa, payback_anni, npv_25_anni, risparmio_anno1, created_at, emesso_il, created_by, cliente_id, cliente_nome, cliente_cognome, cliente_email, cliente_telefono, cliente_tipo, cliente_ragione_sociale, cliente_codice_fiscale, cliente_partita_iva, cliente_codice_univoco, cointestatario_nome, cointestatario_cognome, cointestatario_codice_fiscale, economia_azienda, scenario_finanziamento, finanziamento_tabella_id, finanziamento_durata_mesi, finanziamento_rata_eur, finanziamento_taeg, finanziamento_tan, finanziamento_totale_dovuto_eur, kit_bundle_id, kit_nome, kit_prezzo, prezzo_vendita_manuale, sconto_valore, sconto_eur_applicato, modalita_pagamento, iva_aliquota, modello_snapshot, layout_overlay, condizioni_nel_pdf, condizioni_testo, condizioni_origine, stato, analisi_consumi, riferimento_tetto",
      )
      .eq("id", p.progetto_id)
      .maybeSingle();
    if (progErr) throw new Error(`Errore caricamento progetto: ${progErr.message}`);
    if (!prog) return errorResponse("Progetto non trovato", 404, corsHeaders);

    // EDGE Sprint 3 fix: verifica autorizzazione esplicita oltre RLS.
    // Difesa in profondità: anche se service-role bypassa RLS, qui filtriamo a
    // livello applicativo che l'utente appartenga alla company del progetto.
    // FAIL-CLOSED: requireCompanyAccess lancia un Response 403 se la company
    // dell'utente non corrisponde a prog.company_id (super_admin, profilo
    // primario e multi_company_access esclusi). Il throw viene intercettato dal
    // catch sottostante che ri-emette la Response.
    await requireCompanyAccess(supabaseAdmin, userId, prog.company_id, corsHeaders);
    const { data: firmaProgetto, error: firmaError } = await supabaseAdmin.from("fv_progetti")
      .select("stato, firmato_il").eq("id", prog.id).eq("company_id", prog.company_id).single();
    if (firmaError) throw new Error("Impossibile verificare lo stato del preventivo.");
    if (firmaProgetto.firmato_il || firmaProgetto.stato === "firmato" || await preventivoFirmaAttiva(supabaseAdmin, prog.company_id, "fv", prog.id)) {
      return errorResponse("Il preventivo firmato o in firma non si rigenera. Crea una revisione per modificarlo.", 409, corsHeaders);
    }

    // Step 2: dati correlati in parallelo (filtrati per company_id corretto)
    const [calcRes, compRes, manodRes, servRes, companyRes, templateRes, macroRes, profiliRes] = await Promise.all([
      supabaseAdmin
        .from("fv_calcolo_finanziario")
        .select("scenario_completo, cassa_anno_per_anno, payback_anni, risparmio_anno1_eur, risparmio_25_anni_eur, npv_25_anni_eur, detrazione_anno_eur, ricavi_rid_eur, inflazione_energia_pct")
        .eq("progetto_id", p.progetto_id)
        .eq("attivo", true)
        .maybeSingle(),
      supabaseAdmin
        .from("fv_componenti_progetto")
        .select("articolo_id, unita_misura, ordinamento, categoria, descrizione, marca, modello, quantita, potenza_unitaria_w, potenza_unitaria_kw, capacita_kwh, garanzia_anni, prezzo_unitario_vendita")
        .eq("progetto_id", p.progetto_id)
        .order("ordinamento"),
      supabaseAdmin
        .from("fv_manodopera_progetto")
        .select("descrizione, ore, tariffa_oraria_vendita")
        .eq("progetto_id", p.progetto_id),
      supabaseAdmin
        .from("fv_servizi_progetto")
        .select("tipo, descrizione, quantita, prezzo_vendita, note_operative")
        .eq("progetto_id", p.progetto_id),
      supabaseAdmin
        .from("companies")
        .select("name, vat_number, pec, phone, email, website, brand_primary_color, brand_secondary_color, recensioni_online, logo_url")
        .eq("id", prog.company_id)
        .maybeSingle(),
      supabaseAdmin
        .from("fv_template_pdf")
        .select("*")
        .eq("company_id", prog.company_id)
        .maybeSingle(),
      supabaseAdmin
        .from("listino_macrocategorie")
        .select("id, nome, descrizione, descrizione_estesa, immagine_url, categoria_tipo, mostra_pagina_dedicata_pdf, verticali_abilitati")
        .eq("company_id", prog.company_id)
        .eq("attivo", true)
        .order("sort_order", { ascending: true })
        .order("nome", { ascending: true }),
      // I profili di consumo del calcolo finanziario: i flussi del PDF usano le stesse quote.
      supabaseAdmin
        .from("fv_profili_autoconsumo")
        .select("codice, autoconsumo_no_accumulo, autoconsumo_accumulo_5kwh, autoconsumo_accumulo_10kwh, autoconsumo_accumulo_15kwh"),
    ]);

    assertFvPdfQueryOk("calcolo finanziario", calcRes);
    assertFvPdfQueryOk("componenti progetto", compRes);
    assertFvPdfQueryOk("manodopera progetto", manodRes);
    assertFvPdfQueryOk("servizi progetto", servRes);
    assertFvPdfQueryOk("azienda", companyRes);
    assertFvPdfQueryOk("template PDF", templateRes);
    assertFvPdfQueryOk("macrocategorie listino", macroRes);
    assertFvPdfQueryOk("profili di consumo", profiliRes);

    // Prezzo troppo sotto il listino, con lo sconto o con un prezzo a corpo: il documento di una bozza lo prepara solo
    // chi approva gli sconti (dal 23/12/2026). Il wizard si ferma già prima; qui passano anche la chat e le altre
    // strade. Un preventivo già emesso resta com'è.
    const aCorpo = Number(prog.prezzo_vendita_manuale) > 0;
    if (!soloAnteprima && prog.stato === "bozza" && (aCorpo || Number(prog.sconto_eur_applicato) > 0)) {
      const { data: regole, error: regoleErr } = await supabaseAdmin.from("discount_rules")
        .select("scope, tipo_lavoro, importo_min, importo_max, approva_oltre_pct, sconto_max_pct, is_active")
        .eq("company_id", prog.company_id).eq("is_active", true);
      if (regoleErr) throw new Error("Non riesco a leggere le regole sugli sconti: riprova tra poco.");
      const somma = (righe: unknown[] | null, quanti: string, prezzo: string) =>
        ((righe ?? []) as Record<string, unknown>[]).reduce((s, r) => s + (Number(r[quanti]) || 0) * (Number(r[prezzo]) || 0), 0);
      const netto = (Number(prog.prezzo_vendita_iva_inclusa) || 0) / (1 + aliquotaIva(prog.iva_aliquota) / 100);
      const listino = aCorpo
        ? Math.max(Number(prog.prezzo_vendita_manuale), somma(compRes.data, "quantita", "prezzo_unitario_vendita") + somma(manodRes.data, "ore", "tariffa_oraria_vendita") + somma(servRes.data, "quantita", "prezzo_vendita"))
        : netto + Number(prog.sconto_eur_applicato);
      const daApprovare = scontoDaApprovareFv(listino, netto, regole ?? []);
      if (daApprovare) {
        try { await verificaPermessoAzienda(supabaseAdmin, userId!, prog.company_id, ["can_approve_discounts"], "approvare gli sconti"); }
        catch {
          const soglia = daApprovare.soglia.toLocaleString("it-IT");
          return errorResponse(aCorpo
            ? `Il prezzo è sotto il listino oltre la soglia del ${soglia}%: il preventivo lo emette chi approva gli sconti, oppure alza il prezzo.`
            : `Lo sconto supera la soglia del ${soglia}%: il preventivo lo emette chi approva gli sconti, oppure abbassa lo sconto.`, 403, corsHeaders);
        }
      }
    }

    const calc = calcRes.data;
    const company = companyRes.data ?? { name: "Edilizia in Cloud" };
    // Le immagini del modello sono percorsi nel bucket privato (vedi
    // _shared/immaginiModelloPdf.ts): si firmano adesso, e solo se stanno nella
    // cartella di questa azienda. Logo e copertina restano link dentro l'HTML
    // salvato, che si riapre nei mesi: la firma vale un anno, come i vecchi link,
    // ma riparte a ogni generazione. Le altre foto diventano base64 qui sotto.
    // Il preventivo nato da un intervento della libreria usa il modello congelato
    // alla creazione (fv_progetti.modello_snapshot), non quello aziendale di oggi.
    // Un modello rovinato ferma il PDF: mai il documento generico al suo posto.
    const modelloDelPreventivo = modelloFotovoltaico(prog.modello_snapshot, prog.company_id);
    if (modelloDelPreventivo === false) {
      return errorResponse("Il modello di questo preventivo non è valido: il PDF non è stato generato.", 409, corsHeaders);
    }
    const template = await firmaImmaginiModello(
      modelloDelPreventivo?.template ?? templateRes.data ?? {},
      CAMPI_IMMAGINE_FOTOVOLTAICO,
      firmatarioStorage(supabaseAdmin, 60 * 60 * 24 * 365),
      prog.company_id,
    );
    const listinoMacrocategorieFv = ((macroRes.data ?? []) as FvListinoMacroForPdf[]).filter((macro) => {
      const verticali = macro.verticali_abilitati ?? [];
      return verticali.length === 0 || verticali.includes("fotovoltaico");
    });
    const dataDocumento = (prog.emesso_il as string | null) || new Date().toISOString();
    const validoGiorni = Number(template.scadenza_validita_preventivo_giorni) || 30;
    const componentRows = (compRes.data ?? []) as Array<Record<string, unknown>>;
    const articoloIds = Array.from(
      new Set(
        componentRows
          .map((row) => firstString(row.articolo_id))
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const articoloRowsRes = articoloIds.length > 0
      ? await supabaseAdmin
        .from("articoli_native")
        .select("*")
        .eq("company_id", prog.company_id)
        .in("id", articoloIds)
      : { data: [], error: null };
    assertFvPdfQueryOk("articoli componenti", articoloRowsRes);
    const articoliById = new Map<string, Record<string, unknown>>(
      (await conDescrizioniFv(supabaseAdmin, prog.company_id, articoloRowsRes.data ?? []))
        .map((row) => [String(row.id), row]),
    );

    // ── Helper: fetch URL → data URI base64 ─────────────────────────────────
    // Le foto dell'azienda stanno nel deposito di Supabase: se il deposito può ridimensionarle (1280 punti di lato,
    // qualità 72) si chiede quella versione, che pesa un decimo e basta per un foglio A4. Se non risponde con
    // un'immagine si ripiega sull'originale, e se il deposito rifiuta (non autorizzato, servizio spento) per quel tipo di indirizzo non si riprova.
    const ridotteDalDeposito = { public: true, sign: true };
    const versioneRidotta = (url: string): { url: string; tipo: "public" | "sign" } | null => {
      const m = url.match(/\/storage\/v1\/object\/(public|sign)\//);
      if (!m) return null;
      const tipo = m[1] as "public" | "sign";
      if (!ridotteDalDeposito[tipo]) return null;
      return { url: url.replace("/storage/v1/object/", "/storage/v1/render/image/") + (url.includes("?") ? "&" : "?") + "width=1280&quality=72", tipo };
    };
    const urlToB64 = async (url: string, timeout = 8000): Promise<string | undefined> => {
      try {
        const ridotta = versioneRidotta(url);
        let r: Response | null = null;
        if (ridotta) {
          try {
            const rr = await fetch(ridotta.url, { signal: AbortSignal.timeout(timeout) });
            if (rr.ok && (rr.headers.get("content-type") ?? "").startsWith("image/")) r = rr;
            // Non autorizzato o servizio spento: inutile riprovare per le altre foto. Un file che il deposito non
            // sa ridimensionare (un SVG, per esempio) si legge com'è e basta.
            else if ([401, 402, 403].includes(rr.status)) ridotteDalDeposito[ridotta.tipo] = false;
          } catch { /* rete o tempo: per questa foto si prende l'originale */ }
        }
        if (!r) r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
        if (!r.ok) return undefined;
        const buf = new Uint8Array(await r.arrayBuffer());
        const ct = r.headers.get("content-type") ?? "image/jpeg";
        // A blocchi da 32 kB: il giro byte per byte (un carattere alla volta, poi btoa) per le decine di foto
        // del preventivo superava il tempo di calcolo della funzione («not having enough compute resources»).
        let b64 = "";
        for (let i = 0; i < buf.length; i += 0x8000) {
          b64 += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000) as unknown as number[]);
        }
        return `data:${ct};base64,${btoa(b64)}`;
      } catch { return undefined; }
    };

    // ── Immagini satellitari (Google Static Maps) per pagina anteprima ──────
    let mapImages: { close?: string; medium?: string; overview?: string; wide?: string } | null = null;
    const satLat = Number(prog.latitudine), satLng = Number(prog.longitudine);
    // La chiave Google Maps sta in platform_settings (come per maps-proxy), non
    // solo nell'env: leggerla da lì fa apparire la mappa satellitare anche nel PDF.
    const disegnoCommerciale = leggiDisegnoCommerciale(prog.layout_overlay);
    if (disegnoCommerciale && disegnoCommerciale.pannelli.length !== Number(prog.numero_pannelli_scelti)) return errorResponse("La quantità del preventivo non corrisponde al disegno: salva la configurazione dell’impianto e riprova.", 400, corsHeaders);
    if (disegnoCommerciale && pannelliDaRivedere(disegnoCommerciale).length) return errorResponse("Riposiziona i pannelli fuori falda o sovrapposti prima di generare il PDF.", 400, corsHeaders);
    const senzaMappa = preventivoSenzaMappa(prog.layout_overlay) || !!disegnoCommerciale;
    const googleMapsKey = senzaMappa ? "" : (await getPlatformSetting("google_maps_api_key", "GOOGLE_MAPS_API_KEY")) || "";
    let satelliteTetto: SatelliteDocumentoFv | null = null;
    const visteSelezionate = disegnoCommerciale && vistePdfTetto(disegnoCommerciale);
    // Anche la sola pagina 3D usa l'ortofoto del progetto quando è disponibile.
    if (disegnoCommerciale && (visteSelezionate?.satellite || (visteSelezionate?.treD && disegnoCommerciale.mappa?.fotoSolar))) {
      const vista = inquadraturaSatellitePdf(disegnoCommerciale);
      // La mappa viene caricata dall'SDK JavaScript ufficiale nell'app prima
      // dell'anteprima e della stampa. Non scarica né conserva tile o chiavi.
      if (vista) {
        satelliteTetto = { ...vista, provider: "google" };
        const solar=disegnoCommerciale.mappa?.fotoSolar;
        if(solar){
          if(!solar.path.startsWith(`${prog.company_id}/`))return errorResponse("La foto Solar non appartiene a questa azienda",400,corsHeaders);
          const {data:foto,error:fotoError}=await supabaseAdmin.storage.from("fv-progetti").download(solar.path);
          if(fotoError||!foto||foto.size>2*1024*1024)return errorResponse("La foto Google Solar salvata non è disponibile: ricaricala prima di generare il PDF",400,corsHeaders);
          const b=new Uint8Array(await foto.arrayBuffer());
          if(b[0]!==255||b[1]!==216)return errorResponse("Foto Google Solar non valida",400,corsHeaders);
          let binario="";for(let i=0;i<b.length;i+=32768)binario+=String.fromCharCode(...b.subarray(i,i+32768));
          satelliteTetto={...vista,provider:"google",solar,img:`data:image/jpeg;base64,${btoa(binario)}`};
        }
      }
    }
    if (!disegnoCommerciale && satLat && satLng && googleMapsKey) {
      const fetchSatImg = (zoom: number) =>
        urlToB64(
          `https://maps.googleapis.com/maps/api/staticmap?center=${satLat},${satLng}&zoom=${zoom}&size=640x480&scale=2&maptype=satellite&format=jpg&key=${googleMapsKey}`,
        );
      // 4 zoom distinti → 4 viste sempre diverse nel PDF
      const [close, medium, overview, wide] = await Promise.all([
        fetchSatImg(20), // zenitale ravvicinata
        fetchSatImg(18), // aerea
        fetchSatImg(17), // via/strada
        fetchSatImg(15), // panoramica zona
      ]);
      if (close || medium || overview || wide) mapImages = { close, medium, overview, wide };
    }

    // ── Piano di posa: la stessa vista dell'editor (zoom 20, 640 × 400, scala 2), così i moduli
    // disegnati in Fase 5 cadono dove li ha messi l'installatore. Senza piano disegnato o senza
    // la vista satellitare la pagina non esce.
    const pianoDisegnato = leggiPiano(prog.layout_overlay);
    const moduliDelPiano = Number(prog.numero_pannelli_scelti) || 0;
    let pianoTetto: {
      img: string; piano: NonNullable<ReturnType<typeof leggiPiano>>; latitudine: number; moduli: number; kwp: number | null;
    } | null = null;
    if (pianoDisegnato && moduliDelPiano > 0 && satLat && satLng && googleMapsKey) {
      const imgPiano = await urlToB64(
        `https://maps.googleapis.com/maps/api/staticmap?center=${satLat},${satLng}&zoom=${PIANO_ZOOM}&size=${PIANO_LARGHEZZA}x${PIANO_ALTEZZA}&scale=2&maptype=satellite&format=jpg&key=${googleMapsKey}`,
      );
      if (imgPiano?.startsWith("data:image/")) {
        pianoTetto = { img: imgPiano, piano: pianoDisegnato, latitudine: satLat, moduli: moduliDelPiano, kwp: Number(prog.potenza_kwp) || null };
      }
    }

    // ── Cantieri + Bundle: fetch immagini in parallelo ────────────────────────
    const cantieriGalleria = (
      (template as Record<string, unknown>).cantieri_galleria as
        | Array<{ foto_url?: string; citta?: string; descrizione?: string }> | null
    ) ?? [];
    // Le foto degli impianti: prima quelle della «Gallery lavori» dell'editor
    // (gallery_lavori, che fino al 22/09/2026 il PDF non leggeva: l'azienda le
    // caricava e non uscivano), poi cantieri_galleria, scritta senza editor.
    const galleriaLavori = (
      (template as Record<string, unknown>).gallery_lavori as Array<{ url?: string }> | null
    ) ?? [];
    // Fino a sei: la pagina «Dicono di noi» ne mostra tre o sei, quella delle garanzie tre.
    const cantieriFotoUrls = [
      ...(Array.isArray(galleriaLavori) ? galleriaLavori : []).map((g) => g?.url),
      ...(Array.isArray(cantieriGalleria) ? cantieriGalleria : []).map((c) => c?.foto_url),
    ]
      .filter((u): u is string => typeof u === "string" && u.length > 0)
      .filter((u, i, tutte) => tutte.indexOf(u) === i)
      .slice(0, 6);

    type BundleRow = { nome: string; descrizione: string | null; fv_kwp: number | null; fv_accumulo_kwh: number | null; cover_image_url: string | null };
    type BundleVoceRow = { bundle_id: string; prodotto_id: string | null; quantita: number; immagine_url?: string | null; article_templates?: { name?: string; immagine_url?: string | null } | null; tariffe_aziendali?: { nome?: string } | null; article_families?: { nome?: string; immagine_url?: string | null } | null };

    // La foto della riga di un kit e' un'ECCEZIONE, non la regola: se non c'e'
    // si prende quella del prodotto di listino a cui la riga e' collegata.
    // Cosi' basta caricare la foto una volta sola nel listino e tutti i kit
    // che usano quel prodotto la mostrano.
    const fotoDellaVoce = (v: BundleVoceRow): string => {
      const propria = typeof v.immagine_url === "string" ? v.immagine_url : "";
      if (propria) return propria;
      const daProdotto = v.article_templates?.immagine_url;
      if (typeof daProdotto === "string" && daProdotto) return daProdotto;
      const daFamiglia = v.article_families?.immagine_url;
      if (typeof daFamiglia === "string" && daFamiglia) return daFamiglia;
      return "";
    };

    let bundleData: BundleRow | null = null;
    let bundleVoci: BundleVoceRow[] = [];
    if (prog.kit_bundle_id) {
      // Solo un kit di questa azienda: con l'id di un kit altrui il PDF ne
      // stampava nome, voci e copertina.
      const bRes = await supabaseAdmin
        .from("bundle_prodotti")
        .select("nome, descrizione, fv_kwp, fv_accumulo_kwh, cover_image_url")
        .eq("id", prog.kit_bundle_id)
        .eq("company_id", prog.company_id)
        .maybeSingle();
      bundleData = bRes.data ?? null;
      if (bundleData) {
        const bvRes = await supabaseAdmin
          .from("bundle_voci")
          .select("bundle_id, prodotto_id, quantita, immagine_url, article_templates(name, description, unit_of_measure, immagine_url, famiglia:article_families!article_templates_family_id_fkey(nome, descrizione, custom_field_values, unit_of_measure, immagine_url, company_id)), tariffe_aziendali(nome, descrizione, unita, unita_fatturazione), article_families(nome, descrizione, custom_field_values, unit_of_measure, immagine_url, company_id)")
          .eq("bundle_id", prog.kit_bundle_id)
          .order("sort_order");
        assertFvPdfQueryOk("voci del kit", bvRes);
        bundleVoci = ((bvRes.data ?? []) as BundleVoceRow[]).map(v=>{
          const famiglia = (v.article_templates as {famiglia?: {company_id:string; nome:string; immagine_url:string|null}}|null)?.famiglia;
          const collegata = famiglia ?? v.article_families;
          return {...v, article_families: (collegata as {company_id?:string}|null)?.company_id === prog.company_id ? collegata : null};
        });
      }
    }

    // Fetch immagini cantieri + copertina bundle in parallelo
    const [cantieriFotoB64, bundleCoverB64] = await Promise.all([
      Promise.all(cantieriFotoUrls.map((u) => urlToB64(u))),
      bundleData?.cover_image_url ? urlToB64(bundleData.cover_image_url) : Promise.resolve(undefined),
    ]);

    // Foto azienda + foto impianti delle recensioni → base64 (così compaiono nel
    // PDF anche nel download lato browser, senza dipendere da URL esterni/CORS).
    const fotoTeamB64 = template.foto_team_url
      ? await urlToB64(template.foto_team_url as string)
      : undefined;
    const recensioniRaw = Array.isArray(template.recensioni)
      ? (template.recensioni as Array<Record<string, unknown>>)
      : [];
    const recensioniB64 = await Promise.all(
      recensioniRaw.map(async (rec) => {
        const fotoUrl = typeof rec?.foto_url === "string" ? rec.foto_url : "";
        const fotoB64 = fotoUrl ? await urlToB64(fotoUrl) : undefined;
        return { ...rec, foto_url: fotoB64 ?? null };
      }),
    );

    // Base64 delle foto componenti FV (articoli_native.immagine_url) → compaiono
    // nel PDF anche nel download lato browser.
    const componentImgB64 = new Map<string, string>();
    await Promise.all(
      Array.from(articoliById.values()).map(async (art) => {
        const u = firstString(
          (art as Record<string, unknown>).immagine_url,
          (art as Record<string, unknown>).image_url,
          (art as Record<string, unknown>).foto_url,
        );
        if (u) {
          const b64 = await urlToB64(u);
          if (b64) componentImgB64.set(u, b64);
        }
      }),
    );

    // Base64 delle foto delle voci bundle/kit.
    const bundleVociImgB64 = new Map<string, string>();
    await Promise.all(
      bundleVoci.map(async (v) => {
        const u = fotoDellaVoce(v);
        if (u) {
          const b64 = await urlToB64(u);
          if (b64) bundleVociImgB64.set(u, b64);
        }
      }),
    );

    // ── Foto di serie del documento ────────────────────────────────────────
    // CO₂ (alberi, voli, auto, bosco), fasi (installatori) e investimento
    // (inverter e batteria): stanno nel sito, in public/pdf-stock/fotovoltaico, e
    // si incorporano come le altre immagini, così il documento resta completo anche
    // aperto senza rete. Solo risposte che sono davvero immagini: per un file che
    // manca il sito risponde con la sua pagina HTML, e quella non va nel PDF. Una
    // foto che non arriva lascia la pagina col disegno di prima.
    // Prima il dominio dell'app che serve di sicuro public/ (verificato il 21/09),
    // poi APP_URL come riserva: il .it non risponde, e non si sa a quale punti.
    const basiFotoDiSerie = [...new Set(
      ["https://app.ediliziaincloud.com", Deno.env.get("APP_URL")]
        .filter((b): b is string => Boolean(b))
        .map((b) => `${b.replace(/\/+$/, "")}/pdf-stock/fotovoltaico`),
    )];
    const fotoDiSerie = async (file: string): Promise<string | null> => {
      for (const base of basiFotoDiSerie) {
        const dati = await urlToB64(`${base}/${file}`);
        if (dati?.startsWith("data:image/")) return dati;
      }
      return null;
    };
    const [fotoAlberi, fotoVoli, fotoAuto, fotoBosco, fotoInstallatori, fotoImpianto] = await Promise.all([
      fotoDiSerie(FOTO_DI_SERIE_FV.alberi), fotoDiSerie(FOTO_DI_SERIE_FV.voli), fotoDiSerie(FOTO_DI_SERIE_FV.auto),
      fotoDiSerie(FOTO_DI_SERIE_FV.bosco), fotoDiSerie(FOTO_DI_SERIE_FV.installatori), fotoDiSerie(FOTO_DI_SERIE_FV.impianto),
    ]);

    // Le foto dei blocchi accesi (come funziona, sicurezza sul tetto…): quelle di
    // serie dal sito, come sopra; quelle dell'azienda dal link appena firmato.
    // Solo immagini vere; una che non arriva lascia il blocco senza quella foto.
    const sitiFotoDiSerie = [...new Set(
      ["https://app.ediliziaincloud.com", Deno.env.get("APP_URL")]
        .filter((b): b is string => Boolean(b))
        .map((b) => b.replace(/\/+$/, "")),
    )];
    const fotoDelBlocco = async (indirizzo: string): Promise<string | null> => {
      const candidati = indirizzo.startsWith("/") ? sitiFotoDiSerie.map((b) => `${b}${indirizzo}`) : [indirizzo];
      for (const url of candidati) {
        const dati = await urlToB64(url);
        if (dati?.startsWith("data:image/")) return dati;
      }
      return null;
    };
    // I badge delle garanzie: piccoli (una decina di kB), si incorporano tutti.
    const badgeGaranzie = Object.fromEntries(await Promise.all(
      Object.entries(BADGE_GARANZIE_FV).map(async ([icona, file]) => [icona, await fotoDelBlocco(`/pdf-stock/badge/${file}`)] as const),
    ));
    // Le foto delle pagine (garanzie, perché farlo ora, pagina finale), come quelle dei blocchi.
    const fotoPagine = Object.fromEntries(await Promise.all(
      Object.entries(fotoDellePagineFv(template as FvPdfTemplateData["template"])).map(async ([pagina, u]) => [pagina, u ? await fotoDelBlocco(u) : null] as const),
    ));
    const blocchiFoto = Object.fromEntries(await Promise.all(
      Object.entries(fotoDeiBlocchiFv(template as FvPdfTemplateData["template"])).map(async ([chiave, foto]) => {
        const pronte = await Promise.all(foto.map(async (u) => ({ src: await fotoDelBlocco(u), diSerie: eFotoDiSerie(u) })));
        return [chiave, pronte.filter((f): f is { src: string; diSerie: boolean } => Boolean(f.src))] as const;
      }),
    ));

    // ── Calcoli aggregati ──────────────────────────────────────────────────
    // Produzione e autoconsumo come nel calcolo finanziario (fv-calcolo-finanziario):
    // la produzione salvata dal calcolo e la quota del profilo di consumo. Prima il
    // PDF stimava con una tabella sua, e i kWh dei flussi non tornavano col risparmio.
    const profilo = ((profiliRes.data ?? []) as FvProfiloAutoconsumo[])
      .find((x) => x.codice === (prog.profilo_consumo ?? "misto")) ?? null;
    const analisiConsumi=leggiAnalisiConsumi(prog.analisi_consumi);
    const problemiConsumi=problemiConsumiFv(prog.analisi_consumi,prog.consumo_annuo_kwh,prog.costo_kwh_attuale);if(problemiConsumi.length)return errorResponse(problemiConsumi[0],400,corsHeaders);
    if(prog.analisi_consumi!=null&&!analisiConsumi)return errorResponse("Verifica le ipotesi energetiche prima di generare il PDF.",400,corsHeaders);
    const spesaBolletta=analisiConsumi?riepilogoBollette(analisiConsumi):null;
    const ingressiFlussi = {
      potenzaAccumuloKw: potenzaBatterieFv(componentRows),
      analisi_consumi: analisiConsumi,
      layout_overlay: prog.layout_overlay,
      potenza_kwp: Number(prog.potenza_kwp) || 0,
      has_accumulo: prog.con_accumulo ?? false,
      capacita_accumulo_kwh: Number(prog.capacita_accumulo_kwh) || 0,
      consumo_annuo_kwh: Number(prog.consumo_annuo_kwh) || 0,
      ore_sole_annue: Number(prog.ore_sole_annue) || null,
      performance_ratio: prog.con_ottimizzatori ? 0.88 : 0.85,
      profilo_consumo: prog.profilo_consumo ?? "misto",
      perdita_ombreggiamento_pct: Number(prog.perdita_ombreggiamento_pct) || 0,
      produzione_kwh: Number(prog.produzione_annua_kwh) || null,
    };
    // Stessa quota di energia usata in casa del calcolo salvato; senza batteria gli stessi dati, per dire quanto cambia.
    const { flussi: flows, senzaAccumulo: flowsSenzaAccumulo } = flussiDelDocumentoFv(
      ingressiFlussi, profilo, prog.autoconsumo_pct as number | null | undefined);

    // Detrazione: quella del calcolo finanziario, che la dà solo ai privati
    // (50% prima casa, 36% le altre, plafond dal catalogo incentivi). Il PDF la
    // ricalcolava per conto suo e la stampava anche ad aziende, condomini e CER.
    const detrazionePerc = prog.prima_casa === true ? 50 : 36;
    // Senza un calcolo salvato non attribuire un beneficio fiscale ipotetico.
    const detrazioneTotale = calc?.detrazione_anno_eur != null
      ? Number(calc.detrazione_anno_eur) * 10
      : 0;
    const costoNetto = (Number(prog.prezzo_vendita_iva_inclusa) || 0) - detrazioneTotale;

    // La curva deve provenire dal calcolo salvato: non ricostruirla con tassi
    // fissi, senza manutenzione e con detrazioni presunte per un documento vecchio.
    let cassaAnni: Array<{ anno: number; cumulato: number }> = [];
    if (Array.isArray(calc?.cassa_anno_per_anno) && (calc!.cassa_anno_per_anno as Array<unknown>).length > 0) {
      cassaAnni = calc!.cassa_anno_per_anno as Array<{ anno: number; cumulato: number }>;
    }

    const risparmio25 = Number(prog.npv_25_anni) || cassaAnni[cassaAnni.length - 1]?.cumulato || 0;
    const risparmioAnno1 = Number(prog.risparmio_anno1) || 0;
    const risparmioMensile = Math.round(risparmioAnno1 / 12);

    // Sprint 4: estrazione finanziamento autoritativo dai campi salvati
    // su fv_progetti (lookup tabelle reali). Fallback su scenario_completo
    // legacy se i nuovi campi non sono popolati (back-compat con progetti
    // creati prima di Sprint 4).
    interface FinanziamentoLite {
      finanziaria?: string;
      durata_mesi?: number;
      rata_mensile?: number;
      tan_perc?: number;
      taeg_perc?: number;
      importo_finanziato?: number;
    }
    let finanziamento: {
      finanziaria: string;
      durata_mesi: number;
      rata_mensile: number;
      tan_perc: number | null;
      taeg_perc: number | null;
      importo_finanziato: number;
    } | null = null;
    const scenarioFinMode = (prog.scenario_finanziamento as string | null) ?? "rate";
    // Un tasso assente resta assente («n.d.» nel PDF); il noleggio non ha TAN né TAEG.
    const tasso = (valore: unknown): number | null =>
      scenarioFinMode === "noleggio" || valore == null || valore === "" || !Number.isFinite(Number(valore))
        ? null
        : Number(valore);
    if (
      scenarioFinMode !== "cash" &&
      Number(prog.finanziamento_rata_eur) > 0 &&
      Number(prog.finanziamento_durata_mesi) > 0
    ) {
      // Path Sprint 4: dati reali dal lookup eic_tabelle_finanziamento_righe
      // Recupero nome finanziaria via join (best-effort, fallback "Finanziaria")
      let nomeFinanziaria = "Finanziaria";
      if (prog.finanziamento_tabella_id) {
        const { data: tab } = await supabaseAdmin
          .from("eic_tabelle_finanziamento")
          .select("nome_prodotto, eic_finanziarie!inner(nome)")
          .eq("id", prog.finanziamento_tabella_id)
          .maybeSingle();
        if (tab) {
          const fNome = (tab as { eic_finanziarie?: { nome?: string } }).eic_finanziarie?.nome;
          const prodotto = (tab as { nome_prodotto?: string }).nome_prodotto;
          nomeFinanziaria = [fNome, prodotto].filter(Boolean).join(" ") || "Finanziaria";
        }
      } else if (scenarioFinMode === "zero") {
        nomeFinanziaria = "Tasso zero";
      } else if (scenarioFinMode === "noleggio") {
        nomeFinanziaria = "Noleggio operativo FV";
      }
      finanziamento = {
        finanziaria: nomeFinanziaria,
        durata_mesi: Number(prog.finanziamento_durata_mesi),
        rata_mensile: Number(prog.finanziamento_rata_eur),
        tan_perc: tasso(prog.finanziamento_tan),
        taeg_perc: tasso(prog.finanziamento_taeg),
        // Il capitale, non il totale dovuto (che comprende gli interessi); con
        // un anticipo si riduce più sotto, insieme alla rata.
        importo_finanziato: Number(prog.prezzo_vendita_iva_inclusa) || 0,
      };
    } else if (scenarioFinMode !== "cash") {
      // Fallback legacy: scenario_completo (Sprint 1/2)
      const scenarioFin = (
        calc?.scenario_completo as { finanziamento?: FinanziamentoLite } | undefined
      )?.finanziamento;
      // Solo se il vecchio scenario aveva davvero rata e durata: mancando, prima
      // si stampavano il 120% del prezzo in 84 rate, TAN 4,75% e TAEG 5,4%.
      if (scenarioFin && Number(scenarioFin.rata_mensile) > 0 && Number(scenarioFin.durata_mesi) > 0) {
        finanziamento = {
          finanziaria: scenarioFin.finanziaria ?? "Finanziaria",
          durata_mesi: Number(scenarioFin.durata_mesi),
          rata_mensile: Number(scenarioFin.rata_mensile),
          tan_perc: tasso(scenarioFin.tan_perc),
          taeg_perc: tasso(scenarioFin.taeg_perc),
          importo_finanziato:
            Number(scenarioFin.importo_finanziato) || Number(prog.prezzo_vendita_iva_inclusa) || 0,
        };
      }
    }
    // Se cash o niente dati, finanziamento resta null (template gestisce)

    // ── Modalità di pagamento — ADATTIVA alla modalità scelta ─────────────
    //   diretto (cash): tranche acconto/SAL/saldo (% → € sul totale)
    //   finanziato (rate/zero): anticipo in contanti + resto a rate
    //   noleggio: canone mensile, zero anticipo
    // Gli importi € si ricalcolano sul prezzo IVA inclusa; la rata si scala
    // linearmente sul capitale residuo.
    let modalitaPagamento:
      | { tipo: "diretto"; tranche: Array<{ label: string; pct: number; importo_eur: number }>; note: string | null }
      | { tipo: "finanziato"; anticipo_pct: number; anticipo_eur: number; finanziato_eur: number; rata_mensile: number; durata_mesi: number; tasso_zero: boolean; note: string | null }
      | { tipo: "noleggio"; canone_mensile: number; durata_mesi: number; note: string | null }
      | null = null;
    {
      const mpRaw = prog.modalita_pagamento as
        | { tranche?: Array<{ label?: string; pct?: number }>; note?: string | null; anticipo_pct?: number }
        | null;
      const noteMp = mpRaw?.note ?? null;
      const totalePag = Number(prog.prezzo_vendita_iva_inclusa) || 0;

      if (scenarioFinMode === "noleggio" && finanziamento) {
        modalitaPagamento = {
          tipo: "noleggio",
          canone_mensile: finanziamento.rata_mensile,
          durata_mesi: finanziamento.durata_mesi,
          note: noteMp,
        };
      } else if (
        (scenarioFinMode === "rate" || scenarioFinMode === "zero") &&
        finanziamento &&
        totalePag > 0
      ) {
        // La rata resta al centesimo (prima Math.round all'euro: a tasso zero «rata × rate»
        // non tornava con l'importo finanziato, 14 € di scarto su 60 rate da 12.346 €).
        const f = finanziatoConAnticipo({
          totale: totalePag,
          anticipoPct: Number(mpRaw?.anticipo_pct) || 0,
          rataIntera: finanziamento.rata_mensile,
        });
        modalitaPagamento = {
          tipo: "finanziato",
          anticipo_pct: f.anticipo_pct,
          anticipo_eur: f.anticipo_eur,
          finanziato_eur: f.finanziato_eur,
          rata_mensile: f.rata_mensile,
          durata_mesi: finanziamento.durata_mesi,
          tasso_zero: scenarioFinMode === "zero",
          note: noteMp,
        };
        // Stessa rata e stesso capitale in tutte le pagine: prima l'investimento
        // mostrava la rata ridotta dall'anticipo, piano economico e firma quella intera.
        finanziamento = { ...finanziamento, rata_mensile: f.rata_mensile, importo_finanziato: f.finanziato_eur };
      } else {
        // Pagamento diretto (cash) o fallback senza dati finanziamento.
        const tr = Array.isArray(mpRaw?.tranche) ? mpRaw!.tranche! : [];
        if (tr.length > 0 && totalePag > 0) {
          modalitaPagamento = {
            tipo: "diretto",
            tranche: tranchePagamento(totalePag, tr),
            note: noteMp,
          };
        }
      }
    }

    // ── Estrazione cliente da titolo (in W1 cliente_id non sempre popolato) ─
    // Il nome del cliente dal progetto; se manca, dal titolo (la procedura guidata ci scrive il cliente).
    const titoloParts = (prog.titolo ?? "").trim().split(/\s+/);
    const conNome = Boolean(String(prog.cliente_nome ?? "").trim() || String(prog.cliente_cognome ?? "").trim());
    // Un'azienda o un ente pubblico si intesta col suo nome (30/10/2026); i dati fiscali escono accanto al committente.
    const ragioneSociale = (prog.cliente_tipo === "azienda" || prog.cliente_tipo === "pa") ? String(prog.cliente_ragione_sociale ?? "").trim() : "";
    const clienteNome = ragioneSociale || (conNome ? String(prog.cliente_nome ?? "").trim() : titoloParts[0] ?? "");
    const clienteCognome = ragioneSociale ? "" : conNome ? String(prog.cliente_cognome ?? "").trim() : titoloParts.slice(1).join(" ") || "";
    const datiFiscaliCliente = (() => {
      const pulito = (v: unknown) => String(v ?? "").replace(/\s+/g, "").toUpperCase();
      const cf = pulito(prog.cliente_codice_fiscale), piva = pulito(prog.cliente_partita_iva).replace(/^IT/, ""), univoco = pulito(prog.cliente_codice_univoco);
      if (prog.cliente_tipo === "pa") return [cf && `C.F. ${cf}`, piva && piva !== cf && `P.IVA ${piva}`, univoco && `Codice univoco ufficio ${univoco}`].filter(Boolean).join(" · ") || null;
      if (prog.cliente_tipo === "azienda") return [piva && `P.IVA ${piva}`, cf && cf !== piva && `C.F. ${cf}`].filter(Boolean).join(" · ") || null;
      return cf ? `C.F. ${cf}` : null;
    })();
    // Preventivo cointestato: il secondo intestatario, accanto al cliente e con la sua firma.
    const cointestatario = [prog.cointestatario_nome, prog.cointestatario_cognome]
      .map((s: string | null) => String(s ?? "").trim()).filter(Boolean).join(" ") || null;

    // Le condizioni contrattuali di questo preventivo: può averne di sue, o uscire senza la parte contrattuale.
    // `con_condizioni` le rimette comunque: lo chiede chi prepara il documento da mandare in firma.
    const condizioniDelPreventivo = p.con_condizioni === true
      ? perLaFirma({ condizioni_nel_pdf: prog.condizioni_nel_pdf, condizioni_testo: prog.condizioni_testo })
      : { condizioni_nel_pdf: prog.condizioni_nel_pdf, condizioni_testo: prog.condizioni_testo };
    // Il testo: LA regola di «Contratti e condizioni» (07/11/2026), archivio compreso. Calcolato una volta,
    // serve sia alla pagina sia a dire se la pagina contiene le condizioni.
    const testoCondizioni = await condizioniDelPreventivoDalServer(
      supabaseAdmin,
      { ...condizioniDelPreventivo, company_id: prog.company_id, stato: prog.stato, condizioni_origine: prog.condizioni_origine },
      template,
      condizioniStandard("fotovoltaico"),
    );

    // I campi {{contratto.…}} di questo impianto. Letti a parte: se la colonna non c'è ancora, il documento esce lo stesso.
    const { data: rigaValori } = await supabaseAdmin.from("fv_progetti").select("contratto_valori").eq("id", prog.id).maybeSingle();
    const contrattoValori = valoriConNoti((rigaValori as { contratto_valori?: unknown } | null)?.contratto_valori, prog);
    const nonValidi = p.con_condizioni === true ? campiNonValidi(testoCondizioni, contrattoValori) : [];
    if (nonValidi.length > 0) {
      return errorResponse(`Nel contratto c'è un dato scritto male: ${nonValidi.map((c) => c.etichetta).join(", ")}. Correggilo o lascialo vuoto.`, 400, corsHeaders);
    }

    // ── Costruzione data context ──────────────────────────────────────────
    const data: FvPdfTemplateData = {
      azienda: {
        name: company.name ?? "Edilizia in Cloud",
        vat_number: company.vat_number,
        pec: company.pec,
        phone: template.contatto_telefono ?? company.phone,
        email: template.contatto_email ?? company.email,
        website: template.url_sito ?? company.website,
        righe_societarie: righeSocietarie(await caricaDatiSocietari(supabaseAdmin, prog.company_id)),
        company_id: prog.company_id, // veste propria dell'azienda nel PDF (09/11/2026)
      },
      cliente: {
        nome: clienteNome,
        cognome: clienteCognome,
        cf: null,
        dati_fiscali: datiFiscaliCliente,
        cointestatario,
        cointestatario_cf: prog.cointestatario_codice_fiscale ?? null,
        indirizzo: prog.indirizzo ?? "",
        comune: prog.comune,
        cap: prog.cap,
        provincia: prog.provincia,
        // «residenziale» non dice se è una villa o un appartamento.
        tipologia_immobile: prog.tipologia_immobile === "residenziale" ? "Abitazione" : (prog.tipologia_immobile ?? null),
      },
      progetto: {
        numero: prog.numero ?? "",
        titolo: prog.titolo ?? "",
        // La data del documento è quella di emissione: la validità parte da lì, non da quando
        // è nata la bozza. Prima dell'emissione è adesso.
        creato_il: dataDocumento,
        valido_giorni: validoGiorni,
        potenza_kwp: Number(prog.potenza_kwp) || 0,
        numero_pannelli: Number(prog.numero_pannelli_scelti) || 0,
        layout_pannelli: p.layout_pannelli ?? null,
        has_accumulo: prog.con_accumulo ?? false,
        capacita_accumulo_kwh: Number(prog.capacita_accumulo_kwh) || 0,
        consumo_annuo_kwh: flows.consumo_simulato_kwh ?? (Number(prog.consumo_annuo_kwh) || 0),
        costo_kwh_attuale: prog.costo_kwh_attuale != null ? Number(prog.costo_kwh_attuale) : 0.32,
        costi_fissi_annui_eur: spesaBolletta?.fissiAnnui ?? null,
        spesa_annua_bolletta_eur: analisiConsumi?.documenti.some(d => d.confermato) ? spesaBolletta?.spesaAnnua ?? null : null,
        consumo_annuo_bolletta_kwh: Number(prog.consumo_annuo_kwh) || null,
        ipotesi_energetiche: analisiConsumi ? [
          `${!prog.kit_bundle_id && analisiConsumi.scenario ? "Scenario di partenza · " + analisiConsumi.scenario + ". " : ""}Consumo di partenza ${Number(prog.consumo_annuo_kwh).toLocaleString("it-IT")} kWh/anno; aumento futuro previsto ${analisiConsumi.profilo.aumentoConsumiPct}%.`,
          spesaBolletta?.stimato ? `Proiezione su ${spesaBolletta.giorniCoperti} giorni disponibili, confermata dall’operatore.` : "Consumo annuo confermato dall’operatore.",
          `Profilo orario indicativo: ${analisiConsumi.profilo.giorni.length} giorni/settimana, attività ${analisiConsumi.profilo.oraInizio}–${analisiConsumi.profilo.oraFine}; carico fuori orario ${Math.round(analisiConsumi.profilo.quotaFuoriOrario*100)}%.`,
          "Accumulo: capacità utile 90%, rendimento di ciclo 90%. Ombre vicine inserite dall’operatore; nessuna garanzia di copertura delle ombre non rilevate.",
          `Valorizzazione immissioni ${analisiConsumi.prezzoImmissione.toLocaleString("it-IT")} €/kWh, distinta dal minor costo degli acquisti.`
        ] : undefined,
        profilo_consumo: prog.profilo_consumo,
        fonte_dati_tetto: prog.fonte_dati_tetto ?? null,
        layout_overlay: prog.layout_overlay,
        qualita_dati_tetto: prog.qualita_dati_tetto ?? null,
        imagery_date: prog.imagery_date ?? null,
        tetto_mock: String(prog.qualita_dati_tetto ?? "").toLowerCase() === "mock",
        ore_sole_annue: Number(prog.ore_sole_annue) || null,
        superficie_tetto_disponibile_mq: Number(prog.superficie_tetto_disponibile_mq) || null,
        azimut: p.azimut ?? null,
        inclinazione_tetto: p.inclinazione_tetto ?? null,
      },
      map_images: mapImages,
      piano_tetto: pianoTetto,
      satellite_tetto: satelliteTetto,
      cantieri_foto: cantieriFotoB64.filter((s): s is string => Boolean(s)),
      // Il voto su Google, Trustpilot… scritto nel Profilo azienda: la pagina «Dicono di noi».
      voti_online: (company as { recensioni_online?: unknown }).recensioni_online ?? [],
      // Il kit com'era quando è stato scelto: nome e taglia salvati sul progetto.
      // Prima il PDF leggeva il kit di oggi, e se era stato cancellato la
      // pagina del kit spariva.
      bundle: bundleData || (prog.kit_bundle_id && prog.kit_nome) ? {
        nome: firstString(prog.kit_nome, bundleData?.nome) ?? "Kit fotovoltaico",
        descrizione: bundleData?.descrizione ?? null,
        fv_kwp: Number(prog.potenza_kwp) > 0 ? Number(prog.potenza_kwp) : (bundleData?.fv_kwp ?? null),
        fv_accumulo_kwh: prog.con_accumulo && Number(prog.capacita_accumulo_kwh) > 0
          ? Number(prog.capacita_accumulo_kwh)
          : null,
        cover_b64: bundleCoverB64 ?? null,
        voci: [...bundleVoci.map((v) => {
          const u = fotoDellaVoce(v);
          return {
            descrizione: (v.article_templates as Record<string,string> | null)?.name
              ?? (v.article_families as Record<string,string> | null)?.nome
              ?? (v.tariffe_aziendali as Record<string,string> | null)?.nome
              ?? "Componente",
            dettaglio: descrizioneClienteFv(v.article_families, (v.article_templates as Record<string,string>|null)?.description) ?? firstString((v.tariffe_aziendali as Record<string,string>|null)?.descrizione),
            unita: firstString((v.article_templates as Record<string,string>|null)?.unit_of_measure,(v.article_families as Record<string,string>|null)?.unit_of_measure,(v.tariffe_aziendali as Record<string,string>|null)?.unita_fatturazione,(v.tariffe_aziendali as Record<string,string>|null)?.unita),
            quantita: Number(v.quantita) || 1,
            foto: u ? (bundleVociImgB64.get(u) ?? u) : null,
          };
        }), ...(bundleVoci.length ? componentRows.filter(c=>c.categoria==="altro"&&Number(c.ordinamento)>=10).map(c =>
          voceExtraKitFv(c, articoliById.get(String(c.articolo_id)), componentImgB64)
        ) : [])],
      } : null,
      costi: {
        prezzo_vendita_iva_inclusa: Number(prog.prezzo_vendita_iva_inclusa) || 0,
        iva_perc: aliquotaIva(prog.iva_aliquota),
        // Prezzo a corpo (scritto a mano o del kit) o scontato: i prezzi delle
        // singole pratiche e della posa non tornerebbero col totale.
        prezzo_a_corpo: Number(prog.prezzo_vendita_manuale) > 0 || Boolean(prog.kit_bundle_id),
        sconto_applicato: Number(prog.sconto_valore) > 0,
        detrazione_eur: Math.round(detrazioneTotale),
        detrazione_perc: detrazionePerc,
        costo_netto_dopo_detrazione: Math.round(costoNetto),
      },
      finanziamento,
      modalita_pagamento: modalitaPagamento,
      scenario: {
        risparmio_mensile_eur: risparmioMensile,
        risparmio_anno1_eur: Math.round(risparmioAnno1),
        // I ricavi dell'energia immessa e l'inflazione dell'energia del calcolo: la
        // bolletta prima e dopo e i costi futuri tornano col risparmio del titolo.
        ricavi_rid_anno1_eur: calc?.ricavi_rid_eur != null ? Math.round(Number(calc.ricavi_rid_eur)) : null,
        inflazione_energia_pct: calc?.inflazione_energia_pct != null ? Number(calc.inflazione_energia_pct) : null,
        risparmio_25_anni_eur: Math.round(risparmio25),
        payback_anni: Number(prog.payback_anni) || null,
        npv_25_anni: Number(prog.npv_25_anni) || 0,
        cassa_anno_per_anno: cassaAnni,
      },
      flows,
      flows_senza_accumulo: flowsSenzaAccumulo,
      blocchi_foto: blocchiFoto,
      foto_pagine: fotoPagine,
      badge_garanzie: badgeGaranzie,
      foto_di_serie: {
        alberi: fotoAlberi, voli: fotoVoli, auto: fotoAuto,
        bosco: fotoBosco, installatori: fotoInstallatori, impianto: fotoImpianto,
      },
      componenti: componentRows.map((c: Record<string, unknown>) => {
        const articoloId = firstString(c.articolo_id);
        const articolo = articoloId ? articoliById.get(articoloId) ?? null : null;
        return {
          articolo_id: articoloId,
          categoria: String(c.categoria ?? ""),
          unita:firstString(c.unita_misura),
          descrizione: String(c.descrizione ?? ""),
          marca: firstString(c.marca, articolo?.marca_fv),
          modello: firstString(c.modello, articolo?.modello_fv, articolo?.descrizione),
          quantita: Number(c.quantita) || 1,
          potenza_w: c.potenza_unitaria_w ? Number(c.potenza_unitaria_w) : null,
          capacita_kwh: c.capacita_kwh ? Number(c.capacita_kwh) : null,
          garanzia_anni: c.garanzia_anni ? Number(c.garanzia_anni) : null,
          image_url: (() => {
            const u = firstString(articolo?.immagine_url, articolo?.image_url, articolo?.foto_url);
            return u ? (componentImgB64.get(u) ?? u) : undefined;
          })(),
          articolo_descrizione_estesa: firstString(
            articolo?.descrizione_estesa,
            articolo?.descrizione_lunga,
            articolo?.note_tecniche,
          ),
          scheda_tecnica_url: firstString(articolo?.scheda_tecnica_url),
        };
      }),
      servizi: [
        ...mapFvManodoperaRowsToPdfServices((manodRes.data ?? []) as Array<Record<string, unknown>>),
        ...(servRes.data ?? []).map((s: Record<string, unknown>) => ({
          tipo: s.tipo ? String(s.tipo) : null,
          descrizione: String(s.descrizione ?? ""),
          quantita: Number(s.quantita) || 1,
          prezzo_vendita: Number(s.prezzo_vendita) || 0,
          note_operative: s.note_operative ? String(s.note_operative) : null,
        })),
      ],
      template: {
        // Come il colore qui sotto: il modello mai aperto prende il logo aziendale
        // (prima al suo posto usciva ☀). Vedi _shared/logoAzienda.ts.
        logo_url: logoDiRiserva(
          template.logo_url as string | null | undefined,
          (company as { logo_url?: string | null }).logo_url,
        ),
        pdf_cover_hero: template.pdf_cover_hero ?? null,
        pdf_cover_subhero: template.pdf_cover_subhero ?? null,
        pdf_cover_subhero_template: template.pdf_cover_subhero_template ?? null,
        pdf_cover_eyebrow: template.pdf_cover_eyebrow ?? null,
        pdf_cover_image_url: template.pdf_cover_image_url ?? null,
        pdf_cover_overlay_opacity: template.pdf_cover_overlay_opacity ?? null,
        pdf_cover_bg_color: template.pdf_cover_bg_color ?? null,
        pdf_cover_text_color: template.pdf_cover_text_color ?? null,
        // Il modello rimasto al blu di fabbrica prende il colore scelto in «Brand &
        // Azienda»: le aziende vere non hanno mai aperto il modello del Fotovoltaico.
        // Lo stesso vale per l'accento rimasto all'arancio di serie: prende il secondo colore.
        ...coloriFotovoltaico(template, company),
        pdf_cover_text_align: template.pdf_cover_text_align ?? null,
        pdf_cover_logo_position: template.pdf_cover_logo_position ?? null,
        pdf_cover_show_client_card: template.pdf_cover_show_client_card ?? null,
        presentazione_impresa_html: template.presentazione_impresa_html ?? null,
        foto_team_url: fotoTeamB64 ?? template.foto_team_url ?? null,
        foto_team_illustrativa: eFotoDiSerie(template.foto_team_url as string | null),
        chi_siamo_titolo: template.chi_siamo_titolo ?? null,
        recensioni: recensioniB64,
        certificazioni: Array.isArray(template.certificazioni) ? template.certificazioni : [],
        render_disclaimer: template.render_disclaimer ?? null,
        percorso_cliente_intro: template.percorso_cliente_intro ?? null,
        consulente_descrizione_default: template.consulente_descrizione_default ?? null,
        pdf_cta_finale_titolo: template.pdf_cta_finale_titolo ?? null,
        pdf_cta_finale_testo: template.pdf_cta_finale_testo ?? null,
        pdf_pages_order: Array.isArray(template.pdf_pages_order) ? template.pdf_pages_order : null,
        pdf_blocchi: template.pdf_blocchi && typeof template.pdf_blocchi === "object" ? template.pdf_blocchi : null,
        valore_proposta_html: template.valore_proposta_html ?? null,
        garanzie_conversione: Array.isArray(template.garanzie_conversione)
          ? template.garanzie_conversione
          : [],
        faq_items: Array.isArray(template.faq_items) ? template.faq_items : [],
        usp: Array.isArray(template.usp) ? template.usp : [],
        cronoprogramma: Array.isArray(template.cronoprogramma) ? template.cronoprogramma : [],
        // Acceso di suo: il preventivo si firma, e senza condizioni quel contratto
        // non dice niente su tempi, varianti, garanzie e recesso.
        condizioni_legali_attivo: template.condizioni_legali_attivo !== false,
        // Il modulo di recesso: lo accende l'azienda nel modello, spento di serie.
        modulo_recesso_attivo: template.modulo_recesso_attivo === true,
        // Merge tag dei blocchi importati dalla libreria Template offerte → dati del progetto
        condizioni_legali_testo: substituteMergeTags(
          // Senza condizioni scritte dall'azienda valgono quelle di base del settore. Il preventivo può averne di
          // sue, scritte per questo cliente, o uscire senza la parte contrattuale (la scelta dell'ultima fase):
          // senza testo la pagina non esce. Chi prepara il documento da firmare chiede `con_condizioni`.
          testoCondizioni,
          contestoCondizioniFv(buildMergeContext({
              quote: {
                quote_number: (prog as { numero?: string | number | null }).numero != null ? String((prog as { numero?: string | number | null }).numero) : "",
                // Il nome dal progetto, altrimenti dal titolo (la procedura guidata ci scrive il cliente).
                // Prima queste colonne non si leggevano: nel contratto usciva «per (di seguito il Committente)».
                client_name: [
                  ragioneSociale || [prog.cliente_nome, prog.cliente_cognome].filter(Boolean).join(" ").trim()
                    || [clienteNome, clienteCognome].filter(Boolean).join(" ").trim(),
                  cointestatario,
                ].filter(Boolean).join(" e ") || undefined,
                client_email: prog.cliente_email ?? "",
                client_phone: prog.cliente_telefono ?? "",
                client_address: prog.indirizzo ?? "",
                // Quello che paga il cliente, IVA compresa. Prima era costo_totale_netto,
                // mai letto: «il corrispettivo è quello indicato nel preventivo: .»
                // (e letto, sarebbe stato il costo d'acquisto dell'azienda).
                total: Number(prog.prezzo_vendita_iva_inclusa) || null,
                payment_method: prog.cliente_tipo==="azienda"?"come da prospetto economico aziendale":modalitaPagamento?.tipo === "finanziato"
                  ? `anticipo e finanziamento in ${modalitaPagamento.durata_mesi} rate mensili`
                  : modalitaPagamento?.tipo === "noleggio"
                    ? `noleggio operativo, canone mensile per ${modalitaPagamento.durata_mesi} mesi`
                    : "",
                payment_phases: prog.cliente_tipo==="azienda"?[]:modalitaPagamento?.tipo === "diretto"
                  ? modalitaPagamento.tranche.map((t) => ({ label: t.label, percent: t.pct, amount: t.importo_eur }))
                  : modalitaPagamento?.tipo === "finanziato" && modalitaPagamento.anticipo_eur > 0
                    ? [{ label: "Anticipo", percent: modalitaPagamento.anticipo_pct, amount: modalitaPagamento.anticipo_eur }]
                    : [],
                created_at: dataDocumento,
                custom_field_values: { _template_values: valoriPerIlDocumento(testoCondizioni, contrattoValori) },
              },
              company: {
                name: (template as { ragione_sociale?: string | null }).ragione_sociale ?? (company as { name?: string | null }).name ?? "",
                vat_number: (template as { partita_iva?: string | null }).partita_iva ?? (company as { vat_number?: string | null }).vat_number ?? "",
                address: (template as { indirizzo_completo?: string | null }).indirizzo_completo ?? "",
                email: (template as { email?: string | null }).email ?? (company as { email?: string | null }).email ?? "",
                phone: (template as { telefono?: string | null }).telefono ?? (company as { phone?: string | null }).phone ?? "",
              },
              cantiere: { indirizzo: prog.indirizzo ?? "" },
              template: { payment_terms_text: (template as { condizioni_pagamento_testo?: string | null }).condizioni_pagamento_testo ?? "" },
          }), aliquotaIva(prog.iva_aliquota)),
        ),
        urgenza_attiva: template.urgenza_attiva ?? false,
        urgenza_titolo: template.urgenza_titolo ?? null,
        urgenza_descrizione: template.urgenza_descrizione ?? null,
        noleggio_note_legali: template.noleggio_note_legali ?? null,
        listino_macrocategorie_fv: listinoMacrocategorieFv,
      },
    };

    // Il documento B2B usa esclusivamente le ipotesi confermate e la versione contrattuale archiviata.
    if(prog.cliente_tipo==="azienda"){
      data.economia_azienda_richiesta=true;
      try{
        const econ=prog.economia_azienda as {parametri?:{modo?:string;tabellaNoleggio?:{id?:string}}}|null;
        let originale:TabellaNoleggio|undefined;
        if(econ?.parametri?.modo==="noleggio"){
          const {data:archivio,error}=await supabaseAdmin.from("eic_tabelle_noleggio").select("contenuto,attiva").eq("company_id",prog.company_id).eq("id",econ.parametri.tabellaNoleggio?.id??"").maybeSingle();
          if(error||!archivio)throw new Error("Versione originale della tabella non disponibile.");
          originale={...(archivio.contenuto as TabellaNoleggio),attiva:archivio.attiva===true};
        }
        data.economia_azienda=economiaAziendaPerDocumento(prog.economia_azienda,{companyId:prog.company_id,clienteRiferimento:riferimentoClienteEconomia(prog),imponibile:Math.round(Number(prog.prezzo_vendita_iva_inclusa)/(1+data.costi.iva_perc/100)*100)/100,iva:data.costi.iva_perc/100,produzioneAnnua:Math.round(Number(prog.produzione_annua_kwh)*100)/100},originale);
        if(verificaDocumento&&data.economia_azienda.input.parametri.modo==="noleggio"&&(data.economia_azienda.input.parametri.tabellaNoleggio?.prova||data.economia_azienda.input.parametri.tabellaNoleggio?.soloSimulazione||data.economia_azienda.input.parametri.tabellaNoleggio?.assicurazioneDaQuotare))return errorResponse("Condizioni utilizzabili solo per simulazione o costi obbligatori da quotare: conferma l’offerta prima di emettere.",409,corsHeaders);
      }catch(e){
        if(verificaDocumento)return errorResponse(e instanceof Error?e.message:"Prospetto aziendale da confermare.",409,corsHeaders);
        data.configurationOnly=true;
      }
    }

    // ── Render HTML ────────────────────────────────────────────────────────
    const pagesCount = getFvPdfRenderedPagesCount(data);
    const html = renderFvPdfHtml(data);
    if (soloAnteprima) return jsonResponse({ html, documento_verificato: verificaDocumento && !data.configurationOnly, pages_count: pagesCount, format: "html", allegati: {azienda:prog.company_id,kit:prog.kit_bundle_id,articoli:articoloIds} }, 200, corsHeaders);
    const htmlBytes = new TextEncoder().encode(html);

    // ── Upload su storage ──────────────────────────────────────────────────
    const filename = `${safeFvPdfStorageSegment(prog.numero)}-${payloadTipo}.html`;
    const path = `${prog.company_id}/${prog.id}/${Date.now()}-${filename}`;
    const { error: errUp } = await supabaseAdmin.storage
      .from("fv-progetti")
      .upload(path, htmlBytes, { contentType: "text/html", upsert: true });
    if (errUp) throw new Error(`Upload HTML fallito: ${errUp.message}`);

    // ── Aggiorna progetto + log ────────────────────────────────────────────
    const fieldUrl =
      payloadTipo === "vendita" ? "pdf_vendita_url" : payloadTipo === "tecnico" ? "pdf_tecnico_url" : "pdf_mobile_url";
    // Il fotovoltaico non impagina al momento della firma: congela la pagina già emessa. Si registra quindi se
    // QUESTA pagina contiene le condizioni, perché fea-richiedi-firma non manda in firma un contratto muto.
    const conCondizioniDentro = template.condizioni_legali_attivo !== false
      && haTesto(testoCondizioni);
    const { error: updateErr } = await supabaseAdmin
      .from("fv_progetti")
      .update({
        [fieldUrl]: path,
        ...(payloadTipo === "vendita" ? { pdf_vendita_con_condizioni: conCondizioniDentro } : {}),
      } as Record<string, unknown>)
      .eq("id", p.progetto_id);
    if (updateErr) throw new Error(`Aggiornamento progetto fallito: ${updateErr.message}`);
    const { error: logErr } = await supabaseAdmin.from("fv_pdf_generation_log").insert({
      progetto_id: p.progetto_id,
      tipo: payloadTipo,
      versione_template: 2,
      storage_url: path,
      size_bytes: htmlBytes.byteLength,
      pages_count: pagesCount,
      duration_ms: Date.now() - t0,
      status: "success",
      created_by: userId,
    });
    if (logErr) console.warn("[fv-genera-pdf v2] log success failed:", logErr.message);

    return jsonResponse(
      {
        url: path,
        size_bytes: htmlBytes.byteLength,
        pages_count: pagesCount,
        duration_ms: Date.now() - t0,
        format: "html",
      },
      200,
      corsHeaders,
    );
  } catch (err) {
    if (err instanceof Response) return err;
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fv-genera-pdf v2] ERROR:", msg);
    try {
      // L'anteprima a destra non lascia tracce: un errore lo vede chi sta scrivendo.
      if (supabaseAdmin && payloadProgettoId && !soloAnteprima) {
        await supabaseAdmin.from("fv_pdf_generation_log").insert({
          progetto_id: payloadProgettoId,
          tipo: payloadTipo,
          versione_template: 2,
          storage_url: null,
          size_bytes: 0,
          pages_count: 0,
          duration_ms: Date.now() - t0,
          status: "error",
          error_message: msg.substring(0, 500),
          created_by: userId,
        });
      }
    } catch {
      /* noop */
    }
    return errorResponse(msg, 500, corsHeaders);
  }
});

// Cointestatario (24/10/2026): ripubblicata col preventivo cointestato.

// 09/11/2026: indirizzo del carattere del piè con la versione (_shared/personalizzazioneDocumenti.ts).
