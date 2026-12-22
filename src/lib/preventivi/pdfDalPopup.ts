/**
 * Il PDF di un preventivo dal suo popup, senza aprirlo (22/12/2026).
 *
 * Usa gli stessi generatori dei preventivatori: qui si leggono i dati salvati e si sceglie la versione.
 * I generatori sono pesanti, quindi si caricano solo quando servono.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { PreventivoTipo } from "@/components/marketing/preventivi/UnifiedPreventiviList";
import type { AllegatoPdfComputo } from "@/lib/computo/allegatiLocali";
import type { BozzaComputo } from "@/lib/computo/editorNativo";
import type { FormatoFv } from "@/lib/preventivi/estrattiSettore";
import { opzioniEffettive, OPZIONI_PDF_DI_SERIE, type LivelloComputoPdf } from "@/lib/preventivatore/datiPdfEdile";

const db = supabase as unknown as SupabaseClient;

export interface VersionePdf { chiave: string; nome: string; nota: string }

const EDILI = ["ristrutturazione", "bagni", "tetti", "climatizzazione", "elettrico", "termoidraulico", "pavimenti", "piscine"] as const;
type Edile = (typeof EDILI)[number];
const edile = (tipo: PreventivoTipo): tipo is Edile => (EDILI as readonly string[]).includes(tipo);

const VERSIONI_EDILI: VersionePdf[] = [
  { chiave: "dettagliato", nome: "Dettagliato", nota: "Ogni voce" },
  { chiave: "sintetico", nome: "Sintetico", nota: "Solo capitoli" },
  { chiave: "corpo", nome: "A corpo", nota: "Solo totale" },
];

/** Le versioni che esistono davvero per quel preventivo, dalla più usata. */
export function versioniPdf(tipo: PreventivoTipo): VersionePdf[] {
  if (edile(tipo)) return VERSIONI_EDILI;
  if (tipo === "serramenti") return [
    { chiave: "completo", nome: "Preventivo completo", nota: "Con i prezzi, per il cliente" },
    { chiave: "senza-prezzi", nome: "Senza prezzi", nota: "Per il tecnico o il posatore" },
  ];
  if (tipo === "fotovoltaico") return [
    { chiave: "completo", nome: "Preventivo completo", nota: "Con le schede tecniche" },
    { chiave: "rapida", nome: "Versione rapida", nota: "Solo le pagine essenziali" },
    { chiave: "commerciale", nome: "Versione commerciale", nota: "Con produzione, risparmio e garanzie" },
    { chiave: "tecnica", nome: "Versione tecnica", nota: "Impianto e componenti, senza prezzi" },
  ];
  if (tipo === "computo") return [
    { chiave: "cliente", nome: "Preventivo cliente", nota: "Impaginato per il cliente: capitoli, voci e totale." },
    { chiave: "tecnico", nome: "Computo dettagliato con prezzi e misure", nota: "Come PriMus: righe di misura, riporti e riepilogo." },
    { chiave: "senza-prezzi", nome: "Computo senza prezzi", nota: "Le quantità per chiedere offerte, senza importi." },
    { chiave: "riepilogo", nome: "Riepilogo per capitoli", nota: "Sintesi dei capitoli con il loro importo, più le sezioni attivate." },
    { chiave: "elenco-prezzi", nome: "Elenco prezzi unitari", nota: "Ogni voce col prezzo in cifre e in lettere, senza quantità." },
  ];
  return [{ chiave: "completo", nome: "Preventivo completo", nota: "Con i prezzi, per il cliente" }];
}

/** L'azienda come serve all'intestazione del computo. */
export interface AziendaPdf {
  id: string; name?: string | null; business_name?: string | null; legal_address?: string | null; legal_city?: string | null;
  vat_number?: string | null; email?: string | null; phone?: string | null; logo_url?: string | null;
  brand_primary_color?: string | null; brand_secondary_color?: string | null;
}

