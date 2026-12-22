import { generaPdfDocumento } from "@/lib/pdf/generaPdfDocumento";
import { createPdfPreviewUrl } from "@/lib/pdfPreviewSource";
/**
 * useElettricoPDF — download/preview del PDF cliente del preventivo
 * Elettrico (Task 21).
 *
 * Pattern mutuato ESATTAMENTE da `useSerramentoPDF`:
 *  - dynamic import per code-split del vendor @react-pdf/renderer (~740 KB):
 *    caricato SOLO al click "Scarica/Anteprima PDF", non nel bundle del wizard.
 *  - pre-fetch/arricchimento dati PRIMA della generazione (template fresco,
 *    company, computo raggruppato per capitolo, immagini inlinate come data URL)
 *    così il componente PDF non dipende da fetch interne né da signed URL
 *    scaduti durante il render.
 *  - try/catch con toast di errore + flag `isGenerating`. ⚠️ ANTI-FAIL-SILENZIOSO:
 *    qualunque errore (dati vuoti, render fallito, popup bloccato) produce un
 *    messaggio chiaro all'utente; non "non succede nulla".
 *
 * Le immagini del modello (logo, copertina, chi siamo) stanno nel bucket pubblico
 * `company-photo-library`; foto e allegati del progetto nel bucket privato
 * `progetti-media`, e si firmano qui prima dell'uso. Tutte si inlineano a data URL
 * via `toDataUrl` perché react-pdf supporta solo JPG/PNG e alcune foto possono
 * essere WEBP: la conversione canvas le rende sicure per il renderer.
 */
import { templateDelPreventivo } from "@/lib/moduli/modelloPreventivo";
import { useState, type ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getEleTemplatePdf } from "@/hooks/useElettricoProgetto";
import { toDataUrl } from "@/lib/serramenti/pdfImageUtils";
import { inlineImmaginiVoci } from "@/lib/moduli/immaginiVociComputo";
import { immaginiDelModello } from "@/components/preventivi/pdf/immaginiDocumento";
import { eRiferimentoNudo, linkFileRiservati } from "@/lib/storage/fileRiservati";
import { calcTotaliComputo, type ComputoRigaInput } from "@/lib/elettrico/calcoli";
import { calcDetraibile } from "@/lib/preventivi/incentivi";
import { BLOCCHI, RIEMPIMENTI_EDILI, leggiBlocco, leggiFotoPagina } from "../../supabase/functions/_shared/blocchiPreventivo";
import { IVA_PREDEFINITA_PCT } from "@/lib/preventivi/ivaPredefinita";
import type {
  EleProgetto, EleComputoVoce, EleProgettoMedia, EleTemplatePdf,
} from "@/types/elettrico";

// ─── Tipi pre-fetch arricchimento ───────────────────────────────────────────

export interface ElePdfCompany {
  name?: string | null;
  ragione_sociale?: string | null;
  indirizzo?: string | null;
  telefono?: string | null;
  email?: string | null;
  partita_iva?: string | null;
  website?: string | null;
  logo_url?: string | null;
  /** Kit del marchio (Brand & Azienda): colore e logo chiaro per i fondi scuri. */
  colore_marca?: string | null;
  colore_secondario?: string | null;
  logo_chiaro_url?: string | null;
}

/** Un capitolo del computo con le sue voci e il subtotale (LORDO, pre sconto globale). */
export interface ElePdfCapitolo {
  nome: string;
  voci: EleComputoVoce[];
  subtotale: number;
  costo: number;
}

/** Totali economici complessivi pronti per la stampa. */
export interface ElePdfTotali {
  imponibileLordo: number;
  scontoEur: number;
  imponibile: number;
  iva: number;
  ivaPct: number;
  totale: number;
  scontoPct: number;
  detrazionePct: number;
  detrazioneEur: number;
  costoTot: number;
  /** null: costi incompleti, il margine non si può dire (05/10/2026). */
  margineEur: number | null;
  marginePct: number | null;
  /** Il prezzo pieno è quello scritto a mano: il documento non mostra gli importi delle righe. */
  prezzoManuale?: boolean;
}

export interface ElePdfEnriched {
  progetto: EleProgetto;
  template: EleTemplatePdf;
  company: ElePdfCompany | null;
  capitoli: ElePdfCapitolo[];
  totali: ElePdfTotali;
  media: EleProgettoMedia[];
  computoOptions: ElePdfComputoOptions;
}

/** Opzioni di visualizzazione del computo nel PDF — scelte PER PREVENTIVO
 *  (nel preventivatore, step PDF), NON a livello di template. */
