import { BozzaStudio } from "@/components/preventivi/BozzaStudio";
import { UniformSelect } from "@/components/ui/uniform-select";
import {copertinaIndustrialeAttiva,fotoIndustrialeStandard} from "../../../supabase/functions/_shared/fvCopertinaIndustriale";
import {FvAmbitoOffertaSettings} from "./FvAmbitoOffertaSettings";
import {leggiAmbitoOffertaFv} from "../../../supabase/functions/_shared/fvAmbitoOfferta";
import type {CampioneEditorFv} from "./FvPersonalizzazionePagine";
import {FvMonitoraggioSettings} from "./FvMonitoraggioSettings";
import {leggiMonitoraggioFv} from "../../../supabase/functions/_shared/fvMonitoraggio";
import {ICONE_EDITORIALI_FV,svgIconaEditorialeFv} from "../../../supabase/functions/_shared/fvIconeEditoriali";
import {modelloAzienda,isFvPaginaAzienda,FV_AZIENDA_PAGINE_OBBLIGATORIE,FV_AZIENDA_PAGINE_NON_APPLICABILI,testiPaginaAzienda,type TestiPaginaAzienda} from "../../../supabase/functions/_shared/fvModelliAzienda";
import { TemplateSectionNavigation } from "@/components/preventivi/TemplateSectionNavigation";
import { CondizioniContratto } from '@/components/preventivi/CondizioniContratto';
import { orderedSectionExcluded } from "@/components/preventivi/templateNavigationState";
import { TemplateCoverDesignControls, COVER_DESIGN_CHOICES, type CoverDesignField } from "@/components/preventivi/TemplateCoverDesignControls";
import { TemplateImageFieldView } from "@/components/preventivi/TemplateImageFieldView";
import { TemplateCoverStylePicker, TemplateCoverTextFields, coverStyleOnly } from "@/components/preventivi/TemplateCoverControls";
/**
 * FotovoltaicoTemplateEditor — editor del template PDF del modulo Fotovoltaico.
 *
 * Usato dentro la scheda «Moduli» di Impostazioni → Modelli preventivi e contratti
 * (Moduli → Fotovoltaico).
 *
 * Configura `fv_template_pdf` per la company corrente:
 *  - Branding (logo, colori, font)
 *  - Presentazione impresa (HTML/testo libero)
 *  - Recensioni clienti + cantieri galleria + certificazioni
 *  - Contatti (telefono, whatsapp, email, sito)
 *  - Economia default (validità, recesso, acconto %)
 */
import { useState, useEffect, useMemo, useRef, useCallback, lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { templateEditorLayout, TemplateEditorWorkspace, TemplateEditorNavigation } from "@/components/preventivi/TemplateEditorLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RichTextEditorSafe as RichTextEditor } from "@/components/ui/rich-text-editor-safe";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Save, Plus, Trash2, Loader2, Sparkles, Quote, BadgeCheck, Building2,
  Upload, Image as ImageIcon, AlertTriangle, CheckCircle2, ShieldCheck, Sun,
  Settings2, FileText, ExternalLink, Eye, Wand2, Clock,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { AiTemplateGenerator } from "@/components/preventivi/AiTemplateGenerator";
import { StandardTextTemplatePicker } from "@/components/preventivi/StandardTextTemplatePicker";
import { readLocalTemplateImage } from "@/lib/moduli-vendita/localTemplateImage";
import { InterventionTextPicker } from "@/components/preventivi/modules/InterventionTextPicker";
import { accumuloCopyChoices } from "@/lib/moduli-vendita/fvInterventionCopy";
import { createFullFvTemplate, type FullFvTemplate, type FullFvModuleId } from "@/lib/moduli-vendita/fullFvModules";
import { fotoDellaLibreria, eFotoDiSerie } from "../../../supabase/functions/_shared/blocchiPreventivo";
import { FV_ACCUMULO_PAGINE_NON_APPLICABILI, FV_ACCUMULO_LABELS } from "../../../supabase/functions/_shared/fvIntervento";
import type { AiTemplateDraft } from "@/components/preventivi/AiTemplateReviewDialog";
import { FvPagesOrderEditor } from "@/components/fotovoltaico/FvPagesOrderEditor";
import { ContenutoPagina } from "@/components/preventivi/ContenutoPagina";
import { conPaginaVisibile, paginaEditor, PAGINE_EDITOR_FOTOVOLTAICO } from "@/components/preventivi/pagineEditor";
import { CampoFotoModello } from "@/components/preventivi/CampoFotoModello";
import { MacroPagineDedicateManager } from "@/components/listino/MacroPagineDedicateManager";
import { normalizeFvPdfPagesOrder, type FvPdfPageOrderItem } from "@/lib/fotovoltaico/pdfPages";
import {
  useListinoMacrocategorie,
  type ListinoMacrocategoria,
} from "@/hooks/useListinoMacrocategorie";
import {
  useTemplatePdf as useFvTemplatePdf,
  useUpsertTemplatePdf as useFvUpsertTemplatePdf,
} from "@/lib/fotovoltaico/queries";
import { COVER_PRESETS, detectActiveCoverPreset } from "./coverPresets";
import { useCompanyAnagraficaForTemplate, inheritedPlaceholder } from "@/hooks/useCompanyAnagraficaForTemplate";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { COVER_STOCK_IMAGES, COVER_STOCK_CATEGORIE, type CoverStockImage } from "./coverStockImages";
import {
  buildFvTemplateQualityItems,
  DEFAULT_FV_FAQ,
  DEFAULT_FV_GARANZIE,
  DEFAULT_FV_USP,
  DEFAULT_FV_CRONOPROGRAMMA,
  type FvFaqItem,
  type FvGaranziaConversione,
  type FvUspItem,
  type FvCronoprogrammaFase,
  type FvTemplateQualityItem,
} from "@/lib/fotovoltaico/preventivatore";

// Anteprima PDF completa (lazy: trascina renderFvPdfHtml ~1700 righe fuori dal chunk iniziale)
const FvPersonalizzazionePagine = lazy(()=>import("./FvPersonalizzazionePagine"));
const FvTemplatePreviewDialog = lazy(() => import("./FvTemplatePreviewDialog"));
// Pannello anteprima live persistente (lazy per lo stesso motivo: usa renderFvPdfHtml).
const FvLivePreviewPanel = lazy(() => import("./FvLivePreviewPanel").then((m) => ({ default: m.FvLivePreviewPanel })));
import { GalleryLavoriEditor } from "@/components/shared/GalleryLavoriEditor";
import { ImgRiservata } from "@/components/common/ImgRiservata";
import { riferimentoImmagine } from "@/lib/storage/immaginiModelloPdf";
import type { GalleryLavoroItem } from "@/types/gallery";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useBeforeUnload } from "@/hooks/useBeforeUnload";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// ─── Types locali (no dipendenza forte da fv types globali) ─────────────────

interface FvRecensione {
  quote: string;
  autore: string;
  citta?: string;
  intervento?: string;
  /** Foto opzionale dell'impianto installato, mostrata accanto alla recensione nel PDF. */
  foto_url?: string;
}
interface FvCertificazione {
  nome: string;
  ente?: string;
}
interface FvCantiereGalleria {
  citta?: string;
  descrizione: string;
  foto_url?: string;
}

export interface FvTemplate {
  ragione_sociale?: string | null;
  logo_url?: string | null;
  pdf_cover_logo_url?: string | null;
  colore_primario?: string | null;
  colore_accento?: string | null;
  font_titoli?: string | null;
  font_corpo?: string | null;
  pdf_cover_hero?: string | null;
  pdf_cover_subhero?: string | null;
  pdf_cover_subhero_template?: string | null;
  pdf_cover_eyebrow?: string | null;
  pdf_cover_image_url?: string | null;
  pdf_cover_overlay_opacity?: number | null;
  pdf_cover_bg_color?: string | null;
  pdf_cover_text_color?: string | null;
  pdf_cover_text_align?: "left" | "center" | null;
  pdf_cover_logo_position?: "top_left" | "top_right" | "top_center" | "hidden" | null;
  pdf_cover_show_client_card?: boolean | null;
  // Cover parity con Serramenti (preset 1-click + layout completo).
  // Colonne aggiunte da migration 20271109000000_fv_cover_parity.sql.
  pdf_cover_show_decoration?: boolean | null;
  pdf_cover_decoration_style?: "square" | "circle" | "line" | "pattern" | "none" | null;
  pdf_cover_text_vertical?: "top" | "center" | "bottom" | null;
  pdf_cover_overlay_style?: "flat" | "gradient" | "gradient_diag" | "vignette" | null;
  pdf_cover_title_size?: number | null;
  pdf_cover_subtitle_size?: number | null;
  pdf_cover_eyebrow_size?: number | null;
  pdf_pages_order?: FvPdfPageOrderItem[] | null;
  /** I blocchi del preventivo: solo i campi cambiati (_shared/blocchiPreventivo.ts). */
  pdf_blocchi?: Record<string, unknown> | null;
  presentazione_impresa_html?: string | null;
  foto_team_url?: string | null;
  chi_siamo_titolo?: string | null;
  recensioni?: FvRecensione[] | null;
  cantieri_galleria?: FvCantiereGalleria[] | null;
  certificazioni?: FvCertificazione[] | null;
  testimonial_video_url?: string | null;
  render_disclaimer?: string | null;
  percorso_cliente_intro?: string | null;
  consulente_descrizione_default?: string | null;
  pdf_cta_finale_titolo?: string | null;
  pdf_cta_finale_testo?: string | null;
  contatto_telefono?: string | null;
  contatto_whatsapp?: string | null;
  contatto_email?: string | null;
  url_sito?: string | null;
  scadenza_validita_preventivo_giorni?: number | null;
  recesso_giorni?: number | null;
  acconto_pct?: number | null;
  valore_proposta_html?: string | null;
  garanzie_conversione?: FvGaranziaConversione[] | null;
  faq_items?: FvFaqItem[] | null;
  usp?: FvUspItem[] | null;
  cronoprogramma?: FvCronoprogrammaFase[] | null;
  condizioni_legali_attivo?: boolean | null;
  condizioni_legali_testo?: string | null;
  /** Il modello di «Contratti e condizioni» che usa questo preventivatore. NULL = il predefinito (07/11/2026). */
  condizioni_modello_id?: string | null;
  /** Allega il modulo di recesso: serve se si firma con un privato a casa sua o a distanza. Spento di serie. */
  modulo_recesso_attivo?: boolean | null;
  urgenza_attiva?: boolean | null;
  urgenza_titolo?: string | null;
  urgenza_descrizione?: string | null;
  margine_target_pct?: number | null;
  costo_kwp_base?: number | null;
  costo_accumulo_kwh?: number | null;
  costo_pratiche_default?: number | null;
  manutenzione_annua_eur?: number | null;
  cpl_max_sostenibile?: number | null;
  capacita_installazioni_mese?: number | null;
  zona_servita_note?: string | null;
  noleggio_operativo_attivo?: boolean | null;
  noleggio_durata_default_mesi?: number | null;
  noleggio_fattore_default?: number | null;
  noleggio_aliquota_fiscale_pct?: number | null;
  noleggio_note_legali?: string | null;
  gallery_lavori?: GalleryLavoroItem[] | null;
}

// Campi personalizzati cliccabili (parità Serramenti). Inseriscono {token} in coda.
const FV_PLACEHOLDERS = [
  "cliente_nome", "potenza_kwp", "accumulo_kwh",
  "numero_pannelli", "indirizzo", "comune",
] as const;
function PlaceholderChips({
  value, onChange, label = "Inserisci campo personalizzato (cliccabile):", accumulo = false,
}: {
  value: string;
  onChange: (next: string) => void;
  label?: string;
  accumulo?: boolean;
}) {
  return (
    <div className="mt-1.5">
      <p className="text-[10px] text-muted-foreground mb-1">{label}</p>
      <div className="flex flex-wrap gap-1">
        {FV_PLACEHOLDERS.filter(n => !accumulo || (n !== "potenza_kwp" && n !== "numero_pannelli")).map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange((value ?? "") + `{${n}}`)}
            className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-slate-600 hover:text-sky-700 transition-colors"
          >
            {`{${n}}`}
          </button>
        ))}
      </div>
    </div>
  );
}

interface Props {
  /** Compatibilità con i pannelli incorporati: la barra di salvataggio resta disponibile. */
  embedded?: boolean;
  localModule?: {
    id: FullFvModuleId;
    renderCampione?: (template:Record<string,unknown>)=>CampioneEditorFv;
    /** Solo il banco di prova locale: nessuna scrittura remota. */
    soloLocale?:boolean;
    template: FullFvTemplate;
    saved: boolean;
    onDirtyChange: (dirty: boolean) => void;
    save: (template: FullFvTemplate) => void;
  };
}

// ─── Card wrapper (stile coerente con SrCard) ───────────────────────────────

function FvSettingsCard({
  title, description, icon, children, className,
}: { title: string; description?: string; icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={className}>
      {(title || icon) && (
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            {icon && <span className="text-sky-700">{icon}</span>}
            {title}
          </CardTitle>
          {description && (
            <p className="text-[11px] text-muted-foreground mt-1">{description}</p>
          )}
        </CardHeader>
      )}
      <CardContent className="p-4 pt-2">
        {children}
      </CardContent>
    </Card>
  );
}

function optionalNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

type FvEditorSection =
  | "brand"
  | "prodotti"
  | "strategia"
  | "contenuti"
  | "default"
  | "page_cover"
  | "page_testi_immagini"
  | "page_monitoraggio"
  | "page_chi_siamo"
  | "page_percorso"
  | "page_consulente"
  | "page_recensioni"
  | "page_render"
  | "page_cta"
  | "page_conversione"
  | "page_ordine"
  // Le pagine nuove del documento, una sezione ciascuna (vedi pagineEditor.ts).
  | "page_azienda_sintesi" | "page_azienda_flussi" | "page_azienda_scadenze" | "page_azienda_ipotesi"
  | "page_come_funziona" | "page_protezione" | "page_controlli" | "page_documenti" | "page_diario" | "page_faq";