export interface RichiestaPdf { tipo: PreventivoTipo; id: string; numero: string; versione: string; azienda: AziendaPdf; utenteId: string }
/** `null` = il documento è già passato dalla finestra di stampa del browser (fotovoltaico). */
export type PdfPronto = { blob: Blob; nomeFile: string } | null;

const nomeFile = (r: RichiestaPdf) => `preventivo-${r.numero.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "senza-numero"}-${r.versione}.pdf`;

export async function generaPdfDalPopup(r: RichiestaPdf): Promise<PdfPronto> {
  if (r.tipo === "fotovoltaico") return fotovoltaico(r);
  const blob = edile(r.tipo) ? await edili(r.tipo, r)
    : r.tipo === "serramenti" ? await serramenti(r)
      : r.tipo === "computo" ? await computo(r)
        : await storico(r);
  return { blob, nomeFile: nomeFile(r) };
}

/** Ogni preventivatore edile: le sue tabelle (`<prefisso>_progetti`…) e il suo documento. */
const DOCUMENTO: Record<Edile, { prefisso: string; genera: () => Promise<(dati: never) => Promise<string>> }> = {
  ristrutturazione: { prefisso: "rst", genera: async () => (await import("@/hooks/useRistrutturazionePDF")).renderRstPreviewBlobUrl },
  bagni: { prefisso: "bgn", genera: async () => (await import("@/hooks/useBagniPDF")).renderBgnPreviewBlobUrl },
  tetti: { prefisso: "tet", genera: async () => (await import("@/hooks/useTettiPDF")).renderTetPreviewBlobUrl },
  climatizzazione: { prefisso: "clm", genera: async () => (await import("@/hooks/useClimatizzazionePDF")).renderClmPreviewBlobUrl },
  elettrico: { prefisso: "ele", genera: async () => (await import("@/hooks/useElettricoPDF")).renderElePreviewBlobUrl },
  termoidraulico: { prefisso: "idr", genera: async () => (await import("@/hooks/useTermoidraulicoPDF")).renderIdrPreviewBlobUrl },
  pavimenti: { prefisso: "pav", genera: async () => (await import("@/hooks/usePavimentiPDF")).renderPavPreviewBlobUrl },
  piscine: { prefisso: "pis", genera: async () => (await import("@/hooks/usePiscinePDF")).renderPisPreviewBlobUrl },
};

async function edili(tipo: Edile, r: RichiestaPdf): Promise<Blob> {
  const { prefisso, genera } = DOCUMENTO[tipo];
  const [progetto, voci, media] = await Promise.all([
    db.from(`${prefisso}_progetti`).select("*").eq("company_id", r.azienda.id).eq("id", r.id).maybeSingle(),
    db.from(`${prefisso}_computo_voci`).select("*").eq("progetto_id", r.id).order("ordine").order("created_at"),
    db.from(`${prefisso}_progetti_media`).select("*").eq("progetto_id", r.id).order("ordine"),
  ]);
  if (progetto.error || voci.error || media.error || !progetto.data) throw new Error("Non riesco a leggere il preventivo. Riprova.");
  if (!voci.data?.length) throw new Error("Il preventivo non ha ancora voci: aggiungine almeno una.");
  const documento = await genera();
  const url = await documento({
    progetto: progetto.data, computo: voci.data, media: media.data ?? [],
    pdfOptions: opzioniEffettive({ ...OPZIONI_PDF_DI_SERIE, livello: r.versione as LivelloComputoPdf }),
  } as never);
  const { readPdfPreviewBlob, revokePdfPreviewUrl } = await import("@/lib/pdfPreviewSource");
  try { return await readPdfPreviewBlob(url); } finally { revokePdfPreviewUrl(url); }
}

async function serramenti(r: RichiestaPdf): Promise<Blob> {
  const [{ getProgetto }, { renderSerramentoBlob }] = await Promise.all([import("@/lib/serramenti/api"), import("@/hooks/useSerramentoPDF")]);
  return renderSerramentoBlob({ detail: await getProgetto(r.id), useFreshTemplate: true, senzaPrezzi: r.versione === "senza-prezzi" });
}

