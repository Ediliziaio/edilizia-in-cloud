import { BozzaStudio } from "@/components/preventivi/BozzaStudio";
import { isSport } from "@/lib/moduli-vendita/sportCatalog";
import { UniformSelect } from "@/components/ui/uniform-select";
import { TemplateSectionNavigation } from "@/components/preventivi/TemplateSectionNavigation";
import { edileSectionExcluded } from "@/components/preventivi/templateNavigationState";
import { withEdilePageVisibility } from "@/components/preventivi/edilePageVisibility";
import { TemplateCoverDesignControls, COVER_DESIGN_CHOICES } from "@/components/preventivi/TemplateCoverDesignControls";
import { TemplateSectionCard as SectionCard, TemplateListItemsEditor as ListItemsEditor, TemplateTestimonianzeEditor as TestimonianzeEditor, TemplateFaqEditor as FaqEditor, TemplateCronoEditor as CronoEditor } from "@/components/preventivi/TemplateContentControls";
import { TemplateImageFieldView } from "@/components/preventivi/TemplateImageFieldView";
import { TemplateCoverStylePicker, TemplateCoverTextFields, coverStyleOnly } from "@/components/preventivi/TemplateCoverControls";
/**
 * RistrutturazioneTemplateEditor — editor del template PDF del verticale
 * Ristrutturazione (Task 20).
 *
 * Modellato su `SerramentiTemplateEditor` ma alla scala di `rst_template_pdf`
 * (un record/azienda, upsert via `useUpsertRstTemplatePdf`). Configura:
 *  - Branding: logo (upload) + 4 colori (primario/secondario/accent/testo)
 *  - Copertina: titolo, sottotitolo, immagine hero (upload)
 *  - Chi siamo: testo + foto (upload) + toggle visibilità
 *  - Liste editabili: esigenze / soluzione / USP ({titolo, descrizione})
 *  - Testimonianze ({autore, ruolo, testo})
 *  - Cronoprogramma fasi ({fase, durata, descrizione}) + toggle visibilità
 *  - Condizioni: pagamenti, validità, footer
 *  - Toggle "mostra margini nel PDF"
 *
 * Stato locale del form seedato UNA volta dal server tramite `key` montaggio
 * (il parent monta con key sul template id quando disponibile) + un effetto di
 * idratazione controllato con un ref "hydrated" per non sovrascrivere edit utente
 * a ogni refetch. Nessun `Date.now()`/`Math.random()` in render: gli id riga
 * delle liste usano un contatore stabile via `useRef`.
 *
 * Upload immagini: bucket PUBLIC `company-photo-library` (pattern StepMedia),
 * path `{company_id}/ristrutturazione/template/{uuid}.{ext}` → URL pubblico
 * stabile salvato nel template (ideale per il PDF, niente signed URL scaduti).
 */
import { templateEditorLayout, TemplateEditorSaveBar, TemplateEditorWorkspace, TemplateEditorNavigation } from "@/components/preventivi/TemplateEditorLayout";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Save, Loader2, Image as ImageIcon, Trash2,
  Palette, FileText, Sparkles, ListChecks, Clock, Building2,
  Eye, EyeOff, BadgeEuro, AlertTriangle, FileSearch, Route, Percent,
  Wand2, Check, ListOrdered,} from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { CondizioniContratto } from "@/components/preventivi/CondizioniContratto";
import { OrdineCapitoli } from "@/components/preventivi/OrdineCapitoli";
import { SezionePaginaEdile } from "@/components/preventivi/SezionePaginaEdile";
import { PAGINE_EDITOR_EDILI } from "@/components/preventivi/pagineEditor";
import { tipografiaDaModello } from "@/components/preventivi/pdf/temaDocumento";

/** Blocco della libreria Template offerte → testo semplice per la textarea. */
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { RichTextEditorSafe } from "@/components/ui/rich-text-editor-safe";
import { useRistrutturazionePDF } from "@/hooks/useRistrutturazionePDF";
import { RistrutturazioneTemplatePreviewDialog } from "@/components/ristrutturazione/RistrutturazioneTemplatePreviewDialog";
import { RistrutturazioneLivePreviewPanel } from "@/components/ristrutturazione/RistrutturazioneLivePreviewPanel";
import { AiTemplateReviewDialog } from "@/components/preventivi/AiTemplateReviewDialog";
import { StandardTextTemplatePicker } from "@/components/preventivi/StandardTextTemplatePicker";
import { AiSalesProfileForm } from "@/components/preventivi/AiSalesProfileForm";
import { useCompanySalesProfile, EMPTY_SALES_PROFILE, type CompanySalesProfile } from "@/hooks/useCompanySalesProfile";
import {
  useRstTemplatePdf,
  useUpsertRstTemplatePdf,
  useRstBackendReady,
  useEffectiveCompanyId,
  type RstTemplatePatch,
} from "@/hooks/useRistrutturazioneProgetto";
import type {
  RstTemplatePdf, RstListItem, RstFaqItem, RstCronoFase,
  RstProgetto, RstComputoVoce,
} from "@/types/ristrutturazione";
import {
  COVER_PRESETS as RST_COVER_PRESETS,
  detectActiveCoverPreset,
  type CoverPresetPatch,
  type RstCoverPatch,
} from "@/components/ristrutturazione/coverPresets";
import {
  COVER_STOCK_IMAGES,
  COVER_STOCK_CATEGORIE,
} from "@/components/ristrutturazione/coverStockImages";
import { GalleryLavoriEditor } from "@/components/shared/GalleryLavoriEditor";
import type { GalleryLavoroItem } from "@/types/gallery";
import { useBeforeUnload } from "@/hooks/useBeforeUnload";
import { FinanziamentoPromoField } from "@/components/preventivi/FinanziamentoPromoField";
import { fotoPresentazione, readLocalTemplateImage } from "@/lib/moduli-vendita/localTemplateImage";
import { createFullRstTemplate, buildRstModulePreview, type FullRstModuleId } from "@/lib/moduli-vendita/fullRstModules";
import { rstCopyChoices } from "@/lib/moduli-vendita/rstInterventionCopy";
import { InterventionTextPicker } from "@/components/preventivi/modules/InterventionTextPicker";
import { fotoDellaLibreria } from "../../../supabase/functions/_shared/blocchiPreventivo";
import { IVA_PREDEFINITA_PCT } from "@/lib/preventivi/ivaPredefinita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

const BUCKET = "company-photo-library";
const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MB
const ALLOWED_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

// Stili rapidi: applicano in un click i 4 colori del brand. Pura UI (nessun nuovo
// campo/colonna): ogni preset scrive sui colori esistenti via `set(...)`.
const PALETTE_PRESETS: Array<{ nome: string; color_primary: string; color_secondary: string; color_accent: string; color_text: string }> = [
  { nome: "Blu professionale", color_primary: "#1E3A5F", color_secondary: "#F97316", color_accent: "#16A34A", color_text: "#212529" },
  { nome: "Verde natura",      color_primary: "#14532D", color_secondary: "#65A30D", color_accent: "#0EA5E9", color_text: "#1C1917" },
  { nome: "Grafite elegante",  color_primary: "#1F2937", color_secondary: "#D97706", color_accent: "#0891B2", color_text: "#111827" },
  { nome: "Bordeaux caldo",    color_primary: "#7F1D1D", color_secondary: "#B45309", color_accent: "#15803D", color_text: "#1C1917" },
  { nome: "Indaco moderno",    color_primary: "#3730A3", color_secondary: "#EC4899", color_accent: "#10B981", color_text: "#1E1B4B" },
];

// Gli "stili copertina" 1-click sono ora i COVER_PRESETS importati da
// `coverPresets.ts` (8 preset layout completi su pdf_cover_*), applicati via
// applyCoverPreset(). Vedi sezione "Copertina" nell'editor.

// Campi {placeholder} inseribili nei testi della copertina (eyebrow/titolo/
// sottotitolo). Parità con bagni/serramenti: nomi allineati ai campi del
// progetto ristrutturazione. Al click vengono APPESI come token letterale
// `{nome}` nel campo collegato (sostituzione lato preventivo, non qui).
const RST_PLACEHOLDERS = [
  "cliente_nome", "cliente_cognome", "cliente_nome_completo",
  "cantiere_citta", "cantiere_provincia", "tipo_intervento", "anno",
] as const;

/** Chip cliccabili che inseriscono un campo personalizzato nel testo collegato.
 *  Con `targetRef` inserisce al cursore; senza, appende in coda. */
function PlaceholderChips({
  value, onChange, targetRef, label = "Inserisci campo personalizzato (cliccabile):",
}: {
  value: string;
  onChange: (next: string) => void;
  targetRef?: { current: HTMLTextAreaElement | HTMLInputElement | null };
  label?: string;
}) {
  const t = useT();
  const insert = (name: string) => {
    const token = `{${name}}`;
    const el = targetRef?.current;
    const v = value ?? "";
    if (!el || el.selectionStart == null) { onChange(v + token); return; }
    const start = el.selectionStart ?? v.length;
    const end = el.selectionEnd ?? v.length;
    onChange(v.slice(0, start) + token + v.slice(end));
    requestAnimationFrame(() => {
      try { el.focus(); const pos = start + token.length; el.setSelectionRange(pos, pos); } catch { /* input non selezionabile */ }
    });
  };
  return (
    <div className="mt-1.5">
      <p className="text-[10px] text-muted-foreground mb-1">{t(label)}</p>
      <div className="flex flex-wrap gap-1">
        {RST_PLACEHOLDERS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => insert(n)}
            className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-orange-50 hover:border-orange-300 text-slate-600 hover:text-orange-700 transition-colors"
          >
            {`{${n}}`}
          </button>
        ))}
      </div>
    </div>
  );
}