export interface ElePdfComputoOptions {
  /** dettagliato = ogni voce; sintetico = solo capitoli+totale; corpo = solo totale. */
  livello: "dettagliato" | "sintetico" | "corpo";
  mostraPrezzi: boolean;
  mostraQta: boolean;
  mostraSubtotali: boolean;
}
export const DEFAULT_COMPUTO_OPTIONS: ElePdfComputoOptions = {
  livello: "dettagliato",
  mostraPrezzi: true,
  mostraQta: true,
  mostraSubtotali: true,
};

export interface ElePdfPayload {
  /** Local module previews never read company reviews or sign storage URLs. */
  localOnly?: boolean;
  progetto: EleProgetto;
  computo: EleComputoVoce[];
  media: EleProgettoMedia[];
  /** Se passato si riusa, altrimenti viene riletto fresco da Supabase. */
  template?: EleTemplatePdf | null;
  company?: ElePdfCompany | null;
  /** Come mostrare il computo nel PDF (default: dettagliato, tutto visibile). */
  pdfOptions?: ElePdfComputoOptions;
}

// ─── Helper concurrency (clone leggero da useSerramentoPDF) ──────────────────
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(concurrency, 1), Math.max(items.length, 1)) },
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

/** Same production image schema, without online company/review/storage reads. */
async function localModuleImages(template: EleTemplatePdf): Promise<Record<string, unknown>> {
  const raw = template as unknown as Record<string, unknown>;
  const text = (v: unknown) => typeof v === "string" && v ? v : null;
  const cover = await toDataUrl(text(raw.pdf_cover_image_url) ?? template.cover_image_url);
  const coverLogo = await toDataUrl(text(raw.pdf_cover_logo_url) ?? template.cover_logo_url);
  const blocks = await Promise.all(BLOCCHI.map(async ({ chiave }) => {
    const photos = leggiBlocco(chiave, "elettrico", template.pdf_blocchi).foto.slice(0, 2);
    const ready = await Promise.all(photos.map(async url => ({ src: await toDataUrl(url), diSerie: url.startsWith("/") })));
    return [chiave, ready.filter(f => f.src)] as const;
  }));
  const pages = await Promise.all([...Object.values(RIEMPIMENTI_EDILI), "chiusura" as const].map(async key => [
    key, await toDataUrl(leggiFotoPagina(key, "elettrico", template.pdf_blocchi)),
  ] as const));
  const gallery = await Promise.all((template.gallery_lavori ?? []).map(async photo => ({ ...photo, url: await toDataUrl(photo.url) })));
  const freePages = await Promise.all((template.pdf_pagine_libere ?? []).map(async page => ({ ...page, fotoUrl: await toDataUrl(page.fotoUrl ?? null) })));
  return {
    cover_image_url: cover, pdf_cover_image_url: cover, cover_logo_url: coverLogo, pdf_cover_logo_url: coverLogo,
    pdf_blocchi_foto: Object.fromEntries(blocks), pdf_pagine_foto: Object.fromEntries(pages),
    gallery_lavori: gallery.filter(photo => photo.url), pdf_pagine_libere: freePages,
    pdf_voti_online: [], logo_chiaro_url: null,
  };
}

