/**
 * useSerramentoPDF — download/preview PDF cliente del preventivo serramenti.
 *
 * Pattern mutuato da useOrdinePDF: dynamic imports per code-split del vendor
 * @react-pdf/renderer (~740 KB) → caricato solo al click "Scarica PDF".
 *
 * Pre-fetch dati arricchiti prima della generazione:
 *  - Consulente (profiles): nome, foto, ruolo, telefono, email
 *  - Family per ogni serramento del BOM: immagine_url + custom_field_values
 *  - Macrocategorie con mostra_pagina_dedicata_pdf=true
 *  - Macrocategoria field schema (per filtrare i campi show_in_pdf=true)
 *  - Schede delle linee usate (listino_schede_linea): pagine «Il sistema scelto»
 *
 * Il pre-fetch garantisce che il componente PDF abbia tutti i dati pronti
 * (no race condition, no immagini mancanti per signed URL scaduti).
 */
import { generaPdfDocumento } from "@/lib/pdf/generaPdfDocumento";
import { pdfFirmatoPreventivo } from "@/lib/preventivi/pdfFirmatoPreventivo";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getTemplatePdf } from "@/lib/serramenti/api";
import { resolveSrDocumentTemplate } from "@/lib/serramenti/quoteModel";
import { toDataUrl } from "@/lib/serramenti/pdfImageUtils";
import { leggiAnalisiIntervento, SCENARI_ESISTENTI } from "@/lib/serramenti/analisiIntervento";
import { disegniDelPreventivo, type DisegnoPdf, type RigaPerDisegno } from "@/lib/serramenti/disegniPerPdf";
import { blocchiAccesi, fotoDeiBlocchi, fotoDellePagine } from "@/lib/pdf/fotoBlocchi";
import { caricaFotoStudioSr, caricaFotoPianoLavori, type FotoPianoLavoriPdf } from "@/lib/serramenti/fotoPianoLavoriPdf";
import { immaginiCatalogoPdf } from "@/lib/serramenti/immaginiCatalogoPdf";
import { memoriaCatalogoPdf, type MemoriaCatalogo } from "@/lib/serramenti/memoriaCatalogoPdf";
import { immaginePrincipale, type ImmagineCatalogo } from "@/lib/listino/immaginiCatalogo";
import { normalizePdfPagesOrder } from "@/types/serramenti";
import { CAMPI_IMMAGINE_SERRAMENTI, firmaImmagine, firmaImmaginiModello } from "@/lib/storage/immaginiModelloPdf";
import { COLONNE_SCHEDA_LINEA, comeSchedaLinea } from "@/hooks/useSchedeLinea";
import {
  datiTecniciScheda,
  elencoProdotti,
  indiceSchede,
  lineaDellaRiga,
  schedeUsate,
  type RigaConLinea,
} from "@/lib/listino/schedeLinea";
import type {
  SrProgettoDetail, SrTemplatePdfRow,
} from "@/types/serramenti";

// ─── Tipi pre-fetch arricchimento ──────────────────────────────────────────

export interface SerramentoPdfConsulente {
  nome: string;
  ruolo: string | null;
  telefono: string | null;
  email: string | null;
  foto_url: string | null;
}

export interface SerramentoPdfFamilyData {
  id: string;
  nome: string | null;
  descrizione: string | null;
  immagine_url: string | null;
  custom_field_values: Record<string, unknown>;
  macrocategoria_id: string | null;
}

export interface SerramentoPdfMacroField {
  field_key: string;
  field_label: string;
  field_type: string;
  field_unit: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  field_options: any[] | null;
  show_in_pdf: boolean;
  sort_order: number;
}

export interface SerramentoPdfMacroPagina {
  macro_id: string;
  nome: string;
  descrizione_estesa: string;
  immagine_url: string | null;
}

export interface SerramentoPdfSupplierLine {
  id: string;
  nome: string;
  supplier_catalog_id: string | null;
  supplier_nome: string | null;
}

/** Una pagina «Il sistema scelto»: la scheda di una linea usata nel preventivo. */
export interface SerramentoPdfLineaPagina {
  immagini?: ImmagineCatalogo[];
  id: string;
  nome: string;
  /** La tipologia della linea: «Serramenti». */
  tipologia: string | null;
  descrizione: string | null;
  immagine_url: string | null;
  dati: Array<{ etichetta: string; valore: string }>;
  scheda_tecnica_url: string | null;
  scheda_tecnica_nome: string | null;
  /** Dove si usa: «Finestra 1 Anta, Porta Finestra 2 Ante e altri 3». */
  prodotti: string;
}

