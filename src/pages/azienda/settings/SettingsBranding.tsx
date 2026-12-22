/**
 * SettingsBranding — il marchio dell'azienda: logo, colori, nome e indirizzo web della piattaforma.
 *
 * 09/10/2026: il pulsante «Contatta il Supporto per l'Upgrade» apriva /cliente/assistenza, che è l'area dei CLIENTI
 * finali (solo ruolo `customer`): l'amministratore veniva rimandato alla sua home, in una scheda nuova che non
 * mostrava niente. Ora «Chiedi l'attivazione» apre la finestra che l'app usa già per «sblocca questa funzione»
 * (UnlockFeatureDialog: richiesta al consulente, telefono, email). «Salva marchio» sta in una barra che resta in vista
 * (prima in fondo alla pagina, anche sotto «Indirizzo web» dove non serve), la scheda «Indirizzo web» ha il suo
 * indirizzo (?tab=indirizzo), le parole inglesi (Subdomain, tier, brand, footer) sono in italiano.
 * Non cambia chi vede la voce nel menu né il nome della pagina (decisione di Florin).
 *
 * Pagina di branding aziendale white-label.
 *
 * Layout: 12-col grid responsive
 *   - lg+: 8/12 contenuto editabile · 4/12 preview live + status sticky
 *   - mobile: stack verticale
 *
 * Sorgente di verità unica: companies.brand_* + companies.logo_url.
 * Sincronizzazione automatica con company_branding.* per il login page.
 */
import { useState, useRef, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useBrandSettings } from "@/hooks/useBrandSettings";
import { useBranding } from "@/hooks/useBranding";
import { useWhitelabelGate } from "@/hooks/useWhitelabelGate";
import {
  isValidCustomDomain,
  normalizeCustomDomainInput,
  useSaveSubdomain,
  useRequestDomainVerification,
  useVerifyCustomDomain,
  useRemoveCustomDomain,
} from "@/hooks/useBrandingByDomain";
import { isValidHexColor, coloriApplicati, usesPlatformColors, SECONDARIO_DI_SERIE_STORICO } from "@/lib/brandTheme";
import { coloriDelLogo, coloriSiConfondono, paletteDaColore, rampaBrand, hexValido } from "@/lib/brandPalette";
import { accentoDocumento, evidenzaDocumento } from "../../../../supabase/functions/_shared/stileDocumenti";
import { marchioScelto } from "../../../../supabase/functions/_shared/temaColori";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Loader2, Upload, Lock, HeadphonesIcon, Globe, Copy,
  CheckCircle2, RefreshCw, FileText, Image as ImageIcon, Wand2, Monitor, LogIn, Save,
} from "lucide-react";
import { LogoUploader } from "@/components/settings/LogoUploader";
import { ModelliDelMarchio } from "@/components/settings/ModelliDelMarchio";
import { UnlockFeatureDialog } from "@/components/feature-preview/UnlockFeatureDialog";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { cn } from "@/lib/utils";
import { campiMarginiModificati } from "@/lib/impostazioni/salvataggioMargini";
import { motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/* ═══════════════════════════════════════════════════════════════════════════
   UTILITY validazione
═══════════════════════════════════════════════════════════════════════════ */

/** RFC 1035: subdomain 3–63 chars, [a-z0-9-], no leading/trailing dash. */
const SUBDOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])?$/;
const isValidSubdomain = (v: string): boolean => {
  if (!v) return false;
  if (v.length < 3 || v.length > 63) return false;
  return SUBDOMAIN_REGEX.test(v);
};

const buildLoginBackgroundValue = (url: string): string =>
  `url("${url.replace(/"/g, "%22")}") center / cover no-repeat`;

const STANDARD_COLORS = {
  brand_primary_color: "#1E40AF",
  // Vuoto = «come il marchio»: il tema lo ricava dal colore principale.
  brand_secondary_color: "",
  brand_accent_color: "#DBEAFE",
  brand_text_on_primary: "#FFFFFF",
};

async function copyText(value: string, t: (testo: string) => string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(t("Copiato"));
  } catch {
    toast.error(t("Non riesco a copiare automaticamente"));
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
   COMPONENTS
═══════════════════════════════════════════════════════════════════════════ */
/** Titolo di un riquadro: di secondo livello (il primo lo mette il layout), con lo stile di prima. */
function TitoloRiquadro({ className, children }: { className?: string; children: React.ReactNode }) {
  return <h2 className={cn("font-semibold leading-none tracking-tight", className)}>{children}</h2>;
}

function FileUploadButton({
  label, onUpload, isUploading, accept, disabled, nome,
}: {
  label: string;
  onUpload: (file: File) => void;
  isUploading: boolean;
  accept?: string;
  disabled?: boolean;
  /** Per cosa è il pulsante («il logo chiaro»): chi usa il lettore di schermo sente «Carica il logo chiaro», non solo «Carica». */
  nome: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input
        ref={ref}
        type="file"
        accept={accept || "image/*"}
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) { onUpload(f); e.target.value = ""; } }}
      />
      <Button variant="outline" size="sm" onClick={() => ref.current?.click()} disabled={isUploading || disabled} aria-label={`${label} ${nome}`}>
        {isUploading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Upload className="h-4 w-4 mr-2" />}
        {label}
      </Button>
    </div>
  );
}