async function storico(r: RichiestaPdf): Promise<Blob> {
  const { data, error } = await supabase.from("quotes")
    .select("id, company_id, quote_number, pdf_storage_path, signed_at, firma_modo").eq("company_id", r.azienda.id).eq("id", r.id).maybeSingle();
  if (error || !data) throw new Error("Non riesco a leggere il preventivo. Riprova.");
  const { documentoPreventivoOrigine } = await import("@/lib/orders/preventivoOrigineDocumento");
  // Non firmato: si rifà sempre, com'è adesso. Firmato: vale la copia salvata, mai una rigenerata.
  // La scansione del contratto ha il suo pulsante: qui si chiede il preventivo.
  const firmato = !!data.signed_at;
  return (await documentoPreventivoOrigine({ ...data, contratto_firmato: null, pdf_storage_path: firmato ? data.pdf_storage_path : null })).blob;
}

async function computo(r: RichiestaPdf): Promise<Blob> {
  const { leggiComputoCloud, preparaAllegatiCloud } = await import("@/lib/computo/cloudComputo");
  const salvato = await leggiComputoCloud(r.azienda.id, r.id, { includiCosti: false });
  if (!salvato) throw new Error("Questo computo è salvato solo sul computer dove è nato: aprilo da lì per stamparlo.");
  const [{ applicaVarianteComputo }, { documentoDefinitivoComputo }, { generaDocumentoComputo }, modelli, { allegatiDaIncludere, leggiAllegatoLocale }, { chiaveBozzaComputo }] = await Promise.all([
    import("@/lib/computo/variantiPdf"), import("@/lib/computo/documentoComputo"), import("@/lib/computo/esportaComputo"),
    import("@/lib/computo/modelloComputo"), import("@/lib/computo/allegatiLocali"), import("@/lib/computo/editorNativo"),
  ]);
  const bozza = applicaVarianteComputo(salvato.bozza, r.versione as BozzaComputo["formatoPdf"]);
  if (bozza.fontePlanimetria && !bozza.piantaOrigine) throw new Error("Questo computo stampa anche la planimetria: apri il preventivo e stampalo dal passo Documento.");
  const a = r.azienda;
  const [impostazioni, contratti] = await Promise.all([
    db.from("computo_modelli").select("impostazioni").eq("company_id", a.id).maybeSingle(),
    db.from("condizioni_modelli").select("id, nome, ambito, predefinito, attivo, versione, clausole, note").eq("company_id", a.id).order("ambito").order("nome").limit(500),
  ]);
  if (impostazioni.error) throw new Error("Non riesco a leggere il modello del computo. Riprova.");
  const modello = modelli.conCondizioniDellArchivio(modelli.leggiModelloComputo(impostazioni.data?.impostazioni), contratti.data ?? []);
  const deposito = chiaveBozzaComputo(a.id, r.utenteId, `preventivo:${r.id}`);
  await preparaAllegatiCloud(a.id, r.id, deposito, bozza);
  const copertina = bozza.fotoCopertina && bozza.allegati.some((x) => x.id === bozza.fotoCopertina)
    ? await modelli.fotoPerCopertina(await leggiAllegatoLocale(deposito, bozza.fotoCopertina).catch((): null => null), 595.28 / (841.89 * 0.44)) : null;
  const colore = modello.colorePrimario || a.brand_primary_color || undefined;
  const nomeAzienda = a.business_name || a.name || undefined;
  const datiAzienda = { partitaIva: a.vat_number, indirizzo: [a.legal_address, a.legal_city].filter(Boolean).join(", "), email: a.email, telefono: a.phone };
  const documento = documentoDefinitivoComputo(bozza, {
    companyId: a.id, azienda: nomeAzienda, datiAzienda, colore,
    dettagliAzienda: [a.legal_address, a.legal_city, a.vat_number && `P.IVA ${a.vat_number}`, a.email, a.phone].filter(Boolean).join(" | "),
    veste: { ...modelli.vesteDalModello(modello), coloreSecondario: modello.coloreSecondario || a.brand_secondary_color || "",
      logo: modello.mostraLogo === false || !a.logo_url ? null : await modelli.leggiLogoPerPdf(a.logo_url) },
    fotoCopertina: copertina,
  });
  const allegati: AllegatoPdfComputo[] = await allegatiDaIncludere(deposito, bozza.allegati);
  const origine = bozza.piantaOrigine;
  if (origine && bozza.progettoNelPdf !== "nessuno") {
    if (bozza.voci.some((v) => v.misure.some((m) => m.dallaPianta && m.dallaPianta.versione !== origine.versione))) {
      throw new Error("Il computo usa più versioni della pianta. Rivedi le misure o scegli «Solo computo» prima di esportare.");
    }
    const [{ allegatoProgettoComputo }, { caricaLogo }] = await Promise.all([import("@/lib/computo/progettoNelPdf"), import("@/lib/planimetrie/esporta/cartiglio")]);
    allegati.push(await allegatoProgettoComputo(a.id, origine, bozza.progettoNelPdf, {
      azienda: { nome: nomeAzienda ?? "", ...datiAzienda, colore, logo: await caricaLogo(a.logo_url) },
      cliente: bozza.mostraDatiCliente ? bozza.committente.trim() || undefined : undefined,
      indirizzoCantiere: bozza.mostraDatiCliente ? bozza.indirizzo || undefined : undefined,
      data: bozza.dataDocumento || undefined,
    }));
  }
  return generaDocumentoComputo(documento.voci, documento.intestazione, allegati);
}