export interface SerramentoPdfEnriched {
  fotoConfrontoStandard?: string | null;
  fotoStudio?: import("@/lib/serramenti/fotoPianoLavoriPdf").FotoStudioSr;
  fotoPianoLavori?: FotoPianoLavoriPdf | null;
  detail: SrProgettoDetail;
  template?: SrTemplatePdfRow | null;
  company?: {
    name?: string | null;
    ragione_sociale?: string | null;
    indirizzo?: string | null;
    telefono?: string | null;
    email?: string | null;
    partita_iva?: string | null;
    logo_url?: string | null;
    brand_logo_dark_url?: string | null;
    brand_primary_color?: string | null;
    brand_secondary_color?: string | null;
    website?: string | null;
    /** Il voto su Google, Trustpilot… (companies.recensioni_online). */
    recensioni_online?: unknown;
    pec?: string | null;
  } | null;
  consulente: SerramentoPdfConsulente | null;
  familiesById: Record<string, SerramentoPdfFamilyData>;
  /** Schema campi (show_in_pdf=true) per macrocategoria_id. */
  fieldsByMacro: Record<string, SerramentoPdfMacroField[]>;
  /** Pagine dedicate da generare in coda al PDF, ordinate per occorrenza nel BOM. */
  macroPagineDedicate: SerramentoPdfMacroPagina[];
  /** Le schede delle linee usate (PVC Salamander 76…): una pagina ciascuna, nell'ordine del preventivo. */
  lineeDedicate: SerramentoPdfLineaPagina[];
  /** Mappa macrocategoria_id → nome. Renderizzato nel BOM PDF come breadcrumb
   *  davanti al nome articolo: "MACROCATEGORIA · Articolo". */
  macroNomeById: Record<string, string>;
  /** Lookup label Variabili Prodotto: key = "family_id|axis_codice|value_id" ->
   *  { axisLabel: "Profilo", valueLabel: "Square" }. Permette al PDF di
   *  stampare le SCELTE effettive del commerciale (snapshot valori_assi)
   *  invece dei default scheda tecnica della family. */
  axisLabelByKey: Record<
    string,
    { axisLabel: string; valueLabel: string; valueDescrizione?: string | null; axisDefaultLabel?: string | null; valueConElenco?: boolean }
  >;
  /** Lookup linea fornitore: due righe stessa family/misura ma linea diversa
   *  restano distinguibili anche nel PDF cliente. */
  supplierLineById: Record<string, SerramentoPdfSupplierLine>;
  /** Link pubblico stabile per firma/accettazione. */
  publicUrl: string | null;
  /** macro_id da usare come default per i BOM senza family_id e senza
   *  macrocategoria_override_id. Solo se l'azienda ha una macro attiva con
   *  pagina dedicata (o, in subordine, una sola macro attiva). NULL = nessun
   *  fallback. */
  autoFallbackMacroId: string | null;
  /** Se il riquadro del prezzo mostra prezzo pieno e sconto (vedi mostraScontiNelPdf). */
  mostraSconti: boolean;
  /** I disegni delle righe (dentro e fuori, con le quote), per chiave `chiaveDisegno`. Vuoto se nessun articolo ha il disegno. */
  disegni?: Record<string, DisegnoPdf>;
  /** Per i complementi (tapparelle, persiane, zanzariere, cassonetti): la foto del listino e il tipo di disegno del prodotto. */
  accessoriFamilies?: Record<string, { immagine_url: string | null; disegno_tipologia: string | null }>;
}

export interface SerramentoPdfPayload {
  detail: SrProgettoDetail;
  template?: SrTemplatePdfRow | null;
  /**
   * Se true rilegge il template aziendale da Supabase al momento della
   * generazione. Serve per preview/download dal wizard: l'ordine pagine e le
   * impostazioni PDF devono riflettere l'ultimo salvataggio, non la cache
   * React Query aperta magari 5 minuti prima. Le anteprime live del template
   * editor lasciano false per usare il draft non ancora salvato.
   */
  useFreshTemplate?: boolean;
  company?: SerramentoPdfEnriched["company"];
  /**
   * La copia «senza prezzi»: tutto il documento (prodotti, disegni, schede, lavori) senza la pagina economica e
   * senza le pagine da firmare. Per il tecnico, il posatore, o il cliente che deve prima scegliere cosa mettere.
   */
  senzaPrezzi?: boolean;
  /** Senza la data sul documento. */
  senzaData?: boolean;
  /** Senza la pagina finale coi passi numerati. */
  senzaPassi?: boolean;
}

// ─── Helper pre-fetch ──────────────────────────────────────────────────────

/**
 * Lo sconto nell'offerta si vede, tranne dove l'azienda ha spento «Mostra
 * sconti applicati» (Impostazioni → Modelli preventivi e contratti → Prezzo e margini). È la regola del PDF del
 * preventivo generico (generate-quote-pdf: `pdf_mostra_sconti !== false`): chi
 * non ha mai salvato quelle impostazioni lo vede. Prima il PDF serramenti non
 * mostrava mai lo sconto, e chi lo dava non poteva farlo vedere al cliente.
 */
async function mostraScontiNelPdf(companyId: string | null | undefined, memo: MemoriaCatalogo): Promise<boolean> {
  if (!companyId) return true;
  try {
    const { data } = await memo(`impostazioni-preventivo:${companyId}`, async () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from("preventivo_impostazioni")
        .select("pdf_mostra_sconti")
        .eq("company_id", companyId)
        .maybeSingle() as { data: { pdf_mostra_sconti?: boolean | null } | null });
    return data?.pdf_mostra_sconti !== false;
  } catch {
    return true;
  }
}

// M15 · Export pubblico per riuso da SerramentiTemplatePreviewDialog (anteprima
// con dati reali). Alias del helper interno: stesso comportamento, no fork.
export async function enrichForPdfPublic(opts: SerramentoPdfPayload): Promise<SerramentoPdfEnriched> {
  return enrichForPdf(opts);
}

/** Il PDF A4 come file: dal telefono si manda col foglio di condivisione. */
export async function renderSerramentoBlob(opts: SerramentoPdfPayload): Promise<Blob> {
  const p = opts.detail.progetto;
  // La copia senza prezzi è un documento di lavoro: si rifà sempre, anche di un preventivo già firmato.
  if (!opts.senzaPrezzi && !opts.senzaData && !opts.senzaPassi && (p.firmato_il || p.stato === "accettato")) {
    const firmato = await pdfFirmatoPreventivo({ companyId: p.company_id, progettoId: p.id, tipo: "sr" });
    if (firmato) return firmato.blob;
    if (p.firmato_il) throw new Error("La copia firmata non è disponibile. Riprova senza rigenerare il documento.");
  }
  const enriched = await enrichForPdf(opts);
  const [{ SerramentoPDF }, React] = await Promise.all([
    import("@/components/serramenti/SerramentoPDF"),
    import("react"),
  ]);
  return generaPdfDocumento(React.createElement(SerramentoPDF, { ...enriched, senzaPrezzi: opts.senzaPrezzi === true, senzaData: opts.senzaData === true, senzaPassi: opts.senzaPassi === true }));
}