function HexColorInput({
  id, label, value, onChange, disabled, hint, vuoto,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  hint?: string;
  /** Il campo può restare vuoto: `colore` è quello che vale intanto, `testo` lo dice nel campo. */
  vuoto?: { colore: string; testo: string };
}) {
  const t = useT();
  const valid = isValidHexColor(value) || (!!vuoto && value === "");
  return (
    <div className="space-y-1.5">
      <Label className="text-xs" htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={isValidHexColor(value) ? value : vuoto && isValidHexColor(vuoto.colore) ? vuoto.colore : "#1E40AF"}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          disabled={disabled}
          className="h-9 w-12 rounded border cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 bg-transparent p-0.5"
          aria-label={t("Selettore {label}", { label: String(label ?? "") })}
        />
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
          placeholder={vuoto ? vuoto.testo : "#1E40AF"}
          maxLength={7}
          disabled={disabled}
          aria-invalid={!valid}
          className={`font-mono text-xs uppercase ${vuoto ? "max-w-36 placeholder:normal-case placeholder:font-sans" : "max-w-28"} ${!valid ? "border-destructive" : ""}`}
        />
      </div>
      {!valid && <p className="text-[10px] text-destructive">{t("Scrivi il colore così: #1E40AF")}</p>}
      {hint && valid && <p className="text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Un colore o una coppia da provare con un clic: il cerchio è diviso a metà quando i colori sono due. */
function PallinoColore({ nome, titolo, colori, scelto, disabled, onClick }: {
  nome: string; titolo: string; colori: string[]; scelto: boolean; disabled: boolean; onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={nome}
      aria-pressed={scelto}
      title={titolo}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "h-7 w-7 rounded-full ring-offset-2 ring-offset-background transition-shadow hover:ring-2 hover:ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        scelto && "ring-2 ring-foreground hover:ring-foreground",
      )}
      style={{ background: colori.length > 1 ? `linear-gradient(90deg, ${colori[0]} 50%, ${colori[1]} 50%)` : colori[0] }}
    />
  );
}

/** Colori proposti: un clic e la palette si ricava da sola. */
const COLORI_SUGGERITI = ["#1E40AF", "#0F766E", "#15803D", "#B45309", "#B91C1C", "#7E22CE", "#BE185D", "#334155"];

/** Coppie pronte: colore del marchio + colore dei bottoni e delle evidenze. */
const COPPIE_SUGGERITE: ReadonlyArray<{ nome: string; marchio: string; bottoni: string }> = [
  { nome: "Blu e arancione", marchio: "#1E3A8A", bottoni: "#EA580C" },
  { nome: "Verde e giallo ocra", marchio: "#166534", bottoni: "#CA8A04" },
  { nome: "Antracite e rosso", marchio: "#334155", bottoni: "#DC2626" },
  { nome: "Bordeaux e oro", marchio: "#7F1D1D", bottoni: "#B8860B" },
  { nome: "Blu notte e azzurro", marchio: "#1E293B", bottoni: "#0284C7" },
];

/**
 * Anteprima di come verrà la piattaforma, a due viste: «Piattaforma» (barra
 * laterale, bottone, link, riquadro scuro di riepilogo) e «Accesso» (pagina di
 * login). Usa gli stessi colori che il tema applica davvero (coloriApplicati e
 * rampaBrand), quindi quello che vedi qui è quello che vedranno i tuoi utenti.
 * Non tocca il tema globale finché non salvi.
 */
function AnteprimaPiattaforma({
  primary, secondary, accent, textOnPrimary, logoUrl, nome, sfondoLogin,
}: {
  primary: string; secondary: string; accent: string; textOnPrimary: string;
  logoUrl?: string | null; nome: string; sfondoLogin?: string | null;
}) {
  const tr = useT();
  const [vista, setVista] = useState<"piattaforma" | "documento" | "accesso">("piattaforma");
  const colori = { primaryColor: primary, secondaryColor: secondary, accentColor: accent, textOnPrimary };
  const c = coloriApplicati(colori);
  // Colori di serie: marchio e barra restano quelli del tema; un secondario scelto cambia solo i bottoni.
  const standard = usesPlatformColors(colori);
  const conSecondario = isValidHexColor(secondary);
  const p = standard && !conSecondario ? "hsl(214 80% 50%)" : c.primary ?? "#1E40AF";
  const marchio = standard ? "hsl(214 80% 50%)" : c.marchio ?? p;
  const att = standard ? "hsl(214 50% 96%)" : c.sidebarAccent ?? "#DBEAFE";
  const attTesto = standard ? "hsl(214 25% 15%)" : c.accentText ?? marchio;
  const sceltoBottoni = conSecondario ? secondary : primary;
  const scurito = isValidHexColor(sceltoBottoni) && c.primary && c.primary.toLowerCase() !== sceltoBottoni.toLowerCase();
  const rampa = !standard && c.marchio && hexValido(c.marchio) ? rampaBrand(c.marchio) : null;
  const scuro = rampa ? `rgb(${rampa.navy.split(" ").join(",")})` : "#1E3A5F";
  const logo = logoUrl ? (
    <img src={logoUrl} alt="" className="max-h-7 max-w-full object-contain" />
  ) : (
    <span className="truncate text-xs font-semibold" style={{ color: marchio }}>{nome || tr("La tua azienda")}</span>
  );
  const voci = ["Commesse", "Clienti", "Calendario"];
  // Come nei PDF: titoli nel marchio, evidenze nel secondario scurito quanto serve per leggersi (evidenzaDocumento).
  const titoliPdf = accentoDocumento({ coloreAzienda: marchioScelto(primary) ?? (conSecondario ? primary : null) });
  const evidenzaPdf = evidenzaDocumento({ coloreAzienda: marchioScelto(primary) ?? (conSecondario ? primary : null), secondarioAzienda: conSecondario ? secondary : null });
  return (
    <div className="space-y-3">
      <div className="inline-flex rounded-md border p-0.5 text-xs" role="tablist" aria-label={tr("Vista anteprima")}>
        {([["piattaforma", "Piattaforma", Monitor], ["documento", "Documento", FileText], ["accesso", "Accesso", LogIn]] as const).map(([k, t, Icona]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={vista === k}
            onClick={() => setVista(k)}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
              vista === k ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icona className="h-3.5 w-3.5" /> {tr(t)}
          </button>
        ))}
      </div>

      {vista === "piattaforma" ? (
        <div className="flex overflow-hidden rounded-lg border bg-white text-slate-700">
          <div className="w-32 shrink-0 space-y-1 border-r bg-white p-2.5">
            <div className="mb-2 flex h-7 items-center">{logo}</div>
            {voci.map((v, i) => (
              <div
                key={v}
                className="rounded-md px-2 py-1.5 text-xs"
                style={i === 0 ? { backgroundColor: att, color: attTesto, fontWeight: 500 } : undefined}
              >
                {tr(v)}
              </div>
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-3 bg-slate-50 p-3">
            <span
              className="inline-flex items-center rounded-md px-3 py-1.5 text-xs font-medium shadow-sm"
              style={{ backgroundColor: p, color: c.textOnPrimary }}
            >
              {tr("Nuova commessa")}
            </span>
            <div className="w-full rounded-md p-2.5 text-white" style={{ backgroundColor: scuro }}>
              <div className="text-[10px] opacity-80">{tr("Riepilogo")}</div>
              <div className="text-sm font-semibold">€ 48.250</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ backgroundColor: att, color: attTesto }}>
                {tr("In corso")}
              </span>
              <span className="text-xs font-medium" style={{ color: p }}>{tr("Vedi tutte →")}</span>
            </div>
          </div>
        </div>
      ) : vista === "documento" ? (
        <div className="flex justify-center rounded-lg border bg-slate-100 p-3">
          <div className="w-52 space-y-2.5 bg-white p-3 text-[8px] text-slate-600 shadow-md">
            <div className="flex items-end justify-between gap-2 border-b-2 pb-1.5" style={{ borderColor: evidenzaPdf }}>
              <div className="flex h-6 min-w-0 max-w-[60%] items-center">{logo}</div>
              <span className="text-[9px] font-semibold text-slate-800">{tr("Preventivo")}</span>
            </div>
            <p className="font-bold uppercase tracking-wide" style={{ color: titoliPdf }}>{tr("Lavorazioni")}</p>
            {["w-4/5", "w-3/5", "w-2/3"].map((larghezza) => (
              <div key={larghezza} className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                <span className={cn("h-1 rounded bg-slate-200", larghezza)} />
                <span className="h-1 w-6 rounded bg-slate-200" />
              </div>
            ))}
            <div className="flex items-baseline justify-between rounded bg-slate-50 px-2 py-1.5">
              <span className="font-semibold text-slate-800">{tr("Totale")}</span>
              <span className="text-xs font-bold" style={{ color: evidenzaPdf }}>€ 48.250</span>
            </div>
          </div>
        </div>
      ) : (
        <div
          className="flex h-44 items-center justify-center overflow-hidden rounded-lg border bg-slate-100"
          style={sfondoLogin ? { backgroundImage: `url("${sfondoLogin.replace(/"/g, "%22")}")`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
        >
          <div className="w-44 space-y-2 rounded-lg bg-white p-3 text-slate-700 shadow-lg">
            <div className="flex h-7 items-center justify-center">{logo}</div>
            <div className="h-6 rounded border bg-slate-50" />
            <div className="h-6 rounded border bg-slate-50" />
            <div
              className="rounded-md py-1.5 text-center text-xs font-medium"
              style={{ backgroundColor: p, color: c.textOnPrimary }}
            >
              {tr("Accedi")}
            </div>
          </div>
        </div>
      )}

      {/* Nel documento non ci sono bottoni: la nota lì non c'entra. */}
      {scurito && vista !== "documento" && (
        <p className="text-[11px] text-muted-foreground">{conSecondario
          ? tr("Il colore dei bottoni è troppo chiaro per il testo bianco: per tenerlo leggibile viene usato un tono più scuro della stessa tinta ({primary}).", { primary: String(c.primary ?? "") })
          : tr("Il colore scelto è troppo chiaro per il testo bianco: per tenerlo leggibile nei bottoni viene usato un tono più scuro della stessa tinta ({primary}).", { primary: String(c.primary ?? "") })}</p>
      )}
      {conSecondario && isValidHexColor(primary) && coloriSiConfondono(primary, secondary) && (
        <p role="status" className="text-[11px] text-amber-700">{tr("I due colori si somigliano molto: bottoni e intestazioni si distingueranno poco. Puoi salvare lo stesso.")}</p>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   MAIN
═══════════════════════════════════════════════════════════════════════════ */
const NIENTE_PERMESSI = "Non hai i permessi per modificare il marchio: serve un amministratore.";

/** Cosa si ottiene col White-Label: lo legge la finestra che parte da «Chiedi l'attivazione». */
const COSA_SI_OTTIENE = [
  "I colori del tuo marchio in tutta la piattaforma",
  "Il nome della tua azienda al posto di «EdiliziaInCloud»",
  "Un indirizzo web tuo, per esempio crm.tuaazienda.it",
  "Lo sfondo della pagina di accesso e l'icona del browser",
];

/** Il rifiuto del salvataggio dei dati dell'azienda: nessuna riga toccata (PGRST116) vuol dire che le regole di accesso hanno detto no. */
function motivoSalvataggio(err: unknown, t: (testo: string) => string): string {
  if ((err as { code?: unknown } | null)?.code === "PGRST116") {
    return t("Il tuo utente non può modificare il marchio dell'azienda.");
  }
  return motivoDelRifiuto(err, t("Riprova tra poco."));
}

/** Un sottodominio è unico in tutta la piattaforma: se è già di un'altra azienda il database dice «duplicato». */
function motivoSottodominio(err: unknown, t: (testo: string) => string): string {
  if ((err as { code?: unknown } | null)?.code === "23505") {
    return t("Questo sottodominio è già di un'altra azienda: provane un altro.");
  }
  return motivoDelRifiuto(err, t("Riprova tra poco."));
}

/**
 * Il motivo vero di un rifiuto del server. Le funzioni del dominio scrivono la frase in italiano nel corpo della
 * risposta («Questo dominio è già associato a un'altra azienda»), mentre `error.message` dice solo
 * «Edge Function returned a non-2xx status code»: prima si leggeva quello.
 */
async function motivoDelServer(err: unknown, fallback: string): Promise<string> {
  try {
    const corpo = await (err as { context?: { json?: () => Promise<{ error?: unknown }> } } | null)?.context?.json?.();
    if (typeof corpo?.error === "string" && corpo.error.trim()) return corpo.error;
  } catch {
    /* il corpo non si legge: si traduce l'errore com'è */
  }
  return motivoDelRifiuto(err, fallback);
}

export default function SettingsBranding() {
  const t = useT();
  const { effectiveCompany, user, refreshAuth } = useAuth();
  const permissions = usePermissions();
  const { brand, saveBrand, uploadBrandFile, isLoading, isError, refetch } = useBrandSettings();
  const { branding: companyBranding } = useBranding();
  const wlGate = useWhitelabelGate();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  // La scheda sta nell'indirizzo (?tab=indirizzo): si può mandare il link, e il tasto «indietro» la rispetta.
  const [searchParams, setSearchParams] = useSearchParams();
  const scheda = searchParams.get("tab") === "indirizzo" ? "indirizzo" : "aspetto";
  const cambiaScheda = (valore: string) => {
    setSearchParams(valore === "indirizzo" ? { tab: "indirizzo" } : {}, { replace: true });
  };
  const [saving, setSaving] = useState(false);
  const [syncNeeded, setSyncNeeded] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [addressDraft, setAddressDraft] = useState<{ companyId?: string; subdomain?: string; customDomain?: string }>({});
  const savedSubdomain = companyBranding?.subdomain || "";
  const savedCustomDomain = companyBranding?.custom_domain || "";
  const subdomain = addressDraft.companyId === companyId ? addressDraft.subdomain ?? savedSubdomain : savedSubdomain;
  const customDomain = addressDraft.companyId === companyId ? addressDraft.customDomain ?? savedCustomDomain : savedCustomDomain;
  const setAddress = (field: "subdomain" | "customDomain", value: string) => setAddressDraft(d => ({
    ...(d.companyId === companyId ? d : {}), companyId, [field]: value,
  }));
  const setSubdomain = (value: string) => setAddress("subdomain", value);
  const setCustomDomain = (value: string) => setAddress("customDomain", value);
  const addressesDirty = subdomain !== savedSubdomain || customDomain !== savedCustomDomain;
  const [pendingImageSync, setPendingImageSync] = useState<{ companyId: string; patch: Record<string, unknown> } | null>(null);
  const imageSyncPatch = pendingImageSync && pendingImageSync.companyId === companyId ? pendingImageSync.patch : null;
  const [confirmRemoveSub, setConfirmRemoveSub] = useState(false);
  const [confirmResetSystem, setConfirmResetSystem] = useState(false);
  const [resetting, setResetting] = useState(false);
  const canEdit = permissions.isAdmin && !isLoading && !isError && !saving && !resetting && !uploading;
  const [leggendoLogo, setLeggendoLogo] = useState(false);
  const [apriAttivazione, setApriAttivazione] = useState(false);

  const saveSubdomainMut = useSaveSubdomain(companyId);
  const requestVerifMut = useRequestDomainVerification(companyId);
  const verifyMut = useVerifyCustomDomain(companyId);
  const removeDomainMut = useRemoveCustomDomain(companyId);
  const [confirmRemoveDomain, setConfirmRemoveDomain] = useState(false);

  const handleRemoveDomain = async () => {
    setConfirmRemoveDomain(false);
    try {
      await removeDomainMut.mutateAsync();
      setCustomDomain("");
      toast.success(t("Dominio rimosso"));
    } catch (err) {
      toast.error(t("Dominio non rimosso"), { description: await motivoDelServer(err, t("Riprova tra poco.")) });
    }
  };

  const [form, setForm] = useState({
    ...STANDARD_COLORS,
    brand_platform_name: "",
    brand_hide_powered_by: false,
  });
  const customColorsDraft = useRef<{ companyId?: string; colors: typeof STANDARD_COLORS } | null>(null);

  const buildFormFromBrand = (b: typeof brand) => ({
    brand_primary_color: b?.brand_primary_color || "#1E40AF",
    // Il vecchio secondario di serie accanto al marchio di serie non è una scelta: si mostra vuoto.
    brand_secondary_color: !b?.brand_secondary_color
      || (b.brand_secondary_color.toUpperCase() === SECONDARIO_DI_SERIE_STORICO && (b.brand_primary_color || "#1E40AF").toUpperCase() === "#1E40AF")
      ? "" : b.brand_secondary_color,
    brand_accent_color: b?.brand_accent_color || "#DBEAFE",
    brand_text_on_primary: b?.brand_text_on_primary || "#FFFFFF",
    brand_platform_name: b?.brand_platform_name || "",
    brand_hide_powered_by: b?.brand_hide_powered_by || false,
  });

  const [baseline, setBaseline] = useState<typeof form | null>(null);
  const hydratedCompany = useRef<string | undefined>(undefined);
  const dirtyRef = useRef(false);
  const isDirty = baseline !== null && JSON.stringify(form) !== JSON.stringify(baseline);
  useEffect(() => { dirtyRef.current = isDirty; }, [isDirty]);
  useSettingsDraftGuard((permissions.isAdmin && (isDirty || addressesDirty)) || saving || resetting || !!uploading);

  useEffect(() => {
    if (hydratedCompany.current !== companyId) {
      hydratedCompany.current = companyId;
      setSyncNeeded(false);
      setBaseline(null);
      dirtyRef.current = false;
      setForm(buildFormFromBrand(brand));
    }
    if (brand && !dirtyRef.current) {
      const incoming = buildFormFromBrand(brand);
      setBaseline(incoming);
      setForm(incoming);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brand, companyId]);

  const resetForm = () => {
    if (brand) {
      const incoming = buildFormFromBrand(brand);
      setBaseline(incoming);
      dirtyRef.current = false;
      setForm(incoming);
    }
  };

  const handleSave = async () => {
    if (!canEdit) {
      toast.error(t(NIENTE_PERMESSI));
      return;
    }
    // I nomi sono quelli che si leggono sulla pagina. Il secondario vuoto è valido: vuol dire «come il marchio».
    const hexFields: Array<[string, string]> = [
      ["Colore del marchio", form.brand_primary_color],
      ...(form.brand_secondary_color ? [["Colore dei bottoni e delle evidenze", form.brand_secondary_color] as [string, string]] : []),
      ["Sfondo delle voci attive", form.brand_accent_color],
      ["Testo sui bottoni", form.brand_text_on_primary],
    ];
    const invalid = hexFields.find(([, v]) => !isValidHexColor(v));
    if (invalid) {
      toast.error(t("{valore}: scrivi il colore così, #1E40AF", { valore: t(invalid[0]) }));
      return;
    }
    setSaving(true);
    try {
      // white_label_enabled è il flag runtime letto dai layout: va acceso
      // quando l'azienda ha un tier white-label attivo.
      const modificati = campiMarginiModificati(form, baseline ?? {});
      if ("brand_secondary_color" in modificati) {
        (modificati as Record<string, unknown>).brand_secondary_color = form.brand_secondary_color || null;
      }
      const savedBrand = await saveBrand.mutateAsync({
        ...modificati,
        ...(wlGate.isWhiteLabel ? { white_label_enabled: true } : {}),
      } as Partial<typeof brand>);
      const savedForm = buildFormFromBrand(savedBrand);

      // Sync su company_branding (per login page + custom domain branding)
      let syncFailed = false;
      if (companyId) {
        await supabase
          .from("company_branding" as never)
          .upsert(
            {
              company_id: companyId,
              primary_color: savedForm.brand_primary_color,
              secondary_color: savedForm.brand_secondary_color || null,
              accent_color: savedForm.brand_accent_color,
              platform_name: savedForm.brand_platform_name || null,
              hide_platform_branding: savedForm.brand_hide_powered_by,
              logo_url: savedBrand.logo_url || null,
              favicon_url: savedBrand.brand_favicon_url || null,
              login_bg_color: savedBrand.brand_login_bg_url
                ? buildLoginBackgroundValue(savedBrand.brand_login_bg_url)
                : companyBranding?.login_bg_color || null,
              is_active: true,
              updated_at: new Date().toISOString(),
              ...imageSyncPatch,
            } as never,
            { onConflict: "company_id" } as never,
          )
          .then((r) => {
            if (r.error) syncFailed = true;
          }, () => {
            // Il salvataggio principale è riuscito anche se cade la connessione al mirror.
            syncFailed = true;
          });
      }

      // Audit log best-effort
      if (user && effectiveCompany) {
        await supabase
          .from("company_addons_log" as never)
          .insert({
            company_id: effectiveCompany.id,
            addon_key: "white_label",
            action: "branding_updated",
            performed_by: user.id,
            performed_by_email: user.email,
            new_value: form,
          } as never)
          .then((r) => {
            if (r.error) console.warn("Audit log skipped:", r.error.message);
          }, () => {
            console.warn("Audit log skipped: connessione non disponibile");
          });
      }
      queryClient.invalidateQueries({ queryKey: ["company-branding"] });
      queryClient.invalidateQueries({ queryKey: ["branding-by-domain"] });
      setBaseline(savedForm);
      dirtyRef.current = false;
      setForm(savedForm);
      setSyncNeeded(syncFailed);
      if (!syncFailed) setPendingImageSync(null);
      if (syncFailed) toast.warning(t("Marchio salvato, ma la pagina di accesso non è stata aggiornata. Riprova."));
      else toast.success(t("Marchio aggiornato"));
    } catch (err) {
      toast.error(t("Marchio non salvato"), { description: motivoSalvataggio(err, t) });
    } finally {
      setSaving(false);
    }
  };

  /** Ripristina l'aspetto senza disattivare il servizio white-label.
      Logo, favicon, subdomain e dominio NON vengono toccati. */
  const handleResetToSystem = async () => {
    if (!canEdit) {
      toast.error(t(NIENTE_PERMESSI));
      return;
    }
    setConfirmResetSystem(false);
    setResetting(true);
    const DEFAULTS = {
      ...STANDARD_COLORS,
      brand_secondary_color: null as string | null,
      brand_platform_name: null as string | null,
      brand_hide_powered_by: false,
    };
    try {
      const savedBrand = await saveBrand.mutateAsync(DEFAULTS);
      let syncFailed = false;

      if (companyId) {
        await supabase
          .from("company_branding" as never)
          .upsert(
            {
              company_id: companyId,
              primary_color: DEFAULTS.brand_primary_color,
              secondary_color: null,
              accent_color: DEFAULTS.brand_accent_color,
              platform_name: null,
              hide_platform_branding: false,
              updated_at: new Date().toISOString(),
            } as never,
            { onConflict: "company_id" } as never,
          )
          .then((r) => {
            if (r.error) syncFailed = true;
          }, () => {
            syncFailed = true;
          });
      }

      const savedForm = buildFormFromBrand(savedBrand);
      setBaseline(savedForm);
      dirtyRef.current = false;
      setForm(savedForm);
      setSyncNeeded(syncFailed);
      queryClient.invalidateQueries({ queryKey: ["company-branding"] });
      queryClient.invalidateQueries({ queryKey: ["branding-by-domain"] });
      if (syncFailed) toast.warning(t("Aspetto standard ripristinato, ma la pagina di accesso non è stata aggiornata. Riprova."));
      else toast.success(t("Aspetto standard ripristinato"));
    } catch (err) {
      toast.error(t("Aspetto non ripristinato"), { description: motivoSalvataggio(err, t) });
    } finally {
      setResetting(false);
    }
  };

  // Si salva il colore COME LO HA SCELTO (o come è nel logo): il tono scurito per
  // la leggibilità lo applica il tema in esecuzione (coloriApplicati), non i dati.
  // Il secondario NON si tocca: lo sceglie solo chi lo sceglie (vuoto = come il marchio).
  const coloriDaPalette = (p: ReturnType<typeof paletteDaColore>) => ({
    brand_primary_color: p.secondary,
    brand_accent_color: p.accent,
    brand_text_on_primary: p.textOnPrimary,
  });

  const changeColorMode = (value: string) => {
    if (value === "standard") {
      customColorsDraft.current = { companyId, colors: {
        brand_primary_color: form.brand_primary_color, brand_secondary_color: form.brand_secondary_color,
        brand_accent_color: form.brand_accent_color, brand_text_on_primary: form.brand_text_on_primary,
      } };
      setForm(f => ({ ...f, ...STANDARD_COLORS }));
    } else {
      const colors = customColorsDraft.current && customColorsDraft.current.companyId === companyId ? customColorsDraft.current.colors : coloriDaPalette(paletteDaColore(form.brand_primary_color));
      setForm(f => ({ ...f, ...colors }));
    }
  };

  /** Prende la tinta dominante del logo e ne ricava la palette (poi si salva col bottone «Salva marchio»). */
  const usaColoriDelLogo = async () => {
    const url = effectiveCompany?.logo_url;
    if (!url) return;
    setLeggendoLogo(true);
    try {
      const letti = await coloriDelLogo(url);
      const colore = letti?.principale;
      if (!colore) {
        toast.error(t("Dal logo non riesco a ricavare un colore (è tutto bianco, nero o grigio, oppure non si legge). Scegli il colore a mano."));
        return;
      }
      const secondo = letti?.secondario ?? "";
      setForm((f) => ({ ...f, ...coloriDaPalette(paletteDaColore(colore)), brand_secondary_color: secondo }));
      toast.success(secondo
        ? t("Colori del logo: {colore} per il marchio e {secondo} per i bottoni. Controlla l'anteprima e salva.", { colore: String(colore), secondo: String(secondo) })
        : t("Colore del logo: {colore}. Controlla l'anteprima e salva.", { colore: String(colore ?? "") }));
    } finally {
      setLeggendoLogo(false);
    }
  };

  type ImageField = "brand_favicon_url" | "brand_login_bg_url" | "brand_logo_dark_url";

  const syncImages = async (patch: Record<string, unknown>) => {
    if (!companyId) throw new Error(t("Nessuna azienda associata"));
    try {
      const { error } = await supabase.from("company_branding").upsert({
        company_id: companyId, ...patch, updated_at: new Date().toISOString(),
      } as never, { onConflict: "company_id" });
      if (error) throw error;
      setPendingImageSync(null);
      return true;
    } catch {
      setPendingImageSync({ companyId, patch });
      return false;
    }
  };

  const saveImage = async (field: ImageField, url: string | null) => {
    await saveBrand.mutateAsync({ [field]: url });
    const patch: Record<string, unknown> = { ...imageSyncPatch };
    if (field === "brand_favicon_url") patch.favicon_url = url;
    if (field === "brand_login_bg_url") patch.login_bg_color = url ? buildLoginBackgroundValue(url) : null;
    const synced = Object.keys(patch).length === 0 || await syncImages(patch);
    queryClient.invalidateQueries({ queryKey: ["effective-company"] });
    queryClient.invalidateQueries({ queryKey: ["company-branding"] });
    queryClient.invalidateQueries({ queryKey: ["branding-by-domain"] });
    return synced;
  };

  const handleRemoveImage = async (field: ImageField) => {
    if (!canEdit) return;
    setUploading(field);
    try {
      const synced = await saveImage(field, null);
      if (synced) toast.success(t("Immagine rimossa"));
      else toast.warning(t("Immagine rimossa, ma la pagina di accesso non è stata aggiornata. Riprova la sincronizzazione."));
    } catch (err) {
      toast.error(t("Immagine non rimossa"), { description: motivoSalvataggio(err, t) });
    } finally { setUploading(null); }
  };

  const retryImageSync = async () => {
    if (!canEdit || !imageSyncPatch) return;
    setUploading("sync");
    try {
      if (await syncImages(imageSyncPatch)) {
        queryClient.invalidateQueries({ queryKey: ["company-branding"] });
        queryClient.invalidateQueries({ queryKey: ["branding-by-domain"] });
        toast.success(t("Immagini sincronizzate"));
      } else toast.warning(t("Pagina di accesso non aggiornata. Riprova tra poco."));
    } finally { setUploading(null); }
  };

  const handleFileUpload = async (file: File, field: ImageField, path: string) => {
    if (!canEdit) {
      toast.error(t(NIENTE_PERMESSI));
      return;
    }
    const MAX_BYTES = 2 * 1024 * 1024;
    if (file.size > MAX_BYTES) {
      toast.error(t("File troppo grande: al massimo 2 MB."));
      return;
    }
    setUploading(field);
    try {
      const url = await uploadBrandFile(file, path);
      const synced = await saveImage(field, url);
      if (synced) toast.success(t("Immagine caricata"));
      else toast.warning(t("Immagine caricata, ma la pagina di accesso non è stata aggiornata. Riprova la sincronizzazione."));
    } catch (err) {
      toast.error(t("Immagine non caricata"), { description: motivoSalvataggio(err, t) });
    } finally {
      setUploading(null);
    }
  };

  const handleSaveSubdomain = async () => {
    if (!canEdit) {
      toast.error(t(NIENTE_PERMESSI));
      return;
    }
    // Se l'utente sta SVUOTANDO un subdomain esistente → chiede conferma
    if (!subdomain && companyBranding?.subdomain) {
      setConfirmRemoveSub(true);
      return;
    }
    try {
      await saveSubdomainMut.mutateAsync(subdomain);
      toast.success(subdomain ? t("Sottodominio salvato") : t("Sottodominio rimosso"));
    } catch (err) {
      toast.error(t("Sottodominio non salvato"), { description: motivoSottodominio(err, t) });
    }
  };

  const confirmRemoveSubdomain = async () => {
    if (!canEdit) {
      toast.error(t(NIENTE_PERMESSI));
      return;
    }
    setConfirmRemoveSub(false);
    try {
      await saveSubdomainMut.mutateAsync("");
      toast.success(t("Sottodominio rimosso"));
    } catch (err) {
      toast.error(t("Sottodominio non rimosso"), { description: motivoSottodominio(err, t) });
    }
  };

  const normalizedCustomDomain = normalizeCustomDomainInput(customDomain);
  const customDomainInvalid = customDomain.length > 0 && !isValidCustomDomain(customDomain);

  const handleConfigureDomain = async () => {
    try {
      await requestVerifMut.mutateAsync(normalizedCustomDomain);
      setCustomDomain(normalizedCustomDomain);
      toast.success(t("Configurazione avviata: aggiungi il record CNAME qui sotto al tuo DNS."));
    } catch (err) {
      toast.error(t("Dominio non configurato"), { description: await motivoDelServer(err, t("Riprova tra poco.")) });
    }
  };

  const handleVerifyDomain = async () => {
    try {
      const result = await verifyMut.mutateAsync();
      if (result.verified) {
        toast.success(t("Dominio verificato"));
      } else {
        toast.error(result.error || t("Il record CNAME non risulta ancora attivo: può servire fino a 48 ore. Riprova più tardi."));
      }
    } catch (err) {
      toast.error(t("Verifica non riuscita"), { description: await motivoDelServer(err, t("Riprova tra poco.")) });
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isError || !brand || !companyId) {
    return <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center gap-3">{t("Non riesco a leggere il branding aziendale. Nessuna modifica verrà salvata.")}<Button size="sm" variant="outline" onClick={() => refetch()}>{t("Riprova")}</Button></AlertDescription></Alert>;
  }

  const isWhiteLabel = wlGate.isWhiteLabel || (brand?.white_label_enabled ?? false);
  // Gating capabilities dal tier: se tier presente, applica i flag
  // Capabilities tier (la palette colori è temporaneamente disabilitata sul
  // frontend a prescindere dal tier).
  const canChangeColors = !wlGate.isWhiteLabel || wlGate.canChangeColors !== false;
  const canLoginPage = !wlGate.isWhiteLabel || wlGate.canChangeLoginPage !== false;
  const canCustomDomain = !wlGate.isWhiteLabel || wlGate.canCustomDomain !== false;
  const canHidePoweredBy = !wlGate.isWhiteLabel || wlGate.canHidePoweredBy !== false;
  const standardColors = !form.brand_secondary_color && usesPlatformColors({ primaryColor: form.brand_primary_color, accentColor: form.brand_accent_color, textOnPrimary: form.brand_text_on_primary });
  // La barra «Salva marchio» da telefono compare solo quando c'è qualcosa da salvare: occupa uno schermo piccolo.
  const barraInUso = isDirty || syncNeeded || saving;

  return (
    <div className="space-y-6 max-w-7xl">
      {!permissions.isAdmin && (
        <Alert>
          <Lock className="h-4 w-4" />
          <AlertDescription>
            {t("Stai guardando il marchio dell'azienda: lo cambia solo un amministratore.")}
          </AlertDescription>
        </Alert>
      )}

      {/* Logo — gestito dal componente condiviso (stesso usato in Profilo aziendale).
          Il logo è UNIVOCO: companies.logo_url → mostrato in sidebar, navbar,
          email, PDF preventivi, portale clienti, branding white-label, login page. */}
      <Card>
        <CardHeader>
          <TitoloRiquadro className="flex items-center gap-2 text-base">
            <ImageIcon className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> {t("Logo aziendale")}
          </TitoloRiquadro>
          <CardDescription>
            {t("Vale ovunque: piattaforma, email, PDF e portale clienti. Lo cambi qui o in")}{" "}
            <Link to="/azienda/impostazioni/profilo#logo" className="underline">{t("Profilo aziendale")}</Link>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <LogoUploader
            company={effectiveCompany}
            disabled={!canEdit}
            onLogoUpdated={async (logoUrl) => {
              if (companyId) {
                await supabase
                  .from("company_branding" as never)
                  .upsert(
                    {
                      company_id: companyId,
                      logo_url: logoUrl ?? null,
                      is_active: true,
                      updated_at: new Date().toISOString(),
                    } as never,
                    { onConflict: "company_id" } as never,
                  )
                  .then((r) => {
                    if (r.error) console.warn("Sync company_branding logo skipped:", r.error.message);
                  });
              }
              // Invalida tutte le query che leggono il logo per propagazione istantanea
              queryClient.invalidateQueries({ queryKey: ["effective-company"] });
              queryClient.invalidateQueries({ queryKey: ["company-branding"] });
              queryClient.invalidateQueries({ queryKey: ["branding-by-domain"] });
              queryClient.invalidateQueries({ queryKey: ["branding-settings"] });
              // Refresh AuthContext per aggiornare effectiveCompany live
              await refreshAuth();
            }}
          />
        </CardContent>
      </Card>

      {/* Funzione a pagamento: «Chiedi l'attivazione» apre la richiesta al consulente (prima apriva /cliente/assistenza,
          l'area dei clienti finali, e l'amministratore finiva sulla sua home). */}
      {!isWhiteLabel && (
        <Card className="border-dashed">
          <CardContent className="py-8 text-center space-y-4">
            <Lock className="h-10 w-10 text-muted-foreground mx-auto" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-semibold">{t("Personalizzazione completa: White-Label")}</h2>
              <p className="text-muted-foreground mt-1 max-w-md mx-auto">
                {t("Colori, nome della piattaforma, icona del browser, sfondo della pagina di accesso e un indirizzo web tuo, per esempio crm.tuaazienda.it. È una funzione a pagamento.")}
              </p>
            </div>
            {permissions.isAdmin ? (
              <Button variant="outline" onClick={() => setApriAttivazione(true)}>
                <HeadphonesIcon className="h-4 w-4 mr-2" aria-hidden="true" />
                {t("Chiedi l'attivazione")}
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">{t("Per attivarla parlane con l'amministratore dell'azienda.")}</p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Full branding config — only if white-label enabled */}
      {isWhiteLabel && (
        <>
          <Tabs value={scheda} onValueChange={cambiaScheda} className="space-y-4">
            {imageSyncPatch && <Alert><AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>{t("Immagini salvate nell'azienda. La pagina di accesso deve ancora essere aggiornata.")}</span>
              <Button size="sm" variant="outline" disabled={!canEdit} onClick={retryImageSync}>{t("Riprova sincronizzazione immagini")}</Button>
            </AlertDescription></Alert>}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <div className="mr-auto flex items-center gap-2">
                <h2 className="text-lg font-semibold">{t("Marchio personalizzato")}</h2>
                <Badge variant="outline" className="font-normal text-muted-foreground">{wlGate.isIncludedInPlan ? t("Incluso nel piano") : t("Attivo")}</Badge>
              </div>
              <TabsList>
                <TabsTrigger value="aspetto">{t("Aspetto")}</TabsTrigger>
                <TabsTrigger value="indirizzo">{t("Indirizzo web")}</TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="aspetto" className="mt-0 space-y-4">
              {/* «Salva marchio» resta in vista mentre si scorre (prima era in fondo alla pagina, anche sotto «Indirizzo web»
                  dove non serve). In alto e non in basso: da telefono la barra di navigazione galleggia sul fondo. */}
              <div
                className={cn(
                  "flex flex-wrap items-center justify-end gap-3 px-4 py-3",
                  barraInUso ? "settings-save-bar" : "border border-transparent max-sm:hidden",
                )}
              >
                <p role="status" className="mr-auto min-w-0 text-xs max-sm:basis-full">
                  {isDirty ? (
                    <span className="text-amber-700">{t("Modifiche non salvate")}</span>
                  ) : syncNeeded ? (
                    <span className="text-amber-700">{t("Marchio salvato. La pagina di accesso non è ancora aggiornata: riprova.")}</span>
                  ) : (
                    <span className="text-muted-foreground">{t("Nessuna modifica da salvare")}</span>
                  )}
                </p>
                <Button size="sm" variant="outline" onClick={resetForm} disabled={!canEdit || !isDirty || saving}>
                  {t("Annulla modifiche")}
                </Button>
                <Button onClick={handleSave} disabled={!canEdit || (!isDirty && !syncNeeded) || saving} size="sm">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" aria-hidden="true" />}
                  {syncNeeded && !isDirty ? t("Riprova sincronizzazione") : t("Salva marchio")}
                </Button>
              </div>

              <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
              <div className="space-y-6">
                {/* 1 · COLORI — si sceglie UN colore (o si prende dal logo) e il resto si ricava da solo. */}
                <Card>
                  <CardHeader className="gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1.5">
                      <TitoloRiquadro className="text-base">{t("Colori")}</TitoloRiquadro>
                      <CardDescription>{t("Due colori, per la piattaforma e per i documenti: le tinte si adattano da sole.")}</CardDescription>
                      {!canChangeColors && !wlGate.isLoading && (
                        <CardDescription className="text-amber-600">{t("Il tuo piano ({name}) non include i colori personalizzati.", { name: String(wlGate.name ?? "") })}</CardDescription>
                      )}
                    </div>
                    <RadioGroup
                      aria-label={t("Modalità colori")}
                      value={standardColors ? "standard" : "personalizzati"}
                      disabled={!canEdit || !canChangeColors}
                      onValueChange={changeColorMode}
                      className="grid shrink-0 grid-cols-2 gap-1 rounded-lg bg-muted p-1"
                    >
                      {([["standard", "Colori standard"], ["personalizzati", "Colori personalizzati"]] as const).map(([valore, nome]) => (
                        <label key={valore} htmlFor={`bnd-colori-${valore}`}
                          className="relative flex cursor-pointer items-center justify-center rounded-md px-3 py-1.5 text-center text-xs font-medium text-muted-foreground transition-colors focus-within:ring-2 focus-within:ring-ring has-[[data-state=checked]]:bg-background has-[[data-state=checked]]:text-foreground has-[[data-state=checked]]:shadow-sm has-[:disabled]:cursor-not-allowed">
                          <RadioGroupItem id={`bnd-colori-${valore}`} value={valore} className="absolute inset-0 h-full w-full cursor-[inherit] opacity-0 disabled:opacity-0" />
                          {t(nome)}
                        </label>
                      ))}
                    </RadioGroup>
                  </CardHeader>
                  <CardContent>
                    {/* Anche con «Colori standard» i colori si toccano: il primo scelto fa passare da sé a «Colori personalizzati». */}
                    <fieldset disabled={!canEdit || !canChangeColors} className="space-y-6 disabled:opacity-60" aria-label={t("Personalizzazione colori")}>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <HexColorInput
                        id="bnd-colore-marchio"
                        label={t("Colore del marchio")}
                        value={form.brand_primary_color}
                        onChange={(v) => setForm((f) => (
                          isValidHexColor(v)
                            ? { ...f, ...coloriDaPalette(paletteDaColore(v)) }
                            : { ...f, brand_primary_color: v }
                        ))}
                        disabled={!canEdit || !canChangeColors}
                        hint={t("Barra laterale e intestazioni; nei PDF copertina e titoli.")}
                      />
                      <div className="space-y-1">
                        <HexColorInput
                          id="bnd-colore-bottoni"
                          label={t("Colore dei bottoni e delle evidenze")}
                          value={form.brand_secondary_color}
                          onChange={(v) => setForm((f) => ({ ...f, brand_secondary_color: v.toUpperCase() }))}
                          disabled={!canEdit || !canChangeColors}
                          vuoto={{ colore: form.brand_primary_color, testo: t("Come il marchio") }}
                          hint={form.brand_secondary_color
                            ? t("Bottoni, link ed evidenze; nei PDF filetti, numeri e totali.")
                            : t("Vuoto: si usa il colore del marchio.")}
                        />
                        {form.brand_secondary_color && (
                          <Button
                            variant="link"
                            size="sm"
                            className="h-auto p-0 text-xs"
                            disabled={!canEdit || !canChangeColors}
                            onClick={() => setForm((f) => ({ ...f, brand_secondary_color: "" }))}
                          >
                            {t("Come il marchio")}
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs font-medium leading-none">{t("Suggeriti")}</p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!canEdit || !canChangeColors || !effectiveCompany?.logo_url || leggendoLogo}
                          onClick={usaColoriDelLogo}
                        >
                          {leggendoLogo ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Wand2 className="h-4 w-4 mr-2" aria-hidden="true" />}
                          {t("Usa i colori del logo")}
                        </Button>
                        {!effectiveCompany?.logo_url && (
                          <span className="text-xs text-muted-foreground">{t("Carica prima il logo, qui sopra.")}</span>
                        )}
                        <div role="group" aria-label={t("Coppie pronte")} className="flex flex-wrap gap-2">
                          {COPPIE_SUGGERITE.map((c) => (
                            <PallinoColore
                              key={c.nome}
                              nome={t("Usa la coppia {nome}", { nome: t(c.nome) })}
                              titolo={t(c.nome)}
                              colori={[c.marchio, c.bottoni]}
                              scelto={!standardColors && form.brand_primary_color.toUpperCase() === c.marchio && form.brand_secondary_color.toUpperCase() === c.bottoni}
                              disabled={!canEdit || !canChangeColors}
                              onClick={() => setForm((f) => ({ ...f, ...coloriDaPalette(paletteDaColore(c.marchio)), brand_secondary_color: c.bottoni }))}
                            />
                          ))}
                        </div>
                        <div role="group" aria-label={t("Oppure scegli solo il colore del marchio")} className="flex flex-wrap gap-2">
                          {COLORI_SUGGERITI.map((hex) => (
                            <PallinoColore
                              key={hex}
                              nome={t("Usa il colore {hex}", { hex })}
                              titolo={hex}
                              colori={[hex]}
                              scelto={!standardColors && form.brand_primary_color.toUpperCase() === hex}
                              disabled={!canEdit || !canChangeColors}
                              onClick={() => setForm((f) => ({ ...f, ...coloriDaPalette(paletteDaColore(hex)) }))}
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    <details className="border-t pt-4 text-sm">
                      <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">{t("Regola i dettagli")}</summary>
                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        <HexColorInput
                          id="bnd-sfondo-voci"
                          label={t("Sfondo delle voci attive")}
                          value={form.brand_accent_color}
                          onChange={(v) => setForm((f) => ({ ...f, brand_accent_color: v }))}
                          disabled={!canEdit || !canChangeColors}
                          hint={t("Barra laterale e hover: un tono molto chiaro")}
                        />
                        <HexColorInput
                          id="bnd-testo-bottoni"
                          label={t("Testo sui bottoni")}
                          value={form.brand_text_on_primary}
                          onChange={(v) => setForm((f) => ({ ...f, brand_text_on_primary: v }))}
                          disabled={!canEdit || !canChangeColors}
                          hint={t("Bianco o quasi nero, secondo il colore")}
                        />
                      </div>
                    </details>
                    </fieldset>
                  </CardContent>
                </Card>

                {/* Quali preventivi prendono questi colori, e quali ne hanno uno loro */}
                <ModelliDelMarchio
                  azienda={companyId}
                  primario={form.brand_primary_color}
                  secondario={form.brand_secondary_color}
                  salvati={!isDirty && !!marchioScelto(form.brand_primary_color)}
                  puoModificare={canEdit}
                />

                {/* 2 · NOME E IMMAGINI */}
                <Card>
                  <CardHeader>
                    <TitoloRiquadro className="text-base">{t("Nome e immagini")}</TitoloRiquadro>
                    <CardDescription>
                      {t("Le immagini si salvano appena le carichi, il resto con «Salva marchio».")}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="space-y-1.5">
                      <Label htmlFor="bnd-name">{t("Nome della piattaforma")}</Label>
                      <Input
                        id="bnd-name"
                        value={form.brand_platform_name}
                        onChange={(e) => setForm((f) => ({ ...f, brand_platform_name: e.target.value }))}
                        placeholder="EdiliziaInCloud"
                        maxLength={50}
                        disabled={!canEdit}
                      />
                      <p className="text-xs text-muted-foreground">
                        {t("Sostituisce «EdiliziaInCloud» nella barra e nel titolo del browser. Vuoto = nome standard.")}
                      </p>
                    </div>

                    <div className="grid gap-6 md:grid-cols-3">
                      <div className="space-y-2">
                        <h3 className="text-sm font-medium leading-none">{t("Logo chiaro")}</h3>
                        <p className="text-xs text-muted-foreground">{t("Versione bianca, per le copertine scure dei preventivi.")}</p>
                        <div className="h-16 w-full rounded border bg-slate-900 flex items-center justify-center p-2">
                          {brand?.brand_logo_dark_url ? (
                            <img loading="lazy" src={brand.brand_logo_dark_url} alt={t("Logo versione chiara")} className="h-full w-full object-contain" />
                          ) : (
                            <span className="text-[10px] text-slate-400 text-center leading-tight px-1">{t("Si usa il logo principale")}</span>
                          )}
                        </div>
                        <FileUploadButton
                          label={brand?.brand_logo_dark_url ? t("Cambia") : t("Carica")}
                          nome={t("il logo chiaro")}
                          isUploading={uploading === "brand_logo_dark_url"}
                          onUpload={(f) => handleFileUpload(f, "brand_logo_dark_url", "logo-dark")}
                          accept="image/png,image/svg+xml,image/webp"
                          disabled={!canEdit}
                        />
                        {brand.brand_logo_dark_url && <Button variant="ghost" size="sm" disabled={!canEdit} onClick={() => handleRemoveImage("brand_logo_dark_url")} aria-label={t("Rimuovi il logo chiaro")}>{t("Rimuovi")}</Button>}
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-sm font-medium leading-none">{t("Icona del browser")}</h3>
                        <p className="text-xs text-muted-foreground">{t("Quadrata, 64×64 px (PNG, ICO o SVG).")}</p>
                        <div className="h-16 w-16 rounded border bg-muted/30 flex items-center justify-center p-1.5">
                          {brand?.brand_favicon_url ? (
                            <img loading="lazy" src={brand.brand_favicon_url} alt={t("Icona del browser")} className="h-full w-full object-contain" />
                          ) : (
                            <span className="text-[10px] text-muted-foreground">{t("Vuota")}</span>
                          )}
                        </div>
                        <FileUploadButton
                          label={brand?.brand_favicon_url ? t("Cambia") : t("Carica")}
                          nome={t("l'icona del browser")}
                          isUploading={uploading === "brand_favicon_url"}
                          onUpload={(f) => handleFileUpload(f, "brand_favicon_url", "favicon")}
                          accept="image/png,image/x-icon,image/svg+xml"
                          disabled={!canEdit}
                        />
                        {brand.brand_favicon_url && <Button variant="ghost" size="sm" disabled={!canEdit} onClick={() => handleRemoveImage("brand_favicon_url")} aria-label={t("Rimuovi l'icona del browser")}>{t("Rimuovi")}</Button>}
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-sm font-medium leading-none">{t("Sfondo della pagina di accesso")}</h3>
                        <p className="text-xs text-muted-foreground">{t("Facoltativo, 1920×1080 px.")}</p>
                        <div className="h-16 w-full rounded border bg-muted/30 overflow-hidden flex items-center justify-center">
                          {brand?.brand_login_bg_url ? (
                            <img loading="lazy" src={brand.brand_login_bg_url} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <span className="text-[10px] text-muted-foreground">{t("Nessuno sfondo")}</span>
                          )}
                        </div>
                        <FileUploadButton
                          label={brand?.brand_login_bg_url ? t("Cambia") : t("Carica")}
                          nome={t("lo sfondo della pagina di accesso")}
                          isUploading={uploading === "brand_login_bg_url"}
                          onUpload={(f) => handleFileUpload(f, "brand_login_bg_url", "login-bg")}
                          disabled={!canEdit || !canLoginPage}
                        />
                        {brand.brand_login_bg_url && <Button variant="ghost" size="sm" disabled={!canEdit || !canLoginPage} onClick={() => handleRemoveImage("brand_login_bg_url")} aria-label={t("Rimuovi lo sfondo della pagina di accesso")}>{t("Rimuovi")}</Button>}
                        {!canLoginPage && !wlGate.isLoading && <p className="text-[10px] text-amber-600">{t("Non incluso nel tuo piano")}</p>}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 border-t pt-4">
                      <div className="min-w-0">
                        <Label htmlFor="bnd-hide-pby">{t("Nascondi «Powered by EdiliziaInCloud»")}</Label>
                        <p className="text-xs text-muted-foreground">{t("Toglie la scritta «Powered by EdiliziaInCloud» dalla piattaforma e dalle email.")}</p>
                        {!canHidePoweredBy && !wlGate.isLoading && <p className="text-[10px] text-amber-600 mt-1">{t("Non incluso nel tuo piano")}</p>}
                      </div>
                      <Switch
                        id="bnd-hide-pby"
                        checked={form.brand_hide_powered_by}
                        onCheckedChange={(v) => setForm((f) => ({ ...f, brand_hide_powered_by: v }))}
                        disabled={!canEdit || !canHidePoweredBy}
                      />
                    </div>
                  </CardContent>
                </Card>

                {/* Ripristino */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  <p className="text-sm text-muted-foreground">
                    {t("Riporta colori, nome e «Powered by» all'originale. Logo, icona e indirizzi restano.")}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!canEdit || resetting || saving}
                    onClick={() => setConfirmResetSystem(true)}
                  >
                    {resetting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />}
                    {t("Ripristina aspetto standard")}
                  </Button>
                </div>
              </div>

              {/* Anteprima sempre in vista mentre si scorre (sotto la barra «Salva marchio») */}
              <div className="lg:sticky lg:top-20">
                <Card>
                  <CardHeader className="pb-3">
                    <TitoloRiquadro className="text-base">{t("Anteprima")}</TitoloRiquadro>
                    <CardDescription>{t("Si aggiorna mentre scegli.")}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <AnteprimaPiattaforma
                      primary={form.brand_primary_color}
                      secondary={form.brand_secondary_color}
                      accent={form.brand_accent_color}
                      textOnPrimary={form.brand_text_on_primary}
                      logoUrl={effectiveCompany?.logo_url}
                      nome={form.brand_platform_name || effectiveCompany?.name || ""}
                      sfondoLogin={brand?.brand_login_bg_url}
                    />
                  </CardContent>
                </Card>
              </div>
              </div>
            </TabsContent>

            <TabsContent value="indirizzo" className="mt-0 space-y-6">
              {addressesDirty && <Alert><AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                <span>{t("Indirizzi modificati e non salvati. Usa il pulsante del singolo indirizzo per confermare.")}</span>
                <Button size="sm" variant="outline" disabled={!canEdit || saveSubdomainMut.isPending || requestVerifMut.isPending} onClick={() => setAddressDraft({})}>{t("Annulla modifiche agli indirizzi")}</Button>
              </AlertDescription></Alert>}
              {/* Sottodominio */}
              <Card>
                <CardHeader>
                  <TitoloRiquadro className="text-base flex items-center gap-2">
                    <Globe className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> {t("Sottodominio")}
                  </TitoloRiquadro>
                  <CardDescription>{t("Accedi alla piattaforma da un indirizzo personalizzato gratuito.")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="bnd-subdomain">{t("Il tuo sottodominio")}</Label>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Input
                        id="bnd-subdomain"
                        value={subdomain}
                        onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                        placeholder="la-mia-azienda"
                        maxLength={63}
                        aria-invalid={subdomain.length > 0 && !isValidSubdomain(subdomain)}
                        className={`max-w-48 ${subdomain.length > 0 && !isValidSubdomain(subdomain) ? "border-destructive" : ""}`}
                        disabled={!canEdit || saveSubdomainMut.isPending}
                      />
                      <span className="text-sm text-muted-foreground">.ediliziaincloud.com</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("Da 3 a 63 caratteri: lettere minuscole, numeri e trattini; non può cominciare né finire con un trattino.")}
                    </p>
                    {subdomain.length > 0 && !isValidSubdomain(subdomain) && (
                      <p className="text-xs text-destructive">{t("Il sottodominio non è valido: guarda le regole qui sopra.")}</p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    disabled={
                      !canEdit ||
                      saveSubdomainMut.isPending ||
                      (subdomain.length > 0 && !isValidSubdomain(subdomain)) ||
                      subdomain === (companyBranding?.subdomain || "")
                    }
                    onClick={handleSaveSubdomain}
                  >
                    {saveSubdomainMut.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                    {!subdomain && companyBranding?.subdomain ? t("Rimuovi sottodominio") : t("Salva sottodominio")}
                  </Button>
                </CardContent>
              </Card>

              {/* Custom Domain */}
              <Card>
                <CardHeader>
                  <TitoloRiquadro className="text-base flex items-center gap-2">
                    <Globe className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> {t("Dominio personalizzato")}
                  </TitoloRiquadro>
                  <CardDescription>
                    {t("Usa un dominio tuo, per esempio crm.tuaazienda.it. Richiede una modifica al DNS del dominio e potrebbe servirti l'aiuto di chi lo gestisce.")}
                  </CardDescription>
                  {!canCustomDomain && (
                    <CardDescription className="text-amber-600">{t("Il tuo piano ({name}) non include i domini personalizzati.", { name: String(wlGate.name ?? "") })}</CardDescription>
                  )}
                </CardHeader>
                <CardContent className="space-y-4">
                  {(companyBranding as { custom_domain_verified?: boolean } | null)?.custom_domain_verified ? (
                    <Alert>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <AlertDescription className="flex items-center justify-between gap-2 flex-wrap">
                        <span>{t("{dominio} è verificato e attivo.", { dominio: savedCustomDomain ?? "" })}</span>
                        <span className="flex items-center gap-1">
                          <Button variant="ghost" size="sm" onClick={() => window.open(`https://${savedCustomDomain}`, "_blank", "noopener,noreferrer")}>
                            {t("Apri ↗")}
                          </Button>
                          <Button
                            variant="ghost" size="sm"
                            className="text-destructive hover:text-destructive"
                            disabled={!canEdit || removeDomainMut.isPending}
                            aria-label={t("Rimuovi il dominio")}
                            onClick={() => setConfirmRemoveDomain(true)}
                          >
                            {removeDomainMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Rimuovi")}
                          </Button>
                        </span>
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="bnd-custom-domain">{t("Dominio")}</Label>
                        <div className="flex items-center gap-2 flex-wrap">
                          <Input
                            id="bnd-custom-domain"
                            value={customDomain}
                            onChange={(e) => setCustomDomain(e.target.value.toLowerCase().trim())}
                            placeholder="crm.tuaazienda.it"
                            aria-invalid={customDomainInvalid}
                            className={`max-w-64 ${customDomainInvalid ? "border-destructive" : ""}`}
                            disabled={!canEdit || !canCustomDomain || requestVerifMut.isPending || removeDomainMut.isPending}
                          />
                          <Button
                            size="sm"
                            aria-label={t("Configura il dominio")}
                            disabled={requestVerifMut.isPending || !customDomain || customDomainInvalid || !canEdit || !canCustomDomain}
                            onClick={handleConfigureDomain}
                          >
                            {requestVerifMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Configura")}
                          </Button>
                        </div>
                        {customDomainInvalid ? (
                          <p className="text-xs text-destructive">
                            {t("Inserisci un dominio valido, esterno alla piattaforma, per esempio crm.tuaazienda.it.")}
                          </p>
                        ) : customDomain && normalizedCustomDomain !== customDomain ? (
                          <p className="text-xs text-muted-foreground">
                            {t("Verrà salvato come {dominio}.", { dominio: normalizedCustomDomain })}
                          </p>
                        ) : null}
                      </div>

                      {(companyBranding as { custom_domain_cname?: string; custom_domain_verified?: boolean } | null)?.custom_domain_cname &&
                       !(companyBranding as { custom_domain_verified?: boolean } | null)?.custom_domain_verified && (
                        <Alert>
                          <AlertDescription className="space-y-3">
                            <p className="font-medium">{t("Aggiungi questo record CNAME al DNS del tuo dominio:")}</p>
                            <div className="space-y-2 text-sm">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-muted-foreground w-16 shrink-0">{t("Tipo:")}</span>
                                <Badge variant="secondary">CNAME</Badge>
                              </div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-muted-foreground w-16 shrink-0">{t("Nome:")}</span>
                                <code className="bg-muted px-2 py-0.5 rounded text-xs break-all">{savedCustomDomain}</code>
                                <Button
                                  variant="ghost" size="icon" aria-label={t("Copia nome CNAME")} className="h-9 w-9 md:h-6 md:w-6"
                                  onClick={() => copyText(savedCustomDomain, t)}
                                >
                                  <Copy className="h-3 w-3" />
                                </Button>
                              </div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-muted-foreground w-16 shrink-0">{t("Valore:")}</span>
                                <code className="bg-muted px-2 py-0.5 rounded text-xs break-all">
                                  {(companyBranding as { custom_domain_cname?: string }).custom_domain_cname}
                                </code>
                                <Button
                                  variant="ghost" size="icon" aria-label={t("Copia valore CNAME")} className="h-9 w-9 md:h-6 md:w-6"
                                  onClick={() => {
                                    const v = (companyBranding as { custom_domain_cname?: string }).custom_domain_cname || "";
                                    copyText(v, t);
                                  }}
                                >
                                  <Copy className="h-3 w-3" />
                                </Button>
                              </div>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {t("La propagazione DNS può richiedere da 5 minuti a 48 ore.")}
                            </p>
                            <div className="flex items-center gap-2 flex-wrap">
                              <Button
                                size="sm" variant="outline"
                                disabled={!canEdit || verifyMut.isPending}
                                onClick={handleVerifyDomain}
                              >
                                {verifyMut.isPending ? (
                                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                                ) : (
                                  <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
                                )}
                                {t("Verifica ora")}
                              </Button>
                              <Button
                                size="sm" variant="ghost"
                                className="text-destructive hover:text-destructive"
                                disabled={!canEdit || removeDomainMut.isPending}
                                onClick={() => setConfirmRemoveDomain(true)}
                              >
                                {removeDomainMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Rimuovi dominio")}
                              </Button>
                            </div>
                          </AlertDescription>
                        </Alert>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </>
      )}

      {/* Dialog conferma rimozione dominio personalizzato */}
      <AlertDialog open={confirmRemoveDomain} onOpenChange={setConfirmRemoveDomain}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Rimuovere il dominio personalizzato?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("{dominio} non sarà più collegato alla piattaforma: chi lo usava dovrà entrare dall'indirizzo standard. Potrai configurare un nuovo dominio quando vuoi.", { dominio: savedCustomDomain ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemoveDomain} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t("Rimuovi")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog conferma ripristino aspetto di sistema */}
      <AlertDialog open={confirmResetSystem} onOpenChange={setConfirmResetSystem}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Tornare all'aspetto standard?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Colori, nome della piattaforma e «Powered by» tornano a quelli di EdiliziaInCloud, per tutti gli utenti della tua azienda. Logo, icona del browser, sottodominio e dominio personalizzato restano come sono. Potrai rimettere i tuoi colori quando vuoi. Il White-Label resta attivo.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleResetToSystem}>{t("Ripristina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog conferma rimozione sottodominio */}
      <AlertDialog open={confirmRemoveSub} onOpenChange={setConfirmRemoveSub}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Rimuovere il sottodominio?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("{indirizzo} non sarà più raggiungibile: chi aveva salvato quel link vedrà una pagina non trovata.", { indirizzo: `${companyBranding?.subdomain ?? ""}.ediliziaincloud.com` })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmRemoveSubdomain}>{t("Rimuovi")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* La richiesta d'attivazione: la stessa finestra di «sblocca questa funzione» (ticket al consulente, telefono, email). */}
      <UnlockFeatureDialog
        open={apriAttivazione}
        onOpenChange={setApriAttivazione}
        featureKey="white_label"
        featureLabel="White-Label"
        actionLabel="Personalizzare il marchio"
        description={t("Colori, nome della piattaforma, icona, pagina di accesso e indirizzo web con il tuo marchio, al posto di quelli di EdiliziaInCloud.")}
        benefits={COSA_SI_OTTIENE.map((b) => t(b))}
        chiudiLabel={t("Non ora")}
      />
    </div>
  );
}
