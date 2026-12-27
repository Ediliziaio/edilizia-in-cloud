import { dimenticaAccesso, ricordaAccesso, useAccessoAppenaCreato } from "@/lib/utenti/accessoAppenaCreato";
import { useSezioniSpente } from "@/hooks/useSezioni";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useEmployeeAccountOptions } from "@/hooks/useEmployeeAccountOptions";
import { OfficeProfileSelector } from "./OfficeProfileSelector";
import { useState, useMemo, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Loader2, Copy, Check, ShieldCheck, User, TrendingUp, Phone,
  ChevronRight, ChevronLeft, ChevronDown, Building2, LayoutDashboard, Megaphone, CheckCircle2, Settings,
  Eye, EyeOff, HardHat, Euro, Search, Users2, X, Share2, SlidersHorizontal,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { MagazzinoCampoPermission } from "./MagazzinoCampoPermission";
import { StaffPermissions } from "@/components/users/PermissionsDialog";
import {
  DEFAULT_PERMISSIONS, CRUSCOTTO_SECTIONS, CANTIERI_SECTIONS, FINANZA_SECTIONS,
  PERSONE_SECTIONS, MARKETING_SECTIONS, AUTOMAZIONI_SECTIONS, IMPOSTAZIONI_SECTIONS,
  ALL_PERMISSION_SECTIONS, ROLE_PRESETS, syncLegacyMarketingFlags, syncLegacySettingsFlags,
  ECONOMIC_LEVELS, detectEconomicLevel, isBlockedBySolaLettura, SOLA_LETTURA_BLOCKED_NOTE,
  type PermissionSectionDef, type StaffRoleType, type BooleanPermissionKey,
} from "@/components/users/permissionsDefaults";
import { SolaLetturaToggle } from "@/components/users/SolaLetturaToggle";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type { StaffRoleType };

export interface WizardUserFormData {
  first_name: string;
  last_name: string;
  email: string;
  password?: string;
  role_type: StaffRoleType;
  permissions?: StaffPermissions;
  commission_percentage?: number;
  /** Stipendio lordo mensile (€) — OPZIONALE. Per Operaio/Tecnico o per chi ha il flag "è anche dipendente". */
  gross_salary?: number;
  /** Flag "è anche un dipendente in organico" (per Operatore/Amministratore/Venditore).
   *  Se true si crea anche la scheda Dipendente collegata. Per il Venditore, true = assunto, false = P.IVA a provvigione. */
  also_employee?: boolean;
  employee_id?: string;
}

interface CreateUserWizardProps {
  companyId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: WizardUserFormData) => Promise<{ temporaryPassword?: string }>;
  isLoading?: boolean;
  /** Di chi sono le credenziali da mostrare (azienda e persona collegata): vedi `accessoAppenaCreato`. */
  chiaveAccesso?: string;
}

/*
 * Nuovo utente (ridisegnato il 25/09/2026, richiesta «migliorala notevolmente»).
 *
 * Prima: quattro passi (tipo → dati → una pagina di permessi con sette gruppi
 * aperti, livelli economici, aree → riepilogo) e sei riquadri da 160px per il
 * ruolo. La maggior parte degli utenti si crea col preset del ruolo, e il
 * riepilogo ripeteva quello appena scritto.
 *
 * Ora: 1) chi è — nome, email e ruolo su una schermata, con il riassunto dei
 * permessi del ruolo e «Crea utente» subito; 2) permessi, FACOLTATIVO («Personalizza»):
 * prima le tre scelte che contano (importi, solo i suoi dati, sola lettura),
 * poi i moduli in gruppi chiusi con la ricerca, poi le avanzate; 3) fatto — le
 * credenziali, da condividere o copiare in un colpo.
 */

const ROLE_OPTIONS: { value: StaffRoleType; label: string; description: string; icon: React.ElementType; preview?: string[] }[] = [
  { value: "company_admin", label: "Amministratore", description: "Accesso completo a tutto", icon: ShieldCheck, preview: [] },
  { value: "company_staff", label: "Operatore", description: "Gestione interna commesse", icon: User, preview: ["Ordini & Commesse", "Magazzino", "Calendario", "Clienti", "Fatturazione"] },
  { value: "salesperson", label: "Venditore", description: "Vendite e opportunità", icon: TrendingUp, preview: ["CRM Contatti", "Opportunità", "Preventivi/Computi", "Calendar CRM", "Sales OS"] },
  { value: "call_center", label: "Call Center", description: "Contatti e assistenza", icon: Phone, preview: ["CRM Contatti", "Opportunità (sposta le fasi)", "Calendario CRM", "Appuntamenti"] },
  { value: "employee", label: "Operaio / Tecnico", description: "Solo app di cantiere", icon: HardHat, preview: ["Calendario (propri turni)", "Giornale Lavori"] },
  { value: "subcontractor", label: "Subappaltatore", description: "Solo commesse assegnate", icon: Building2, preview: ["Ordini assegnati", "Calendario", "Clienti (propri)"] },
];

/** Una riga sotto l'elenco dei ruoli, solo dove cambia qualcosa di importante. */
const NOTA_RUOLO: Partial<Record<StaffRoleType, string>> = {
  company_admin: "Vede e modifica tutto: non ci sono permessi da scegliere.",
  employee: "Entra solo dall'app di cantiere (lavori.ediliziaincloud.com), non dal gestionale.",
  subcontractor: "Vede solo le commesse assegnate a lui, nessun dato economico dell'azienda.",
};