const FV_EDITOR_SECTIONS: Array<{
  id: FvEditorSection;
  label: string;
  icon: string;
  description: string;
}> = [
  {
    id: "brand",
    label: "Azienda e stile",
    icon: "🏢",
    description: "Identita, contatti e colori.",
  },
  // Le pagine del PDF, una sezione ciascuna nell'ordine in cui escono: le pagine nuove
  // stanno qui come le altre, non solo in «Ordine pagine» (vedi pagineEditor.ts).
  ...PAGINE_EDITOR_FOTOVOLTAICO.map((p) => ({ id: p.id as FvEditorSection, label: p.voce, icon: p.emoji, description: p.descrizione })),
  {
    id: "page_conversione",
    label: "Conversione",
    icon: "⚡",
    description: "Garanzie, FAQ e condizioni.",
  },
  {
    id: "page_ordine",
    label: "Ordine e pagine",
    icon: "🔀",
    description: "Visibilita e riordino PDF.",
  },
  {
    id: "prodotti",
    label: "Linee prodotto",
    icon: "📦",
    description: "Immagini e testi dal listino.",
  },
  {
    id: "strategia",
    label: "Costi tecnici",
    icon: "🧮",
    description: "Costi base, default preventivo e noleggio B2B.",
  },
  {
    id: "contenuti",
    label: "Contenuti",
    icon: "📝",
    description: "Presentazione, valore, garanzie, FAQ e condizioni.",
  },
  {
    id: "default",
    label: "Impostazioni tecniche",
    icon: "⚙️",
    description: "Validita, recesso, acconto e costi tecnici.",
  },
];

const FV_EDITOR_SECTION_GROUPS: Array<{
  title: string;
  sections: FvEditorSection[];
}> = [
  {
    title: "Azienda",
    sections: ["brand"],
  },
  {
    title: "Pagine del PDF",
    // «Conversione» mostrava gli stessi campi di «Contenuti»: ora garanzie e domande
    // hanno la loro pagina, e il resto sta in «Contenuti».
    sections: ["page_ordine", ...PAGINE_EDITOR_FOTOVOLTAICO.map((p) => p.id as FvEditorSection)],
  },
  {
    title: "Dati & contenuti",
    sections: ["prodotti", "strategia", "contenuti", "default"],
  },
];

function isFvEditorSection(value: string | null): value is FvEditorSection {
  return FV_EDITOR_SECTIONS.some((section) => section.id === value);
}

function normalizeTemplate(template: FvTemplate): FvTemplate {
  const { categorie_prodotto_media: _legacyProductMedia, ...safeTemplate } =
    template as FvTemplate & { categorie_prodotto_media?: unknown };
  const defaults: FvTemplate = {
    colore_primario: "#1E3A5F",
    colore_accento: "#F97316",
    pdf_cover_eyebrow: "La tua proposta personalizzata",
    pdf_cover_hero: "Il sole\ndiventa tuo.",
    pdf_cover_subhero_template:
      "Impianto fotovoltaico {potenza_kwp} {accumulo_kwh} per {indirizzo}.",
    pdf_cover_overlay_opacity: 62,
    pdf_cover_bg_color: "#0F2542",
    pdf_cover_text_color: "#FFFFFF",
    pdf_cover_text_align: "left",
    pdf_cover_logo_position: "top_left",
    pdf_cover_show_client_card: true,
    recensioni: [],
    cantieri_galleria: [],
    certificazioni: [],
    chi_siamo_titolo: "L'azienda dietro al tuo impianto",
    percorso_cliente_intro:
      "<p>Dal sopralluogo alla connessione GSE, il cliente vede un percorso chiaro con tempi, responsabilita e prossimi passi.</p>",
    consulente_descrizione_default:
      "Il consulente resta il riferimento unico per firma, pratiche, finanziamento e avanzamento installazione.",
    render_disclaimer:
      "L'anteprima del tetto e' una simulazione commerciale: layout definitivo, ombre e passaggi cavi vengono confermati con sopralluogo tecnico.",
    pdf_cta_finale_titolo: "Pronto a\niniziare?",
    pdf_cta_finale_testo:
      "<p>Conferma la proposta o prenota un confronto con il consulente per bloccare condizioni, componenti e prossimi step.</p>",
    scadenza_validita_preventivo_giorni: 30,
    recesso_giorni: 14,
    acconto_pct: 30,
    valore_proposta_html:
      "<p>Analisi bolletta, sopralluogo tecnico, scelta componenti e pratiche FV vengono gestiti in un percorso unico, con numeri chiari su risparmio, payback e prossimi passi.</p>",
    garanzie_conversione: DEFAULT_FV_GARANZIE,
    faq_items: DEFAULT_FV_FAQ,
    usp: DEFAULT_FV_USP,
    cronoprogramma: DEFAULT_FV_CRONOPROGRAMMA,
    // Accese di serie, come negli edili: senza condizioni il preventivo firmato non
    // dice niente su tempi, varianti e garanzie (vuote = esce il testo del settore).
    condizioni_legali_attivo: true,
    condizioni_legali_testo: "",
    modulo_recesso_attivo: false,
    urgenza_attiva: false,
    urgenza_titolo: "Validita offerta e disponibilita componenti",
    urgenza_descrizione: "Prezzi, incentivi e disponibilita dei componenti FV possono variare: conferma entro la validita indicata nel preventivo.",
    margine_target_pct: 0.35,
    costo_kwp_base: 1450,
    costo_accumulo_kwh: 680,
    costo_pratiche_default: 850,
    manutenzione_annua_eur: 180,
    cpl_max_sostenibile: 120,
    capacita_installazioni_mese: 6,
    zona_servita_note: "",
    noleggio_operativo_attivo: true,
    noleggio_durata_default_mesi: 84,
    noleggio_fattore_default: 1.18,
    noleggio_aliquota_fiscale_pct: 0.24,
    noleggio_note_legali:
      "Il noleggio operativo e il relativo trattamento fiscale sono simulazioni commerciali: deducibilita, IVA, opzioni di riscatto e condizioni contrattuali vanno confermate con partner finanziario e consulente fiscale prima della firma.",
  };
  return {
    ...defaults,
    ...safeTemplate,
    pdf_cover_eyebrow: safeTemplate.pdf_cover_eyebrow ?? defaults.pdf_cover_eyebrow,
    pdf_cover_hero: safeTemplate.pdf_cover_hero ?? defaults.pdf_cover_hero,
    pdf_cover_subhero: safeTemplate.pdf_cover_subhero ?? defaults.pdf_cover_subhero,
    pdf_cover_subhero_template:
      safeTemplate.pdf_cover_subhero_template ?? defaults.pdf_cover_subhero_template,
    pdf_cover_overlay_opacity:
      safeTemplate.pdf_cover_overlay_opacity ?? defaults.pdf_cover_overlay_opacity,
    pdf_cover_bg_color: safeTemplate.pdf_cover_bg_color ?? defaults.pdf_cover_bg_color,
    pdf_cover_text_color: safeTemplate.pdf_cover_text_color ?? defaults.pdf_cover_text_color,
    pdf_cover_text_align: safeTemplate.pdf_cover_text_align ?? defaults.pdf_cover_text_align,
    pdf_cover_logo_position:
      safeTemplate.pdf_cover_logo_position ?? defaults.pdf_cover_logo_position,
    pdf_cover_show_client_card:
      safeTemplate.pdf_cover_show_client_card ?? defaults.pdf_cover_show_client_card,
    recensioni: safeTemplate.recensioni ?? defaults.recensioni,
    cantieri_galleria: safeTemplate.cantieri_galleria ?? defaults.cantieri_galleria,
    certificazioni: safeTemplate.certificazioni ?? defaults.certificazioni,
    chi_siamo_titolo: safeTemplate.chi_siamo_titolo ?? defaults.chi_siamo_titolo,
    percorso_cliente_intro:
      safeTemplate.percorso_cliente_intro ?? defaults.percorso_cliente_intro,
    consulente_descrizione_default:
      safeTemplate.consulente_descrizione_default ?? defaults.consulente_descrizione_default,
    render_disclaimer: safeTemplate.render_disclaimer ?? defaults.render_disclaimer,
    pdf_cta_finale_titolo:
      safeTemplate.pdf_cta_finale_titolo ?? defaults.pdf_cta_finale_titolo,
    pdf_cta_finale_testo:
      safeTemplate.pdf_cta_finale_testo ?? defaults.pdf_cta_finale_testo,
    valore_proposta_html: safeTemplate.valore_proposta_html ?? defaults.valore_proposta_html,
    garanzie_conversione: safeTemplate.garanzie_conversione ?? defaults.garanzie_conversione,
    faq_items: safeTemplate.faq_items ?? defaults.faq_items,
    usp: safeTemplate.usp ?? defaults.usp,
    cronoprogramma: safeTemplate.cronoprogramma ?? defaults.cronoprogramma,
    condizioni_legali_attivo:
      safeTemplate.condizioni_legali_attivo ?? defaults.condizioni_legali_attivo,
    condizioni_legali_testo:
      safeTemplate.condizioni_legali_testo ?? defaults.condizioni_legali_testo,
    modulo_recesso_attivo:
      safeTemplate.modulo_recesso_attivo ?? defaults.modulo_recesso_attivo,
    urgenza_attiva: safeTemplate.urgenza_attiva ?? defaults.urgenza_attiva,
    urgenza_titolo: safeTemplate.urgenza_titolo ?? defaults.urgenza_titolo,
    urgenza_descrizione: safeTemplate.urgenza_descrizione ?? defaults.urgenza_descrizione,
    margine_target_pct: safeTemplate.margine_target_pct ?? defaults.margine_target_pct,
    costo_kwp_base: safeTemplate.costo_kwp_base ?? defaults.costo_kwp_base,
    costo_accumulo_kwh: safeTemplate.costo_accumulo_kwh ?? defaults.costo_accumulo_kwh,
    costo_pratiche_default:
      safeTemplate.costo_pratiche_default ?? defaults.costo_pratiche_default,
    manutenzione_annua_eur:
      safeTemplate.manutenzione_annua_eur ?? defaults.manutenzione_annua_eur,
    cpl_max_sostenibile: safeTemplate.cpl_max_sostenibile ?? defaults.cpl_max_sostenibile,
    capacita_installazioni_mese:
      safeTemplate.capacita_installazioni_mese ?? defaults.capacita_installazioni_mese,
    zona_servita_note: safeTemplate.zona_servita_note ?? defaults.zona_servita_note,
    noleggio_operativo_attivo:
      safeTemplate.noleggio_operativo_attivo ?? defaults.noleggio_operativo_attivo,
    noleggio_durata_default_mesi:
      safeTemplate.noleggio_durata_default_mesi ?? defaults.noleggio_durata_default_mesi,
    noleggio_fattore_default:
      safeTemplate.noleggio_fattore_default ?? defaults.noleggio_fattore_default,
    noleggio_aliquota_fiscale_pct:
      safeTemplate.noleggio_aliquota_fiscale_pct ?? defaults.noleggio_aliquota_fiscale_pct,
    noleggio_note_legali: safeTemplate.noleggio_note_legali ?? defaults.noleggio_note_legali,
  };
}

function listinoMacroIsForFotovoltaico(macro: ListinoMacrocategoria): boolean {
  const verticali = macro.verticali_abilitati ?? [];
  return macro.attivo !== false && (verticali.length === 0 || verticali.includes("fotovoltaico"));
}

function sanitizeTemplatePayload(value: FvTemplate): Record<string, unknown> {
  const payload = { ...(value as Record<string, unknown>) };
  delete payload.categorie_prodotto_media;
  return payload;
}