function getPublicAppOrigin(): string {
  // In locale non vogliamo stampare link verso localhost in un PDF consegnato al
  // cliente. Preferiamo env esplicita, poi l'origine reale non-local, poi prod.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const env = (import.meta as any).env ?? {};
  const configured = env.VITE_APP_PUBLIC_URL || env.VITE_PUBLIC_APP_URL || env.VITE_SITE_URL;
  if (typeof configured === "string" && configured.trim()) {
    return configured.trim().replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host && host !== "localhost" && host !== "127.0.0.1") {
      return window.location.origin.replace(/\/+$/, "");
    }
  }
  return "https://app.ediliziaincloud.com";
}

function buildPublicStimaUrl(prog: SrProgettoDetail["progetto"]): string | null {
  if (prog.public_token) return `${getPublicAppOrigin()}/stima/${prog.public_token}`;
  const storedUrl = prog.public_url?.trim();
  if (!storedUrl) return null;
  if (/^https?:\/\//i.test(storedUrl)) return storedUrl;
  return `${getPublicAppOrigin()}${storedUrl.startsWith("/") ? "" : "/"}${storedUrl}`;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(concurrency, 1), items.length) },
    async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        out[idx] = await mapper(items[idx], idx);
      }
    },
  );
  await Promise.all(workers);
  return out;
}

/**
 * Le pagine «Il sistema scelto»: le schede delle linee dei prodotti del
 * preventivo, serramenti e accessori. La linea di una riga è il valore scelto
 * sull'asse Linea, altrimenti la categoria del prodotto. Se qualcosa non si
 * carica, il PDF esce senza queste pagine invece di non uscire.
 */