// ─── Enrich ──────────────────────────────────────────────────────────────────
export async function enrichElettricoPdf(opts: ElePdfPayload): Promise<ElePdfEnriched> {
  const { progetto, media } = opts;
  // I prodotti del listino portano la loro foto: nel PDF entra come immagine incorporata (mai un link da scaricare).
  const computo = await inlineImmaginiVoci(opts.computo);
  const companyId = progetto.company_id;

  // 1) Template: fresco da DB se non passato (riflette l'ultimo salvataggio).
  if (opts.localOnly && !opts.template) throw new Error("Il modello locale deve essere passato all'anteprima.");
  // Il modello dell'intervento congelato nel preventivo, se c'è (lib/moduli/modelloPreventivo).
  const template = await templateDelPreventivo("elettrico", progetto, opts.template, getEleTemplatePdf, { soloLocale: opts.localOnly });

  // 2) Company (anagrafica per intestazione/contatti). Best-effort.
  let company: ElePdfCompany | null = opts.company ?? null;
  if (!opts.localOnly && !company && companyId) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (supabase as any)
      .from("companies")
      .select("name, business_name, legal_address, legal_city, legal_postal_code, legal_province, phone, email, vat_number, website, logo_url, brand_primary_color, brand_secondary_color, brand_logo_dark_url")
      .eq("id", companyId)
      .maybeSingle();
    if (data) {
      const indirizzo = [
        data.legal_address,
        [data.legal_postal_code, data.legal_city].filter(Boolean).join(" "),
        data.legal_province,
      ].filter(Boolean).join(", ");
      company = {
        name: data.name,
        ragione_sociale: data.business_name ?? data.name,
        indirizzo: indirizzo || null,
        telefono: data.phone,
        email: data.email,
        partita_iva: data.vat_number,
        website: data.website,
        logo_url: data.logo_url,
        colore_marca: data.brand_primary_color ?? null,
        colore_secondario: data.brand_secondary_color ?? null,
        logo_chiaro_url: data.brand_logo_dark_url ?? null,
      };
    }
  }

  // 3) Raggruppa il computo per capitolo (ordine stabile: prima occorrenza).
  const capMap = new Map<string, ElePdfCapitolo>();
  const order: string[] = [];
  for (const v of [...computo].sort((a, b) => (a.ordine ?? 0) - (b.ordine ?? 0))) {
    const nome = v.capitolo_nome?.trim() || "Generale";
    if (!capMap.has(nome)) {
      capMap.set(nome, { nome, voci: [], subtotale: 0, costo: 0 });
      order.push(nome);
    }
    const cap = capMap.get(nome)!;
    cap.voci.push(v);
  }
  // Subtotale + costo per capitolo via calcoli puri (coerente con StepEconomia).
  const capitoli = order.map((nome) => {
    const cap = capMap.get(nome)!;
    const righe: ComputoRigaInput[] = cap.voci.map((v) => ({
      capitolo_nome: nome,
      quantita: v.quantita,
      prezzo_unitario: v.prezzo_unitario,
      sconto_pct: v.sconto_pct,
      costo_materiali: v.costo_materiali,
      costo_manodopera: v.costo_manodopera,
      opzionale: v.opzionale,
    }));
    const t = calcTotaliComputo(righe, { sconto_pct: 0, iva_pct: 0 });
    return { ...cap, subtotale: t.imponibile, costo: t.costoTot };
  });

  // 4) Totali complessivi (single source of truth = calcTotaliComputo).
  const scontoPct = Number(progetto.sconto_pct) || 0;
  const ivaPct = Number(progetto.iva_pct ?? IVA_PREDEFINITA_PCT);
  const detrazionePct = Number(progetto.detrazione_pct) || 0;
  const allRows: ComputoRigaInput[] = computo.map((v) => ({
    capitolo_nome: v.capitolo_nome,
    quantita: v.quantita,
    prezzo_unitario: v.prezzo_unitario,
    sconto_pct: v.sconto_pct,
    costo_materiali: v.costo_materiali,
    costo_manodopera: v.costo_manodopera,
    opzionale: v.opzionale,
  }));
  const agg = calcTotaliComputo(allRows, {
    sconto_pct: scontoPct,
    iva_pct: ivaPct,
    // Il prezzo scritto a mano in Economia prende il posto della somma delle righe.
    prezzo_manuale: progetto.prezzo_manuale ?? null,
  });
  // Prezzo pieno prima dello sconto: la somma dei capitoli, o il prezzo scritto.
  const imponibileLordo = agg.imponibileLordo;
  const totali: ElePdfTotali = {
    imponibileLordo,
    scontoEur: imponibileLordo - agg.imponibile,
    imponibile: agg.imponibile,
    iva: agg.iva,
    ivaPct,
    totale: agg.totale,
    scontoPct,
    detrazionePct,
    // Come nello step Economia: la detrazione si calcola entro il massimale di
    // spesa, se c'è. Prima il PDF la prometteva su tutto l'imponibile.
    detrazioneEur: calcDetraibile(agg.imponibile, detrazionePct, progetto.massimale_detrazione ?? null),
    costoTot: agg.costoTot,
    margineEur: agg.margineEur,
    marginePct: agg.marginePct,
    prezzoManuale: agg.prezzoManuale,
  };

  // 5) Inline immagini critiche (logo template→company, cover, chi siamo) + media.
  const [inlinedLogo, inlinedChiSiamo, immaginiModello] = await Promise.all([
    toDataUrl(template.logo_url ?? company?.logo_url ?? null),
    toDataUrl(template.chi_siamo_foto_url ?? null),
    // Copertina (in tinta col colore dell'azienda), logo di copertina e galleria dei lavori.
    opts.localOnly ? localModuleImages(template) : immaginiDelModello("elettrico", template as unknown as Record<string, unknown>, company?.logo_chiaro_url ?? null, companyId),
  ]);
  const inlinedTemplate = {
    ...template,
    ...immaginiModello,
    logo_url: inlinedLogo ?? template.logo_url,
    chi_siamo_foto_url: inlinedChiSiamo ?? template.chi_siamo_foto_url,
  } as EleTemplatePdf;
  const inlinedCompany: ElePdfCompany | null = company
    ? { ...company, logo_url: inlinedLogo ?? company.logo_url, logo_chiaro_url: (immaginiModello.logo_chiaro_url as string | null) ?? null }
    : null;

  // Inline le immagini media (escludi i PDF allegati: non vanno nel render).
  // Stanno nel bucket privato progetti-media: prima si firmano, con una sola
  // chiamata, poi si convertono. Una foto che non si riesce a firmare resta fuori.
  const imageMedia = [...media]
    .filter((m) => Boolean(m.url) && !/\.pdf($|\?)/i.test(m.url))
    .sort((a, b) => (a.ordine ?? 0) - (b.ordine ?? 0));
  const linkMedia = opts.localOnly ? imageMedia.map(m => m.url) : await linkFileRiservati(imageMedia.map((m) => m.url));
  const inlinedUrls = await mapWithConcurrency(imageMedia, 4, async (_m, i) => toDataUrl(linkMedia[i]));
  const inlinedMedia: EleProgettoMedia[] = imageMedia
    .map((m, i) => ({ ...m, url: inlinedUrls[i] ?? linkMedia[i] ?? "" }))
    .filter((m) => m.url && !eRiferimentoNudo(m.url));

  return {
    progetto,
    template: inlinedTemplate,
    company: inlinedCompany,
    capitoli,
    totali,
    media: inlinedMedia,
    computoOptions: opts.pdfOptions ?? DEFAULT_COMPUTO_OPTIONS,
  };
}