// Forma del form locale: stesso shape del patch persistito + la slice cover
// "preset-driven" (pdf_cover_*). Questi ultimi NON sono sul tipo RstTemplatePdf
// (aggiunti via migration 20271110070000_ristrutturazione_cover_parity.sql e
// letti via cast nel PDF), quindi li tipizziamo qui con RstCoverPatch.
type FormState = Required<Pick<RstTemplatePdf,
  | "pdf_ordine_capitoli" | "pdf_pagine_libere"
  | "logo_url" | "color_primary" | "color_secondary" | "color_accent" | "color_text"
  | "chi_siamo" | "chi_siamo_foto_url" | "esigenze" | "soluzione" | "usp"
  | "testimonianze" | "cronoprogramma" | "cover_title" | "cover_subtitle"
  | "cover_image_url" | "payment_terms_text" | "validity_text" | "footer_text"
  | "show_chi_siamo" | "show_cronoprogramma" | "show_margine"
  | "ragione_sociale" | "indirizzo_completo" | "telefono" | "email" | "partita_iva"
  | "font_family" | "show_footer_version" | "show_footer_legal"
  | "cover_logo_position" | "cover_text_color" | "cover_overlay_opacity"
  | "cover_logo_url"
  | "garanzie" | "faq" | "percorso" | "show_garanzie" | "show_percorso"
  | "cover_title_size" | "cover_text_align"
  | "default_iva_pct" | "default_detrazione_pct" | "default_validita_giorni"
  | "gallery_lavori"
  | "condizioni_legali_attivo" | "condizioni_legali_testo" | "condizioni_modello_id" | "modulo_recesso_attivo" | "pdf_blocchi"
>> & RstCoverPatch & {
  /** Eyebrow + titolo/sottotitolo cover usati dal layout preset (pdf_cover_*). */
  pdf_cover_eyebrow: string | null;
  pdf_cover_hero: string | null;
  pdf_cover_subhero: string | null;
  /** Scala logo cover 60–160% (parity moduli; migration 2026-07-02). */
  pdf_cover_logo_size: number | null;
};

/** Default coerenti con la migration cover-parity (pdf_cover_* su rst_template_pdf). */
const RST_COVER_DEFAULTS: RstCoverPatch & {
  pdf_cover_logo_size: number | null;
  pdf_cover_eyebrow: string | null;
  pdf_cover_hero: string | null;
  pdf_cover_subhero: string | null;
} = {
  pdf_cover_bg_color: null,
  pdf_cover_image_url: null,
  pdf_cover_overlay_opacity: 65,
  pdf_cover_overlay_style: "flat",
  pdf_cover_text_color: "#FFFFFF",
  pdf_cover_text_align: "left",
  pdf_cover_text_vertical: "bottom",
  pdf_cover_eyebrow_size: 10,
  pdf_cover_title_size: 40,
  pdf_cover_subtitle_size: 13,
  pdf_cover_show_decoration: true,
  pdf_cover_decoration_style: "square",
  pdf_cover_show_client_card: true,
  pdf_cover_logo_position: "top_left",
  pdf_cover_eyebrow: null,
  pdf_cover_hero: null,
  pdf_cover_subhero: null,
  pdf_cover_logo_size: null,
};

function templateToForm(t: RstTemplatePdf): FormState {
  // I campi pdf_cover_* non sono sul tipo RstTemplatePdf: leggiamo via cast
  // dalla riga grezza (presenti dopo la migration cover-parity).
  const tc = t as unknown as Partial<RstCoverPatch> & Record<string, unknown>;
  const num = (v: unknown, d: number | null): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : d;
  const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
  return {
    pdf_ordine_capitoli: t.pdf_ordine_capitoli ?? null,
    pdf_pagine_libere: t.pdf_pagine_libere ?? [],
    logo_url: t.logo_url ?? null,
    cover_logo_url: t.cover_logo_url ?? null,
    color_primary: t.color_primary ?? "#1E3A5F",
    color_secondary: t.color_secondary ?? "#F97316",
    color_accent: t.color_accent ?? "#16A34A",
    color_text: t.color_text ?? "#212529",
    chi_siamo: t.chi_siamo ?? "",
    chi_siamo_foto_url: t.chi_siamo_foto_url ?? null,
    esigenze: t.esigenze ?? [],
    soluzione: t.soluzione ?? [],
    usp: t.usp ?? [],
    testimonianze: t.testimonianze ?? [],
    cronoprogramma: t.cronoprogramma ?? [],
    cover_title: t.cover_title ?? "",
    cover_subtitle: t.cover_subtitle ?? "",
    cover_image_url: t.cover_image_url ?? null,
    payment_terms_text: t.payment_terms_text ?? "",
    validity_text: t.validity_text ?? "",
    footer_text: t.footer_text ?? "",
    condizioni_legali_attivo: (t as { condizioni_legali_attivo?: boolean | null }).condizioni_legali_attivo ?? true,
    modulo_recesso_attivo: (t as { modulo_recesso_attivo?: boolean | null }).modulo_recesso_attivo === true,
    pdf_blocchi: (t as { pdf_blocchi?: Record<string, unknown> | null }).pdf_blocchi ?? {},
    condizioni_legali_testo: (t as { condizioni_legali_testo?: string | null }).condizioni_legali_testo ?? "",
    // Il modello di «Contratti e condizioni» associato (07/11/2026): senza, al caricamento si perdeva.
    condizioni_modello_id: (t as { condizioni_modello_id?: string | null }).condizioni_modello_id ?? null,
    show_chi_siamo: t.show_chi_siamo ?? true,
    show_cronoprogramma: t.show_cronoprogramma ?? true,
    show_margine: t.show_margine ?? false,
    ragione_sociale: t.ragione_sociale ?? null,
    indirizzo_completo: t.indirizzo_completo ?? null,
    telefono: t.telefono ?? null,
    email: t.email ?? null,
    partita_iva: t.partita_iva ?? null,
    font_family: t.font_family ?? "helvetica",
    show_footer_version: t.show_footer_version ?? true,
    show_footer_legal: t.show_footer_legal ?? false,
    cover_logo_position: t.cover_logo_position ?? "top_left",
    cover_text_color: t.cover_text_color ?? "#FFFFFF",
    cover_overlay_opacity: t.cover_overlay_opacity ?? 0.4,
    garanzie: t.garanzie ?? [],
    faq: t.faq ?? [],
    percorso: t.percorso ?? [],
    show_garanzie: t.show_garanzie ?? true,
    show_percorso: t.show_percorso ?? true,
    cover_title_size: t.cover_title_size ?? 30,
    cover_text_align: t.cover_text_align ?? "left",
    default_iva_pct: t.default_iva_pct ?? IVA_PREDEFINITA_PCT,
    default_detrazione_pct: t.default_detrazione_pct ?? 50,
    default_validita_giorni: t.default_validita_giorni ?? 30,
    gallery_lavori: t.gallery_lavori ?? null,
    // ─── Cover preset-driven (pdf_cover_*) ───────────────────────────────
    pdf_cover_bg_color: str(tc.pdf_cover_bg_color) ?? RST_COVER_DEFAULTS.pdf_cover_bg_color,
    pdf_cover_image_url: str(tc.pdf_cover_image_url) ?? RST_COVER_DEFAULTS.pdf_cover_image_url,
    pdf_cover_overlay_opacity: num(tc.pdf_cover_overlay_opacity, RST_COVER_DEFAULTS.pdf_cover_overlay_opacity),
    pdf_cover_overlay_style: (tc.pdf_cover_overlay_style as FormState["pdf_cover_overlay_style"]) ?? RST_COVER_DEFAULTS.pdf_cover_overlay_style,
    pdf_cover_text_color: str(tc.pdf_cover_text_color) ?? RST_COVER_DEFAULTS.pdf_cover_text_color,
    pdf_cover_text_align: (tc.pdf_cover_text_align as FormState["pdf_cover_text_align"]) ?? RST_COVER_DEFAULTS.pdf_cover_text_align,
    pdf_cover_text_vertical: (tc.pdf_cover_text_vertical as FormState["pdf_cover_text_vertical"]) ?? RST_COVER_DEFAULTS.pdf_cover_text_vertical,
    pdf_cover_eyebrow_size: num(tc.pdf_cover_eyebrow_size, RST_COVER_DEFAULTS.pdf_cover_eyebrow_size),
    pdf_cover_title_size: num(tc.pdf_cover_title_size, RST_COVER_DEFAULTS.pdf_cover_title_size),
    pdf_cover_subtitle_size: num(tc.pdf_cover_subtitle_size, RST_COVER_DEFAULTS.pdf_cover_subtitle_size),
    pdf_cover_show_decoration: typeof tc.pdf_cover_show_decoration === "boolean" ? tc.pdf_cover_show_decoration : RST_COVER_DEFAULTS.pdf_cover_show_decoration,
    pdf_cover_decoration_style: (tc.pdf_cover_decoration_style as FormState["pdf_cover_decoration_style"]) ?? RST_COVER_DEFAULTS.pdf_cover_decoration_style,
    pdf_cover_show_client_card: typeof tc.pdf_cover_show_client_card === "boolean" ? tc.pdf_cover_show_client_card : RST_COVER_DEFAULTS.pdf_cover_show_client_card,
    pdf_cover_logo_position: (tc.pdf_cover_logo_position as FormState["pdf_cover_logo_position"]) ?? RST_COVER_DEFAULTS.pdf_cover_logo_position,
    pdf_cover_eyebrow: str((tc as Record<string, unknown>).pdf_cover_eyebrow) ?? RST_COVER_DEFAULTS.pdf_cover_eyebrow,
    pdf_cover_hero: str((tc as Record<string, unknown>).pdf_cover_hero) ?? RST_COVER_DEFAULTS.pdf_cover_hero,
    pdf_cover_subhero: str((tc as Record<string, unknown>).pdf_cover_subhero) ?? RST_COVER_DEFAULTS.pdf_cover_subhero,
    pdf_cover_logo_size: num(tc.pdf_cover_logo_size, RST_COVER_DEFAULTS.pdf_cover_logo_size),
  };
}