function FvTemplateQualityPanel({ items, local = false }: { items: FvTemplateQualityItem[]; local?: boolean }) {
  const t = useT();
  const critical = items.filter((item) => item.level === "critical").length;
  const warnings = items.filter((item) => item.level === "warning").length;
  const ok = critical === 0 && warnings === 0;

  return (
    <div className={`rounded-md border p-4 ${ok ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-start gap-2">
          {ok ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-700 mt-0.5" />
          ) : (
            <AlertTriangle className="h-5 w-5 text-amber-700 mt-0.5" />
          )}
          <div>
            <p className={`font-semibold text-sm ${ok ? "text-emerald-900" : "text-amber-950"}`}>
              {local ? t("Prima di utilizzare questo modulo") : ok ? t("Template fotovoltaico pronto alla vendita") : t("Checklist advertiser e venditore")}
            </p>
            <p className={`text-xs mt-0.5 ${ok ? "text-emerald-800" : "text-amber-900"}`}>
              {local ? t("Controlla contenuti aziendali, condizioni e configurazione effettiva. L'anteprima usa dati dimostrativi.") : ok
                ? t("Contenuti, garanzie, FAQ e default economici sono coerenti.")
                : t("{critical} blocchi critici e {warnings} warning da sistemare prima di scalare campagne o inviare offerte.", { critical: String(critical ?? ""), warnings: String(warnings ?? "") })}
            </p>
          </div>
        </div>
        <div className="flex gap-2 text-[11px] font-semibold">
          <span className="rounded-full bg-white/80 px-2 py-1 text-rose-700">{t("Critici {critical}", { critical: String(critical ?? "") })}</span>
          <span className="rounded-full bg-white/80 px-2 py-1 text-amber-700">{t("Warning {warnings}", { warnings: String(warnings ?? "") })}</span>
        </div>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {items.slice(0, 6).map((item, idx) => (
          <div key={`${item.title}-${idx}`} className="rounded-md bg-white/80 border border-white px-3 py-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <span
                className={`h-2 w-2 rounded-full ${
                  item.level === "critical"
                    ? "bg-rose-500"
                    : item.level === "warning"
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                }`}
              />
              {item.section && <span className="text-slate-500">{t(item.section)}</span>}
              <span>{t(item.title)}</span>
            </div>
            <p className="text-[11px] text-slate-600 mt-1">{t(item.detail)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function FvSectionHeader({
  title,
  description,
  number,
}: {
  title: string;
  description: string;
  number?: number;
}) {
  return (
    <div className="rounded-md border border-sky-200 bg-sky-50/70 px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sky-700 text-sm font-bold text-white">
          {number ?? "⇅"}
        </div>
        <div>
          <h3 className="text-sm font-semibold text-slate-950">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-600">{description}</p>
        </div>
      </div>
    </div>
  );
}

// ─── Preset di copy "1-click" per le sezioni testo (parità con Serramenti) ──
// Testi pronti professionali: chi non sa scrivere sceglie e adatta in 1 click.
const FV_COPY_PRESETS: Record<string, Array<{ id: string; label: string; descr: string; html: string }>> = {
  presentazione_impresa_html: [
    {
      id: "specialisti",
      label: "Specialisti FV",
      descr: "Focus esclusivo sul fotovoltaico, un solo interlocutore.",
      html: "<p>Siamo specializzati esclusivamente in fotovoltaico residenziale e commerciale: progettazione, installazione chiavi in mano, pratiche GSE/ENEA e assistenza post-vendita. Un unico interlocutore dal sopralluogo all'allaccio.</p>",
    },
    {
      id: "esperienza",
      label: "Esperienza + numeri",
      descr: "Squadra interna, materiali di marca, monitoraggio.",
      html: "<p>Da anni installiamo impianti fotovoltaici con accumulo sul territorio. Squadra interna certificata, materiali di marca con garanzie reali e monitoraggio della produzione: ti seguiamo prima, durante e dopo l'installazione.</p>",
    },
  ],
  valore_proposta_html: [
    {
      id: "analisi",
      label: "Analisi su misura",
      descr: "Consumi, tetto, incentivi, accumulo: numeri chiari.",
      html: "<p>Analizziamo i tuoi consumi reali, l'esposizione del tetto, gli incentivi disponibili e l'accumulo più adatto. Ti consegniamo numeri chiari — produzione, risparmio e rientro — senza sorprese.</p>",
    },
    {
      id: "chiavi",
      label: "Chiavi in mano",
      descr: "Gestiamo tutto noi, dalla pratica all'allaccio.",
      html: "<p>Dalla pratica alla connessione gestiamo tutto noi: dimensionamento, permessi, installazione, collaudo e attivazione GSE. Tu pensi solo a iniziare a risparmiare.</p>",
    },
  ],
  percorso_cliente_intro: [
    {
      id: "trasparente",
      label: "Iter trasparente",
      descr: "Le fasi una per una, sai sempre a che punto siamo.",
      html: "<p>Ti accompagniamo passo dopo passo: sopralluogo e analisi consumi, progetto e preventivo chiaro, pratiche e permessi, installazione e collaudo, attivazione e monitoraggio. Sai sempre a che punto siamo.</p>",
    },
    {
      id: "tempi",
      label: "Tempi e responsabilità",
      descr: "Ogni fase con tempi e referente definiti.",
      html: "<p>Ogni fase ha tempi e responsabili definiti. Dalla firma all'allaccio gestiamo pratiche, materiali e cantiere; tu hai un referente unico per qualsiasi domanda.</p>",
    },
  ],
  consulente_descrizione_default: [
    {
      id: "referente",
      label: "Referente unico",
      descr: "Un solo riferimento per tecnica ed economia.",
      html: "<p>Il tuo consulente resta il riferimento unico per tutto il progetto: risponde a dubbi tecnici ed economici e coordina squadra e pratiche fino all'attivazione.</p>",
    },
    {
      id: "consulenza",
      label: "Consulenza, non vendita",
      descr: "Niente pressioni, scelta giusta per consumi e budget.",
      html: "<p>Niente pressioni: il consulente ti aiuta a scegliere la soluzione giusta per i tuoi consumi e il tuo budget, con numeri trasparenti e tempi realistici.</p>",
    },
  ],
};

/** Riga di chip "Testi pronti" sopra un RichTextEditor: applica un preset di copy
 *  (con conferma se il campo ha già contenuto). */
function CopyPresetRow({
  field,
  current,
  onPick,
  disabled = false,
}: {
  field: keyof typeof FV_COPY_PRESETS;
  current: string;
  onPick: (html: string) => void;
  disabled?: boolean;
}) {
  const t = useT();
  if (disabled) return null;
  const presets = FV_COPY_PRESETS[field] ?? [];
  if (presets.length === 0) return null;
  const hasContent = current.replace(/<[^>]*>/g, "").trim().length > 0;
  return (
    <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
        <Wand2 className="h-3 w-3" /> {t("Testi pronti:")}
      </span>
      {presets.map((p) => (
        <button
          key={p.id}
          type="button"
          title={t(p.descr)}
          onClick={() => {
            if (hasContent && !window.confirm(t("Sostituire il testo attuale con questo preset?"))) return;
            onPick(p.html);
          }}
          className="px-2 py-0.5 text-[11px] font-semibold rounded-md border border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:text-sky-700 transition-colors"
        >
          {t(p.label)}
        </button>
      ))}
    </div>
  );
}

export function FotovoltaicoTemplateEditor({ embedded: _embedded = false, localModule }: Props) {
  const t = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: template, isLoading } = useFvTemplatePdf();
  const {
    macrocategorie: listinoMacrocategorie,
    isLoading: isLoadingListinoMacrocategorie,
  } = useListinoMacrocategorie();
  const upsertMut = useFvUpsertTemplatePdf();
  const sectionParam = searchParams.get("section");
  const initialSection: FvEditorSection = isFvEditorSection(sectionParam) ? sectionParam : "brand";

  const [form, setForm] = useState<FvTemplate>(() => localModule ? normalizeTemplate(localModule.template) : {});
  const [moduleDefaults] = useState(() => localModule ? createFullFvTemplate(localModule.template, localModule.template.company_id, localModule.id) : null);
  // Dati ereditati dal Profilo azienda → placeholder anagrafica (UX allineata a Serramenti).
  const companyAnagrafica = useCompanyAnagraficaForTemplate();
  // Il PDF, senza un logo nel modello, usa quello aziendale (fv-genera-pdf,
  // _shared/logoAzienda.ts): l'anteprima fa lo stesso.
  const { effectiveCompany } = useAuth();
  const logoAnteprima = (form.logo_url as string | null) || effectiveCompany?.logo_url || null;
  const companyId = useEffectiveCompanyId();
  const [dirty, setDirty] = useState(false);
  const [localSaved, setLocalSaved] = useState(localModule?.saved ?? true);
  const onDirtyChange = localModule?.onDirtyChange;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  // Chiudere/ricaricare la scheda con modifiche non salvate ora chiede conferma
  // (il salvataggio qui è solo manuale: prima si perdeva tutto in silenzio).
  useBeforeUnload(dirty);
  const [paginaPersonalizzata,setPaginaPersonalizzata]=useState("cover");
  const [activeSection, setActiveSection] = useState<FvEditorSection>(initialSection);

  const [delRecIdx, setDelRecIdx] = useState<number | null>(null);
  const [delCertIdx, setDelCertIdx] = useState<number | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingCoverLogo, setUploadingCoverLogo] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingFotoTeam, setUploadingFotoTeam] = useState(false);
  const [uploadingRecIdx, setUploadingRecIdx] = useState<number | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const coverLogoInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const fotoTeamInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (localModule || dirty) return;
    if (template) {
      setForm(normalizeTemplate(template as FvTemplate));
      setDirty(false);
    } else if (!isLoading) {
      setForm(normalizeTemplate({}));
    }
  }, [template, isLoading, localModule, dirty]);

  useEffect(() => {
    const section = searchParams.get("section");
    if (isFvEditorSection(section) && section !== activeSection) {
      setActiveSection(section);
    }
  }, [activeSection, searchParams]);

  // NB: nessuno scroll-to-top al cambio sezione — l'utente vuole restare nella
  // stessa posizione di scroll quando passa da una sezione all'altra.

  const selectSection = (section: FvEditorSection) => {
    setActiveSection(section);

    const next = new URLSearchParams(searchParams);
    next.set("section", section);
    setSearchParams(next, { replace: true });
  };

  const update = <K extends keyof FvTemplate>(key: K, value: FvTemplate[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  // Mappa il draft AI (13 campi generici) sui campi del template Fotovoltaico.
  const applyGeneratedFv = (d: AiTemplateDraft) => {
    if (d.cover_title) update("pdf_cover_hero", d.cover_title);
    if (d.cover_subtitle) update("pdf_cover_subhero", d.cover_subtitle);
    if (d.chi_siamo) update("presentazione_impresa_html", d.chi_siamo);
    if (d.soluzione?.length)
      update("valore_proposta_html", d.soluzione.map((i) => `<p><strong>${i.titolo}</strong>${i.descrizione ? " — " + i.descrizione : ""}</p>`).join(""));
    if (d.garanzie?.length)
      update("garanzie_conversione", d.garanzie.map((g) => ({ icona: "shield" as const, titolo: g.titolo, descrizione: g.descrizione ?? "" })));
    if (d.usp?.length)
      update("usp", d.usp.map((item) => ({ titolo: item.titolo, descrizione: item.descrizione ?? "" })));
    if (d.percorso?.length)
      update("percorso_cliente_intro", `<p>${d.percorso.map((item) => `${item.titolo}: ${item.descrizione ?? ""}`).join(". ")}</p>`);
    if (d.cronoprogramma?.length)
      update("cronoprogramma", d.cronoprogramma.map((item) => ({ fase: item.fase, durata: item.durata ?? "da concordare", descrizione: item.descrizione ?? "" })));
    if (d.faq?.length) update("faq_items", d.faq.map((f) => ({ domanda: f.domanda, risposta: f.risposta })));
    if (d.payment_terms_text || d.validity_text) {
      update("condizioni_legali_attivo", true);
      update("condizioni_legali_testo", [d.payment_terms_text, d.validity_text].filter(Boolean).join("\n\n"));
    }
    const validityDays = d.validity_text?.match(/(\d+)\s*giorni/i)?.[1];
    if (validityDays) update("scadenza_validita_preventivo_giorni", Number(validityDays));
    if (d.footer_text) update("pdf_cta_finale_testo", d.footer_text);
  };

  // ─── Cover presets 1-click (parità Serramenti) ───────────────────────────
  // Applica in batch tutti i campi pdf_cover_* del preset selezionato.
  const applyCoverPreset = useCallback((presetId: string) => {
    const preset = COVER_PRESETS.find(item => item.id === presetId);
    if (!preset) return;
    setForm(prev => prev ? { ...prev, ...coverStyleOnly(preset.patch) } : prev);
    setDirty(true);
  }, []);
  // Detection live del preset attivo (evidenzia la card). null = personalizzato.
  const activeCoverPresetId = useMemo(() => detectActiveCoverPreset(form), [form]);
  // Preset stili copertina: collassati di default (occupavano troppo spazio).

  // ─── Galleria immagini stock cover (parità Serramenti) ───────────────────
  const [stockDialogOpen, setStockDialogOpen] = useState(false);
  const [stockCategory, setStockCategory] = useState<CoverStockImage["categoria"] | "all">("all");
  const stockFiltered = useMemo(
    () => localModule && moduleDefaults ? fotoDellaLibreria("fotovoltaico", moduleDefaults.pdf_blocchi).map((f, i): CoverStockImage => ({ id: `modulo-${i}`, url: f.url, thumb: f.url, label: f.nome, categoria: "accumulo" })) : (stockCategory === "all" ? COVER_STOCK_IMAGES : COVER_STOCK_IMAGES.filter((img) => img.categoria === stockCategory)),
    [stockCategory, localModule, moduleDefaults],
  );
  const applyStockImage = useCallback((img: CoverStockImage) => {
    setForm((prev) => ({ ...prev, pdf_cover_image_url: img.url }));
    setDirty(true);
    setStockDialogOpen(false);
  }, []);

  const handleSave = () => {
    if (localModule) {
      try {
        if (!localModule.soloLocale&&companyId !== localModule.template.company_id) throw new Error("L'azienda è cambiata. Riapri il modulo prima di salvare.");
        localModule.save({ ...localModule.template, ...form });
        setLocalSaved(true);
        setDirty(false);
        toast.success(t("Modello salvato"), { description: localModule.soloLocale?t("Salvato soltanto in questo browser. L’ambiente online non è stato modificato."):t("Salvato per l’azienda. Il modello di base non è stato modificato.") });
      } catch (error) { toast.error(t("Salvataggio non riuscito"), { description: String(error) }); }
      return;
    }
    // Cast a Record perché upsert FV accetta Record<string, unknown>
    upsertMut.mutate(sanitizeTemplatePayload(form), {
      onSuccess: () => {
        setDirty(false);
        toast.success(t("Template Fotovoltaico salvato"));
      },
      onError: (e) => toast.error(t("Salvataggio fallito"), { description: String(e) }),
    });
  };

  // ─── Logo upload ──────────────────────────────────────────────────────────
  // I file vanno nella cartella dell'azienda su cui si lavora (anche impersonata
  // o scelta tra più aziende), non in quella del profilo: le policy di
  // fv-progetti guardano quella, sia per caricare sia per firmare. Nel modello
  // va il percorso del file, non un link firmato che scade dopo un anno (vedi
  // supabase/functions/_shared/immaginiModelloPdf.ts).
  const handleLogoUpload = async (file: File) => {
    if (localModule) {
      try { update("logo_url", await readLocalTemplateImage(file)); } catch (error) { toast.error(String(error)); }
      if (logoInputRef.current) logoInputRef.current.value = "";
      return;
    }
    if (!file.type.startsWith("image/")) {
      toast.error(t("Carica un file immagine"));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(t("File troppo grande (max 5 MB)"));
      return;
    }
    setUploadingLogo(true);
    try {
      if (!companyId) throw new Error("Profilo senza azienda");

      const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "png";
      const storagePath = `${companyId}/template-logos/${crypto.randomUUID()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("fv-progetti")
        .upload(storagePath, file, { contentType: file.type, upsert: false });
      if (uploadErr) throw new Error(`Upload fallito: ${uploadErr.message}`);

      update("logo_url", riferimentoImmagine("fv-progetti", storagePath));
      toast.success(t("Logo caricato. Salva per applicare."));
    } catch (e) {
      console.error("[fv-template] logo upload", e);
      toast.error(t("Errore upload logo"), { description: String(e) });
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  };

  const handleCoverLogoUpload = async (file: File) => {
    if (localModule) {
      try { update("pdf_cover_logo_url", await readLocalTemplateImage(file)); } catch (error) { toast.error(String(error)); }
      if (coverLogoInputRef.current) coverLogoInputRef.current.value = "";
      return;
    }
    if (!file.type.startsWith("image/")) {
      toast.error(t("Carica un file immagine"));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(t("File troppo grande (max 5 MB)"));
      return;
    }
    setUploadingCoverLogo(true);
    try {
      if (!companyId) throw new Error("Profilo senza azienda");
      const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "png";
      const storagePath = `${companyId}/template-logos/cover-${crypto.randomUUID()}.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from("fv-progetti")
        .upload(storagePath, file, { contentType: file.type, upsert: false });
      if (uploadErr) throw new Error(`Upload fallito: ${uploadErr.message}`);
      update("pdf_cover_logo_url", riferimentoImmagine("fv-progetti", storagePath));
      toast.success(t("Logo copertina caricato. Salva per applicare."));
    } catch (e) {
      console.error("[fv-template] cover logo upload", e);
      toast.error(t("Errore upload logo copertina"), { description: String(e) });
    } finally {
      setUploadingCoverLogo(false);
      if (coverLogoInputRef.current) coverLogoInputRef.current.value = "";
    }
  };

  const handleCoverUpload = async (file: File) => {
    if (localModule) {
      try { update("pdf_cover_image_url", await readLocalTemplateImage(file)); } catch (error) { toast.error(String(error)); }
      if (coverInputRef.current) coverInputRef.current.value = "";
      return;
    }
    if (!file.type.startsWith("image/")) {
      toast.error(t("Carica un file immagine"));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error(t("File troppo grande (max 8 MB)"));
      return;
    }
    setUploadingCover(true);
    try {
      if (!companyId) throw new Error("Profilo senza azienda");

      const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "jpg";
      const storagePath = `${companyId}/template-covers/${crypto.randomUUID()}.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from("fv-progetti")
        .upload(storagePath, file, { contentType: file.type, upsert: false });
      if (uploadErr) throw new Error(`Upload fallito: ${uploadErr.message}`);

      update("pdf_cover_image_url", riferimentoImmagine("fv-progetti", storagePath));
      toast.success(t("Copertina caricata. Salva per applicare."));
    } catch (e) {
      console.error("[fv-template] cover upload", e);
      toast.error(t("Errore upload copertina"), { description: String(e) });
    } finally {
      setUploadingCover(false);
      if (coverInputRef.current) coverInputRef.current.value = "";
    }
  };

  const fvListinoMacrocategorie = useMemo(
    () => listinoMacrocategorie.filter(listinoMacroIsForFotovoltaico),
    [listinoMacrocategorie],
  );
  const qualityItems = useMemo(
    () =>
      localModule ? [
        { level: "warning", section: "Intervento", title: t("Configurazione da confermare"), detail: t("Modello, compatibilità, capacità utile, potenza e dotazioni devono corrispondere alla fornitura reale.") },
        ...(!form.condizioni_legali_attivo || !String(form.condizioni_legali_testo ?? "").trim() ? [{ level: "critical", section: "Condizioni", title: t("Condizioni da aggiungere"), detail: t("Inserisci e verifica i testi approvati dell'azienda prima di utilizzare il modulo per un'offerta.") }] : []),
        { level: "warning", section: "Azienda", title: t("Verifica i contenuti ereditati"), detail: t("La presentazione proviene dal modello aziendale. Conferma che sia corretta; aggiungi solo referenze e certificazioni reali.") },
      ] as FvTemplateQualityItem[] : buildFvTemplateQualityItems({
        ...form,
        recensioni: form.recensioni?.map(r => ({ ...r })),
        certificazioni: form.certificazioni?.map(r => ({ ...r })),
        cantieri_galleria: form.cantieri_galleria?.map(r => ({ ...r })),
        listino_macrocategorie_fv: fvListinoMacrocategorie,
      }),
    [form, fvListinoMacrocategorie, localModule],
  );
  const qualityCriticalCount = qualityItems.filter((item) => item.level === "critical").length;
  const qualityWarningCount = qualityItems.filter((item) => item.level === "warning").length;
  const aziendale=!!modelloAzienda(form);
  const usaCopertinaIndustriale=aziendale&&copertinaIndustrialeAttiva(form.pdf_blocchi);
  const fotoCopertinaDiSerie=eFotoDiSerie(form.pdf_cover_image_url);
  const editorSections = FV_EDITOR_SECTIONS.filter(section => (aziendale||!section.id.startsWith("page_azienda_"))&&(!localModule || ![...(aziendale?[]:["page_render"]),"strategia"].includes(section.id))).map(section => {
    const key = section.id === "page_percorso" ? "iter" : section.id.replace(/^page_/, "");
    const custom = localModule?.id === "accumulo" ? FV_ACCUMULO_LABELS[key] : undefined;
    return custom ? { ...section, description: custom.descrizione } : section;
  });
  const activeMeta = editorSections.find((section) => section.id === activeSection) ?? editorSections[0];

  const recensioni = form.recensioni ?? [];
  const certificazioni = form.certificazioni ?? [];
  const garanzie = form.garanzie_conversione ?? DEFAULT_FV_GARANZIE;
  const faqItems = form.faq_items ?? DEFAULT_FV_FAQ;
  const uspItems = form.usp ?? DEFAULT_FV_USP;
  const cronoFasi = form.cronoprogramma ?? DEFAULT_FV_CRONOPROGRAMMA;

  // ─── Recensioni ──────────────────────────────────────────────────────────
  const addRecensione = () => {
    update("recensioni", [...recensioni, { quote: "", autore: "", citta: "", intervento: "" }]);
  };
  const updateRecensione = (idx: number, field: keyof FvRecensione, value: string) => {
    const next = [...recensioni];
    next[idx] = { ...next[idx], [field]: value };
    update("recensioni", next);
  };
  const removeRecensione = (idx: number) => {
    update("recensioni", recensioni.filter((_, i) => i !== idx));
    setDelRecIdx(null);
  };

  // ─── Upload immagini (foto azienda + foto impianti recensioni) ─────────────
  // Stesso pattern di logo/cover: bucket fv-progetti, nel modello il percorso del file.
  const uploadTemplateImage = async (file: File, folder: string): Promise<string> => {
    if (localModule) return readLocalTemplateImage(file);
    if (!companyId) throw new Error("Profilo senza azienda");
    const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "jpg";
    const storagePath = `${companyId}/${folder}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from("fv-progetti")
      .upload(storagePath, file, { contentType: file.type, upsert: false });
    if (uploadErr) throw new Error(`Upload fallito: ${uploadErr.message}`);
    return riferimentoImmagine("fv-progetti", storagePath);
  };

  const handleFotoTeamUpload = async (file: File) => {
    if (!file.type.startsWith("image/")) return toast.error(t("Carica un file immagine"));
    if (file.size > 8 * 1024 * 1024) return toast.error(t("File troppo grande (max 8 MB)"));
    setUploadingFotoTeam(true);
    try {
      update("foto_team_url", await uploadTemplateImage(file, "template-team"));
      toast.success(t("Foto azienda caricata. Salva per applicare."));
    } catch (e) {
      toast.error(t("Errore upload foto"), { description: String(e) });
    } finally {
      setUploadingFotoTeam(false);
      if (fotoTeamInputRef.current) fotoTeamInputRef.current.value = "";
    }
  };

  const handleRecensioneFotoUpload = async (idx: number, file: File) => {
    if (!file.type.startsWith("image/")) return toast.error(t("Carica un file immagine"));
    if (file.size > 8 * 1024 * 1024) return toast.error(t("File troppo grande (max 8 MB)"));
    setUploadingRecIdx(idx);
    try {
      updateRecensione(idx, "foto_url", await uploadTemplateImage(file, "template-recensioni"));
      toast.success(t("Foto impianto caricata. Salva per applicare."));
    } catch (e) {
      toast.error(t("Errore upload foto"), { description: String(e) });
    } finally {
      setUploadingRecIdx(null);
    }
  };

  // ─── Certificazioni ──────────────────────────────────────────────────────
  const addCertificazione = () => {
    update("certificazioni", [...certificazioni, { nome: "", ente: "" }]);
  };
  const updateCertificazione = (idx: number, field: keyof FvCertificazione, value: string) => {
    const next = [...certificazioni];
    next[idx] = { ...next[idx], [field]: value };
    update("certificazioni", next);
  };
  const removeCertificazione = (idx: number) => {
    update("certificazioni", certificazioni.filter((_, i) => i !== idx));
    setDelCertIdx(null);
  };

  const addGaranzia = () => {
    update("garanzie_conversione", [
      ...garanzie,
      { icona: "shield", titolo: "", descrizione: "" },
    ]);
  };
  const updateGaranzia = <K extends keyof FvGaranziaConversione>(
    idx: number,
    field: K,
    value: FvGaranziaConversione[K],
  ) => {
    const next = [...garanzie];
    next[idx] = { ...next[idx], [field]: value };
    update("garanzie_conversione", next);
  };
  const removeGaranzia = (idx: number) => {
    update("garanzie_conversione", garanzie.filter((_, i) => i !== idx));
  };

  const addFaq = () => {
    update("faq_items", [...faqItems, { domanda: "", risposta: "" }]);
  };
  const updateFaq = <K extends keyof FvFaqItem>(
    idx: number,
    field: K,
    value: FvFaqItem[K],
  ) => {
    const next = [...faqItems];
    next[idx] = { ...next[idx], [field]: value };
    update("faq_items", next);
  };
  const removeFaq = (idx: number) => {
    update("faq_items", faqItems.filter((_, i) => i !== idx));
  };

  const addUsp = () => {
    update("usp", [...uspItems, { titolo: "", descrizione: "" }]);
  };
  const updateUsp = <K extends keyof FvUspItem>(
    idx: number,
    field: K,
    value: FvUspItem[K],
  ) => {
    const next = [...uspItems];
    next[idx] = { ...next[idx], [field]: value };
    update("usp", next);
  };
  const removeUsp = (idx: number) => {
    update("usp", uspItems.filter((_, i) => i !== idx));
  };

  const addCronoFase = () => {
    update("cronoprogramma", [...cronoFasi, { fase: "", durata: "", descrizione: "" }]);
  };
  const updateCronoFase = <K extends keyof FvCronoprogrammaFase>(
    idx: number,
    field: K,
    value: FvCronoprogrammaFase[K],
  ) => {
    const next = [...cronoFasi];
    next[idx] = { ...next[idx], [field]: value };
    update("cronoprogramma", next);
  };
  const removeCronoFase = (idx: number) => {
    update("cronoprogramma", cronoFasi.filter((_, i) => i !== idx));
  };

  if (!localModule && isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-16" />
        <Skeleton className="h-64" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  // Il contenuto delle pagine che raccontano l'azienda: la sezione della pagina lo
  // mostra sotto occhiello, titolo e introduzione (vedi ContenutoPagina).
  // La sezione aperta, se è una pagina del documento, e se la pagina esce.
  const paginaFv = paginaEditor("fotovoltaico", activeSection);
  const IconaPaginaFv = paginaFv?.icona ?? ImageIcon;
  const ordinePagineFv = normalizeFvPdfPagesOrder(form.pdf_pages_order ?? null).map(p=>aziendale&&FV_AZIENDA_PAGINE_OBBLIGATORIE.has(p.id)?{...p,visible:true}:p);
  const paginaFvVisibile = paginaFv?.pagina ? ordinePagineFv.find((p) => p.id === paginaFv.pagina)?.visible ?? false : false;
  const campoFotoFv = (valore: string | null, onChange: (url: string | null) => void) => (
    <CampoFotoModello localOnly={!!localModule} valore={valore} onChange={onChange} bucket="fv-progetti" cartella={companyId ? `${companyId}/template-blocchi` : null} />
  );

  const contenutiPagine = {
    recensioni: (
      <>
        <FvSettingsCard
          title={t("Recensioni e testimonianze clienti")}
          description={t("Escono nella pagina «Dicono di noi» del PDF, sotto il voto su Google o Trustpilot.")}
          icon={<Quote className="h-4 w-4" />}
        >
          <div className="space-y-3">
            {recensioni.length === 0 && (
              <div className="rounded-md border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
                {t("Nessuna recensione caricata. Aggiungile per mostrare prova sociale ai nuovi clienti.")}
              </div>
            )}
            {recensioni.map((r, idx) => (
              <Card key={idx} className="bg-sky-50/30 border-sky-200">
                <CardHeader className="p-3 pb-2 flex flex-row items-center justify-between">
                  <CardTitle className="text-xs uppercase tracking-wide text-sky-700">{t("Recensione {idx}", { idx: idx + 1 })}</CardTitle>
                  <Button size="sm" variant="ghost" onClick={() => setDelRecIdx(idx)} className="h-7 px-2 text-xs text-rose-600">
                    <Trash2 className="h-3.5 w-3.5 mr-1" /> {t("Rimuovi")}
                  </Button>
                </CardHeader>
                <CardContent className="p-3 pt-0 grid grid-cols-12 gap-2">
                  <div className="col-span-12">
                    <Label className="text-xs">{t("Citazione")}</Label>
                    <Textarea
                      value={r.quote}
                      onChange={(e) => updateRecensione(idx, "quote", e.target.value)}
                      placeholder={t("\"Il nostro impianto produce esattamente come avevano stimato...\"")}
                      rows={3}
                    />
                  </div>
                  <div className="col-span-12 md:col-span-4">
                    <Label className="text-xs">{t("Autore")}</Label>
                    <Input
                      value={r.autore}
                      onChange={(e) => updateRecensione(idx, "autore", e.target.value)}
                      placeholder="Mario R."
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="col-span-6 md:col-span-3">
                    <Label className="text-xs">{t("Città")}</Label>
                    <Input
                      value={r.citta ?? ""}
                      onChange={(e) => updateRecensione(idx, "citta", e.target.value)}
                      placeholder="Milano"
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="col-span-6 md:col-span-5">
                    <Label className="text-xs">{t("Tipo impianto")}</Label>
                    <Input
                      value={r.intervento ?? ""}
                      onChange={(e) => updateRecensione(idx, "intervento", e.target.value)}
                      placeholder={t("6 kWp + accumulo 10 kWh")}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="col-span-12">
                    <Label className="text-xs">{t("Foto impianto installato (opzionale)")}</Label>
                    <div className="flex items-center gap-3 mt-1">
                      {r.foto_url ? (
                        <ImgRiservata
                          src={r.foto_url}
                          alt={t("Impianto installato")}
                          className="h-12 w-16 rounded object-cover border border-slate-200"
                        />
                      ) : (
                        <div className="h-12 w-16 rounded border border-dashed border-slate-300 bg-slate-50" />
                      )}
                      <label
                        className={`inline-flex items-center h-8 px-3 text-xs font-medium rounded-md border border-slate-200 cursor-pointer hover:bg-slate-50 ${
                          uploadingRecIdx === idx ? "opacity-60 pointer-events-none" : ""
                        }`}
                      >
                        {uploadingRecIdx === idx
                          ? t("Caricamento…")
                          : r.foto_url
                            ? t("Cambia foto")
                            : t("Carica foto impianto")}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleRecensioneFotoUpload(idx, f);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      {r.foto_url && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-red-500 hover:text-red-600"
                          onClick={() => updateRecensione(idx, "foto_url", "")}
                        >
                          {t("Rimuovi")}
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
            <Button
              onClick={addRecensione}
              variant="outline"
              className="w-full border-dashed border-2 border-sky-300 hover:bg-sky-50 gap-1"
            >
              <Plus className="h-4 w-4" /> {t("Aggiungi recensione")}
            </Button>
          </div>
        </FvSettingsCard>

        <FvSettingsCard
          title={t("Foto dei vostri impianti")}
          description={t("Le prime tre escono nella pagina «Dicono di noi», sotto le recensioni.")}
          icon={<ImageIcon className="h-4 w-4" />}
        >
          <GalleryLavoriEditor
            localOnly={!!localModule}
            items={(form.gallery_lavori ?? []) as GalleryLavoroItem[]}
            onChange={(items) => update("gallery_lavori", items)}
            bucket="fv-progetti"
            uploadPath={`${companyId}/fotovoltaico/gallery`}
          />
        </FvSettingsCard>
      </>
    ),
    garanzie: (
      <>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs">{t("Garanzie commerciali e operative")}</Label>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => update("garanzie_conversione", moduleDefaults?.garanzie_conversione ?? DEFAULT_FV_GARANZIE)}
              className="h-7 text-[11px]"
            >
              {t("Ripristina default")}
            </Button>
          </div>
          {garanzie.map((garanzia, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 rounded-md border border-slate-200 bg-slate-50/60 p-3">
              <div className="col-span-12 md:col-span-2">
                <Label className="text-xs">{t("Icona")}</Label>
                <UniformSelect
                  value={garanzia.icona ?? "shield"}
                  onChange={(e) =>
                    updateGaranzia(idx, "icona", e.target.value as FvGaranziaConversione["icona"])
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs"
                >
                  {ICONE_EDITORIALI_FV.map(icona=><option key={icona.id} value={icona.id}>{icona.nome}</option>)}
                  <option value="custom">{t("Personalizzata")}</option>
                </UniformSelect>
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-500"><span className="inline-flex" dangerouslySetInnerHTML={{__html:svgIconaEditorialeFv(garanzia.icona,{colore:form.colore_accento,dimensione:24})}}/>{t("Anteprima icona")}</div>
              </div>
              <div className="col-span-12 md:col-span-4">
                <Label className="text-xs">{t("Titolo")}</Label>
                <Input
                  value={garanzia.titolo}
                  onChange={(e) => updateGaranzia(idx, "titolo", e.target.value)}
                  placeholder={t("Sopralluogo tecnico incluso")}
                  className="h-9 text-xs"
                />
              </div>
              <div className="col-span-10 md:col-span-5">
                <Label className="text-xs">{t("Descrizione")}</Label>
                <Input
                  value={garanzia.descrizione}
                  onChange={(e) => updateGaranzia(idx, "descrizione", e.target.value)}
                  placeholder={t("Cosa viene verificato prima della conferma ordine")}
                  className="h-9 text-xs"
                />
              </div>
              <div className="col-span-2 md:col-span-1 flex items-end">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => removeGaranzia(idx)}
                  className="h-9 w-9 text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
          <Button
            type="button"
            onClick={addGaranzia}
            variant="outline"
            className="w-full border-dashed border-2 border-sky-300 hover:bg-sky-50 gap-1"
          >
            <Plus className="h-4 w-4" /> {t("Aggiungi garanzia")}
          </Button>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs">{t("USP — Perché scegliere noi (pagina garanzie)")}</Label>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => update("usp", moduleDefaults?.usp ?? DEFAULT_FV_USP)}
              className="h-7 text-[11px]"
            >
              {t("Ripristina default")}
            </Button>
          </div>
          {uspItems.map((usp, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 rounded-md border border-slate-200 bg-slate-50/60 p-3">
              <div className="col-span-12 md:col-span-4">
                <Label className="text-xs">{t("Punto di forza")}</Label>
                <Input
                  value={usp.titolo}
                  onChange={(e) => updateUsp(idx, "titolo", e.target.value)}
                  placeholder={t("Squadra interna certificata FER")}
                  className="h-9 text-xs"
                />
              </div>
              <div className="col-span-10 md:col-span-7">
                <Label className="text-xs">{t("Descrizione")}</Label>
                <Input
                  value={usp.descrizione}
                  onChange={(e) => updateUsp(idx, "descrizione", e.target.value)}
                  placeholder={t("Perché fa la differenza per il cliente")}
                  className="h-9 text-xs"
                />
              </div>
              <div className="col-span-2 md:col-span-1 flex items-end">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => removeUsp(idx)}
                  className="h-9 w-9 text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
          <Button
            type="button"
            onClick={addUsp}
            variant="outline"
            className="w-full border-dashed border-2 border-sky-300 hover:bg-sky-50 gap-1"
          >
            <Plus className="h-4 w-4" /> {t("Aggiungi punto di forza")}
          </Button>
        </div>

        {/* Certificazioni */}
        <FvSettingsCard
          title={t("Certificazioni e qualifiche")}
          description={t("Escono nella pagina «Chi siamo e garanzie», sotto i punti di forza. Es. Certificazione installatore PV, UNI EN ISO 9001.")}
          icon={<BadgeCheck className="h-4 w-4" />}
        >
          <div className="space-y-2">
            {certificazioni.map((c, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end border-l-4 border-sky-200 pl-3 py-1">
                <div className="col-span-12 md:col-span-6">
                  <Label className="text-xs">{t("Nome certificazione")}</Label>
                  <Input
                    value={c.nome}
                    onChange={(e) => updateCertificazione(idx, "nome", e.target.value)}
                    placeholder={t("Es. Installatore PV qualificato")}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="col-span-10 md:col-span-5">
                  <Label className="text-xs">{t("Ente certificatore")}</Label>
                  <Input
                    value={c.ente ?? ""}
                    onChange={(e) => updateCertificazione(idx, "ente", e.target.value)}
                    placeholder="GSE / ENEA / Bureau Veritas"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="col-span-2 md:col-span-1">
                  <Button size="icon" variant="ghost" onClick={() => setDelCertIdx(idx)} className="h-9 w-9">
                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  </Button>
                </div>
              </div>
            ))}
            <Button
              onClick={addCertificazione}
              variant="outline"
              className="w-full border-dashed border-2 border-sky-300 hover:bg-sky-50 gap-1"
            >
              <Plus className="h-4 w-4" /> {t("Aggiungi certificazione")}
            </Button>
          </div>
        </FvSettingsCard>
      </>
    ),
    domande: (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs">{t("FAQ e obiezioni frequenti")}</Label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => update("faq_items", moduleDefaults?.faq_items ?? DEFAULT_FV_FAQ)}
            className="h-7 text-[11px]"
          >
            {t("Ripristina default")}
          </Button>
        </div>
        {faqItems.map((faq, idx) => (
          <div key={idx} className="grid grid-cols-12 gap-2 rounded-md border border-slate-200 bg-white p-3">
            <div className="col-span-12 md:col-span-4">
              <Label className="text-xs">{t("Domanda")}</Label>
              <Input
                value={faq.domanda}
                onChange={(e) => updateFaq(idx, "domanda", e.target.value)}
                placeholder={t("Conviene sempre l'accumulo?")}
                className="h-9 text-xs"
              />
            </div>
            <div className="col-span-10 md:col-span-7">
              <Label className="text-xs">{t("Risposta")}</Label>
              <Input
                value={faq.risposta}
                onChange={(e) => updateFaq(idx, "risposta", e.target.value)}
                placeholder={t("Dipende da profilo, consumi serali e budget.")}
                className="h-9 text-xs"
              />
            </div>
            <div className="col-span-2 md:col-span-1 flex items-end">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => removeFaq(idx)}
                className="h-9 w-9 text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ))}
        <Button
          type="button"
          onClick={addFaq}
          variant="outline"
          className="w-full border-dashed border-2 border-sky-300 hover:bg-sky-50 gap-1"
        >
          <Plus className="h-4 w-4" /> {t("Aggiungi FAQ")}
        </Button>
      </div>
    ),
  };

  return (
    <div className="space-y-4">
      {/* Top save bar */}
      <div data-template-topbar className="-mx-1 flex items-center justify-between gap-3 border-b border-slate-100 bg-background/95 px-1 py-2.5 backdrop-blur">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="hidden items-center gap-1.5 text-xs sm:flex">
            <span className="text-muted-foreground">{t("Template PDF Fotovoltaico")}</span>
            <span className="text-muted-foreground/40">/</span>
            <span className="truncate font-semibold text-sky-700">{t(activeMeta.label)}</span>
          </div>
          {dirty ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
              {t("● Modifiche non salvate")}
            </span>
          ) : (
            <span className="hidden rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 sm:inline-block">
              {localSaved ? t("✓ Salvato") : t("Modello pronto · non ancora salvato")}
            </span>
          )}
          <span
            className={
              "hidden items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium lg:inline-flex " +
              (qualityCriticalCount > 0
                ? "border-rose-200 bg-rose-50 text-rose-700"
                : qualityWarningCount > 0
                  ? "border-amber-200 bg-amber-50 text-amber-700"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700")
            }
          >
            {qualityCriticalCount > 0 ? "!" : qualityWarningCount > 0 ? "!" : "✓"}
            {t("Qualità:")} {qualityCriticalCount > 0 ? t("{qualityCriticalCount} critici", { qualityCriticalCount: String(qualityCriticalCount ?? "") }) : qualityWarningCount > 0 ? t("{qualityWarningCount} avvisi", { qualityWarningCount: String(qualityWarningCount ?? "") }) : t("pronto")}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {localModule && moduleDefaults && <InterventionTextPicker title={localModule.id === "accumulo" ? t("Accumulo fotovoltaico") : moduleDefaults.pdf_cover_eyebrow || t("Fotovoltaico")} choices={accumuloCopyChoices(moduleDefaults)} onApply={patch => { setForm(prev => ({ ...prev, ...patch })); setDirty(true); }} />}
          {!localModule && <AiTemplateGenerator
            settoreFn="ai-genera-template-fotovoltaico"
            onApply={applyGeneratedFv}
            className="gap-1.5 h-9 px-3 text-sm bg-orange-500 hover:bg-orange-600"
          />}
          {!localModule && <StandardTextTemplatePicker
            module="fotovoltaico"
            onApply={applyGeneratedFv}
            snapshot={form as unknown as Record<string, unknown>}
            className="h-9 px-3 text-sm"
          />}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={() => setPreviewOpen(true)}
            aria-label={t("Anteprima PDF")}
          >
            <Eye className="h-4 w-4" />
            <span className="hidden sm:inline">{t("Anteprima PDF")}</span>
            <span className="sm:hidden">{t("Anteprima")}</span>
          </Button>
          <Button
            onClick={handleSave}
            disabled={(!dirty && localSaved) || upsertMut.isPending}
            className="bg-sky-700 hover:bg-sky-800 gap-1"
            size="sm"
          >
            {upsertMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {t("Salva")}
          </Button>
        </div>
      </div>

      <FvTemplateQualityPanel items={qualityItems} local={!!localModule} />

      <TemplateEditorWorkspace modello={form} moduleId={localModule?.id} azioni={localModule && form && companyId ? (
        <BozzaStudio key={companyId + localModule.id} id={companyId + ":fotovoltaico:" + localModule.id} value={form} dirty={dirty}
          restore={v => { setForm(v); setDirty(true); }} />
      ) : undefined}>
        <TemplateEditorNavigation>
          <nav className={templateEditorLayout.navigationPanel}>
            <div className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {t("Modulo fotovoltaico")}
            </div>
            <div className="space-y-3">
              <TemplateSectionNavigation groups={FV_EDITOR_SECTION_GROUPS.map(group => ({ label: t(group.title), items: group.sections.flatMap(id => { const item = editorSections.find(section => section.id === id); return item ? [{ id: item.id, label: t(item.label), emoji: item.icon, descr: t(item.description) }] : []; }) }))} activeSection={activeSection} onSelect={selectSection} isExcluded={id => orderedSectionExcluded("fotovoltaico", ordinePagineFv, id)} />
            </div>
          </nav>
        </TemplateEditorNavigation>

        <div className={templateEditorLayout.content} data-template-content data-template-editor-content="fotovoltaico">

      {activeSection === "page_cover" && (
        <>
          <FvSectionHeader
            title={t("Copertina")}
            description={t("Come nel serramento: puoi controllare immagine, titolo, sottotitolo dinamico, colori e card cliente della prima pagina.")}
            number={1}
          />
          {/* ─── Preset stili cover 1-click (parità Serramenti) ───────────── */}
          <TemplateCoverStylePicker presets={COVER_PRESETS} activeId={activeCoverPresetId} onApply={applyCoverPreset} />
<div className="my-4"><TemplateCoverTextFields value={{ eyebrow: form.pdf_cover_eyebrow, title: form.pdf_cover_hero, subtitle: form.pdf_cover_subhero, dynamicSubtitle: form.pdf_cover_subhero_template }} onChange={(field, value) => { if (field === "eyebrow") { update("pdf_cover_eyebrow", (value ?? "") || null); }
if (field === "title") { update("pdf_cover_hero", (value ?? "") || null); }
if (field === "subtitle") { update("pdf_cover_subhero", (value ?? "") || null); }
if (field === "dynamicSubtitle") { update("pdf_cover_subhero_template", (value ?? "") || null); } }} dynamicSubtitle  placeholders={(value, onChange) => <PlaceholderChips value={value} onChange={onChange} accumulo={localModule?.id==="accumulo"} />} /></div>
          {/* Colonna singola: l'anteprima è ora nel pannello live globale a destra. */}
          <div className="grid gap-4">
            {aziendale&&<div className="space-y-2 rounded-lg border p-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={usaCopertinaIndustriale} onChange={e=>update("pdf_blocchi",{...form.pdf_blocchi,copertina_industriale:{...(form.pdf_blocchi?.copertina_industriale as Record<string,unknown>|undefined??{}),attiva:e.target.checked}})}/>{t("Copertina industriale editoriale")}</label>{usaCopertinaIndustriale&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={fotoCopertinaDiSerie} checked={fotoCopertinaDiSerie||(form.pdf_blocchi?.copertina_industriale as {foto_illustrativa?:boolean})?.foto_illustrativa===true} onChange={e=>update("pdf_blocchi",{...form.pdf_blocchi,copertina_industriale:{...(form.pdf_blocchi?.copertina_industriale as Record<string,unknown>|undefined??{}),foto_illustrativa:e.target.checked}})}/>{t("Indica la foto come immagine illustrativa")}</label>}{usaCopertinaIndustriale&&<Button type="button" variant="outline" size="sm" onClick={()=>update("pdf_cover_image_url",fotoIndustrialeStandard(modelloAzienda(form)))}>{t("Usa immagine industriale standard")}</Button>}</div>}
            <TemplateCoverDesignControls hasImage={!!form.pdf_cover_image_url} photoHint={usaCopertinaIndustriale?"Foto e testi hanno aree separate. Colori, dimensioni, logo e scheda cliente restano personalizzabili.":undefined} fields={([
{id:"eyebrowSize",kind:"range",value:form.pdf_cover_eyebrow_size ?? 11,min:8,max:14,step:1,unit:"pt",onChange:value=>update("pdf_cover_eyebrow_size", value)},
{id:"titleSize",kind:"range",value:usaCopertinaIndustriale?Math.min(44,form.pdf_cover_title_size??40):form.pdf_cover_title_size??40,hint:usaCopertinaIndustriale?"Dimensione massima: il titolo si adatta se il testo è lungo.":undefined,min:28,max:usaCopertinaIndustriale?44:64,step:1,unit:"pt",onChange:value=>update("pdf_cover_title_size", value)},
{id:"subtitleSize",kind:"range",value:form.pdf_cover_subtitle_size ?? 13,min:10,max:18,step:1,unit:"pt",onChange:value=>update("pdf_cover_subtitle_size", value)},
{id:"overlayOpacity",kind:"range",value:form.pdf_cover_overlay_opacity ?? 62,min:0,max:100,step:1,unit:"%",onChange:value=>update("pdf_cover_overlay_opacity", value)},
{id:"textAlign",kind:"choice",value:form.pdf_cover_text_align ?? "left",choices:COVER_DESIGN_CHOICES.textAlign,onChange:value=>update("pdf_cover_text_align", value as typeof form.pdf_cover_text_align)},
{id:"textVertical",kind:"choice",value:form.pdf_cover_text_vertical ?? "bottom",choices:COVER_DESIGN_CHOICES.textVertical,onChange:value=>update("pdf_cover_text_vertical", value as typeof form.pdf_cover_text_vertical)},
{id:"logoPosition",kind:"choice",value:form.pdf_cover_logo_position ?? "top_left",choices:COVER_DESIGN_CHOICES.logoPosition,onChange:value=>update("pdf_cover_logo_position", value as typeof form.pdf_cover_logo_position)},
{id:"overlayStyle",kind:"choice",value:form.pdf_cover_overlay_style ?? "flat",choices:COVER_DESIGN_CHOICES.overlayStyle,onChange:value=>update("pdf_cover_overlay_style", value as typeof form.pdf_cover_overlay_style)},
{id:"decorationStyle",kind:"choice",value:form.pdf_cover_decoration_style ?? "square",choices:COVER_DESIGN_CHOICES.decorationStyle,onChange:value=>update("pdf_cover_decoration_style", value as typeof form.pdf_cover_decoration_style)},
{id:"textColor",kind:"color",value:form.pdf_cover_text_color,fallback:"#FFFFFF",onChange:value=>update("pdf_cover_text_color", value || null),onReset:()=>update("pdf_cover_text_color", null)},
{id:"backgroundColor",kind:"color",value:form.pdf_cover_bg_color,fallback:"#0F2542",onChange:value=>update("pdf_cover_bg_color", value || null),onReset:()=>update("pdf_cover_bg_color", null)},
{id:"showDecoration",kind:"toggle",value:form.pdf_cover_show_decoration !== false,onChange:value=>update("pdf_cover_show_decoration", value)},
{id:"showClientCard",kind:"toggle",value:form.pdf_cover_show_client_card !== false,onChange:value=>update("pdf_cover_show_client_card", value)}
] satisfies CoverDesignField[]).filter(f=>!usaCopertinaIndustriale||!["textVertical","overlayOpacity","overlayStyle","decorationStyle","showDecoration"].includes(f.id))}><div className="col-span-12 md:col-span-6">
                  <Label className="text-xs">{t("URL immagine cover")}</Label>
                  <Input
                    value={form.pdf_cover_image_url ?? ""}
                    onChange={(e) => update("pdf_cover_image_url", e.target.value || null)}
                    placeholder="https://..."
                    className="h-9 text-xs"
                  />
                </div></TemplateCoverDesignControls>

            <FvSettingsCard title={t("Immagine copertina")}><TemplateImageFieldView imageComponent={ImgRiservata} label={t("Immagine copertina")} value={form.pdf_cover_image_url ?? null} busy={uploadingCover} localOnly={!!localModule} inputRef={coverInputRef} onFile={file => { if (file) return handleCoverUpload(file); }} onRemove={() => update("pdf_cover_image_url", null)} /><Button type="button" size="sm" variant="outline" onClick={() => setStockDialogOpen(true)}>{t("Scegli dalla libreria")}</Button></FvSettingsCard>
          </div>
        </>
      )}

      {/* Branding */}
      {activeSection === "brand" && (
        <>
      <FvSectionHeader
        title={t("Azienda e stile")}
        description={t("Questa sezione allinea il modulo FV alla struttura serramenti: identità, contatti e dati usati nel PDF.")}
        number={1}
      />
      <FvSettingsCard
        title={t("Anagrafica e branding azienda")}
        description={t("Logo, colori e contatti che compaiono nel PDF Fotovoltaico configurabile.")}
        icon={<Building2 className="h-4 w-4" />}
      >
        <div className="grid grid-cols-12 gap-3">
          <div className="col-span-12 md:col-span-3">
            <Label className="text-xs mb-1 block">{t("Logo PDF")}</Label>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleLogoUpload(e.target.files[0])}
            />
            <div
              className="aspect-square rounded-md border-2 border-dashed border-slate-200 bg-muted/20 hover:border-sky-300 hover:bg-sky-50/30 cursor-pointer flex items-center justify-center overflow-hidden relative"
              onClick={() => !uploadingLogo && logoInputRef.current?.click()}
            >
              {form.logo_url ? (
                <ImgRiservata loading="lazy" src={form.logo_url} alt={t("Logo azienda")} className="w-full h-full object-contain p-2" />
              ) : (
                <div className="text-center p-3">
                  <ImageIcon className="h-8 w-8 mx-auto text-muted-foreground/40 mb-1" />
                  <p className="text-[10px] text-muted-foreground">{t("Clicca per caricare")}</p>
                </div>
              )}
              {uploadingLogo && (
                <div className="absolute inset-0 bg-white/80 flex items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-sky-700" />
                </div>
              )}
            </div>
            <div className="flex gap-1 mt-1">
              <Button
                size="sm" variant="outline"
                onClick={() => logoInputRef.current?.click()}
                disabled={uploadingLogo}
                className="flex-1 h-7 text-[11px]"
              >
                <Upload className="h-3 w-3 mr-1" />
                {form.logo_url ? t("Cambia") : t("Carica")}
              </Button>
              {form.logo_url && (
                <Button
                  size="sm" variant="outline"
                  onClick={() => update("logo_url", null)}
                  className="h-7 text-[11px] text-rose-600"
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground mt-1">{t("PNG/JPG, max 5 MB. Sfondo trasparente consigliato.")}</p>
          </div>

          {/* Logo copertina: UNIFORMATO — la copertina usa automaticamente il logo
              principale (il PDF FV usa sempre logo_url). Niente secondo upload. */}
          <div className="col-span-12 md:col-span-3">
            <Label className="text-xs mb-1 block">{t("Logo copertina")}</Label>
            <div className="rounded-md border border-sky-200 bg-sky-50/50 p-2.5 flex items-center gap-2 dark:border-sky-900/40 dark:bg-sky-950/30">
              <div className="h-10 w-10 rounded bg-slate-900 flex items-center justify-center overflow-hidden shrink-0 p-1">
                {form.logo_url ? (
                  <ImgRiservata loading="lazy" src={form.logo_url as string} alt="" className="h-full w-full object-contain" />
                ) : (
                  <ImageIcon className="h-4 w-4 text-slate-500" />
                )}
              </div>
              <p className="text-[10px] text-sky-900 dark:text-sky-200 leading-snug">
                {(() => { const [logoPrima, logoDopo = ""] = t("Usa automaticamente il {logo}. Nessun secondo logo da caricare.").split("{logo}"); return <>{logoPrima}<strong>{t("logo principale")}</strong>{logoDopo}</>; })()}
              </p>
            </div>
          </div>

          <div className="col-span-12 md:col-span-6 grid grid-cols-12 gap-3">
            <div className="col-span-12 md:col-span-6">
              <Label className="text-xs">{t("Colore primario")}</Label>
              <div className="flex gap-2">
                <Input
                  type="color"
                  value={form.colore_primario ?? "#1E3A5F"}
                  onChange={(e) => update("colore_primario", e.target.value)}
                  className="h-9 w-14 p-1 cursor-pointer"
                />
                <Input
                  value={form.colore_primario ?? "#1E3A5F"}
                  onChange={(e) => update("colore_primario", e.target.value)}
                  className="h-9 flex-1 font-mono"
                />
              </div>
            </div>
            <div className="col-span-12 md:col-span-6">
              <Label className="text-xs">{t("Colore accento")}</Label>
              <div className="flex gap-2">
                <Input
                  type="color"
                  value={form.colore_accento ?? "#F97316"}
                  onChange={(e) => update("colore_accento", e.target.value)}
                  className="h-9 w-14 p-1 cursor-pointer"
                />
                <Input
                  value={form.colore_accento ?? "#F97316"}
                  onChange={(e) => update("colore_accento", e.target.value)}
                  className="h-9 flex-1 font-mono"
                />
              </div>
            </div>
            <div className="col-span-12 md:col-span-6">
              <Label className="text-xs">{t("Telefono")}</Label>
              <Input
                value={form.contatto_telefono ?? ""}
                onChange={(e) => update("contatto_telefono", e.target.value)}
                placeholder={inheritedPlaceholder(companyAnagrafica?.telefono, "+39 02 1234 5678")}
                className="h-9"
              />
            </div>
            <div className="col-span-12 md:col-span-6">
              <Label className="text-xs">WhatsApp</Label>
              <Input
                value={form.contatto_whatsapp ?? ""}
                onChange={(e) => update("contatto_whatsapp", e.target.value)}
                placeholder="+39 333 1234567"
                className="h-9"
              />
            </div>
            <div className="col-span-12 md:col-span-6">
              <Label className="text-xs">Email</Label>
              <Input
                type="email"
                value={form.contatto_email ?? ""}
                onChange={(e) => update("contatto_email", e.target.value)}
                placeholder={inheritedPlaceholder(companyAnagrafica?.email, "info@azienda.it")}
                className="h-9"
              />
            </div>
            <div className="col-span-12 md:col-span-6">
              <Label className="text-xs">{t("Sito web")}</Label>
              <Input
                value={form.url_sito ?? ""}
                onChange={(e) => update("url_sito", e.target.value)}
                placeholder="https://azienda.it"
                className="h-9"
              />
            </div>
          </div>
        </div>
      </FvSettingsCard>

        </>
      )}

      {activeSection === "page_testi_immagini" && (<>
        <FvSectionHeader title={t("Testi e immagini di tutte le pagine")} description={t("Personalizza titoli, testi, etichette e immagini. I dati del preventivo rimangono automatici.")}/>
        <Suspense fallback={<p>{t("Caricamento dei contenuti del modello…")}</p>}><FvPersonalizzazionePagine form={form as unknown as Record<string,unknown>} onBlocchi={b=>update("pdf_blocchi",b)} campoFoto={campoFotoFv} renderCampione={localModule?.renderCampione} onPagina={setPaginaPersonalizzata}/></Suspense>
      </>)}
      {activeSection === "page_monitoraggio" && (<>
        <FvSectionHeader title={t("App e monitoraggio")} description={t("Condizioni personalizzabili per questa azienda: app, immagine e servizi facoltativi.")}/>
        <FvMonitoraggioSettings value={leggiMonitoraggioFv(form.pdf_blocchi)} onChange={monitoraggio=>{
          update("pdf_blocchi",{...form.pdf_blocchi,monitoraggio});
          update("pdf_pages_order",normalizeFvPdfPagesOrder(form.pdf_pages_order).map(p=>p.id==="monitoraggio"?{...p,visible:monitoraggio.attivo}:p));
        }}/>

      </>)}
      {activeSection === "page_chi_siamo" && (
        <>
          <FvSectionHeader
            title={t("Chi siamo e garanzie")}
            description={t("La pagina dopo la copertina: chi siete, poi le garanzie, perché scegliervi e le certificazioni (più sotto).")}
            number={2}
          />
          <FvSettingsCard
            title={t("Presentazione azienda")}
            description={t("Racconta specializzazione FV, metodo, squadra e affidabilita operativa.")}
            icon={<Building2 className="h-4 w-4" />}
          >
            <label className="mb-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={normalizeFvPdfPagesOrder(form.pdf_pages_order).some(p=>p.id==="chi_siamo"&&p.visible)} onChange={e=>update("pdf_pages_order",conPaginaVisibile(ordinePagineFv,"chi_siamo",e.target.checked))}/>{t("Presentazione Chi siamo su una pagina dedicata")}</label>
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 md:col-span-5">
                <Label className="text-xs">{t("Titolo pagina")}</Label>
                <Input
                  value={form.chi_siamo_titolo ?? ""}
                  onChange={(e) => update("chi_siamo_titolo", e.target.value || null)}
                  placeholder={t("L'azienda dietro al tuo impianto")}
                  className="h-9 text-xs"
                />
              </div>
              <div className="col-span-12 md:col-span-7">
                <Label className="text-xs">{t("Foto team / azienda")}</Label>
                <div className="flex items-center gap-3 mt-1">
                  {form.foto_team_url ? (
                    <ImgRiservata
                      src={form.foto_team_url}
                      alt={t("Foto azienda")}
                      className="h-12 w-16 rounded object-cover border border-slate-200"
                    />
                  ) : (
                    <div className="h-12 w-16 rounded border border-dashed border-slate-300 bg-slate-50" />
                  )}
                  <input
                    ref={fotoTeamInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFotoTeamUpload(f);
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploadingFotoTeam}
                    onClick={() => fotoTeamInputRef.current?.click()}
                  >
                    {uploadingFotoTeam
                      ? t("Caricamento…")
                      : form.foto_team_url
                        ? t("Cambia")
                        : t("Carica foto")}
                  </Button>
                  {form.foto_team_url && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-red-500 hover:text-red-600"
                      onClick={() => update("foto_team_url", null)}
                    >
                      {t("Rimuovi")}
                    </Button>
                  )}
                </div>
              </div>
              <div className="col-span-12">
                <Label className="text-xs">{t("Testo Chi siamo")}</Label>
                <CopyPresetRow
                  disabled={!!localModule}
                  field="presentazione_impresa_html"
                  current={form.presentazione_impresa_html ?? ""}
                  onPick={(html) => update("presentazione_impresa_html", html)}
                />
                <RichTextEditor
                  value={form.presentazione_impresa_html ?? ""}
                  onChange={(html) => update("presentazione_impresa_html", html)}
                  placeholder={t("Siamo specializzati in fotovoltaico chiavi in mano, pratiche e assistenza post-installazione…")}
                  minHeight={180}
                />
              </div>
            </div>
          </FvSettingsCard>
        </>
      )}

      {activeSection === "page_percorso" && (
        <>
          <FvSectionHeader
            title={t("Come lavoriamo")}
            description={t("Copy introduttivo della pagina iter: chiarisce tempi, responsabilita e prossime azioni.")}
            number={3}
          />
          <FvSettingsCard
            title={t("Introduzione percorso cliente")}
            icon={<FileText className="h-4 w-4" />}
          >
            <CopyPresetRow
              field="percorso_cliente_intro"
              disabled={!!localModule}
              current={form.percorso_cliente_intro ?? ""}
              onPick={(html) => update("percorso_cliente_intro", html)}
            />
            <RichTextEditor
              value={form.percorso_cliente_intro ?? ""}
              onChange={(html) => update("percorso_cliente_intro", html)}
              minHeight={140}
              placeholder={t("Dal sopralluogo alla connessione, ti accompagniamo in ogni fase…")}
            />
          </FvSettingsCard>
          <FvSettingsCard title={t("Inclusioni, esclusioni e verifiche")} description={t("Perimetro della proposta, modificabile per questo modello.")}>
            <FvAmbitoOffertaSettings value={leggiAmbitoOffertaFv(form.pdf_blocchi)} onChange={ambito=>{
              update("pdf_blocchi",{...form.pdf_blocchi,ambito_offerta:ambito});
              update("pdf_pages_order",conPaginaVisibile(ordinePagineFv,"ambito_offerta",ambito.attivo));
            }}/>
          </FvSettingsCard>
          <FvSettingsCard
            title={t("Cronoprogramma lavori")}
            icon={<Clock className="h-4 w-4" />}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">
                  {t("Fasi della timeline mostrata nella pagina iter del PDF")}
                </Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => update("cronoprogramma", moduleDefaults?.cronoprogramma ?? DEFAULT_FV_CRONOPROGRAMMA)}
                  className="h-7 text-[11px]"
                >
                  {t("Ripristina default")}
                </Button>
              </div>
              {cronoFasi.map((fase, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 rounded-md border border-slate-200 bg-slate-50/60 p-3">
                  <div className="col-span-12 md:col-span-2">
                    <Label className="text-xs">{t("Durata")}</Label>
                    <Input
                      value={fase.durata}
                      onChange={(e) => updateCronoFase(idx, "durata", e.target.value)}
                      placeholder={t("Settimana 1")}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="col-span-12 md:col-span-4">
                    <Label className="text-xs">{t("Fase")}</Label>
                    <Input
                      value={fase.fase}
                      onChange={(e) => updateCronoFase(idx, "fase", e.target.value)}
                      placeholder={t("Firma contratto + pratiche")}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="col-span-10 md:col-span-5">
                    <Label className="text-xs">{t("Descrizione")}</Label>
                    <Input
                      value={fase.descrizione}
                      onChange={(e) => updateCronoFase(idx, "descrizione", e.target.value)}
                      placeholder={t("Cosa succede in questa fase e chi se ne occupa")}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="col-span-2 md:col-span-1 flex items-end">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => removeCronoFase(idx)}
                      className="h-9 w-9 text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
              <Button
                type="button"
                onClick={addCronoFase}
                variant="outline"
                className="w-full border-dashed border-2 border-sky-300 hover:bg-sky-50 gap-1"
              >
                <Plus className="h-4 w-4" /> {t("Aggiungi fase")}
              </Button>
            </div>
          </FvSettingsCard>
        </>
      )}

      {activeSection === "page_consulente" && (
        <>
          <FvSectionHeader
            title={t("Pagina Consulente")}
            description={t("Messaggio del referente commerciale nella pagina finale, utile per dare continuita tra preventivo e follow-up.")}
            number={4}
          />
          <FvSettingsCard
            title={t("Descrizione consulente")}
            icon={<Quote className="h-4 w-4" />}
          >
            <CopyPresetRow
              field="consulente_descrizione_default"
              disabled={!!localModule}
              current={form.consulente_descrizione_default ?? ""}
              onPick={(html) => update("consulente_descrizione_default", html)}
            />
            <RichTextEditor
              value={form.consulente_descrizione_default ?? ""}
              onChange={(html) => update("consulente_descrizione_default", html || null)}
              minHeight={120}
              placeholder={t("Il consulente resta il riferimento unico per firma, pratiche, finanziamento e installazione.")}
            />
          </FvSettingsCard>
        </>
      )}

      {activeSection === "page_render" && (
        <>
          <FvSectionHeader
            title={t("Pagina Render AI / anteprima impianto")}
            description={t("Nota di qualita per evitare promesse sbagliate: il layout e' commerciale finche non viene confermato dal sopralluogo.")}
            number={5}
          />
          <FvSettingsCard
            title={t("Disclaimer anteprima tetto")}
            icon={<AlertTriangle className="h-4 w-4" />}
          >
            <Textarea
              value={form.render_disclaimer ?? ""}
              onChange={(e) => update("render_disclaimer", e.target.value || null)}
              rows={5}
              placeholder={t("L'anteprima del tetto e' una simulazione commerciale: layout definitivo, ombre e passaggi cavi vengono confermati con sopralluogo tecnico.")}
            />
          </FvSettingsCard>
        </>
      )}

      {activeSection === "page_cta" && (
        <>
          <FvSectionHeader
            title={t("I prossimi passi")}
            description={t("Titolo e testo prima della firma: deve trasformare il preventivo in prossima azione.")}
            number={6}
          />
          <FvSettingsCard
            title={t("Call to action e firma")}
            icon={<CheckCircle2 className="h-4 w-4" />}
          >
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 md:col-span-5">
                <Label className="text-xs">{t("Titolo CTA")}</Label>
                <Textarea
                  value={form.pdf_cta_finale_titolo ?? ""}
                  onChange={(e) => update("pdf_cta_finale_titolo", e.target.value || null)}
                  rows={3}
                  placeholder={"Pronto a\niniziare?"}
                />
              </div>
              <div className="col-span-12 md:col-span-7">
                <Label className="text-xs">{t("Testo CTA")}</Label>
                <Textarea
                  value={form.pdf_cta_finale_testo ?? ""}
                  onChange={(e) => update("pdf_cta_finale_testo", e.target.value || null)}
                  rows={3}
                  placeholder={t("<p>Conferma la proposta o prenota un confronto con il consulente per bloccare condizioni e componenti.</p>")}
                />
              </div>
            </div>
          </FvSettingsCard>
        </>
      )}

      {activeSection === "page_ordine" && (
        <>
          <FvSectionHeader
            title={t("Ordine e visibilità delle pagine")}
            description={t("Da qui decidi l'ORDINE e quali pagine mostrare nel PDF: trascina per riordinare, usa l'occhio per nascondere le opzionali. La cover è sempre la prima. Di default 'Chi siamo e garanzie' e 'Percorso cliente' vengono subito dopo la cover.")}
          />
          <FvSettingsCard
            title={t("Tutte le pagine del preventivo")}
            icon={<FileText className="h-4 w-4" />}
          >
            <FvPagesOrderEditor
              ordineDiSerie={moduleDefaults?.pdf_pages_order}
              obbligatorie={aziendale?FV_AZIENDA_PAGINE_OBBLIGATORIE:undefined}
              escluse={aziendale?FV_AZIENDA_PAGINE_NON_APPLICABILI:localModule?new Set([...FV_ACCUMULO_PAGINE_NON_APPLICABILI,"azienda_sintesi","azienda_flussi","azienda_scadenze","azienda_ipotesi"]):new Set(["azienda_sintesi","azienda_flussi","azienda_scadenze","azienda_ipotesi"])}
              notaEscluse={aziendale?"Le pagine economiche residenziali sono sostituite dai capitoli aziendali. I dati economici arrivano dalla fase Finanza.":localModule?undefined:"Le pagine aziendali appartengono ai modelli Fotovoltaico aziende."}
              labels={localModule?.id === "accumulo" ? FV_ACCUMULO_LABELS : undefined}
              value={form.pdf_pages_order ?? null}
              onChange={(next) => update("pdf_pages_order", next)}
              blocchi={form.pdf_blocchi}
              onBlocchi={(v) => update("pdf_blocchi", v)}
              apriSezione={(sezione) => selectSection(sezione as FvEditorSection)}
              campoFoto={campoFotoFv}
            />
          </FvSettingsCard>
        </>
      )}

      {activeSection === "prodotti" && (
        <>
      <FvSectionHeader
        title={t("Macro-categorie dal listino prodotti")}
        description={t("Il PDF FV usa la stessa logica dei serramenti: foto, nomi e descrizioni arrivano dal listino prodotti aziendale.")}
        number={2}
      />
      <FvSettingsCard
        title={t("Sorgente immagini e testi")}
        description={t("Qui controlli lo stato della sorgente. La modifica delle macro-categorie resta centralizzata nel listino prodotti.")}
        icon={<ImageIcon className="h-4 w-4" />}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-sky-100 bg-sky-50/70 p-3">
            <div>
              <p className="text-sm font-semibold text-slate-950">{t("Listino prodotti aziendale")}</p>
              <p className="mt-0.5 text-xs text-slate-600">
                {t("Abilita le macro-categorie per il verticale Fotovoltaico e completa immagine, descrizione e pagina PDF dal listino.")}
              </p>
            </div>
            <Button variant="outline" size="sm" className="h-8 gap-1" asChild>
              <a href="/azienda/impostazioni/listino">
                <ExternalLink className="h-3.5 w-3.5" />
                {t("Apri il listino")}
              </a>
            </Button>
          </div>

          {isLoadingListinoMacrocategorie ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((idx) => (
                <Skeleton key={idx} className="h-32 rounded-md" />
              ))}
            </div>
          ) : fvListinoMacrocategorie.length === 0 ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div>
                  <p className="text-sm font-semibold text-amber-950">
                    {t("Nessuna macro-categoria FV trovata nel listino")}
                  </p>
                  <p className="mt-1 text-xs text-amber-900">
                    {t("Crea o abilita macro-categorie come pannelli, inverter, accumulo e strutture con verticale \"Fotovoltaico\". Il PDF userà quelle immagini senza duplicarle nel template.")}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {fvListinoMacrocategorie.map((macro) => {
                const description = macro.descrizione_estesa || macro.descrizione || "";
                const hasImage = Boolean(macro.immagine_url);
                const hasDescription = description.trim().length >= 40;
                return (
                  <div key={macro.id} className="rounded-md border border-slate-200 bg-white p-3 shadow-sm">
                    <div className="flex gap-3">
                      <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50 text-slate-400">
                        {macro.immagine_url ? (
                          <img loading="lazy"
                            src={macro.immagine_url}
                            alt=""
                            className="h-full w-full object-cover"
                            aria-hidden="true"
                          />
                        ) : (
                          <ImageIcon className="h-7 w-7" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="truncate text-sm font-semibold text-slate-950">
                            {macro.nome}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                            {macro.categoria_tipo}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-3 text-xs text-slate-600">
                          {description || t("Descrizione non compilata nel listino.")}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-medium">
                      <span className={`rounded-full px-2 py-1 ${hasImage ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                        {hasImage ? t("Foto presente") : t("Manca foto")}
                      </span>
                      <span className={`rounded-full px-2 py-1 ${hasDescription ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                        {hasDescription ? t("Testo pronto") : t("Testo breve")}
                      </span>
                      <span className={`rounded-full px-2 py-1 ${macro.mostra_pagina_dedicata_pdf ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                        {macro.mostra_pagina_dedicata_pdf ? t("Pagina PDF attiva") : t("Pagina PDF off")}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </FvSettingsCard>

      <FvSettingsCard
        title={t("Pagine dedicate macrocategoria")}
        description={t("Attiva le pagine PDF storytelling direttamente dal listino prodotti, come nei serramenti.")}
        icon={<FileText className="h-4 w-4" />}
      >
        {localModule ? <p className="rounded-lg border p-4 text-sm">{t("Le schede prodotto provengono dal listino. In questo modello non vengono modificati i dati condivisi.")}</p> : <MacroPagineDedicateManager vertical="fotovoltaico" />}
      </FvSettingsCard>
        </>
      )}

      {activeSection === "strategia" && (
        <>
      <FvSectionHeader
        title={t("Default tecnici e noleggio")}
        description={t("Costi base €/kWp, default di preventivo e noleggio operativo B2B usati per il calcolo dell'offerta.")}
        number={3}
      />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <FvSettingsCard
          title={t("Default tecnici Fotovoltaico")}
          description={t("Valori di controllo per preventivi rapidi, margine e confronto con listini reali.")}
          icon={<Sun className="h-4 w-4" />}
        >
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-6">
              <Label className="text-xs">{t("Costo base €/kWp")}</Label>
              <Input
                type="number"
                min={0}
                value={form.costo_kwp_base ?? ""}
                onChange={(e) => update("costo_kwp_base", optionalNumber(e.target.value))}
                placeholder="1450"
                className="h-9 text-xs"
              />
            </div>
            <div className="col-span-6">
              <Label className="text-xs">{t("Costo accumulo €/kWh")}</Label>
              <Input
                type="number"
                min={0}
                value={form.costo_accumulo_kwh ?? ""}
                onChange={(e) => update("costo_accumulo_kwh", optionalNumber(e.target.value))}
                placeholder="680"
                className="h-9 text-xs"
              />
            </div>
            <div className="col-span-6">
              <Label className="text-xs">{t("Costo pratiche default")}</Label>
              <Input
                type="number"
                min={0}
                value={form.costo_pratiche_default ?? ""}
                onChange={(e) => update("costo_pratiche_default", optionalNumber(e.target.value))}
                placeholder="850"
                className="h-9 text-xs"
              />
            </div>
            <div className="col-span-6">
              <Label className="text-xs">{t("Manutenzione annua")}</Label>
              <Input
                type="number"
                min={0}
                value={form.manutenzione_annua_eur ?? ""}
                onChange={(e) => update("manutenzione_annua_eur", optionalNumber(e.target.value))}
                placeholder="180"
                className="h-9 text-xs"
              />
            </div>
          </div>
        </FvSettingsCard>
      </div>

      <FvSettingsCard
        title={t("Noleggio operativo FV per aziende")}
        description={t("Parametri usati dal preventivatore quando proponi l'alternativa B2B zero anticipo.")}
        icon={<Settings2 className="h-4 w-4" />}
      >
        <div className="space-y-4">
          <label className="flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            <span>
              <span className="block font-medium text-slate-900">{t("Mostra noleggio operativo nel wizard")}</span>
              <span className="block text-[11px] text-slate-600">
                {t("Pensato per PMI, industriali, condomini e CER. I privati restano su cash, rate o tasso zero.")}
              </span>
            </span>
            <input
              type="checkbox"
              checked={form.noleggio_operativo_attivo !== false}
              onChange={(e) => update("noleggio_operativo_attivo", e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-sky-700 focus:ring-sky-700"
            />
          </label>
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-12 md:col-span-4">
              <Label className="text-xs">{t("Durata default (mesi)")}</Label>
              <Input
                type="number"
                min={36}
                max={144}
                step={12}
                value={form.noleggio_durata_default_mesi ?? 84}
                onChange={(e) => update("noleggio_durata_default_mesi", Number(e.target.value) || 84)}
                className="h-9 text-xs"
                disabled={form.noleggio_operativo_attivo === false}
              />
            </div>
            <div className="col-span-12 md:col-span-4">
              <Label className="text-xs">{t("Fattore canone totale %")}</Label>
              <Input
                type="number"
                min={100}
                max={180}
                step={1}
                value={Math.round((form.noleggio_fattore_default ?? 1.18) * 100)}
                onChange={(e) => update("noleggio_fattore_default", (optionalNumber(e.target.value) ?? 118) / 100)}
                className="h-9 text-xs"
                disabled={form.noleggio_operativo_attivo === false}
              />
              <p className="mt-0.5 text-[10px] text-muted-foreground">{t("118% = capitale + servizio/costo finanziario stimato.")}</p>
            </div>
            <div className="col-span-12 md:col-span-4">
              <Label className="text-xs">{t("Beneficio fiscale stimato %")}</Label>
              <Input
                type="number"
                min={0}
                max={45}
                step={1}
                value={Math.round((form.noleggio_aliquota_fiscale_pct ?? 0.24) * 100)}
                onChange={(e) => update("noleggio_aliquota_fiscale_pct", (optionalNumber(e.target.value) ?? 24) / 100)}
                className="h-9 text-xs"
                disabled={form.noleggio_operativo_attivo === false}
              />
            </div>
            <div className="col-span-12">
              <Label className="text-xs">{t("Nota legale/fiscale per proposta e PDF")}</Label>
              <Textarea
                value={form.noleggio_note_legali ?? ""}
                onChange={(e) => update("noleggio_note_legali", e.target.value)}
                rows={3}
                disabled={form.noleggio_operativo_attivo === false}
                placeholder={t("Il noleggio operativo e il trattamento fiscale vanno confermati con partner finanziario e consulente fiscale.")}
              />
            </div>
          </div>
        </div>
      </FvSettingsCard>
        </>
      )}

      {/* Presentazione impresa */}
      {(activeSection === "contenuti" || activeSection === "page_conversione") && (
        <>
      <FvSectionHeader
        title={t("Contenuti commerciali PDF")}
        description={t("Pagina chi siamo, proposta di valore, garanzie, FAQ e condizioni: è la parte che trasforma il calcolo in offerta vendibile.")}
        number={4}
      />
      <FvSettingsCard
        title={t("Presentazione dell'impresa")}
        description={t("Testo che compare nella sezione 'Chi siamo' del PDF. Formatta con la toolbar (grassetto, liste, allineamento).")}
        icon={<Sparkles className="h-4 w-4" />}
      >
        <RichTextEditor
          value={form.presentazione_impresa_html ?? ""}
          onChange={(html) => update("presentazione_impresa_html", html)}
          placeholder={t("Siamo un'azienda specializzata in impianti fotovoltaici chiavi in mano dal 2015…")}
          minHeight={160}
        />
        <p className="text-[10px] text-muted-foreground mt-1">
          {t("Usa la toolbar per formattare (grassetto, corsivo, liste, allineamento).")}
        </p>
      </FvSettingsCard>

      <FvSettingsCard
        title={t("Proposta commerciale e condizioni")}
        description={t("La proposta di valore e le condizioni di vendita. Garanzie e domande frequenti hanno la loro pagina, in «Pagine del PDF».")}
        icon={<ShieldCheck className="h-4 w-4" />}
      >
        <div className="space-y-5">
          <div>
            <Label className="text-xs">{t("Proposta di valore FV")}</Label>
            <CopyPresetRow
              field="valore_proposta_html"
              disabled={!!localModule}
              current={form.valore_proposta_html ?? ""}
              onPick={(html) => update("valore_proposta_html", html)}
            />
            <RichTextEditor
              value={form.valore_proposta_html ?? ""}
              onChange={(html) => update("valore_proposta_html", html)}
              placeholder={t("Analizziamo consumi, tetto, incentivi, accumulo e ritorno economico prima di proporre l'impianto.")}
              minHeight={120}
            />
          </div>

          <div className="grid grid-cols-12 gap-3 border-t border-slate-200 pt-4">
            {/* Le condizioni stanno in «Contratti e condizioni» (07/11/2026): qui si vede cosa esce e si sceglie il modello. */}
            <div className="col-span-12">
              <CondizioniContratto
                localOnly={!!localModule}
                companyId={companyId}
                settore="fotovoltaico"
                nomeModulo="Fotovoltaico"
                attivo={form.condizioni_legali_attivo !== false}
                testo={String(form.condizioni_legali_testo ?? "")}
                onAttivo={(v) => update("condizioni_legali_attivo", v)}
                modelloAssociatoId={form.condizioni_modello_id ?? null}
                onAssocia={(id) => update("condizioni_modello_id", id)}
                recesso={form.modulo_recesso_attivo === true}
                onRecesso={(v) => update("modulo_recesso_attivo", v)}
              />
            </div>
            <label className="col-span-12 flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.urgenza_attiva ?? false}
                onChange={(e) => update("urgenza_attiva", e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-700 focus:ring-sky-700"
              />
              <span>{t("Mostra nota urgenza su validita offerta e disponibilita componenti")}</span>
            </label>
            <div className="col-span-12 md:col-span-4">
              <Label className="text-xs">{t("Titolo urgenza")}</Label>
              <Input
                value={form.urgenza_titolo ?? ""}
                onChange={(e) => update("urgenza_titolo", e.target.value)}
                disabled={!form.urgenza_attiva}
                className="h-9 text-xs"
              />
            </div>
            <div className="col-span-12 md:col-span-8">
              <Label className="text-xs">{t("Descrizione urgenza")}</Label>
              <Input
                value={form.urgenza_descrizione ?? ""}
                onChange={(e) => update("urgenza_descrizione", e.target.value)}
                disabled={!form.urgenza_attiva}
                className="h-9 text-xs"
              />
            </div>
          </div>
        </div>
      </FvSettingsCard>
        </>
      )}

      {/* Economia */}
      {activeSection === "default" && (
        <>
      <FvSectionHeader
        title={t("Default economici e condizioni")}
        description={t("Valori di partenza usati nei nuovi preventivi: validità, recesso, acconto e regole economiche standard.")}
        number={6}
      />
      <FvSettingsCard
        title={t("Default economia preventivo")}
        icon={<FileText className="h-4 w-4" />}
      >
        <div className="grid grid-cols-12 gap-3">
          <div className="col-span-6 md:col-span-4">
            <Label className="text-xs">{t("Validità preventivo (giorni)")}</Label>
            <Input
              type="number"
              value={form.scadenza_validita_preventivo_giorni ?? 30}
              onChange={(e) => update("scadenza_validita_preventivo_giorni", Number(e.target.value) || 30)}
              className="h-9 text-xs"
            />
          </div>
          <div className="col-span-6 md:col-span-4">
            <Label className="text-xs">{t("Recesso (giorni)")}</Label>
            <Input
              type="number"
              value={form.recesso_giorni ?? 14}
              onChange={(e) => update("recesso_giorni", Number(e.target.value) || 14)}
              className="h-9 text-xs"
            />
          </div>
          <div className="col-span-6 md:col-span-4">
            <Label className="text-xs">{t("Acconto %")}</Label>
            <Input
              type="number"
              min={0} max={100} step={5}
              value={form.acconto_pct ?? 30}
              onChange={(e) => update("acconto_pct", Number(e.target.value) || 30)}
              className="h-9 text-xs"
            />
          </div>
        </div>
      </FvSettingsCard>
        </>
      )}

      {aziendale&&paginaFv?.pagina&&isFvPaginaAzienda(paginaFv.pagina)&&(()=>{
        const id=paginaFv.pagina,testi=testiPaginaAzienda(form.pdf_blocchi,id);
        const cambia=(campo:keyof TestiPaginaAzienda,valore:string)=>{const pagine=(form.pdf_blocchi?.azienda_pagine??{}) as Record<string,TestiPaginaAzienda>;update("pdf_blocchi",{...form.pdf_blocchi,azienda_pagine:{...pagine,[id]:{...testi,[campo]:valore}}});};
        return <><FvSectionHeader title={t(paginaFv.voce)} description={t(paginaFv.descrizione)}/><FvSettingsCard title={t("Testi della pagina")}><p className="mb-4 text-sm text-muted-foreground">{t("Personalizza la presentazione. Importi, grafici, scadenze e avvertenze vengono calcolati dal preventivo; le tabelle del noleggio restano in Impostazioni → Finanziamenti.")}</p><div className="space-y-4"><div><Label>{t("Occhiello")}</Label><Input aria-label={t("Occhiello pagina aziendale")} maxLength={160} value={testi.occhiello} onChange={e=>cambia("occhiello",e.target.value)}/></div><div><Label>{t("Titolo")}</Label><Textarea aria-label={t("Titolo pagina aziendale")} maxLength={160} value={testi.titolo} onChange={e=>cambia("titolo",e.target.value)}/></div><div><Label>{t("Introduzione")}</Label><Textarea aria-label={t("Introduzione pagina aziendale")} maxLength={600} value={testi.intro} onChange={e=>cambia("intro",e.target.value)}/></div><label className="flex items-center gap-2"><input type="checkbox" disabled={FV_AZIENDA_PAGINE_OBBLIGATORIE.has(id)} checked={paginaFvVisibile} onChange={e=>update("pdf_pages_order",conPaginaVisibile(ordinePagineFv,id,e.target.checked))}/>{t("Mostra questa pagina nel PDF")}</label></div></FvSettingsCard></>;
      })()}
      {/* Le pagine nuove del documento, una sezione ciascuna (vedi pagineEditor.ts); per
          «Chi siamo e garanzie» e la pagina finale, quello che alla loro sezione mancava. */}
      {paginaFv && !paginaFv.esistente && (
        <>
          <FvSectionHeader title={t(paginaFv.voce)} description={t(paginaFv.descrizione)} />
          <FvSettingsCard title={t(paginaFv.voce)} icon={<IconaPaginaFv className="h-4 w-4" />}>
            <ContenutoPagina
              pagina={paginaFv}
              motore="fotovoltaico"
              settore="fotovoltaico"
              blocchi={form.pdf_blocchi}
              onBlocchi={(v) => update("pdf_blocchi", v)}
              contenuto={paginaFv.testata ? contenutiPagine[paginaFv.testata as keyof typeof contenutiPagine] : undefined}
              campoFoto={campoFotoFv}
              visibile={paginaFv.pagina ? {
                valore: paginaFvVisibile,
                onChange: (v) => update("pdf_pages_order", conPaginaVisibile(ordinePagineFv, paginaFv.pagina as string, v)),
              } : undefined}
            />
          </FvSettingsCard>
        </>
      )}
      {paginaFv?.esistente && (paginaFv.testata || paginaFv.foto) ? (
        <FvSettingsCard
          title={paginaFv.testata ? t("Garanzie, perché sceglierci e certificazioni") : t("Foto della pagina")}
          icon={<IconaPaginaFv className="h-4 w-4" />}
        >
          <ContenutoPagina
            pagina={paginaFv}
            motore="fotovoltaico"
            settore="fotovoltaico"
            blocchi={form.pdf_blocchi}
            onBlocchi={(v) => update("pdf_blocchi", v)}
            contenuto={paginaFv.testata ? contenutiPagine[paginaFv.testata as keyof typeof contenutiPagine] : undefined}
            campoFoto={campoFotoFv}
            soloFoto={!paginaFv.testata}
          />
        </FvSettingsCard>
      ) : null}

        </div>

        {/* ── ANTEPRIMA LIVE preventivo FV — colonna persistente (desktop xl), sotto
            su tablet. HTML vero completo, scrollabile, si aggiorna mentre editi. ── */}
        <aside data-template-preview className={templateEditorLayout.preview}>
          <div className={templateEditorLayout.previewPanel}>
            <Suspense fallback={<div className="h-full rounded-lg border bg-muted/20 flex items-center justify-center text-xs text-muted-foreground">{t("Carico anteprima…")}</div>}>
              <FvLivePreviewPanel
                form={form as unknown as Record<string, unknown>}
                companyName={form.ragione_sociale || companyAnagrafica?.ragione_sociale || null}
                logoUrl={logoAnteprima}
                activeSection={activeSection==="page_testi_immagini"?`pdf:${paginaPersonalizzata}`:activeSection}
                renderCampione={localModule?.renderCampione}
              />
            </Suspense>
          </div>
        </aside>
      </TemplateEditorWorkspace>

      {/* Galleria immagini stock cover (parità Serramenti) */}
      <Dialog open={stockDialogOpen} onOpenChange={setStockDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] flex flex-col p-0 gap-0">
          <DialogHeader className="p-4 pb-3 border-b">
            <DialogTitle className="text-base">{t("📷 Galleria immagini stock")}</DialogTitle>
            <DialogDescription className="text-xs">
              {t("Click su un'immagine per usarla come sfondo cover. Sono immagini curate e incluse nella libreria locale del modulo.")}
            </DialogDescription>
            <div className="flex flex-wrap gap-1 pt-2">
              {COVER_STOCK_CATEGORIE.map((cat) => {
                const isActive = stockCategory === cat.value;
                return (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setStockCategory(cat.value)}
                    className={
                      "text-[11px] px-2 py-1 rounded-md border transition-all gap-1 inline-flex items-center " +
                      (isActive ? "bg-sky-600 text-white border-sky-600 font-semibold" : "bg-white border-slate-200 hover:border-sky-300 text-slate-700")
                    }
                  >
                    <span>{cat.emoji}</span>{cat.label}
                  </button>
                );
              })}
            </div>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto p-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {stockFiltered.map((img) => {
                const isActive = form.pdf_cover_image_url === img.url;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => applyStockImage(img)}
                    className={
                      "group relative aspect-[4/3] rounded-lg overflow-hidden border-2 transition-all focus:outline-none focus:ring-2 focus:ring-sky-400 " +
                      (isActive ? "border-sky-500 shadow-md ring-2 ring-sky-300" : "border-slate-200 hover:border-sky-300 hover:shadow-sm")
                    }
                    title={img.label}
                  >
                    <img src={img.thumb} alt={img.label} className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-2">
                      <span className="text-[10px] font-semibold text-white">{img.label}</span>
                    </div>
                    {isActive && (
                      <div className="absolute top-1.5 right-1.5 bg-sky-500 text-white rounded-full w-5 h-5 flex items-center justify-center shadow">
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            {stockFiltered.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-8">{t("Nessuna immagine in questa categoria.")}</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog conferma rimozione recensione */}
      <AlertDialog open={delRecIdx !== null} onOpenChange={(o) => !o && setDelRecIdx(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Rimuovere la recensione?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Non comparirà più nei nuovi preventivi. I PDF già generati non verranno modificati.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 hover:bg-rose-700"
              onClick={() => delRecIdx !== null && removeRecensione(delRecIdx)}
            >
              {t("Rimuovi")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog conferma rimozione certificazione */}
      <AlertDialog open={delCertIdx !== null} onOpenChange={(o) => !o && setDelCertIdx(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Rimuovere la certificazione?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("Non comparirà più nei nuovi preventivi.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 hover:bg-rose-700"
              onClick={() => delCertIdx !== null && removeCertificazione(delCertIdx)}
            >
              {t("Rimuovi")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Anteprima PDF completa (lazy) */}
      {previewOpen && (
        <Suspense fallback={null}>
          <FvTemplatePreviewDialog
            open={previewOpen}
            renderCampione={localModule?.renderCampione}
            onOpenChange={setPreviewOpen}
            form={form as unknown as Record<string, unknown>}
            companyName={form.ragione_sociale || companyAnagrafica?.ragione_sociale || null}
            logoUrl={logoAnteprima}
          />
        </Suspense>
      )}
    </div>
  );
}