export async function caricaLineeDedicate(
  companyId: string | null | undefined,
  detail: SrProgettoDetail,
  memo: MemoriaCatalogo = memoriaCatalogoPdf(true),
): Promise<SerramentoPdfLineaPagina[]> {
  if (!companyId) return [];
  const fisiche: SerramentoPdfLineaPagina[] = [];
  const lineeLegacy = new Map<string, string>();
  const righeFornitore = [
    ...detail.serramenti.map(r => ({ id: r.supplier_product_line_id, prodotto: r.tipologia })),
    ...detail.accessori.map(r => ({ id: r.supplier_product_line_id, prodotto: r.descrizione || r.tipo })),
  ].filter(r => !!r.id);
  if (righeFornitore.length) {
    try {
    const idsLinee = [...new Set(righeFornitore.map(r => r.id!))].sort();
    const { data, error } = await memo(`linee-fornitore:${companyId}:${idsLinee.join(",")}`, async () =>
      await supabase.from("supplier_product_lines").select("*").eq("company_id", companyId).in("id", idsLinee));
    const perId = new Map(((data ?? []) as Array<{ id: string; nome: string; materiale: string; immagini?: unknown }>).map(line => [line.id, line]));
    if (!error) for (const id of new Set(righeFornitore.map(r => r.id!))) {
      const line = perId.get(id);
      if (!line) continue;
      if (line.immagini == null || (Array.isArray(line.immagini) && line.immagini.length === 0)) lineeLegacy.set(line.id, line.nome);
      const immagini = await immaginiCatalogoPdf(line.immagini);
      if (!immagini.length) continue;
      fisiche.push({ id: `fornitore:${line.id}`, nome: line.nome, tipologia: null, descrizione: null,
        immagine_url: immaginePrincipale(immagini)?.url ?? null, immagini,
        dati: line.materiale ? [{ etichetta: "Materiale", valore: line.materiale.replaceAll("_", " ") }] : [],
        scheda_tecnica_url: null, scheda_tecnica_nome: null,
        prodotti: elencoProdotti([...new Set(righeFornitore.filter(r => r.id === line.id).map(r => r.prodotto))]),
      });
    }
    } catch (err) { console.warn("Immagini delle linee fornitore non disponibili:", err); }
  }
  const righeBom = [...detail.serramenti, ...detail.accessori].flatMap(r => {
    if (("fornitura_listino" in r && r.fornitura_listino) || !r.family_id || (r.supplier_product_line_id && !lineeLegacy.has(r.supplier_product_line_id))) return [];
    return [{ family_id: r.family_id, valori_assi: r.valori_assi,
      lineaFornitore: r.supplier_product_line_id ? lineeLegacy.get(r.supplier_product_line_id) : null }];
  });
  if (righeBom.length === 0) return fisiche;

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const { data: righeSchede, error } = await memo(`schede-linea:${companyId}`, async () =>
      await db
        .from("listino_schede_linea")
        .select(COLONNE_SCHEDA_LINEA)
        .eq("company_id", companyId) as { data: Record<string, unknown>[] | null; error: unknown });
    if (error) throw error;
    if (!righeSchede?.length) return fisiche;
    const schede = (righeSchede as Record<string, unknown>[]).map(comeSchedaLinea);

    type Famiglia = { id: string; nome: string | null; categoria_id: string | null; macrocategoria_id: string | null };
    type Asse = {
      family_id: string;
      codice: string;
      nome: string | null;
      values: Array<{ id: string; valore: string | null; label: string | null }>;
    };
    const familyIds = [...new Set(righeBom.map((r) => r.family_id))];
    const chiaveFamiglie = [...familyIds].sort().join(",");
    const [{ data: famiglie }, { data: assi }] = await Promise.all([
      memo(`famiglie-linee:${companyId}:${chiaveFamiglie}`, async () =>
        await db.from("article_families").select("id, nome, categoria_id, macrocategoria_id").in("id", familyIds) as { data: Famiglia[] | null }),
      memo(`assi-linee:${companyId}:${chiaveFamiglie}`, async () =>
        await db
          .from("article_family_axes")
          .select("family_id, codice, nome, values:article_family_axis_values(id, valore, label)")
          .in("family_id", familyIds) as { data: Asse[] | null }),
    ]);
    const famigliaPerId = new Map(((famiglie ?? []) as Famiglia[]).map((f) => [f.id, f] as const));
    const assiPerFamiglia = new Map<string, Asse[]>();
    for (const asse of (assi ?? []) as Asse[]) {
      assiPerFamiglia.set(asse.family_id, [...(assiPerFamiglia.get(asse.family_id) ?? []), asse]);
    }

    const categoriaIds = [
      ...new Set([...famigliaPerId.values()].map((f) => f.categoria_id).filter((id): id is string => !!id)),
    ];
    const tipologiaIds = [...new Set(schede.map((s) => s.macrocategoria_id).filter((id): id is string => !!id))];
    const [{ data: categorie }, { data: tipologie }] = await Promise.all([
      categoriaIds.length > 0
        ? memo(`categorie-linee:${companyId}:${[...categoriaIds].sort().join(",")}`, async () =>
            await db.from("listino_categorie").select("id, nome, macrocategoria_id").in("id", categoriaIds) as { data: Array<{ id: string; nome: string; macrocategoria_id: string | null }> | null })
        : Promise.resolve({ data: [] as Array<{ id: string; nome: string; macrocategoria_id: string | null }> }),
      tipologiaIds.length > 0
        ? memo(`tipologie-linee:${companyId}:${[...tipologiaIds].sort().join(",")}`, async () =>
            await db.from("listino_macrocategorie").select("id, nome").in("id", tipologiaIds) as { data: Array<{ id: string; nome: string }> | null })
        : Promise.resolve({ data: [] as Array<{ id: string; nome: string }> }),
    ]);
    const categoriaPerId = new Map(
      ((categorie ?? []) as Array<{ id: string; nome: string; macrocategoria_id: string | null }>).map(
        (c) => [c.id, c] as const,
      ),
    );
    const nomeTipologia = new Map(
      ((tipologie ?? []) as Array<{ id: string; nome: string }>).map((m) => [m.id, m.nome] as const),
    );

    const righe: RigaConLinea[] = righeBom.map((r) => {
      const famiglia = famigliaPerId.get(r.family_id);
      const categoria = famiglia?.categoria_id ? categoriaPerId.get(famiglia.categoria_id) : undefined;
      return {
        macrocategoriaId: famiglia?.macrocategoria_id ?? categoria?.macrocategoria_id ?? null,
        linea: r.lineaFornitore ?? lineaDellaRiga({
          assi: assiPerFamiglia.get(r.family_id),
          valoriAssi: r.valori_assi,
          categoria: categoria?.nome,
        }),
        prodotto: famiglia?.nome ?? null,
      };
    });

    const logiche = await mapWithConcurrency(schedeUsate(righe, indiceSchede(schede)), 3, async ({ scheda, prodotti }) => {
      const immagini = await immaginiCatalogoPdf(scheda.immagini, scheda.immagine_url);
      return {
      id: scheda.id,
      nome: scheda.nome,
      tipologia: scheda.macrocategoria_id ? (nomeTipologia.get(scheda.macrocategoria_id) ?? null) : null,
      descrizione: scheda.descrizione,
      // Foto già dentro il PDF: react-pdf non legge il webp e inciampa negli URL lunghi.
      immagine_url: immaginePrincipale(immagini)?.url ?? null,
      immagini,
      dati: datiTecniciScheda(scheda).map(({ etichetta, valore }) => ({ etichetta, valore })),
      scheda_tecnica_url: scheda.scheda_tecnica_url,
      scheda_tecnica_nome: scheda.scheda_tecnica_nome,
      prodotti: elencoProdotti(prodotti),
    }; });
    return [...fisiche, ...logiche];
  } catch (err) {
    console.error("Schede delle linee non caricate per il PDF:", err);
    return fisiche;
  }
}