/** Shape dei testi restituiti dall'edge function ai-genera-template-ristrutturazione. */
interface GeneratedTemplateTexts {
  cover_title?: string | null;
  cover_subtitle?: string | null;
  chi_siamo?: string | null;
  esigenze?: RstListItem[];
  soluzione?: RstListItem[];
  usp?: RstListItem[];
  garanzie?: RstListItem[];
  percorso?: RstListItem[];
  cronoprogramma?: RstCronoFase[];
  faq?: RstFaqItem[];
  payment_terms_text?: string | null;
  validity_text?: string | null;
  footer_text?: string | null;
  condizioni_legali_attivo?: boolean | null;
  condizioni_legali_testo?: string | null;
  modulo_recesso_attivo?: boolean | null;
  pdf_blocchi?: Record<string, unknown> | null;
}

interface Props {
  /** Render dentro la tab Impostazioni (no padding/header extra di pagina). */
  embedded?: boolean;
  localModule?: {
    id: FullRstModuleId;
    template: RstTemplatePdf;
    saved: boolean;
    save: (template: RstTemplatePdf) => void;
    onDirtyChange: (dirty: boolean) => void;
  };
}

export function RistrutturazioneTemplateEditor({ embedded = false, localModule }: Props) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  // Profilo azienda (impostazioni/profilo): usato per mostrare i dati EREDITATI
  // come placeholder nell'anagrafica. Se un campo del template è vuoto, nel PDF
  // viene usato questo valore del profilo (auto-import via fallback nel renderer).
  const { data: companyAnagrafica } = useQuery({
    queryKey: ["rst-template-company-anagrafica", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase
        .from("companies")
        .select("name, business_name, legal_address, legal_city, legal_postal_code, legal_province, phone, email, vat_number")
        .eq("id", companyId!)
        .maybeSingle();
      if (!data) return null;
      const indirizzo = [
        data.legal_address,
        [data.legal_postal_code, data.legal_city].filter(Boolean).join(" "),
        data.legal_province,
      ].filter(Boolean).join(", ");
      return {
        ragione_sociale: (data.business_name || data.name || "").trim() || null,
        indirizzo_completo: indirizzo || null,
        telefono: (data.phone || "").trim() || null,
        email: (data.email || "").trim() || null,
        partita_iva: (data.vat_number || "").trim() || null,
      };
    },
  });
  const { data: template, isLoading } = useRstTemplatePdf();
  const upsert = useUpsertRstTemplatePdf();
  // Probe: il modulo è pubblicato sul DB? Se no, l'editor mostra comunque i default
  // (vedi getRstTemplatePdf) + un banner, e il salvataggio segnala che serve pubblicare.
  const { data: backendReady } = useRstBackendReady();
  const { previewPDF, isGenerating: isPreviewing } = useRistrutturazionePDF();

  const [form, setForm] = useState<FormState | null>(() => localModule ? templateToForm(localModule.template) : null);
  const [dirty, setDirty] = useState(false);
  const [localSaved, setLocalSaved] = useState(localModule?.saved ?? true);
  const [moduleDefaults] = useState(() => localModule ? createFullRstTemplate(localModule.template, localModule.id) : null);
  const onDirtyChange = localModule?.onDirtyChange;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  // Chiudere/ricaricare la scheda con modifiche non salvate ora chiede conferma
  // (il salvataggio qui è solo manuale: prima si perdeva tutto in silenzio).
  useBeforeUnload(dirty);
  const [livePreviewOpen, setLivePreviewOpen] = useState(false);
  // Template "vivo" per l'anteprima in dialog: ricalcolato solo quando il form cambia.
  const previewTemplate = useMemo<RstTemplatePdf | null>(
    () => (form ? ({ id: "preview", company_id: companyId ?? "", ...form } as RstTemplatePdf) : null),
    [form, companyId],
  );
  // Idratazione una-tantum: appena arriva il template lo riversiamo nel form,
  // ma NON sovrascriviamo se l'utente ha già iniziato a editare (dirty).
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (localModule || !template) return;
    if (hydratedRef.current) return;
    setForm(templateToForm(template));
    hydratedRef.current = true;
  }, [template, localModule]);

  const setPageVisibility = (chapter: string, visible: boolean) => {
    setForm(previous => previous ? withEdilePageVisibility(previous, chapter, visible) : previous);
    setDirty(true);
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => {
      if (!prev) return prev;
      const next = { ...prev, [key]: value };
      if (localModule && key === "pdf_cover_image_url") next.cover_image_url = value as string | null;
      if (localModule && key === "cover_title") next.pdf_cover_hero = null;
      if (localModule && key === "cover_subtitle") next.pdf_cover_subhero = null;
      return next;
    });
    setDirty(true);
  };

  // ─── Cover preset 1-click (parità Serramenti) ──────────────────────────────
  // Applica in batch tutti i campi pdf_cover_* di un preset layout.

  const [stockDialogOpen, setStockDialogOpen] = useState(false);
  const [stockCategoria, setStockCategoria] = useState<(typeof COVER_STOCK_CATEGORIE)[number]["value"]>("all");
  const applyCoverPreset = (patch: CoverPresetPatch) => {
    setForm(prev => prev ? { ...prev, ...coverStyleOnly(patch) } : prev);
    setDirty(true);
  };
  // Preset attivo: confronta la slice cover del form con i preset (null = custom).
  const activeCoverPresetId = form ? detectActiveCoverPreset(form) : null;

  const handleSave = async () => {
    if (!form) return;
    const patch: RstTemplatePatch = { ...form };
    try {
      if (localModule) {
        if (localModule.template.company_id !== companyId) throw new Error(t("L'azienda è cambiata. Riapri il modulo prima di salvare."));
        localModule.save({ ...localModule.template, ...form });
        setLocalSaved(true);
      } else await upsert.mutateAsync(patch);
      setDirty(false);
      toast.success(localModule ? t("Modello salvato") : t("Template salvato"), {
        description: localModule ? (import.meta.env.DEV && import.meta.env.VITE_UFFICIO_LOCAL_COPY === "1" ? t("Salvato nella copia locale di prova.") : t("Salvato per l'azienda: lo usano i nuovi preventivi con questo intervento.")) : t("Verrà applicato ai nuovi preventivi ristrutturazione."),
      });
    } catch (e) {
      toast.error(t("Salvataggio non riuscito"), {
        description: e instanceof Error ? e.message : t("Errore sconosciuto"),
      });
    }
  };

  // ─── AI: genera la bozza dei testi del template in un click ────────────────
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const { profile: salesProfile, save: saveSalesProfile } = useCompanySalesProfile();
  const [intake, setIntake] = useState<CompanySalesProfile>(EMPTY_SALES_PROFILE);
  useEffect(() => { if (!aiOpen) setIntake(salesProfile); }, [salesProfile, aiOpen]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [aiDraft, setAiDraft] = useState<GeneratedTemplateTexts | null>(null);

  /** Riversa i testi generati nel form (solo i campi valorizzati: non-distruttivo). */
  const applyGenerated = (g: GeneratedTemplateTexts) => {
    if (g.cover_title) set("cover_title", g.cover_title);
    if (g.cover_subtitle) set("cover_subtitle", g.cover_subtitle);
    if (g.chi_siamo) set("chi_siamo", g.chi_siamo);
    if (g.esigenze?.length) set("esigenze", g.esigenze);
    if (g.soluzione?.length) set("soluzione", g.soluzione);
    if (g.usp?.length) set("usp", g.usp);
    if (g.garanzie?.length) set("garanzie", g.garanzie);
    if (g.percorso?.length) set("percorso", g.percorso);
    if (g.cronoprogramma?.length) set("cronoprogramma", g.cronoprogramma);
    if (g.faq?.length) set("faq", g.faq);
    if (g.payment_terms_text) set("payment_terms_text", g.payment_terms_text);
    if (g.validity_text) set("validity_text", g.validity_text);
    if (g.footer_text) set("footer_text", g.footer_text);
  };

  const handleGenerateAi = async () => {
    if (localModule || aiLoading) return;
    if (!companyId) {
      toast.error(t("Azienda non disponibile"));
      return;
    }
    setAiLoading(true);
    try {
      const descrizione = [
        intake.attivita.trim() && `Cosa fa / da quanto / zona: ${intake.attivita.trim()}`,
        intake.problema.trim() && `Problema tipico del cliente: ${intake.problema.trim()}`,
        intake.usp.trim() && `Cosa lo differenzia (USP): ${intake.usp.trim()}`,
        intake.prove.trim() && `Fatti veri (numeri, garanzie, certificazioni): ${intake.prove.trim()}`,
        intake.offerta.trim() && `Incluso e condizioni: ${intake.offerta.trim()}`,
        intake.obiezioni.trim() && `Domande frequenti del cliente: ${intake.obiezioni.trim()}`,
        intake.vietati.trim() && `Da NON dire mai: ${intake.vietati.trim()}`,
      ].filter(Boolean).join("\n");
      void saveSalesProfile(intake).catch((e) => console.warn("[AI template] profilo vendita non salvato:", e));
      const { data, error } = await supabase.functions.invoke(
        "ai-genera-template-ristrutturazione",
        {
          body: {
            company_id: companyId,
            descrizione: descrizione || undefined,
            cliente_tipo: intake.cliente_tipo,
            tono: intake.voce.trim() || undefined,
          },
        },
      );
      if (error) throw error;
      const payload = data as { success?: boolean; error?: string; generated?: GeneratedTemplateTexts };
      if (!payload?.success || !payload.generated) {
        throw new Error(payload?.error ?? t("Generazione non riuscita"));
      }
      setAiDraft(payload.generated);
      setAiOpen(false);
      setReviewOpen(true);
    } catch (e) {
      toast.error(t("Generazione non riuscita"), {
        description: e instanceof Error ? e.message : t("Riprova tra poco."),
      });
    } finally {
      setAiLoading(false);
    }
  };

  // Anteprima dal vivo del PDF cliente: usa il template in editing + dati di
  // esempio. `previewPDF` non rilegge le tabelle rst_* (passiamo il template) →
  // funziona anche con il modulo non ancora pubblicato sul DB.
  const handlePreview = async () => {
    if (!form || !companyId) return;
    const template: RstTemplatePdf = { id: "preview", company_id: companyId, ...form };
    if (localModule) {
      await previewPDF(buildRstModulePreview(companyId, template, localModule.id));
      return;
    }
    const row = (
      i: number, cap: string, descrizione: string,
      um: RstComputoVoce["unita_misura"], q: number, p: number, cm: number, cl: number,
    ): RstComputoVoce => ({
      id: String(i), progetto_id: "preview", company_id: companyId, capitolo_nome: cap, descrizione,
      unita_misura: um, quantita: q, prezzo_unitario: p, costo_materiali: cm, costo_manodopera: cl,
      sconto_pct: 0, importo: q * p, margine_eur: q * (p - cm - cl),
      margine_pct: p > 0 ? ((p - cm - cl) / p) * 100 : 0, listino_voce_id: null, ordine: i,
    });
    const progetto: RstProgetto = {
      id: "preview", company_id: companyId, code: "ANTEPRIMA", stato: "bozza",
      tipo_intervento: "Ristrutturazione completa",
      cliente_nome: "Mario", cliente_cognome: "Rossi", cliente_email: null, cliente_telefono: null,
      cantiere_indirizzo: "Via Roma 1", cantiere_citta: "Milano", cantiere_provincia: "MI", cantiere_cap: "20100",
      immobile_tipo: "Appartamento", immobile_superficie_mq: 90, immobile_anno: 1975, immobile_piani: 1,
      massimale_detrazione: null, numero_vani: null, altezza_media_m: null,
      opportunita_id: null, cliente_id: null, template_id: null,
      sconto_pct: 0, iva_pct: 10, detrazione_pct: 50,
      totale_imponibile: 0, totale: 0, note: null,
    };
    const computo: RstComputoVoce[] = [
      row(0, "Demolizioni e rimozioni", "Demolizione tramezzi interni", "mq", 25, 18, 2, 10),
      row(1, "Demolizioni e rimozioni", "Rimozione pavimenti esistenti", "mq", 90, 12, 1, 6),
      row(2, "Opere edili", "Nuove pareti divisorie in cartongesso", "mq", 40, 28, 8, 12),
      row(3, "Impianti", "Rifacimento impianto elettrico certificato", "corpo", 1, 6500, 2000, 2500),
      row(4, "Impianti", "Rifacimento impianto idraulico", "corpo", 1, 4200, 1500, 1500),
      row(5, "Finiture", "Posa pavimento gres porcellanato", "mq", 90, 42, 22, 14),
    ];
    await previewPDF({ progetto, computo, media: [], template });
  };

  // ─── Sidebar navigation sezioni ────────────────────────────────────────
  // Layout app-like: sidebar a sinistra + content panel a destra. Una sezione
  // visibile alla volta — niente più scroll infinito. Deeplink via `?section=`.
  type RstSection =
    | "brand"
    | "page_ordine" | "page_cover" | "page_chi_siamo" | "page_percorso" | "page_testimonianze" | "page_crono" | "page_condizioni"
    // Le pagine nuove del documento, una sezione ciascuna (vedi pagineEditor.ts).
    | "page_come_funziona" | "page_protezione" | "page_controlli" | "page_lavori" | "page_compreso" | "page_documenti" | "page_diario" | "page_domande" | "page_chiusura"
    | "garanzie" | "contenuti" | "opzioni";
  const RST_SECTION_GROUPS: Array<{
    label: string;
    items: Array<{ id: RstSection; label: string; emoji: string; descr?: string }>;
  }> = [
    {
      label: t("AZIENDA"),
      items: [
        { id: "brand", label: t("Azienda e stile"), emoji: "🏢", descr: t("Logo e colori del PDF") },
      ],
    },
    {
      label: t("PAGINE DEL PDF"),
      // Una sezione per pagina, nell'ordine in cui escono nel documento: le pagine nuove
      // stanno qui come le altre, non solo in «Ordine e pagine» (vedi pagineEditor.ts).
      items: PAGINE_EDITOR_EDILI.map((p) => isSport(localModule?.id) && p.id === "page_protezione"
        ? { id: p.id as RstSection, label: t("Organizzazione e sicurezza"), emoji: "🚧", descr: t("Accessi e attività durante il cantiere") }
        : ({ id: p.id as RstSection, label: p.voce, emoji: p.emoji, descr: p.descrizione })),
    },
    {
      label: t("DATI & CONTENUTI"),
      items: [
        { id: "contenuti", label: t("Contenuti"),   emoji: "📝", descr: t("Esigenze, soluzione, USP") },
        { id: "opzioni",   label: t("Opzioni PDF"), emoji: "⚙️", descr: t("Visibilità documento") },
      ],
    },
  ];
  const RST_SECTIONS = RST_SECTION_GROUPS.flatMap((g) => g.items);
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionFromUrl = (searchParams.get("section") ?? "brand") as RstSection;
  const activeSection: RstSection = RST_SECTIONS.some((s) => s.id === sectionFromUrl)
    ? sectionFromUrl
    : ("brand" as RstSection);
  const setActiveSection = (id: RstSection) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("section", id);
      return next;
    }, { replace: true });
  };

  if ((!localModule && isLoading) || !form) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const ragioneSocialePdf = form.ragione_sociale?.trim() || companyAnagrafica?.ragione_sociale;
  const contattoPdf = form.telefono?.trim() || companyAnagrafica?.telefono || form.email?.trim() || companyAnagrafica?.email;
  const anagraficaPdfCompleta = Boolean(ragioneSocialePdf && contattoPdf);

  // Il contenuto delle pagine che raccontano l'azienda: la sezione della pagina lo
  // mostra sotto occhiello, titolo e introduzione (vedi SezionePaginaEdile).
  const contenutiPagine = {
    recensioni: (
      <TestimonianzeEditor
        items={form.testimonianze}
        onChange={(items) => set("testimonianze", items)}
      />
    ),
    domande: (
      <FaqEditor items={form.faq} onChange={(items) => set("faq", items)} />
    ),
    garanzie: (
      <ListItemsEditor
        items={form.garanzie}
        onChange={(items) => set("garanzie", items)}
        addLabel={t("Aggiungi garanzia")}
        titlePlaceholder={t("Es. Garanzia 10 anni sulle opere")}
        descPlaceholder={t("Dettaglio (opzionale)")}
      />
    ),
    lavori: (
      <GalleryLavoriEditor
        localOnly={!!localModule}
        items={(form.gallery_lavori ?? []) as GalleryLavoroItem[]}
        onChange={(items) => set("gallery_lavori", items)}
        bucket={BUCKET}
        uploadPath={`${companyId}/ristrutturazione/gallery`}
      />
    ),
  };

  return (
    <div className={cn("space-y-4", embedded ? "" : "mx-auto max-w-4xl p-4")}>
      {!localModule && backendReady === false && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-0.5">
            <p className="font-medium">{t("Modulo Ristrutturazione non ancora pubblicato sul database")}</p>
            <p className="text-amber-800 dark:text-amber-300/90">
              {t("Stai vedendo e modificando i valori predefiniti: l'editor è pienamente funzionante, ma il salvataggio sarà attivo solo dopo la pubblicazione del modulo (applicazione della migrazione sul database).")}
            </p>
          </div>
        </div>
      )}

      {/* ── CTA: genera la bozza dei testi con l'AI ───────────────── */}
      <div className="rounded-xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 p-4 dark:border-orange-900/40 dark:from-orange-950/30 dark:to-amber-950/20">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-500 text-white">
              <Wand2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold">{localModule ? t("Testi pronti per questo intervento") : t("Scrivi il template con l'AI")}</p>
              <p className="text-[12px] text-muted-foreground">
                {localModule ? t("Personalizza le pagine a sinistra e verifica il PDF a destra. Le varianti dedicate modificano solo la sezione scelta.") : t("Genera una bozza dei testi, poi rifinisci e salva.")}
              </p>
            </div>
          </div>
          {!localModule && <Button
            type="button"
            onClick={() => setAiOpen(true)}
            className="shrink-0 gap-1.5 bg-orange-500 hover:bg-orange-600"
          >
            <Sparkles className="h-4 w-4" />
            {t("Genera testi con AI")}
          </Button>}
          {localModule && moduleDefaults ? <InterventionTextPicker title={moduleDefaults.cover_title || t("Ristrutturazione")} choices={rstCopyChoices(localModule.id, moduleDefaults)} onApply={patch => { setForm(prev => prev ? { ...prev, ...patch } : prev); setDirty(true); }} /> : <StandardTextTemplatePicker
            module="ristrutturazione"
            onApply={(draft) => applyGenerated(draft as GeneratedTemplateTexts)}
            snapshot={form as unknown as Record<string, unknown>}
            className="shrink-0"
          />}
        </div>
      </div>

      <TemplateEditorWorkspace modello={form} moduleId={localModule?.id} azioni={localModule && form && companyId ? (
        <BozzaStudio key={companyId + localModule.id} id={companyId + ":ristrutturazione:" + localModule.id} value={form} dirty={dirty}
          restore={v => { setForm(v); setDirty(true); }} />
      ) : undefined}>
        {/* ── SIDEBAR ──────────────────────────────────────────────── */}
        <TemplateEditorNavigation>
          <nav className={templateEditorLayout.navigationPanel}>
            <TemplateSectionNavigation groups={RST_SECTION_GROUPS} activeSection={activeSection} onSelect={setActiveSection} isExcluded={id => edileSectionExcluded(form, id)} />
            {/* Footer sidebar: anteprima live + apri in scheda */}
            <div className="mt-3 space-y-1.5 border-t pt-2">
              <Button
                type="button"
                onClick={() => setLivePreviewOpen(true)}
                size="sm"
                className="h-8 w-full gap-1.5 bg-orange-500 hover:bg-orange-600"
              >
                <Eye className="h-3.5 w-3.5" />
                {t("Anteprima live")}
              </Button>
              <Button
                type="button"
                onClick={() => void handlePreview()}
                disabled={isPreviewing}
                variant="outline"
                size="sm"
                className="h-8 w-full gap-1.5 border-orange-300 text-orange-600 hover:bg-orange-50"
              >
                {isPreviewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSearch className="h-3.5 w-3.5" />}
                {t("Apri in scheda")}
              </Button>
            </div>
          </nav>
        </TemplateEditorNavigation>

        {/* ── CONTENT PANEL ────────────────────────────────────────── */}
        <div data-template-content className={templateEditorLayout.content}>
          {/* Barra di salvataggio: in cima al pannello, scorre con la pagina */}
          <TemplateEditorSaveBar>
            <span className={cn("text-[11px]", dirty ? "text-amber-600" : "text-muted-foreground")}>
              {dirty ? t("Modifiche non salvate") : localSaved ? t("Tutto salvato") : t("Modello pronto · non ancora salvato")}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void handlePreview()}
                disabled={isPreviewing}
                className="gap-1.5"
              >
                {isPreviewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />}
                {t("Anteprima PDF")}
              </Button>
              <Button
                onClick={() => void handleSave()}
                disabled={(!dirty && localSaved) || upsert.isPending}
                className="gap-1.5 bg-orange-500 hover:bg-orange-600"
              >
                {upsert.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {localModule ? t("Salva modello") : t("Salva template")}
              </Button>
            </div>
          </TemplateEditorSaveBar>
          {/* Branding */}
          {activeSection === "brand" && (
            <>
            <SectionCard icon={Palette} title={t("Branding")} description={t("Logo e colori usati nel PDF.")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <ImageUploadField localOnly={!!localModule}
                  label={t("Logo azienda")}
                  hint={t("PNG con sfondo trasparente consigliato.")}
                  value={form.logo_url}
                  companyId={companyId}
                  onChange={(url) => set("logo_url", url)}
                  aspect="aspect-[3/1]"
                />
                <div className="grid grid-cols-2 gap-3">
                  <ColorField label={t("Primario")} value={form.color_primary} onChange={(v) => set("color_primary", v)} />
                  <ColorField label={t("Secondario")} value={form.color_secondary} onChange={(v) => set("color_secondary", v)} />
                  <ColorField label={t("Accent")} value={form.color_accent} onChange={(v) => set("color_accent", v)} />
                  <ColorField label={t("Testo")} value={form.color_text} onChange={(v) => set("color_text", v)} />
                </div>
              </div>

              {/* Stili rapidi: palette pronte che impostano i 4 colori in un click */}
              <div className="mt-4 border-t pt-4">
                <div className="mb-2 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-orange-500" />
                  <Label className="text-xs font-medium">{t("Palette pronte")}</Label>
                </div>
                <div className="flex flex-wrap gap-2">
                  {PALETTE_PRESETS.map((p) => {
                    const isActive =
                      form.color_primary === p.color_primary &&
                      form.color_secondary === p.color_secondary &&
                      form.color_accent === p.color_accent &&
                      form.color_text === p.color_text;
                    return (
                      <button
                        key={p.nome}
                        type="button"
                        onClick={() => {
                          set("color_primary", p.color_primary);
                          set("color_secondary", p.color_secondary);
                          set("color_accent", p.color_accent);
                          set("color_text", p.color_text);
                        }}
                        aria-pressed={isActive}
                        className={cn(
                          "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-all hover:border-orange-300 hover:bg-orange-50",
                          isActive
                            ? "border-orange-400 bg-orange-50 ring-2 ring-orange-300"
                            : "border-input bg-background",
                        )}
                      >
                        <span className="flex shrink-0 items-center gap-0.5">
                          {[p.color_primary, p.color_secondary, p.color_accent, p.color_text].map((c, ci) => (
                            <span
                              key={ci}
                              className="h-3.5 w-3.5 rounded-full border border-black/10"
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </span>
                        <span className="text-[11px] font-medium text-foreground">{t(p.nome)}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[10px] text-muted-foreground">
                  {t("Applica una combinazione coordinata ai 4 colori del brand. Puoi sempre ritoccarli dopo.")}
                </p>
              </div>
            </SectionCard>

            {/* Anagrafica azienda — dati che compaiono in header/footer del PDF */}
            <SectionCard icon={Building2} title={t("Anagrafica azienda")} description={t("Dati che compaiono nell'header e nel footer di ogni preventivo PDF.")}>
              {/* I dati arrivano dal Profilo azienda: se lasci un campo vuoto, nel
                  PDF usiamo il valore del profilo (mostrato come placeholder). */}
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50/60 p-2.5 text-[11px] text-blue-900 dark:border-blue-900/40 dark:bg-blue-950/30 dark:text-blue-200">
                <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {t("Questi dati arrivano dal")}{" "}
                  <Link to="/azienda/impostazioni/profilo" className="font-medium underline">
                    {t("Profilo azienda")}
                  </Link>
                  {". "}{isSport(localModule?.id) ? "" : t("Lascia un campo vuoto per usarli in automatico; compila solo per sovrascriverli nei preventivi ristrutturazione.")}
                </span>
              </div>
              {!anagraficaPdfCompleta && (
                <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/70 p-2.5 text-[11px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    <strong>{t("PDF non ancora pronto per l'invio.")}</strong> {t("Verifica che ragione sociale e almeno telefono o email siano presenti qui o nel Profilo azienda.")}
                  </span>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs">{t("Ragione sociale")}</Label>
                  <Input
                    value={form.ragione_sociale ?? ""}
                    onChange={(e) => set("ragione_sociale", e.target.value)}
                    placeholder={companyAnagrafica?.ragione_sociale ? t("{ragione_sociale} · dal profilo", { ragione_sociale: String(companyAnagrafica.ragione_sociale ?? "") }) : t("Es. Edil Rossi S.r.l.")}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="modello-indirizzo-completo" className="text-xs">{t("Indirizzo completo")}</Label>
                  <CampoIndirizzo
                    id="modello-indirizzo-completo"
                    value={form.indirizzo_completo ?? ""}
                    onChange={(v) => set("indirizzo_completo", v)}
                    placeholder={companyAnagrafica?.indirizzo_completo ? t("{indirizzo_completo} · dal profilo", { indirizzo_completo: String(companyAnagrafica.indirizzo_completo ?? "") }) : t("Es. Via Roma 42 · 20121 Milano (MI)")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("Telefono")}</Label>
                  <Input
                    value={form.telefono ?? ""}
                    onChange={(e) => set("telefono", e.target.value)}
                    placeholder={companyAnagrafica?.telefono ? t("{telefono} · dal profilo", { telefono: String(companyAnagrafica.telefono ?? "") }) : "+39 02 1234 5678"}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Email</Label>
                  <Input
                    type="email"
                    value={form.email ?? ""}
                    onChange={(e) => set("email", e.target.value)}
                    placeholder={companyAnagrafica?.email ? t("{email} · dal profilo", { email: String(companyAnagrafica.email ?? "") }) : "info@azienda.it"}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">P.IVA</Label>
                  <Input
                    value={form.partita_iva ?? ""}
                    onChange={(e) => set("partita_iva", e.target.value)}
                    placeholder={companyAnagrafica?.partita_iva ? t("{partita_iva} · dal profilo", { partita_iva: String(companyAnagrafica.partita_iva ?? "") }) : "IT12345670156"}
                  />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label className="text-xs">{t("Tipografia del documento")}</Label>
                  <UniformSelect
                    value={tipografiaDaModello(form.font_family)}
                    onChange={(e) => set("font_family", e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="lineare">{t("Lineare · titoli e testo senza grazie")}</option>
                    <option value="editoriale">{t("Editoriale · titoli con le grazie, testo lineare")}</option>
                    <option value="classica">{t("Classica · tutto con le grazie")}</option>
                  </UniformSelect>
                  <p className="text-[10px] text-muted-foreground">
                    {t("Cambia davvero il PDF: sono i caratteri che il documento ha già dentro, quindi non c'è niente da scaricare e nessun carattere può mancare alla stampa.")}
                  </p>
                </div>
              </div>
            </SectionCard>

            {/* Footer PDF — toggle informazioni in coda a ogni pagina */}
            <SectionCard icon={FileText} title={t("Footer PDF")} description={t("Cosa mostrare nel piè di pagina di ogni foglio del preventivo.")}>
              <div className="space-y-2">
                <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div>
                    <p className="text-sm font-medium">{t("Mostra info versione nel footer")}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("Aggiunge codice preventivo, data e numero di pagina su ogni foglio.")}
                    </p>
                  </div>
                  <Switch checked={form.show_footer_version} onCheckedChange={(v) => set("show_footer_version", v)} />
                </label>
                <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div>
                    <p className="text-sm font-medium">{t("Mostra footer legale esteso (B2B)")}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("Aggiunge i dati legali dell'azienda (ragione sociale, indirizzo, P.IVA) in coda.")}
                    </p>
                  </div>
                  <Switch checked={form.show_footer_legal} onCheckedChange={(v) => set("show_footer_legal", v)} />
                </label>
              </div>
            </SectionCard>
            </>
          )}

          {/* Copertina */}
          {/* Ordine dei capitoli e pagine libere: stesso blocco degli otto moduli. */}
          {activeSection === "page_ordine" && (
            <SectionCard icon={ListOrdered} title={t("Ordine e pagine")} description={t("In che ordine escono i capitoli, quali nascondere, e le pagine scritte da voi.")}>
              <OrdineCapitoli visibilitySettings={form} onVisibilityChange={setPageVisibility}
                ordine={form.pdf_ordine_capitoli}
                pagine={form.pdf_pagine_libere}
                onOrdine={(v) => set("pdf_ordine_capitoli", v)}
                onPagine={(v) => set("pdf_pagine_libere", v)}
                settore="ristrutturazione"
                blocchi={form.pdf_blocchi}
                onBlocchi={(v) => set("pdf_blocchi", v)}
                apriSezione={(sezione) => setActiveSection(sezione as RstSection)}
                campoFoto={(valore, onChange) => (
                  <ImageUploadField localOnly={!!localModule} label={t("Foto della pagina")} value={valore} companyId={companyId} onChange={onChange} aspect="aspect-[16/9]" />
                )}
              />
            </SectionCard>
          )}

          {activeSection === "page_cover" && (
            <SectionCard icon={FileText} title={t("Copertina")} description={t("Scegli uno stile pronto e personalizza testo, immagine e layout della prima pagina.")}>
              <TemplateCoverStylePicker presets={RST_COVER_PRESETS} activeId={activeCoverPresetId} onApply={id => { const preset = RST_COVER_PRESETS.find(p => p.id === id); if (preset) applyCoverPreset(coverStyleOnly(preset.patch)); }} />
              <TemplateCoverTextFields value={{ eyebrow: form.pdf_cover_eyebrow, title: form.cover_title, subtitle: form.cover_subtitle }} onChange={(field, value) => { if (field === "eyebrow") { set("pdf_cover_eyebrow", (value ?? "")); }
if (field === "title") { set("cover_title", (value ?? "")); }
if (field === "subtitle") { set("cover_subtitle", (value ?? "")); } }}   placeholders={(value, onChange) => <PlaceholderChips value={value} onChange={onChange}  />} />
              <div data-cover-media className="space-y-4">
<ImageUploadField localOnly={!!localModule}
                    label={t("Logo copertina — opzionale (default: logo principale)")}
                    hint={t("Versione chiara/bianca del logo per la copertina con sfondo scuro. Se vuoto, usa il logo principale.")}
                    value={form.cover_logo_url}
                    companyId={companyId}
                    onChange={(url) => set("cover_logo_url", url)}
                    aspect="aspect-[3/1]"
                  />
<ImageUploadField localOnly={!!localModule}
                    label={t("Immagine copertina (sfondo)")}
                    hint={t("Foto pertinente all'intervento. Controlla il ritaglio verticale nell'anteprima.")}
                    value={form.pdf_cover_image_url}
                    companyId={companyId}
                    onChange={(url) => set("pdf_cover_image_url", url)}
                    aspect="aspect-[16/9]"
                  />
<Button type="button" size="sm" variant="outline" onClick={() => setStockDialogOpen(true)}>{t("Scegli dalla libreria")}</Button>
</div>
              <TemplateCoverDesignControls hasImage={!!form.pdf_cover_image_url} fields={[
{ id: "overlayOpacity", kind: "range", value: form.pdf_cover_overlay_opacity ?? 65, min: 0, max: 100, step: 5, unit: "%", onChange: value => set("pdf_cover_overlay_opacity", value) },
{ id: "titleSize", kind: "range", value: form.pdf_cover_title_size ?? 40, min: 28, max: 54, step: 1, unit: "pt", onChange: value => set("pdf_cover_title_size", value) },
{ id: "subtitleSize", kind: "range", value: form.pdf_cover_subtitle_size ?? 13, min: 10, max: 15, step: 1, unit: "pt", onChange: value => set("pdf_cover_subtitle_size", value) },
{ id: "logoSize", kind: "range", value: form.pdf_cover_logo_size ?? 100, min: 60, max: 160, step: 5, unit: "%", onChange: value => set("pdf_cover_logo_size", value) },
{ id: "eyebrowSize", kind: "range", value: form.pdf_cover_eyebrow_size ?? 10, min: 8, max: 12, step: 1, unit: "pt", onChange: value => set("pdf_cover_eyebrow_size", value) },
{ id: "textAlign", kind: "choice", value: form.pdf_cover_text_align ?? "left", choices: COVER_DESIGN_CHOICES.textAlign, onChange: value => set("pdf_cover_text_align", value as typeof form.pdf_cover_text_align) },
{ id: "textVertical", kind: "choice", value: form.pdf_cover_text_vertical ?? "bottom", choices: COVER_DESIGN_CHOICES.textVertical, onChange: value => set("pdf_cover_text_vertical", value as typeof form.pdf_cover_text_vertical) },
{ id: "logoPosition", kind: "choice", value: form.pdf_cover_logo_position ?? "top_left", choices: COVER_DESIGN_CHOICES.logoPosition, onChange: value => set("pdf_cover_logo_position", value as typeof form.pdf_cover_logo_position) },
{ id: "overlayStyle", kind: "choice", value: form.pdf_cover_overlay_style ?? "flat", choices: COVER_DESIGN_CHOICES.overlayStyle, onChange: value => set("pdf_cover_overlay_style", value as typeof form.pdf_cover_overlay_style) },
{ id: "decorationStyle", kind: "choice", value: form.pdf_cover_decoration_style ?? "square", choices: COVER_DESIGN_CHOICES.decorationStyle, onChange: value => set("pdf_cover_decoration_style", value as typeof form.pdf_cover_decoration_style) },
{ id: "textColor", kind: "color", value: form.pdf_cover_text_color, fallback: "#FFFFFF", onChange: value => set("pdf_cover_text_color", value) },
{ id: "backgroundColor", kind: "color", value: form.pdf_cover_bg_color, fallback: "#0F1B2A", onChange: value => set("pdf_cover_bg_color", value) },
{ id: "showDecoration", kind: "toggle", value: !!(form.pdf_cover_show_decoration), onChange: value => set("pdf_cover_show_decoration", value) },
{ id: "showClientCard", kind: "toggle", value: !!(form.pdf_cover_show_client_card), onChange: value => set("pdf_cover_show_client_card", value) }
]} />
            </SectionCard>
          )}

          {/* Chi siamo */}
          {activeSection === "page_chi_siamo" && (
            <SectionCard
              icon={Building2}
              title={t("Chi siamo")}
              description={t("Presentazione dell'impresa nel PDF.")}
              toggle={{ value: !edileSectionExcluded(form, "page_chi_siamo"), onChange: (v) => setPageVisibility("chiSiamo", v), label: t("Mostra nel PDF") }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("Testo presentazione")}</Label>
                  <RichTextEditorSafe
                    value={form.chi_siamo ?? ""}
                    onChange={(html) => set("chi_siamo", html)}
                    placeholder={isSport(localModule?.id) ? t("Presenta le competenze della tua impresa negli impianti sportivi.") : t("Da oltre 20 anni realizziamo ristrutturazioni complete...")}
                    minHeight={160}
                  />
                </div>
                <ImageUploadField localOnly={!!localModule}
                  label={t("Foto azienda / team")}
                  value={form.chi_siamo_foto_url}
                  companyId={companyId}
                  onChange={(url) => set("chi_siamo_foto_url", url)}
                  aspect="aspect-[4/3]"
                />
              </div>
            </SectionCard>
          )}

          {/* Come lavoriamo (percorso) */}
          {activeSection === "page_percorso" && (
            <SectionCard
              icon={Route}
              title={t("Come lavoriamo")}
              description={t("Le fasi del cantiere mostrate nel PDF.")}
              toggle={{ value: !edileSectionExcluded(form, "page_percorso"), onChange: (v) => setPageVisibility("percorso", v), label: t("Mostra nel PDF") }}
            >
              <ListItemsEditor
                items={form.percorso}
                onChange={(items) => set("percorso", items)}
                addLabel={t("Aggiungi fase")}
                titlePlaceholder={t("Es. Sopralluogo e rilievo")}
                descPlaceholder={t("Cosa succede in questa fase (opzionale)")}
              />
            </SectionCard>
          )}

          {/* Cronoprogramma */}
          {activeSection === "page_crono" && (
            <SectionCard
              icon={Clock}
              title={t("Cronoprogramma")}
              description={t("Le fasi tipiche del cantiere con durata indicativa.")}
              toggle={{ value: !edileSectionExcluded(form, "page_crono"), onChange: (v) => setPageVisibility("tempi", v), label: t("Mostra nel PDF") }}
            >
              <CronoEditor
                items={form.cronoprogramma}
                onChange={(items) => set("cronoprogramma", items)}
              />
            </SectionCard>
          )}

          {/* Condizioni */}
          {activeSection === "page_condizioni" && (
            <SectionCard icon={FileText} title={t("Condizioni e firma")} description={t("Imposta pagamenti e validità, poi le clausole e il blocco di accettazione.")}>
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">{t("Pagamenti e validità")}</h3>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("Modalità di pagamento")}</Label>
                  <RichTextEditorSafe
                    value={form.payment_terms_text ?? ""}
                    onChange={(html) => set("payment_terms_text", html)}
                    placeholder={t("30% all'accettazione, 40% a metà lavori, 30% a fine lavori...")}
                    minHeight={100}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("Validità dell'offerta")}</Label>
                  <Input
                    value={form.validity_text ?? ""}
                    onChange={(e) => set("validity_text", e.target.value)}
                    placeholder={t("Preventivo valido 30 giorni dalla data di emissione.")}
                  />
                </div>

                {/* Condizioni generali di contratto: stesso blocco di tutti i moduli. */}
                  <CondizioniContratto localOnly={!!localModule}
                  companyId={companyId}
                  settore="ristrutturazione"
                  attivo={form.condizioni_legali_attivo !== false}
                  testo={form.condizioni_legali_testo ?? ""}
                  onAttivo={(v) => set("condizioni_legali_attivo", v)}
                  nomeModulo="Ristrutturazioni"
                  modelloAssociatoId={form.condizioni_modello_id ?? null}
                  onAssocia={(id) => set("condizioni_modello_id", id)}
                  recesso={form.modulo_recesso_attivo === true}
                  onRecesso={(v) => set("modulo_recesso_attivo", v)}
                />
              </div>
            </SectionCard>
          )}

          {/* Contenuti: Esigenze / Soluzione / USP */}
          {activeSection === "contenuti" && (
            <>
              <SectionCard icon={ListChecks} title={t("Esigenze tipiche")} description={t("I problemi del cliente che il vostro intervento risolve.")}>
                <ListItemsEditor
                  items={form.esigenze}
                  onChange={(items) => set("esigenze", items)}
                  addLabel={t("Aggiungi esigenza")}
                  titlePlaceholder={t("Es. Impianti vecchi e non a norma")}
                  descPlaceholder={t("Dettaglio (opzionale)")}
                />
              </SectionCard>

              <SectionCard icon={Sparkles} title={t("La nostra soluzione")} description={t("Come affrontate il lavoro.")}>
                <ListItemsEditor
                  items={form.soluzione}
                  onChange={(items) => set("soluzione", items)}
                  addLabel={t("Aggiungi voce soluzione")}
                  titlePlaceholder={t("Es. Rifacimento impianti certificato")}
                  descPlaceholder={t("Dettaglio (opzionale)")}
                />
              </SectionCard>

              <SectionCard icon={ListChecks} title={t("Perché sceglierci (USP)")} description={t("I punti di forza dell'impresa.")}>
                <ListItemsEditor
                  items={form.usp}
                  onChange={(items) => set("usp", items)}
                  addLabel={t("Aggiungi punto di forza")}
                  titlePlaceholder={t("Es. Cantiere pulito e puntuale")}
                  descPlaceholder={t("Dettaglio (opzionale)")}
                />
              </SectionCard>
            </>
          )}

          {/* Opzioni PDF */}
          {activeSection === "opzioni" && (
            <>
              <SectionCard icon={BadgeEuro} title={t("Opzioni PDF")} description={t("Impostazioni di visibilità del documento.")}>
                <div className="mb-4 space-y-1.5">
                  <Label className="text-xs">{t("Nota a piè di pagina")}</Label>
                  <Input value={form.footer_text ?? ""} onChange={e=>set("footer_text",e.target.value)} placeholder={t("Testo aggiuntivo nel footer (opzionale)")} />
                </div>
                <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div>
                    <p className="text-sm font-medium">{t("Mostra i margini nel PDF")}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("Visibile solo a te: stampa la marginalità per voce e capitolo. Tienilo SPENTO per i PDF da consegnare al cliente.")}
                    </p>
                  </div>
                  <Switch checked={form.show_margine} onCheckedChange={(v) => set("show_margine", v)} />
                </label>

              {/* Promo finanziamento nel PDF: legge il jsonb dal template raw e scrive
                  via set con cast (campo fuori dal FormState tipato di questo editor). */}
              <FinanziamentoPromoField
                rawValue={(template as unknown as Record<string, unknown> | null)?.finanziamento_promo}
                onChange={(v) => (set as unknown as (k: string, val: unknown) => void)("finanziamento_promo", v)}
              />
              </SectionCard>
              <SectionCard icon={Percent} title={t("Default economici")} description={isSport(localModule?.id) ? undefined : t("Valori precompilati sui nuovi preventivi ristrutturazione.")}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">{t("IVA predefinita (%)")}</Label>
                    <Input type="number" min={0} max={99} value={form.default_iva_pct ?? IVA_PREDEFINITA_PCT} onChange={(e) => set("default_iva_pct", Number(e.target.value))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">{t("Detrazione fiscale (%)")}</Label>
                    <Input type="number" min={0} max={100} value={form.default_detrazione_pct ?? 50} onChange={(e) => set("default_detrazione_pct", Number(e.target.value))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">{t("Validità offerta (giorni)")}</Label>
                    <Input type="number" min={1} step={1} value={form.default_validita_giorni ?? 30} onChange={(e) => set("default_validita_giorni", Math.trunc(Number(e.target.value)))} />
                  </div>
                </div>
              </SectionCard>
            </>
          )}

          {/* Le pagine del documento che non avevano una sezione (i blocchi, «Dicono di
              noi», le garanzie, le domande…), e la foto di quelle che l'avevano già. */}
          <SezionePaginaEdile
            sezione={activeSection}
            settore="ristrutturazione"
            blocchi={form.pdf_blocchi}
            onBlocchi={(v) => set("pdf_blocchi", v)}
            ordine={form.pdf_ordine_capitoli}
            pagine={form.pdf_pagine_libere}
            onOrdine={(v) => set("pdf_ordine_capitoli", v)}
            mostraGaranzie={form.show_garanzie !== false}
            onMostraGaranzie={(v) => set("show_garanzie", v)}
            contenuti={contenutiPagine}
            campoFoto={(valore, onChange) => (
              <ImageUploadField localOnly={!!localModule} label={t("Foto della pagina")} value={valore} companyId={companyId} onChange={onChange} aspect="aspect-[16/9]" />
            )}
          />

        </div>

        {/* ── ANTEPRIMA LIVE PDF — colonna persistente (desktop xl) ── */}
        <aside data-template-preview className={templateEditorLayout.preview}>
          <div className={templateEditorLayout.previewPanel}>
            <RistrutturazioneLivePreviewPanel activeSection={activeSection} template={previewTemplate} companyId={companyId} moduleId={localModule?.id} />
          </div>
        </aside>
      </TemplateEditorWorkspace>
      <RistrutturazioneTemplatePreviewDialog
        open={livePreviewOpen}
        onOpenChange={setLivePreviewOpen}
        template={previewTemplate}
        companyId={companyId}
        moduleId={localModule?.id}
        onOpenInTab={() => void handlePreview()}
      />

      {/* ── Dialog: genera testi con AI ──────────────────────────────── */}
      <AiTemplateReviewDialog
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        draft={aiDraft}
        onApply={(d) => {
          applyGenerated(d);
          setReviewOpen(false);
          toast.success(t("Testi applicati al template"), { description: t("Rivedi le singole sezioni e salva.") });
        }}
      />

      <Dialog open={aiOpen} onOpenChange={(o) => !aiLoading && setAiOpen(o)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-orange-500" />
              {t("Genera testi con AI")}
            </DialogTitle>
            <DialogDescription>
              {t("Rispondi a poche domande sulla tua impresa: l'AI scrive la bozza dei testi. Le risposte si salvano nel profilo vendita e si riusano in ogni modulo.")}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto pr-1">
            <AiSalesProfileForm value={intake} onChange={setIntake} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAiOpen(false)} disabled={aiLoading}>
              {t("Annulla")}
            </Button>
            <Button
              type="button"
              onClick={() => void handleGenerateAi()}
              disabled={aiLoading}
              className="gap-1.5 bg-orange-500 hover:bg-orange-600"
            >
              {aiLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t("Generazione…")}
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4" />
                  {t("Genera bozza")}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: galleria immagini stock copertina ────────────────── */}
      <Dialog open={stockDialogOpen} onOpenChange={setStockDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ImageIcon className="h-5 w-5 text-orange-500" />
              {t("Galleria immagini copertina")}
            </DialogTitle>
            <DialogDescription>
              {isSport(localModule?.id) ? t("Le immagini di serie illustrano possibili soluzioni per gli impianti sportivi. Non documentano lavori aziendali.") : localModule ? t("Immagini illustrative dedicate al modulo. Non documentano lavori aziendali né sostituiscono il progetto del tuo immobile.") : t("Scegli una foto per la copertina o carica una tua immagine.")}
            </DialogDescription>
          </DialogHeader>
          {/* Filtro categorie */}
          <div className="flex flex-wrap gap-1.5">
            {COVER_STOCK_CATEGORIE.filter(cat => !localModule || cat.value === "all").map((cat) => (
              <button
                key={cat.value}
                type="button"
                onClick={() => setStockCategoria(cat.value)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all",
                  stockCategoria === cat.value
                    ? "border-orange-400 bg-orange-50 text-orange-700"
                    : "border-input bg-background hover:bg-muted",
                )}
              >
                {cat.emoji} {cat.label}
              </button>
            ))}
          </div>
          {/* Griglia immagini */}
          <div className="grid max-h-[55vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
            {(localModule && moduleDefaults ? fotoDellaLibreria("ristrutturazione", moduleDefaults.pdf_blocchi).map((f, i) => ({ id: `modulo-${i}`, url: f.url, thumb: f.url, label: f.nome })) : COVER_STOCK_IMAGES.filter((img) => stockCategoria === "all" || img.categoria === stockCategoria))
              .map((img) => {
                const isActive = form.pdf_cover_image_url === img.url;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => {
                      set("pdf_cover_image_url", img.url);
                      setStockDialogOpen(false);
                    }}
                    className={cn(
                      "group relative aspect-[4/3] overflow-hidden rounded-lg border transition-all hover:border-orange-400",
                      isActive ? "border-orange-400 ring-2 ring-orange-300" : "border-input",
                    )}
                  >
                    <img src={img.thumb} alt={img.label} className="h-full w-full object-cover" loading="lazy" />
                    <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-2 py-1 text-left text-[10px] text-white">
                      {img.label}
                    </span>
                    {isActive && (
                      <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-orange-500 text-white">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setStockDialogOpen(false)}>
              {t("Chiudi")}
            </Button>
            {form.pdf_cover_image_url && (
              <Button
                type="button"
                variant="ghost"
                className="gap-1.5 text-rose-500 hover:bg-rose-50 hover:text-rose-600"
                onClick={() => {
                  set("pdf_cover_image_url", null);
                  setStockDialogOpen(false);
                }}
              >
                <Trash2 className="h-4 w-4" /> {t("Rimuovi immagine")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Cover preview (A4) + decorazione SVG style-aware ──────────────────────────
/** Etichetta umana per la variante decorazione. */
function decoLabel(v: "square" | "circle" | "line" | "pattern" | "none"): string {
  switch (v) {
    case "square": return "Squadre";
    case "circle": return "Cerchi";
    case "line": return "Linea";
    case "pattern": return "Punti";
    case "none": return "Nessuna";
  }
}

/**
 * Decorazione SVG dell'anteprima editor — stesse 5 varianti del PDF
 * (CoverDecorationSvg), ma in <svg> HTML nativo. `color` = colore TESTO cover.
 */
function CoverDecoSvgHtml({ color, variant, size = 180, className }: {
  color: string; variant: "square" | "circle" | "line" | "pattern" | "none"; size?: number; className?: string;
}) {
  if (variant === "none") return null;
  const common = { width: size, height: size, viewBox: "0 0 180 180", className } as const;
  if (variant === "circle") {
    return (
      <svg {...common}>
        <circle cx={90} cy={90} r={80} stroke={color} strokeWidth={3} fill="none" opacity={0.7} />
        <circle cx={90} cy={90} r={56} stroke={color} strokeWidth={1.5} fill="none" opacity={0.4} />
        <circle cx={90} cy={90} r={32} stroke={color} strokeWidth={1} fill="none" opacity={0.25} />
      </svg>
    );
  }
  if (variant === "line") {
    return (
      <svg {...common}>
        <path d="M 90 10 L 90 170" stroke={color} strokeWidth={2.5} opacity={0.7} />
        <path d="M 70 40 L 110 40" stroke={color} strokeWidth={1.5} opacity={0.5} />
        <path d="M 70 140 L 110 140" stroke={color} strokeWidth={1.5} opacity={0.5} />
      </svg>
    );
  }
  if (variant === "pattern") {
    const dots: React.ReactNode[] = [];
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        dots.push(<circle key={`${r}-${c}`} cx={30 + c * 30} cy={30 + r * 30} r={3} fill={color} opacity={0.45} />);
      }
    }
    return <svg {...common}><g>{dots}</g></svg>;
  }
  // square (finestra stilizzata)
  return (
    <svg {...common}>
      <g opacity={0.7}>
        <rect x={20} y={20} width={140} height={140} rx={6} stroke={color} strokeWidth={3} fill="none" />
        <path d="M 90 25 L 90 155" stroke={color} strokeWidth={2} />
        <path d="M 25 90 L 155 90" stroke={color} strokeWidth={2} />
        <circle cx={84} cy={90} r={3} fill={color} />
        <path d="M 35 35 L 55 35 L 35 55 Z" fill={color} opacity={0.25} />
        <path d="M 95 95 L 115 95 L 95 115 Z" fill={color} opacity={0.25} />
      </g>
      <g opacity={0.3}>
        <path d="M 0 90 L 18 90" stroke={color} strokeWidth={1.5} />
        <path d="M 162 90 L 180 90" stroke={color} strokeWidth={1.5} />
        <path d="M 90 0 L 90 18" stroke={color} strokeWidth={1.5} />
        <path d="M 90 162 L 90 180" stroke={color} strokeWidth={1.5} />
      </g>
    </svg>
  );
}

/** Thumbnail decorazione per i bottoni di scelta variante (24×24). */
function CoverDecoThumb({ variant }: { variant: "square" | "circle" | "line" | "pattern" | "none" }) {
  if (variant === "none") {
    return (
      <span className="flex h-6 w-6 items-center justify-center text-muted-foreground">
        <EyeOff className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className="flex h-6 w-6 items-center justify-center rounded bg-slate-800">
      <CoverDecoSvgHtml color="#FFFFFF" variant={variant} size={20} />
    </span>
  );
}

/**
 * Anteprima live della copertina in formato A4 (ratio 595:841). Riproduce in
 * HTML/CSS la stessa logica del PDF: bg color o foto + overlay (4 stili),
 * logo, eyebrow/titolo/sottotitolo posizionati (top/center/bottom), decorazione
 * SVG nel colore TESTO, card cliente.
 */
// ─── Section card ─────────────────────────────────────────────────────────────




// ─── Color field ──────────────────────────────────────────────────────────────
function ColorField({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string) => void }) {
  const t = useT();
  const safe = value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000";
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={safe}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-9 w-10 shrink-0 cursor-pointer rounded border bg-background p-0.5"
          aria-label={t("Colore {nome}", { nome: String(label ?? "") })}
        />
        <Input
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder="#1E3A5F"
          className="h-9 font-mono text-xs uppercase"
        />
      </div>
    </div>
  );
}

// ─── Image upload field ───────────────────────────────────────────────────────
interface ImageUploadFieldProps {
  localOnly?: boolean;
  label: string;
  hint?: string;
  value: string | null;
  companyId: string | null;
  onChange: (url: string | null) => void;
  aspect?: string;
}

function ImageUploadField({ label, hint, value, companyId, onChange, aspect = "aspect-[4/3]", localOnly = false }: ImageUploadFieldProps) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFile = async (file: File | null) => {
    if (!file) return;
    if (!companyId) {
      toast.error(t("Azienda non disponibile"));
      return;
    }
    if (!ALLOWED_MIMES.has(file.type)) {
      toast.error(t("\"{name}\" non supportato", { name: String(file.name ?? "") }), { description: t("Usa PNG, JPG o WEBP.") });
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      toast.error(t("\"{name}\" troppo grande", { name: String(file.name ?? "") }), { description: t("Massimo 8 MB.") });
      return;
    }
    setUploading(true);
    try {
      if (localOnly) {
        onChange(await readLocalTemplateImage(file));
        toast.success(t("Immagine aggiunta"));
        return;
      }
      const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "bin";
      // folder[1] DEVE essere company_id (policy storage company-scoped).
      const path = `${companyId}/ristrutturazione/template/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from(BUCKET)
        .upload(path, await fotoPresentazione(file), { contentType: file.type, upsert: false });
      if (upErr) {
        toast.error(t("Upload fallito"), { description: upErr.message });
        return;
      }
      const { data: pub } = supabase.storage.from(BUCKET).getPublicUrl(path);
      onChange(pub.publicUrl);
      toast.success(t("Immagine caricata"));
    } catch (error) {
      toast.error(t("Immagine non caricata"), { description: messaggioErrore(error) });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return <TemplateImageFieldView label={label} hint={hint} value={value} busy={uploading} disabled={!companyId} localOnly={localOnly} inputRef={inputRef} onFile={handleFile} onRemove={() => onChange(null)} aspect={aspect} />;
}

// ─── List items editor ({titolo, descrizione}) ───────────────────────────────




// ─── Testimonianze editor ─────────────────────────────────────────────────────


// ─── FAQ editor ({domanda, risposta}) ─────────────────────────────────────────


// ─── Cronoprogramma editor ────────────────────────────────────────────────────


export default RistrutturazioneTemplateEditor;