/** Il fotovoltaico è una pagina: si stampa o si salva in PDF dalla finestra del browser, come nella sua scheda. */
async function fotovoltaico(r: RichiestaPdf): Promise<PdfPronto> {
  const { data: p, error } = await db.from("fv_progetti").select("numero, stato, firma_modo, pdf_vendita_url, kit_bundle_id").eq("company_id", r.azienda.id).eq("id", r.id).maybeSingle();
  if (error || !p) throw new Error("Non riesco a leggere il preventivo. Riprova.");
  if (r.versione === "completo" && p.stato === "firmato" && !["carta", "importato"].includes(p.firma_modo ?? "")) {
    const { pdfFirmatoPreventivo } = await import("@/lib/preventivi/pdfFirmatoPreventivo");
    const file = await pdfFirmatoPreventivo({ companyId: r.azienda.id, progettoId: r.id, tipo: "fv" });
    if (!file) throw new Error("La copia firmata non è disponibile. Riprova senza rigenerare il documento.");
    return { blob: file.blob, nomeFile: nomeFile(r) };
  }
  if (!p.pdf_vendita_url) throw new Error("Il documento non è ancora stato generato: apri il preventivo e completa l'ultimo passo.");
  const { data: file, error: errFile } = await supabase.storage.from("fv-progetti").download(p.pdf_vendita_url);
  if (errFile || !file) throw new Error("Il PDF del preventivo non è disponibile. Riprova.");
  const html = await file.text();
  const { stampaPreventivoNativo } = await import("@/lib/fotovoltaico/htmlToPdf");
  if (r.versione !== "completo") {
    const { estrattoFotovoltaico } = await import("@/lib/preventivi/estrattiSettore");
    await stampaPreventivoNativo(estrattoFotovoltaico(html, r.versione as FormatoFv), `Estratto-${r.versione}-${p.numero ?? "FV"}`);
    return null;
  }
  const { data: componenti, error: errComp } = await db.from("fv_componenti_progetto").select("articolo_id").eq("progetto_id", r.id);
  if (errComp) throw new Error("Non riesco a leggere i componenti dell'impianto. Riprova.");
  const { costruisciPagineSchedeTecniche, inserisciPagineSchede } = await import("@/lib/fotovoltaico/schedeTecnichePreventivo");
  const schede = await costruisciPagineSchedeTecniche((componenti ?? []).map((c) => c.articolo_id as string | null), r.azienda.id, p.kit_bundle_id);
  await stampaPreventivoNativo(inserisciPagineSchede(html, schede), `Preventivo-${p.numero ?? "FV"}`);
  return null;
}