/**
 * Renderizza il PDF e ritorna un blob URL — per l'ANTEPRIMA LIVE in dialog (iframe).
 * Il chiamante è responsabile di revocare l'URL (URL.revokeObjectURL) quando cambia
 * o al unmount. Non apre tab né scarica: serve solo la sorgente per l'iframe.
 */
export async function renderElePreviewBlobUrl(opts: ElePdfPayload): Promise<string> {
  const enriched = await enrichElettricoPdf(opts);
  const [{ ElettricoPDF }, React] = await Promise.all([
    import("@/components/elettrico/ElettricoPDF"),
    import("react"),
  ]);
  const element = React.createElement(ElettricoPDF, enriched);
  const blob = await generaPdfDocumento(element as unknown as ReactElement<DocumentProps>);
  return createPdfPreviewUrl(blob);
}

// ─── Hook ──────────────────────────────────────────────────────────────────
function buildFilename(progetto: EleProgetto): string {
  const cliente = [progetto.cliente_nome, progetto.cliente_cognome].filter(Boolean).join("_") || "cliente";
  return `Preventivo-${progetto.code ?? "elettrico"}-${cliente}.pdf`;
}

export function useElettricoPDF() {
  const [isGenerating, setIsGenerating] = useState(false);

  const downloadPDF = async (opts: ElePdfPayload): Promise<{ ok: boolean }> => {
    setIsGenerating(true);
    try {
      if (opts.computo.length === 0) {
        toast.error("Computo vuoto", {
          description: "Aggiungi almeno una voce nel computo prima di generare il PDF.",
        });
        return { ok: false };
      }
      const enriched = await enrichElettricoPdf(opts);
      const [{ ElettricoPDF }, React] = await Promise.all([
        import("@/components/elettrico/ElettricoPDF"),
        import("react"),
      ]);
      const element = React.createElement(ElettricoPDF, enriched);
      const blob = await generaPdfDocumento(element as unknown as ReactElement<DocumentProps>);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const filename = buildFilename(opts.progetto);
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoca differita: alcuni browser leggono il blob dopo il click async →
      // revoca immediata = download talvolta vuoto.
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast.success("PDF scaricato", { description: filename });
      return { ok: true };
    } catch (err) {
      console.error("Errore generazione PDF elettrico:", err);
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore nella generazione del PDF", { description: msg });
      return { ok: false };
    } finally {
      setIsGenerating(false);
    }
  };

  const previewPDF = async (opts: ElePdfPayload): Promise<void> => {
    setIsGenerating(true);
    try {
      if (opts.computo.length === 0) {
        toast.error("Computo vuoto", {
          description: "Aggiungi almeno una voce nel computo prima di generare il PDF.",
        });
        return;
      }
      const enriched = await enrichElettricoPdf(opts);
      const [{ ElettricoPDF }, React] = await Promise.all([
        import("@/components/elettrico/ElettricoPDF"),
        import("react"),
      ]);
      const element = React.createElement(ElettricoPDF, enriched);
      const blob = await generaPdfDocumento(element as unknown as ReactElement<DocumentProps>);
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank");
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
      console.error("Errore preview PDF elettrico:", err);
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore nella generazione del PDF", { description: msg });
    } finally {
      setIsGenerating(false);
    }
  };

  return { downloadPDF, previewPDF, isGenerating };
}