async function enrichForPdf(opts: SerramentoPdfPayload): Promise<SerramentoPdfEnriched> {
  const { detail } = opts;
  // Il documento vero («Scarica», «Invia al cliente») rilegge sempre il listino;
  // l'anteprima a lato riusa per un minuto quello che ha appena letto.
  const memo = memoriaCatalogoPdf(opts.useFreshTemplate === true);
  // Il modello dell'azienda del preventivo: senza filtro il super admin (che
  // vede tutte le righe) riceveva null e il PDF usciva con i testi di serie.
  const templateSalvato = await resolveSrDocumentTemplate(detail.progetto, opts.template, opts.useFreshTemplate, getTemplatePdf) as SrTemplatePdfRow | null;
  // Le immagini del modello sono percorsi nel bucket privato: si firmano qui,
  // per il tempo della generazione. Anche il logo dato come logo dell'azienda,
  // che nell'anteprima dell'editor è quello del modello.
  const [template, logoAzienda] = await Promise.all([
    firmaImmaginiModello(templateSalvato, CAMPI_IMMAGINE_SERRAMENTI),
    firmaImmagine(opts.company?.logo_url),
  ]);
  const company = opts.company ? { ...opts.company, logo_url: logoAzienda } : null;
  const prog = detail.progetto;
  const companyId = prog.company_id;

  // 1. Consulente (profiles). Strategia in cascata:
  //    a) Se prog.consulente_id è settato → usa quello
  //    b) Altrimenti (progetti vecchi/import) → l'utente loggato, se lavora
  //       nell'azienda del preventivo
  //    Così il PDF mostra SEMPRE un consulente reale, mai il nome azienda.
  let consulente: SerramentoPdfConsulente | null = null;
  let consulenteId = prog.consulente_id ?? null;
  const daUtenteCollegato = !consulenteId;
  if (!consulenteId) {
    const { data: { user } } = await supabase.auth.getUser();
    consulenteId = user?.id ?? null;
  }
  if (consulenteId) {

    const { data } = await memo(`consulente:${consulenteId}`, async () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from("profiles")
        .select("first_name, last_name, email, phone, avatar_url, company_id")
        .eq("id", consulenteId)
        .maybeSingle() as { data: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; avatar_url?: string | null; company_id?: string | null } | null });
    // Chi scarica fa da consulente solo se lavora nell'azienda del preventivo: un
    // super admin entrato per assistenza finiva nel PDF del cliente coi suoi recapiti.
    if (data && !(daUtenteCollegato && data.company_id !== companyId)) {
      consulente = {
        nome: [data.first_name, data.last_name].filter(Boolean).join(" ") || "Consulente tecnico",
        ruolo: "Consulente tecnico",
        telefono: data.phone ?? null,
        email: data.email ?? null,
        foto_url: data.avatar_url ?? null,
      };
    }
  }

  // 2. Family per ogni serramento (immagine + custom_field_values)
  const familyIds = Array.from(new Set(
    detail.serramenti.map((s) => s.family_id).filter((v): v is string => !!v),
  ));
  const familiesById: Record<string, SerramentoPdfFamilyData> = {};
  const categoriaToMacro: Record<string, string> = {};
  const tipologiaDisegno: Record<string, string | null> = {};
  if (familyIds.length > 0) {

    const { data: famRows } = await memo(`prodotti:${companyId}:${[...familyIds].sort().join(",")}`, async () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from("article_families")
        .select("id, nome, descrizione, immagine_url, custom_field_values, categoria_id, macrocategoria_id, disegno_tipologia")
        .in("id", familyIds) as { data: unknown[] | null });
    ((famRows ?? []) as Array<{
      id: string;
      nome: string | null;
      descrizione: string | null;
      immagine_url: string | null;
      custom_field_values: Record<string, unknown> | null;
      categoria_id: string | null;
      macrocategoria_id: string | null;
      disegno_tipologia: string | null;
    }>)
      .forEach((f) => {
        tipologiaDisegno[f.id] = f.disegno_tipologia ?? null;
        familiesById[f.id] = {
          id: f.id,
          nome: f.nome,
          descrizione: f.descrizione,
          immagine_url: f.immagine_url,
          custom_field_values: f.custom_field_values ?? {},
          macrocategoria_id: f.macrocategoria_id ?? null,
        };
      });

    // 3. Categorie → macrocategorie
    const categoriaIds = Array.from(new Set(
      ((famRows ?? []) as Array<{ categoria_id: string | null }>)
        .map((f) => f.categoria_id).filter((v): v is string => !!v),
    ));
    if (categoriaIds.length > 0) {

      const { data: catRows } = await memo(`categorie:${companyId}:${[...categoriaIds].sort().join(",")}`, async () =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase as any)
          .from("listino_categorie")
          .select("id, macrocategoria_id")
          .in("id", categoriaIds) as { data: Array<{ id: string; macrocategoria_id: string | null }> | null });
      ((catRows ?? []) as Array<{ id: string; macrocategoria_id: string | null }>).forEach((c) => {
        if (c.macrocategoria_id) categoriaToMacro[c.id] = c.macrocategoria_id;
      });
      // Backfill macrocategoria_id nei familiesById
      ((famRows ?? []) as Array<{ id: string; categoria_id: string | null }>).forEach((f) => {
        if (f.categoria_id && familiesById[f.id] && !familiesById[f.id].macrocategoria_id) {
          familiesById[f.id].macrocategoria_id = categoriaToMacro[f.categoria_id] ?? null;
        }
      });
    }
  }

  // 4. Schema campi scheda tecnica per macrocategorie coinvolte
  const macroIdsCoinvolte = Array.from(new Set(
    Object.values(familiesById)
      .map((f) => f.macrocategoria_id)
      .filter((v): v is string => !!v),
  ));
  const fieldsByMacro: Record<string, SerramentoPdfMacroField[]> = {};
  if (macroIdsCoinvolte.length > 0) {

    const { data: fieldRows } = await memo(`campi-scheda:${companyId}:${[...macroIdsCoinvolte].sort().join(",")}`, async () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from("listino_macrocategoria_fields")
        .select("macrocategoria_id, field_key, field_label, field_type, field_unit, field_options, show_in_pdf, sort_order")
        .in("macrocategoria_id", macroIdsCoinvolte)
        .eq("show_in_pdf", true)
        .order("sort_order", { ascending: true }) as { data: unknown[] | null });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ((fieldRows ?? []) as any[]).forEach((f) => {
      const arr = fieldsByMacro[f.macrocategoria_id] ?? [];
      arr.push(f);
      fieldsByMacro[f.macrocategoria_id] = arr;
    });
  }

  // 4.bis Lookup label assi (Variabili Prodotto): le righe BOM hanno
  // `valori_assi: { axis_codice -> value_id }`. Per stampare nel PDF
  // "Profilo: Square (+8%)" servono le label di axis e value.
  // Fetch batch di article_family_axes + values per tutte le family
  // referenziate dal BOM.
  // Anche gli accessori: la tapparella motorizzata o antracite si scrive nel PDF
  // come il colore della finestra, e prima le loro scelte non si leggevano.
  const famiglieConVarianti = Array.from(new Set([
    ...familyIds,
    ...detail.accessori.map((a) => a.family_id).filter((v): v is string => !!v),
  ]));
  // Anche la descrizione del valore (è un dato tecnico: «Uw ≤ 1,3» sul doppio
  // vetro) e il valore di serie dell'asse (l'interno bianco della pellicola su
  // un lato): il PDF li usa per scrivere la posizione come la descrive il titolare.
  const axisLabelByKey: Record<
    string,
    { axisLabel: string; valueLabel: string; valueDescrizione?: string | null; axisDefaultLabel?: string | null; valueConElenco?: boolean }
  > = {};
  if (famiglieConVarianti.length > 0) {

    const { data: axisRows } = await memo(`variabili:${companyId}:${[...famiglieConVarianti].sort().join(",")}`, async () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from("article_family_axes")
        .select("id, family_id, codice, nome, values:article_family_axis_values(id, valore, label, descrizione, is_default, opzioni)")
        .in("family_id", famiglieConVarianti) as { data: unknown[] | null });
    // Lookup: key = "family_id|axis_codice|value_id"
    ((axisRows ?? []) as Array<{
      family_id: string; codice: string; nome: string;
      values: Array<{ id: string; valore: string; label: string; descrizione: string | null; is_default: boolean | null; opzioni: unknown }>;
    }>).forEach((a) => {
      const diSerie = (a.values ?? []).find((v) => v.is_default);
      (a.values ?? []).forEach((v) => {
        axisLabelByKey[`${a.family_id}|${a.codice}|${v.id}`] = {
          axisLabel: a.nome,
          valueLabel: v.label || v.valore,
          valueDescrizione: v.descrizione ?? null,
          axisDefaultLabel: diSerie ? diSerie.label || diSerie.valore : null,
          // Una fascia con l'elenco dei colori: senza colore scelto, il PDF scrive «da scegliere».
          valueConElenco: Array.isArray(v.opzioni) && v.opzioni.some((o) => typeof o === "string" && o.trim() !== ""),
        };
      });
    });
  }

  // 4.ter Lookup linee fornitore usate nel BOM (serramenti + accessori).
  const supplierLineIds = Array.from(new Set([
    ...detail.serramenti.map((s) => s.supplier_product_line_id),
    ...detail.accessori.map((a) => a.supplier_product_line_id),
  ].filter((v): v is string => !!v)));
  const supplierLineById: Record<string, SerramentoPdfSupplierLine> = {};
  if (supplierLineIds.length > 0) {

    const { data: lineRows } = await memo(`linee:${companyId}:${[...supplierLineIds].sort().join(",")}`, async () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from("supplier_product_lines")
        .select("id, nome, supplier_catalog_id")
        .in("id", supplierLineIds) as { data: Array<{ id: string; nome: string; supplier_catalog_id: string | null }> | null });
    const catalogIds = Array.from(new Set(
      ((lineRows ?? []) as Array<{ supplier_catalog_id: string | null }>)
        .map((l) => l.supplier_catalog_id)
        .filter((v): v is string => !!v),
    ));
    const catalogNomeById: Record<string, string> = {};
    if (catalogIds.length > 0) {

      const { data: catalogRows } = await memo(`cataloghi:${companyId}:${[...catalogIds].sort().join(",")}`, async () =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase as any)
          .from("supplier_catalogs")
          .select("id, nome")
          .in("id", catalogIds) as { data: Array<{ id: string; nome: string }> | null });
      ((catalogRows ?? []) as Array<{ id: string; nome: string }>).forEach((c) => {
        catalogNomeById[c.id] = c.nome;
      });
    }
    ((lineRows ?? []) as Array<{ id: string; nome: string; supplier_catalog_id: string | null }>).forEach((l) => {
      supplierLineById[l.id] = {
        id: l.id,
        nome: l.nome,
        supplier_catalog_id: l.supplier_catalog_id,
        supplier_nome: l.supplier_catalog_id ? (catalogNomeById[l.supplier_catalog_id] ?? null) : null,
      };
    });
  }

  // 5. Macrocategorie coinvolte: fetch unico per
  //    (a) fallback immagine prodotto nella tabella composizione (BOM)
  //    (b) pagine dedicate (solo quelle con mostra_pagina_dedicata_pdf=true)
  //
  // Sorgenti macro_id per serramento (in ordine di priorità):
  //   1. family.categoria.macrocategoria_id (BOM da listino)
  //   2. macrocategoria_override_id (BOM manuale con scelta esplicita)
  //   3. AUTO-FALLBACK: se ci sono serramenti senza famiglia e senza override,
  //      ma esiste UNA SOLA macrocategoria attiva del verticale "serramentista"
  //      con mostra_pagina_dedicata_pdf=true, la usiamo come default → l'admin
  //      che configura una sola linea prodotto (es. INFISSI WND) non deve
  //      cliccare nulla su ogni serramento manuale.
  const macroIdsBomOrdine: string[] = [];
  const seen = new Set<string>();
  let hasUnassignedSerramento = false;
  for (const s of detail.serramenti) {
    let macroId: string | null = null;
    if (s.family_id) {
      macroId = familiesById[s.family_id]?.macrocategoria_id ?? null;
    }
    if (!macroId && s.macrocategoria_override_id) {
      macroId = s.macrocategoria_override_id;
    }
    if (macroId && !seen.has(macroId)) {
      seen.add(macroId);
      macroIdsBomOrdine.push(macroId);
    } else if (!macroId) {
      hasUnassignedSerramento = true;
    }
  }

  // Fallback automatico: cerca macro candidate per serramenti senza assegnazione
  let autoFallbackMacroId: string | null = null;
  if (hasUnassignedSerramento && companyId) {

    const { data: candidateMacros } = await memo(`tipologie-attive:${companyId}`, async () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from("listino_macrocategorie")
        .select("id, mostra_pagina_dedicata_pdf, attivo")
        .eq("company_id", companyId)
        .eq("attivo", true)
        .order("sort_order", { ascending: true }) as { data: Array<{ id: string; mostra_pagina_dedicata_pdf: boolean | null; attivo: boolean }> | null });
    const candidates = (candidateMacros ?? []) as Array<{
      id: string; mostra_pagina_dedicata_pdf: boolean | null; attivo: boolean;
    }>;
    // Preferenza: macro con pagina dedicata attiva → quella che l'admin ha
    // esplicitamente preparato per il PDF. Altrimenti la prima attiva.
    const withDedicata = candidates.find((c) => c.mostra_pagina_dedicata_pdf);
    autoFallbackMacroId = withDedicata?.id ?? candidates[0]?.id ?? null;
    if (autoFallbackMacroId && !seen.has(autoFallbackMacroId)) {
      seen.add(autoFallbackMacroId);
      macroIdsBomOrdine.push(autoFallbackMacroId);
    }
  }

  const macroNomeById: Record<string, string> = {};
  let macroPagineDedicate: SerramentoPdfMacroPagina[] = [];
  if (macroIdsBomOrdine.length > 0) {

    const { data: macroRows } = await memo(`tipologie:${companyId}:${[...macroIdsBomOrdine].sort().join(",")}`, async () =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from("listino_macrocategorie")
        .select("id, nome, descrizione, descrizione_estesa, immagine_url, mostra_pagina_dedicata_pdf")
        .in("id", macroIdsBomOrdine) as { data: unknown[] | null });
    const macroMap = new Map<string, SerramentoPdfMacroPagina>();
    ((macroRows ?? []) as Array<{
      id: string; nome: string; descrizione: string | null;
      descrizione_estesa: string | null; immagine_url: string | null;
      mostra_pagina_dedicata_pdf: boolean | null;
    }>).forEach((m) => {
      // Nome macro: per breadcrumb "MACROCATEGORIA · Articolo" nella
      // composizione del PDF preventivo cliente.
      macroNomeById[m.id] = m.nome;
      // Pagina dedicata solo se flag + descrizione presente
      if (!m.mostra_pagina_dedicata_pdf) return;
      const desc = (m.descrizione_estesa ?? m.descrizione ?? "").trim();
      if (!desc) return;
      macroMap.set(m.id, {
        macro_id: m.id,
        nome: m.nome,
        descrizione_estesa: desc,
        immagine_url: m.immagine_url,
      });
    });
    macroPagineDedicate = macroIdsBomOrdine
      .filter((id) => macroMap.has(id))
      .map((id) => macroMap.get(id)!);
  }

  // 6. Pre-fetch in parallelo delle immagini critiche → data URL.
  //    react-pdf ha problemi a caricare alcuni signed URL Supabase grandi
  //    durante la generazione; pre-caricandole ora come base64 le iniettiamo
  //    inline nel PDF e non dipendiamo da una fetch nel renderer.
  //    Best-effort: in caso di errore l'URL originale resta inalterato.
  const publicUrl = buildPublicStimaUrl(prog);
  const [
    inlinedLogo,
    inlinedChiSiamoFoto,
    inlinedConsulenteFoto,
    inlinedCoverImage,
    lineeDedicate,
    mostraSconti,
    fotoStudio,
    fotoPianoLavori,
    fotoBlocchi,
    fotoPagine,
  ] = await Promise.all([
    toDataUrl(template?.logo_url ?? company?.logo_url ?? null),
    toDataUrl(template?.chi_siamo_foto_url ?? null),
    toDataUrl(consulente?.foto_url ?? null),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    toDataUrl((template as any)?.pdf_cover_image_url ?? null),
    caricaLineeDedicate(companyId, detail, memo),
    mostraScontiNelPdf(companyId, memo),
    // Le foto dei blocchi accesi (come è fatto un serramento, protezione…).
    caricaFotoStudioSr(template),
    caricaFotoPianoLavori(template),
    fotoDeiBlocchi("serramenti", template?.pdf_blocchi, blocchiAccesi(normalizePdfPagesOrder(template?.pdf_pages_order ?? null))),
    fotoDellePagine("serramenti", template?.pdf_blocchi, ["confronto", "cta", "proposta", "allegato", "dettagli", "investimento"]),
  ]);

  // Applica i data URL pre-caricati ai rispettivi oggetti
  const inlinedTemplate = template ? {
    ...template,
    logo_url: inlinedLogo ?? template.logo_url,
    chi_siamo_foto_url: inlinedChiSiamoFoto ?? template.chi_siamo_foto_url,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pdf_cover_image_url: inlinedCoverImage ?? (template as any).pdf_cover_image_url,
    // Non è un campo del modello: le foto dei blocchi già convertite (le legge SerramentoPDF).
    pdf_blocchi_foto: fotoBlocchi,
    pdf_pagine_foto: fotoPagine,
  } : null;
  const inlinedCompany = company ? {
    ...company,
    logo_url: inlinedLogo ?? company.logo_url,
  } : null;
  const inlinedConsulente = consulente ? {
    ...consulente,
    foto_url: inlinedConsulenteFoto ?? consulente.foto_url,
  } : null;
  const familyIdsArr = Object.keys(familiesById);
  const inlinedFamilyImages = await mapWithConcurrency(
    familyIdsArr,
    4,
    async (fid) => toDataUrl(familiesById[fid].immagine_url),
  );
  const inlinedFamilies: Record<string, SerramentoPdfFamilyData> = {};
  familyIdsArr.forEach((fid, idx) => {
    inlinedFamilies[fid] = {
      ...familiesById[fid],
      immagine_url: inlinedFamilyImages[idx] ?? familiesById[fid].immagine_url,
    };
  });

  // Pre-fetch macro pagine dedicate hero images
  const inlinedMacroPagine = await mapWithConcurrency(
    macroPagineDedicate,
    3,
    async (mp) => ({
      ...mp,
      immagine_url: (await toDataUrl(mp.immagine_url)) ?? mp.immagine_url,
    }),
  );
  // I complementi: foto del listino (scritta nel PDF come immagine incorporata) e, per le persiane, il disegno.
  const accessoriFamilies: Record<string, { immagine_url: string | null; disegno_tipologia: string | null }> = {};
  const idAccessori = Array.from(new Set(detail.accessori.map((a) => a.family_id).filter((v): v is string => !!v)));
  if (idAccessori.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: righeAcc } = await (supabase as any).from("article_families").select("id, immagine_url, disegno_tipologia").in("id", idAccessori);
    const acc = (righeAcc ?? []) as Array<{ id: string; immagine_url: string | null; disegno_tipologia: string | null }>;
    const immagini = await mapWithConcurrency(acc, 4, async (f) => toDataUrl(f.immagine_url));
    acc.forEach((f, i) => {
      accessoriFamilies[f.id] = { immagine_url: immagini[i] ?? f.immagine_url, disegno_tipologia: f.disegno_tipologia };
      if (f.disegno_tipologia && !(f.id in tipologiaDisegno)) tipologiaDisegno[f.id] = f.disegno_tipologia;
    });
  }
  const righeAccessoriPerDisegno: RigaPerDisegno[] = detail.accessori
    .filter((a) => a.family_id && accessoriFamilies[a.family_id]?.disegno_tipologia && a.larghezza_mm && a.altezza_mm)
    .map((a): RigaPerDisegno => ({
      family_id: a.family_id ?? null,
      larghezza_mm: a.larghezza_mm ?? null,
      altezza_mm: a.altezza_mm ?? null,
      valori_assi: (a.valori_assi ?? null) as Record<string, string> | null,
      disegno_config: null,
      scelte_assi: (a.scelte_assi ?? null) as Record<string, string> | null,
      colore_interno: null,
      colore_esterno: null,
    }));
  const disegni = Object.values(tipologiaDisegno).some(Boolean) || detail.serramenti.some((r) => r.disegno_config)
    ? await disegniDelPreventivo(
        [...detail.serramenti.map((r) => ({
          family_id: r.family_id ?? null,
          larghezza_mm: r.larghezza_mm ?? null,
          altezza_mm: r.altezza_mm ?? null,
          valori_assi: (r.valori_assi ?? null) as Record<string, string> | null,
          disegno_config: r.disegno_config ?? null,
          scelte_assi: (r.scelte_assi ?? null) as Record<string, string> | null,
          colore_interno: r.colore_interno ?? null,
          colore_esterno: r.colore_esterno ?? null,
        })), ...righeAccessoriPerDisegno],
        tipologiaDisegno,
        axisLabelByKey,
      )
    : {};
  return {
    detail,
    fotoConfrontoStandard: await toDataUrl(SCENARI_ESISTENTI[leggiAnalisiIntervento(prog.analisi_intervento)?.esistente ?? "altro"].immagine),
    disegni,
    fotoStudio,
    fotoPianoLavori,
    accessoriFamilies,
    template: inlinedTemplate,
    company: inlinedCompany,
    consulente: inlinedConsulente,
    familiesById: inlinedFamilies,
    fieldsByMacro,
    macroPagineDedicate: inlinedMacroPagine,
    lineeDedicate,
    macroNomeById,
    axisLabelByKey,
    supplierLineById,
    publicUrl,
    autoFallbackMacroId,
    mostraSconti,
  };
}