/** Gli importi in parole, per il riassunto del primo passo (anche quando il
 *  preset non coincide con un livello: «personalizzati» non diceva niente). */
function descriviImporti(p: StaffPermissions, t: ReturnType<typeof useT>): string {
  const visti = [
    p.can_view_order_amounts && t("vendite"),
    p.can_view_costs && t("costi"),
    p.can_view_margins && t("margini"),
  ].filter(Boolean) as string[];
  if (visti.length === 0) return t("nessuno");
  if (visti.length === 1) return visti[0];
  return t("{elenco} e {ultimo}", { elenco: visti.slice(0, -1).join(", "), ultimo: visti[visti.length - 1] });
}

const ROLES_WITH_PERMISSIONS: StaffRoleType[] = ["company_staff", "salesperson", "call_center", "employee", "subcontractor"];
const ROLES_WITH_EMPLOYEE_FLAG: StaffRoleType[] = ["company_staff", "company_admin", "salesperson"];

const ROLE_LABELS: Record<StaffRoleType, string> = {
  company_admin: "Amministratore", company_staff: "Operatore",
  salesperson: "Venditore", call_center: "Call Center",
  employee: "Operaio / Tecnico",
  subcontractor: "Subappaltatore",
};

const EMAIL_VALIDA = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// --- Gruppo di permessi (chiuso: si apre a richiesta o con la ricerca) ---
function PermGroup({ label, icon: Icon, iconColor, sections, permissions, onToggle, forzaAperto }: {
  label: string; icon: React.ElementType; iconColor: string;
  sections: PermissionSectionDef[]; permissions: StaffPermissions;
  onToggle: (key: BooleanPermissionKey, value: boolean) => void;
  /** Aperto d'ufficio mentre si cerca: si vedono subito i moduli trovati. */
  forzaAperto?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const aperto = !!forzaAperto || open;
  const activeCount = sections.reduce((c, s) => {
    let n = permissions[s.viewKey] ? 1 : 0;
    if (s.editKey && permissions[s.editKey]) n++;
    return c + n;
  }, 0);
  const totalCount = sections.reduce((c, s) => c + 1 + (s.editKey ? 1 : 0), 0);
  const allActive = activeCount === totalCount;
  const bloccato = (key: BooleanPermissionKey) => !!permissions.sola_lettura && isBlockedBySolaLettura(key);

  const handleToggleAll = (checked: boolean) => {
    sections.forEach(s => {
      if (!(checked && bloccato(s.viewKey))) onToggle(s.viewKey, checked);
      if (s.editKey && !(checked && bloccato(s.editKey))) onToggle(s.editKey, checked);
    });
  };

  return (
    <Collapsible open={aperto} onOpenChange={setOpen}>
      {/* Lo switch "attiva tutto" NON può stare dentro il bottone che apre il
          gruppo: un <button> dentro un <button> è HTML non valido. La riga è
          un contenitore, e i due comandi (apri/chiudi e attiva-tutto) sono fratelli. */}
      <div className="flex w-full items-center justify-between rounded-lg bg-muted/50 px-3 py-2 transition-colors hover:bg-muted">
        <CollapsibleTrigger asChild>
          <button type="button" className="tap-compact flex min-w-0 flex-1 items-center gap-2 text-left">
            <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} />
            <span className="truncate text-sm font-medium">{label}</span>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{activeCount}/{totalCount}</span>
          </button>
        </CollapsibleTrigger>
        <div className="flex items-center gap-2 pl-2">
          <Switch checked={allActive} onCheckedChange={handleToggleAll} aria-label={t("Attiva tutti i permessi di {label}", { label: String(label ?? "") })} />
          <CollapsibleTrigger asChild>
            <button type="button" aria-label={aperto ? t("Comprimi {label}", { label: String(label ?? "") }) : t("Espandi {label}", { label: String(label ?? "") })} className="tap-compact text-muted-foreground">
              {aperto ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          </CollapsibleTrigger>
        </div>
      </div>
      <CollapsibleContent className="space-y-0.5 px-1 pb-1 pt-1.5">
        {sections.map(section => (
          <div key={section.viewKey} className="flex items-start justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted/40">
            <div className="flex min-w-0 items-start gap-2.5">
              <Switch
                id={`wiz-${section.viewKey}`}
                className="mt-0.5"
                checked={permissions[section.viewKey]}
                disabled={bloccato(section.viewKey)}
                onCheckedChange={(checked) => onToggle(section.viewKey, checked)}
              />
              <div className="min-w-0">
                <Label htmlFor={`wiz-${section.viewKey}`} className="cursor-pointer text-sm leading-tight">{t(section.label)}</Label>
                {/* Mobile: basta il nome del modulo. */}
                {section.description && (
                  <p className="mt-0.5 text-xs leading-snug text-muted-foreground max-sm:hidden">{t(section.description)}</p>
                )}
                {(bloccato(section.viewKey) || (section.editKey && bloccato(section.editKey))) && (
                  <p className="mt-0.5 text-[11px] text-amber-600">{t(SOLA_LETTURA_BLOCKED_NOTE)}</p>
                )}
              </div>
            </div>
            {section.editKey && permissions[section.viewKey] && (
              <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                <Switch
                  id={`wiz-${section.editKey}`}
                  checked={permissions[section.editKey]}
                  disabled={bloccato(section.editKey)}
                  onCheckedChange={(checked) => onToggle(section.editKey!, checked)}
                />
                <Label htmlFor={`wiz-${section.editKey}`} className="cursor-pointer text-xs text-muted-foreground">{t("Modifica")}</Label>
              </div>
            )}
          </div>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

// Gruppi dei permessi (stesse macro-aree della sidebar). Le 3 chiavi
// economiche sono escluse dai gruppi: le governa il selettore «Importi».
const WIZARD_GROUPS = [
  { label: "Cruscotto",           icon: Building2,       iconColor: "text-indigo-600",  sections: CRUSCOTTO_SECTIONS },
  { label: "Cantieri & Lavori",   icon: LayoutDashboard, iconColor: "text-blue-600",    sections: CANTIERI_SECTIONS },
  { label: "Finanza",             icon: Euro,            iconColor: "text-emerald-600", sections: FINANZA_SECTIONS },
  { label: "Persone",             icon: Users2,          iconColor: "text-amber-600",   sections: PERSONE_SECTIONS },
  { label: "Marketing & Vendita", icon: Megaphone,       iconColor: "text-purple-600",  sections: MARKETING_SECTIONS },
  { label: "Automazioni & AI",    icon: Building2,       iconColor: "text-orange-600",  sections: AUTOMAZIONI_SECTIONS },
  { label: "Impostazioni",        icon: Settings,        iconColor: "text-slate-600",   sections: IMPOSTAZIONI_SECTIONS },
];
const WIZARD_ECON_KEYS = new Set<string>(["can_view_order_amounts", "can_view_costs", "can_view_margins"]);

export function CreateUserWizard({ open, onOpenChange, onSubmit, isLoading, companyId, chiaveAccesso = companyId ?? "" }: CreateUserWizardProps) {
  const tr = useT();
  const { spenta } = useSezioniSpente();
  const { toast } = useToast();
  // Passi: 1 = chi è (e si può già creare), 2 = permessi (facoltativo), 3 = fatto.
  const [passo, setStep] = useState<1 | 2>(1);
  // Le credenziali stanno fuori dalla finestra: un utente nuovo ricrea la pagina e la password sparirebbe.
  const accesso = useAccessoAppenaCreato(chiaveAccesso);
  const step: 1 | 2 | 3 = accesso ? 3 : passo;
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [roleType, setRoleType] = useState<StaffRoleType>("company_staff");
  // Parte col preset del ruolo già selezionato: prima «Operatore» risultava
  // scelto ma, senza un click sulla card, l'utente nasceva coi soli default.
  const [permissions, setPermissions] = useState<StaffPermissions>({ ...DEFAULT_PERMISSIONS, ...ROLE_PRESETS.company_staff });
  const [permSearch, setPermSearch] = useState("");
  const [avanzateAperte, setAvanzateAperte] = useState(false);
  const economicLevel = detectEconomicLevel(permissions);
  const filterWizardSections = (sections: PermissionSectionDef[]) => {
    const q = permSearch.trim().toLowerCase();
    return sections
      .filter((s) => !WIZARD_ECON_KEYS.has(s.viewKey))
      .filter((s) => !q || s.label.toLowerCase().includes(q) || (s.description ?? "").toLowerCase().includes(q));
  };
  const temporaryPassword = accesso?.password ?? null;
  const [copied, setCopied] = useState(false);
  const [password, setPassword] = useState("");
  const [scegliPassword, setScegliPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmClose, setShowConfirmClose] = useState(false);
  const [commissionPercentage, setCommissionPercentage] = useState<string>("");
  const [alsoEmployee, setAlsoEmployee] = useState<boolean>(false);
  const [grossSalary, setGrossSalary] = useState<string>("");
  const [employeeId, setEmployeeId] = useState("");
  const {options:employeeOptions,loading:employeeLoading,error:employeeError} = useEmployeeAccountOptions(open && (roleType === "employee" || alsoEmployee),companyId);
  // Ogni passo parte dall'alto: prima «Personalizza» apriva i permessi già
  // scorsi in fondo, con lo scorrimento rimasto dal passo precedente.
  const corpoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    corpoRef.current?.scrollTo?.({ top: 0 });
  }, [step]);

  const showPermissions = ROLES_WITH_PERMISSIONS.includes(roleType);
  const isSuccessStep = step === 3;
  const conFlagDipendente = ROLES_WITH_EMPLOYEE_FLAG.includes(roleType);
  const selezionaPersona = !!companyId && (roleType === "employee" || (conFlagDipendente && alsoEmployee));
  const profiloScelto = selezionaPersona ? employeeOptions.find(p => p.id === employeeId) : undefined;
  const sceltaMancante = selezionaPersona && !profiloScelto && employeeId !== "nuova";
  const stipendioRilevante = roleType === "employee" || (conFlagDipendente && alsoEmployee);

  // Permessi diversi dal preset del ruolo? Il riassunto lo dice.
  const permessiPersonalizzati = useMemo(() => {
    if (!showPermissions) return false;
    const preset = { ...DEFAULT_PERMISSIONS, ...ROLE_PRESETS[roleType] } as Record<string, unknown>;
    const attuali = permissions as unknown as Record<string, unknown>;
    return Object.keys(preset).some((k) => JSON.stringify(attuali[k]) !== JSON.stringify(preset[k]));
  }, [permissions, roleType, showPermissions]);

  const resetForm = () => {
    setEmployeeId(""); setStep(1); setFirstName(""); setLastName(""); setEmail("");
    setRoleType("company_staff");
    setPermissions({ ...DEFAULT_PERMISSIONS, ...ROLE_PRESETS.company_staff });
    setPermSearch(""); setAvanzateAperte(false);
    dimenticaAccesso(); setCopied(false);
    setPassword(""); setScegliPassword(false); setShowPassword(false);
    setShowConfirmClose(false); setCommissionPercentage(""); setAlsoEmployee(false); setGrossSalary("");
  };

  // Considera "in corso" ogni stato con dati inseriti o step > 1 (tranne success).
  // Con le credenziali a schermo «Chiudi», la X ed Esc chiudono senza conferma; il clic fuori no.
  const isDirty =
    !isSuccessStep &&
    (step > 1 || firstName.trim() !== "" || lastName.trim() !== "" || email.trim() !== "" || password.trim() !== "");

  const handleClose = () => { resetForm(); onOpenChange(false); };

  // Chiusura "richiesta" (outside click, ESC, pulsante X): se dirty chiedi conferma
  const requestClose = () => {
    if (isDirty) {
      setShowConfirmClose(true);
    } else {
      handleClose();
    }
  };

  const confirmDiscardAndClose = () => {
    setShowConfirmClose(false);
    handleClose();
  };

  const applyRolePreset = (role: StaffRoleType) => {
    setRoleType(role);
    if (ROLES_WITH_PERMISSIONS.includes(role)) {
      setPermissions({ ...DEFAULT_PERMISSIONS, ...ROLE_PRESETS[role] });
    }
  };

  const handleToggle = (key: BooleanPermissionKey, value: boolean) => {
    setPermissions(prev => {
      const updated = { ...prev, [key]: value };
      const section = ALL_PERMISSION_SECTIONS.find(s => s.viewKey === key);
      if (section?.editKey && !value) updated[section.editKey] = false;
      return updated;
    });
  };

  const handleSelectAll = () => {
    const allTrue: Partial<StaffPermissions> = {};
    ALL_PERMISSION_SECTIONS.forEach(s => {
      allTrue[s.viewKey] = true;
      if (s.editKey) allTrue[s.editKey] = true;
    });
    // syncLegacyMarketingFlags rispegne ciò che la sola lettura blocca.
    setPermissions(prev => syncLegacyMarketingFlags({ ...prev, ...allTrue, can_view_marketing: true }));
  };

  const handleDeselectAll = () => {
    setPermissions(prev => ({ ...DEFAULT_PERMISSIONS, only_assigned: prev.only_assigned, sola_lettura: prev.sola_lettura }));
  };

  const handleResetPreset = () => {
    setPermissions(prev => ({ ...DEFAULT_PERMISSIONS, only_assigned: prev.only_assigned, sola_lettura: prev.sola_lettura, ...ROLE_PRESETS[roleType] }));
  };

  /** Nome, cognome ed email: servono sia per creare sia per passare ai permessi. */
  const datiValidi = (): boolean => {
    if (sceltaMancante) {
      toast({ title: tr("Scegli il profilo del personale oppure Nuova persona"), variant: "destructive" });
      return false;
    }
    if (!firstName.trim() || !lastName.trim() || !email.trim()) {
      toast({ title: tr("Campi obbligatori"), description: tr("Compila nome, cognome e email."), variant: "destructive" });
      return false;
    }
    if (!EMAIL_VALIDA.test(email.trim())) {
      toast({ title: tr("Email non valida"), description: tr("Inserisci un indirizzo email valido."), variant: "destructive" });
      return false;
    }
    return true;
  };

  const vaiAiPermessi = () => {
    if (datiValidi()) setStep(2);
  };

  const handleSubmit = async () => {
    if (!datiValidi()) {
      setStep(1);
      return;
    }
    try {
      const finalPerms = showPermissions ? syncLegacySettingsFlags(syncLegacyMarketingFlags({
        ...permissions,
        ...(roleType === "employee" ? { magazzino_campo: permissions.magazzino_campo ?? "nessuno" } : {}),
      })) : undefined;
      const commission = roleType === "salesperson" && commissionPercentage
        ? parseFloat(commissionPercentage)
        : undefined;
      // "È anche un dipendente": per Operatore/Amministratore/Venditore col flag ON;
      // l'Operaio/Tecnico è sempre un dipendente. Lo stipendio è OPZIONALE.
      const alsoEmp = conFlagDipendente ? alsoEmployee : false;
      const grossSalaryNum = stipendioRilevante && grossSalary.trim()
        ? parseFloat(grossSalary.replace(",", "."))
        : undefined;
      const result = await onSubmit({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim().toLowerCase(),
        password: password.trim() || undefined,
        role_type: roleType,
        permissions: finalPerms,
        commission_percentage: commission,
        gross_salary: Number.isFinite(grossSalaryNum) ? grossSalaryNum : undefined,
        also_employee: alsoEmp,
        employee_id: profiloScelto?.id,
      });
      if (result.temporaryPassword) {
        ricordaAccesso({
          chiave: chiaveAccesso,
          nome: firstName.trim(),
          cognome: lastName.trim(),
          email: email.trim().toLowerCase(),
          ruolo: roleType,
          password: result.temporaryPassword,
        });
      } else {
        handleClose();
      }
    } catch {
      // Error handled in parent
    }
  };

  const copyPassword = async () => {
    if (temporaryPassword) {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Le credenziali in un messaggio pronto da mandare: dal telefono si apre il
  // foglio di condivisione (WhatsApp, SMS, email), dal computer si copiano.
  const ruoloCreato = accesso?.ruolo ?? roleType;
  const indirizzoAccesso = ruoloCreato === "employee" || ruoloCreato === "subcontractor"
    ? "https://lavori.ediliziaincloud.com"
    : "https://app.ediliziaincloud.com";
  const testoAccesso = [
    `Ciao ${accesso?.nome ?? ""}, ecco il tuo accesso a EdiliziaInCloud:`,
    indirizzoAccesso,
    `Email: ${accesso?.email ?? ""}`,
    `Password: ${temporaryPassword ?? ""}`,
    "Al primo accesso ti verrà chiesto di cambiarla.",
  ].join("\n");
  const puoCondividere = typeof navigator !== "undefined" && typeof (navigator as Navigator & { share?: unknown }).share === "function";

  const condividiAccesso = async () => {
    if (puoCondividere) {
      try {
        await navigator.share({ title: "Accesso EdiliziaInCloud", text: testoAccesso });
        return;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(testoAccesso);
      toast({ title: tr("Accesso copiato"), description: tr("Incollalo in WhatsApp o in una email.") });
    } catch {
      toast({ title: tr("Copia non riuscita"), description: tr("Seleziona e copia la password a mano."), variant: "destructive" });
    }
  };

  const totalActive = useMemo(() => {
    const excluded = new Set(["only_assigned", "sola_lettura", "can_view_marketing", "can_edit_marketing"]);
    return Object.entries(permissions).filter(([k, v]) => v === true && !excluded.has(k)).length;
  }, [permissions]);

  const currentRoleOption = ROLE_OPTIONS.find(r => r.value === roleType);
  const livelloAttivo = ECONOMIC_LEVELS.find((l) => l.id === economicLevel);

  return (
    <>
    <Dialog open={open || isSuccessStep} onOpenChange={(nextOpen) => { if (!nextOpen) requestClose(); }}>
      <DialogContent
        className={cn(
          step === 2 ? "sm:max-w-[720px]" : "sm:max-w-[560px]",
          "max-h-[85vh] !flex !flex-col overflow-hidden transition-[max-width] duration-200",
        )}
        // La password si vede solo ora: un clic fuori per sbaglio non la deve cancellare.
        onPointerDownOutside={(e) => { if (isSuccessStep) e.preventDefault(); else if (isDirty) { e.preventDefault(); setShowConfirmClose(true); } }}
        onEscapeKeyDown={(e) => { if (isDirty) { e.preventDefault(); setShowConfirmClose(true); } }}
      >
        <DialogHeader className="flex-shrink-0">
          <DialogTitle>
            {isSuccessStep ? tr("Utente creato") : step === 2 ? tr("Permessi · {valore}", { valore: String(ROLE_LABELS[roleType] ?? "") }) : tr("Nuovo utente")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {isSuccessStep ? tr("Credenziali del nuovo utente") : step === 2 ? tr("Permessi del nuovo utente") : tr("Nome, email e ruolo del nuovo utente")}
          </DialogDescription>
        </DialogHeader>

        {/* Scrollable body */}
        <div ref={corpoRef} className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {/* ── PASSO 1: chi è ── */}
          {step === 1 && (
            <div className="space-y-4 py-1 max-sm:space-y-3">
              <div className="space-y-1.5">
                <Label id="nu-ruolo">{tr("Ruolo")}</Label>
                <div role="radiogroup" data-guide-id="nu-ruoli" aria-labelledby="nu-ruolo" className="grid gap-1.5 sm:grid-cols-2">
                  {ROLE_OPTIONS.map(opt => {
                    const Icon = opt.icon;
                    const isSelected = roleType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => applyRolePreset(opt.value)}
                        className={cn(
                          "tap-compact flex min-h-[48px] items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors",
                          isSelected ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-muted/50",
                        )}
                      >
                        <Icon className={cn("h-4 w-4 shrink-0", isSelected ? "text-primary" : "text-muted-foreground")} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium leading-tight">{tr(opt.label)}</span>
                          <span className="block truncate text-[11px] leading-tight text-muted-foreground">{tr(opt.description)}</span>
                        </span>
                        {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                      </button>
                    );
                  })}
                </div>
                {NOTA_RUOLO[roleType] && (
                  <p className="text-[11px] leading-snug text-muted-foreground">{tr(NOTA_RUOLO[roleType])}</p>
                )}
              </div>

              {selezionaPersona && (
                <div className="space-y-1.5">
                  <Label htmlFor="nu-personale">{tr("Scheda del personale")}</Label>
                  <UniformSelect id="nu-personale" className="w-full rounded-md border bg-background p-2 text-sm" value={employeeId}
                    disabled={employeeLoading || employeeError}
                    onChange={e => {
                      setEmployeeId(e.target.value);
                      const employee=employeeOptions.find(p=>p.id===e.target.value);
                      if(employee){setFirstName(employee.first_name);setLastName(employee.last_name);setEmail(employee.email ?? "");}
                      else if (profiloScelto) {setFirstName("");setLastName("");setEmail("");}
                    }}>
                    <option value="" disabled>{tr("Scegli un profilo di Personale & HR")}</option>
                    {employeeOptions.map(p=><option key={p.id} value={p.id}>{p.first_name} {p.last_name}{p.mansione ? ` · ${p.mansione}` : ""}{p.email ? ` · ${p.email}` : ""}</option>)}
                    <option value="nuova">{tr("Nuova persona, non ancora presente")}</option>
                  </UniformSelect>
                  <p className="text-xs text-muted-foreground">{tr("Se è già nel personale, seleziona la sua scheda: conserverà cantieri, presenze e documenti.")}</p>
                  {employeeLoading && <p role="status" className="text-xs">{tr("Controllo il personale esistente…")}</p>}
                  {employeeError && <p role="alert" className="text-xs text-destructive">{tr("Non riesco a verificare il personale. Riapri la finestra prima di creare l’accesso.")}</p>}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="nu-nome">{tr("Nome")}</Label>
                  <Input data-guide-id="nu-nome" id="nu-nome" readOnly={!!profiloScelto} value={firstName} onChange={e => setFirstName(e.target.value)} placeholder={tr("Mario")} autoComplete="off" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nu-cognome">{tr("Cognome")}</Label>
                  <Input data-guide-id="nu-cognome" id="nu-cognome" readOnly={!!profiloScelto} value={lastName} onChange={e => setLastName(e.target.value)} placeholder={tr("Rossi")} autoComplete="off" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nu-email">Email</Label>
                <Input
                  data-guide-id="nu-email" id="nu-email"
                  type="email"
                  inputMode="email"
                  autoCapitalize="none"
                  autoComplete="off"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="mario.rossi@azienda.it"
                />
              </div>

              {/* Venditore: provvigione accanto al flag «assunto». */}
              {roleType === "salesperson" && !spenta("provvigioni") && (
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-commission">{tr("Provvigione %")}</Label>
                  <Input
                    data-guide-id="wiz-commission" id="wiz-commission"
                    type="number" min="0" max="100" step="0.5" inputMode="decimal"
                    value={commissionPercentage}
                    onChange={(e) => setCommissionPercentage(e.target.value)}
                    placeholder={tr("Es. 5")}
                    className="max-w-[120px]"
                  />
                </div>
              )}

              {/* «È anche un dipendente»: crea anche la scheda in Personale. */}
              {conFlagDipendente && (
                <label htmlFor="nu-dipendente" className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{roleType === "salesperson" ? tr("Assunto") : tr("È anche un dipendente")}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {roleType === "salesperson" ? tr("Spento se lavora in P.IVA a provvigione.") : tr("Crea anche la sua scheda in Personale.")}
                    </span>
                  </span>
                  <Switch data-guide-id="nu-dipendente" id="nu-dipendente" checked={alsoEmployee} onCheckedChange={setAlsoEmployee} />
                </label>
              )}

              {stipendioRilevante && (
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-salary">
                    {tr("Stipendio lordo mensile (€)")} <span className="font-normal text-muted-foreground">{tr("· facoltativo")}</span>
                  </Label>
                  <Input
                    data-guide-id="wiz-salary" id="wiz-salary"
                    type="number" min="0" step="50" inputMode="decimal"
                    value={grossSalary}
                    onChange={(e) => setGrossSalary(e.target.value)}
                    placeholder={roleType === "employee" ? tr("Es. 1600") : tr("Es. 1800")}
                    className="max-w-[160px]"
                  />
                </div>
              )}

              {/* Password: generata di default, sceglierla è un'eccezione. */}
              {scegliPassword ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="nu-password">{tr("Password")}</Label>
                    <button
                      type="button"
                      className="tap-compact text-xs text-muted-foreground hover:text-foreground hover:underline"
                      onClick={() => { setScegliPassword(false); setPassword(""); }}
                    >
                      {tr("Generala in automatico")}
                    </button>
                  </div>
                  <div className="relative">
                    <Input
                      data-guide-id="nu-password" id="nu-password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder={tr("Scegli una password")}
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(p => !p)}
                      aria-label={showPassword ? tr("Nascondi password") : tr("Mostra password")}
                      className="tap-compact absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {tr("La password la generiamo noi e te la mostriamo alla fine.")}{" "}
                  <button type="button" className="tap-compact font-medium text-primary hover:underline" data-guide-id="nu-scegli" onClick={() => setScegliPassword(true)}>
                    {tr("Scegli tu")}
                  </button>
                </p>
              )}

              {roleType === "employee" && (
                <MagazzinoCampoPermission creation value={permissions.magazzino_campo} soloLettura={permissions.sola_lettura}
                  onChange={(magazzino_campo) => setPermissions((prev) => ({ ...prev, magazzino_campo }))} />
              )}

              {/* Cosa potrà fare: il riassunto dei permessi, con «Personalizza». */}
              {showPermissions && (
                <div className="flex items-start justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      {permessiPersonalizzati ? tr("Permessi personalizzati") : tr("Permessi da {valore}", { valore: String(ROLE_LABELS[roleType] ?? "") })}
                    </p>
                    <p className="mt-0.5 text-[13px] leading-snug">
                      {permessiPersonalizzati
                        ? tr("{totalActive} permessi attivi", { totalActive: String(totalActive ?? "") })
                        : (currentRoleOption?.preview ?? []).map((v) => tr(v)).join(" · ")}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {tr("Importi: {importi}", { importi: descriviImporti(permissions, tr) })}
                      {permissions.only_assigned ? ` ${tr("· solo i suoi dati")}` : ""}
                      {permissions.sola_lettura ? ` ${tr("· sola lettura")}` : ""}
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" className="tap-compact h-8 shrink-0 gap-1.5" data-guide-id="nu-personalizza" onClick={vaiAiPermessi}>
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    {tr("Personalizza")}
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* ── PASSO 2: permessi (facoltativo) ── */}
          {step === 2 && showPermissions && (
            <div className="space-y-4 py-1 max-sm:space-y-3">
              {/* Le tre scelte che contano, in cima. */}
              <section className="space-y-1.5">
                <p className="text-sm font-semibold">{tr("Importi")}</p>
                <div role="radiogroup" data-guide-id="nu-importi" aria-label={tr("Importi")} className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                  {ECONOMIC_LEVELS.map((lvl) => {
                    const active = economicLevel === lvl.id;
                    return (
                      <button
                        key={lvl.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setPermissions((prev) => ({ ...prev, ...lvl.values }))}
                        className={cn(
                          "tap-compact rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
                          active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {tr(lvl.label)}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {livelloAttivo ? tr(livelloAttivo.desc) : tr("Combinazione personalizzata: la regoli in «Avanzate».")}
                </p>
              </section>

              {roleType === "employee" && (
                <MagazzinoCampoPermission creation value={permissions.magazzino_campo} soloLettura={permissions.sola_lettura}
                  onChange={(magazzino_campo) => setPermissions((prev) => ({ ...prev, magazzino_campo }))} />
              )}
              {roleType === "company_staff" && <OfficeProfileSelector permissions={permissions} onChange={setPermissions} />}
              <label htmlFor="wiz-only_assigned" className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{tr("Solo il portafoglio CRM assegnato")}</span>
                  <span className="block text-[11px] text-muted-foreground">{tr("Contatti e opportunità commerciali propri. Le commesse seguono i permessi dell’ufficio.")}</span>
                </span>
                <Switch
                  id="wiz-only_assigned"
                  checked={permissions.only_assigned}
                  onCheckedChange={checked => setPermissions(prev => ({ ...prev, only_assigned: checked }))}
                />
              </label>

              <SolaLetturaToggle
                id="wiz-sola_lettura"
                checked={permissions.sola_lettura || false}
                onCheckedChange={checked => setPermissions(prev => syncLegacyMarketingFlags({ ...prev, sola_lettura: checked }))}
              />

              {/* Cosa vede: moduli in gruppi chiusi, la ricerca li apre. */}
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{tr("Cosa vede")}</p>
                  <span className="text-xs tabular-nums text-muted-foreground">{tr("{totalActive} attivi", { totalActive: String(totalActive ?? "") })}</span>
                </div>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder={tr("Cerca modulo…")}
                    value={permSearch}
                    onChange={(e) => setPermSearch(e.target.value)}
                    className="h-9 pl-8"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" variant="outline" size="sm" className="tap-compact h-7 gap-1 px-2 text-xs" onClick={handleSelectAll}>
                    <Check className="h-3.5 w-3.5" /> {tr("Tutti")}
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="tap-compact h-7 gap-1 px-2 text-xs" onClick={handleDeselectAll}>
                    <X className="h-3.5 w-3.5" /> {tr("Nessuno")}
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="tap-compact h-7 px-2 text-xs" onClick={handleResetPreset}>{tr("Come {valore}", { valore: String(ROLE_LABELS[roleType] ?? "") })}</Button>
                </div>
                <div className="space-y-1.5">
                  {WIZARD_GROUPS.map((g) => {
                    const sections = filterWizardSections(g.sections);
                    if (sections.length === 0) return null;
                    return (
                      <PermGroup key={g.label} label={tr(g.label)} icon={g.icon} iconColor={g.iconColor}
                        sections={sections} permissions={permissions} onToggle={handleToggle}
                        forzaAperto={permSearch.trim() !== ""} />
                    );
                  })}
                </div>
                {permSearch.trim() !== "" && WIZARD_GROUPS.every((g) => filterWizardSections(g.sections).length === 0) && (
                  <p className="py-4 text-center text-sm text-muted-foreground">{tr("Nessun modulo corrisponde a \"{permSearch}\".", { permSearch: String(permSearch ?? "") })}</p>
                )}
              </section>

              {/* Avanzate: dettaglio importi, visibilità sul team, aree. */}
              <Collapsible open={avanzateAperte} onOpenChange={setAvanzateAperte}>
                <CollapsibleTrigger asChild>
                  <button type="button" className="tap-compact flex w-full items-center justify-between rounded-lg border border-border px-3 py-2.5 text-sm font-medium">
                    {tr("Avanzate")}
                    <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", avanzateAperte && "rotate-180")} />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-3 pt-2">
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    {([
                      { key: "can_view_order_amounts" as const, label: tr("Importi di vendita") },
                      { key: "can_view_costs" as const, label: tr("Costi") },
                      { key: "can_view_margins" as const, label: tr("Margini") },
                    ]).map((t) => (
                      <label key={t.key} className="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2">
                        <Switch checked={!!permissions[t.key]} onCheckedChange={(c) => handleToggle(t.key, c)} />
                        <span className="text-xs font-medium">{tr(t.label)}</span>
                      </label>
                    ))}
                  </div>
                  <label htmlFor="wiz-team_tasks" className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{tr("Attività del team")}</span>
                      <span className="block text-[11px] text-muted-foreground">{tr("Spento vede solo le sue.")}</span>
                    </span>
                    <Switch
                      id="wiz-team_tasks"
                      checked={permissions.can_view_team_tasks}
                      onCheckedChange={checked => setPermissions(prev => ({ ...prev, can_view_team_tasks: checked }))}
                    />
                  </label>
                  <label htmlFor="wiz-team_calendar" className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{tr("Calendario del team")}</span>
                      <span className="block text-[11px] text-muted-foreground">{tr("Spento vede solo i suoi appuntamenti.")}</span>
                    </span>
                    <Switch
                      id="wiz-team_calendar"
                      checked={permissions.can_view_all_team_calendar}
                      onCheckedChange={checked => setPermissions(prev => ({ ...prev, can_view_all_team_calendar: checked }))}
                    />
                  </label>
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium">
                      {tr("Aree visibili")} <span className="font-normal text-muted-foreground">{tr("· nessuna scelta = tutte")}</span>
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {([
                        { value: "cantiere", label: tr("Cantiere") },
                        { value: "commerciale", label: tr("Commerciale") },
                        { value: "amministrazione", label: tr("Amministrazione") },
                        { value: "tecnico", label: tr("Tecnico") },
                      ] as const).map(area => {
                        const checked = (permissions.visible_areas || []).includes(area.value);
                        return (
                          <label
                            key={area.value}
                            className={cn(
                              "flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-sm transition-colors",
                              checked ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40",
                            )}
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(c) => {
                                setPermissions(prev => {
                                  const current = prev.visible_areas || [];
                                  const next = c
                                    ? [...current, area.value]
                                    : current.filter(a => a !== area.value);
                                  return { ...prev, visible_areas: next };
                                });
                              }}
                            />
                            {tr(area.label)}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>
          )}

          {/* ── FATTO: credenziali ── */}
          {isSuccessStep && (
            <div className="space-y-3 py-1">
              <p className="flex items-center gap-2 text-sm font-medium text-emerald-700">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                {tr("{nome} può entrare.", { nome: `${accesso?.nome ?? ""} ${accesso?.cognome ?? ""}`.trim() })}
              </p>
              {temporaryPassword && (
                <div className="divide-y rounded-lg border bg-muted/30 text-sm">
                  <div className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="text-muted-foreground">Email</span>
                    <span className="truncate font-mono text-xs">{accesso?.email}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="text-muted-foreground">{tr("Password")}</span>
                    <span className="flex items-center gap-1">
                      <code className="rounded border bg-background px-2 py-0.5 font-mono text-xs">{temporaryPassword}</code>
                      <Button variant="ghost" size="icon" className="tap-compact h-7 w-7" onClick={copyPassword} aria-label={tr("Copia la password")}>
                        {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                      </Button>
                    </span>
                  </div>
                </div>
              )}
              <p className="text-[11px] text-amber-700">{tr("La password si vede solo ora: mandala adesso a {nome}.", { nome: accesso?.nome || tr("chi la usa") })}</p>
            </div>
          )}
        </div>

        {/* Fixed footer */}
        <DialogFooter className="flex-shrink-0 gap-2 sm:gap-2">
          {isSuccessStep ? (
            <>
              <Button variant="outline" onClick={handleClose}>{tr("Chiudi")}</Button>
              <Button onClick={() => { void condividiAccesso(); }} className="gap-1.5">
                {puoCondividere ? <Share2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {puoCondividere ? tr("Condividi accesso") : tr("Copia accesso")}
              </Button>
            </>
          ) : (
            <>
              {step === 2 && (
                <Button data-guide-id="nu-indietro" variant="outline" onClick={() => setStep(1)} disabled={isLoading}>
                  <ChevronLeft className="mr-1 h-4 w-4" />
                  {tr("Indietro")}
                </Button>
              )}
              <Button data-guide-id="nu-crea" onClick={() => { void handleSubmit(); }} disabled={isLoading || sceltaMancante || (selezionaPersona && (employeeLoading || employeeError))}>
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {tr("Crea utente")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Conferma annullamento creazione */}
    <AlertDialog open={showConfirmClose} onOpenChange={setShowConfirmClose}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tr("Annullare la creazione dell'utente?")}</AlertDialogTitle>
          <AlertDialogDescription>
            {tr("Hai inserito dei dati che non sono ancora stati salvati. Se esci ora, tutte le informazioni verranno perse.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-guide-id="nu-continua">{tr("Continua creazione")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={confirmDiscardAndClose}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {tr("Esci e annulla")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