// ─── Hook ──────────────────────────────────────────────────────────────────

export function useSerramentoPDF() {
  const [isGenerating, setIsGenerating] = useState(false);

  const downloadPDF = async (opts: SerramentoPdfPayload): Promise<{ ok: boolean }> => {
    setIsGenerating(true);
    try {
      const blob = await renderSerramentoBlob(opts);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const filename = `Preventivo-${opts.detail.progetto.code ?? "stima"}-${
        [opts.detail.progetto.cliente_nome, opts.detail.progetto.cliente_cognome].filter(Boolean).join("_") || "cliente"
      }${opts.senzaPrezzi ? "-senza-prezzi" : ""}.pdf`;
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Alcuni browser (Safari/Chrome con download manager lento) leggono il
      // blob dopo il click async: revoca immediata = download talvolta vuoto.
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast.success("PDF scaricato", { description: filename });
      return { ok: true };
    } catch (err) {
      console.error("Errore generazione PDF serramenti:", err);
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore nella generazione del PDF", { description: msg });
      return { ok: false };
    } finally {
      setIsGenerating(false);
    }
  };

  const previewPDF = async (opts: SerramentoPdfPayload): Promise<void> => {
    setIsGenerating(true);
    try {
      const blob = await renderSerramentoBlob(opts);
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank");
      // Cleanup blob URL: schedulato a 60s (sufficiente perche' il tab
      // appena aperto abbia caricato il blob). Prima il blob restava in
      // memoria fino al reload pagina -> memory leak ~1 MB per anteprima.
      const revoke = () => { try { URL.revokeObjectURL(url); } catch { /* noop */ } };
      window.setTimeout(revoke, 60_000);
      if (!win) {
        toast.success("PDF generato", {
          description: "Apertura bloccata dal browser.",
          action: { label: "Apri", onClick: () => window.open(url, "_blank") },
          duration: 10000,
        });
      }
    } catch (err) {
      console.error("Errore preview PDF serramenti:", err);
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore nella generazione del PDF", { description: msg });
    } finally {
      setIsGenerating(false);
    }
  };

  return { downloadPDF, previewPDF, isGenerating };
}
