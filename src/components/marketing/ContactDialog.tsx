import { regole, verifica, valoriCompilati, type Campo } from "@/lib/custom-fields/anagrafica";
import { CustomFieldInput } from "@/components/shared/CustomFieldInput";
import { useState, useId, useRef } from "react";
import { Plus } from "lucide-react";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ComuneAutocomplete } from "@/components/shared/ComuneAutocomplete";
import { Label } from "@/components/ui/label";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { TagSelector } from "@/components/marketing/TagSelector";
import { SedeSelect } from "@/components/sedi/SedeSelect";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cleanPhone } from "@/lib/contactUtils";
import { avvisiDatiFiscali } from "@/lib/preventivatore/datiFiscaliCliente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useIsMobile } from "@/hooks/use-mobile";

export interface ContactFormData {
  valoriExtra?: Record<string, string>;
  first_name: string;
  last_name: string;
  phone: string;
  email: string;
  company_name: string;
  /** Codice fiscale e partita IVA (30/10/2026): i preventivi li prendono dal contatto. */
  fiscal_code?: string;
  vat_number?: string;
  city: string;
  province: string;
  tags: string[];
  notes: string;
  source: string;
  // v8.6.42 — sede operativa di pertinenza (per analytics LeadPerSedeChart)
  sede_id?: string | null;
}

interface ContactDialogProps {
  campi?: Campo[]; caricamento?: boolean; riprova?: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (data: ContactFormData) => Promise<void>;
  initialData?: Partial<ContactFormData>;
  isEditing?: boolean;
  companyId?: string;
  editingContactId?: string;
}

interface FormErrors {
  phone?: string;
  email?: string;
  general?: string;
}

const emptyForm: ContactFormData = {
  first_name: "",
  last_name: "",
  phone: "",
  email: "",
  company_name: "",
  fiscal_code: "",
  vat_number: "",
  city: "",
  province: "",
  tags: [],
  notes: "",
  source: "manuale",
  sede_id: null,
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// cleanPhone is now imported from @/lib/contactUtils

function isValidItalianPhone(phone: string): boolean {
  const cleaned = cleanPhone(phone);
  if (!cleaned) return true; // empty is ok (handled by required check)
  return /^(\+39)?[03]\d{8,10}$/.test(cleaned);
}

export function ContactDialog({ campi = [], caricamento, riprova, open, onOpenChange, onSave, initialData, isEditing, companyId, editingContactId }: ContactDialogProps) {
  const t = useT();
  const formId = useId();
  const savingRef = useRef(false);
  const telefono = useIsMobile();
  const [altriDati, setAltriDati] = useState(false);
  const rapidi = isEditing ? [] : campi.filter(c => c.field_type !== "file" && (c.is_required || regole(c).rapido !== false));
  const [extra, setExtra] = useState<Record<string, unknown>>({});
  const [form, setForm] = useState<ContactFormData>(() => ({...emptyForm, ...initialData}));
  const avvisi = avvisiDatiFiscali({ tipo: "azienda", codiceFiscale: form.fiscal_code, partitaIva: form.vat_number });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});

  // Il genitore passa initialData come oggetto nuovo a ogni render: con la
  // dipendenza sull'oggetto qualsiasi aggiornamento della pagina mentre il
  // dialog è aperto (refetch, focus della finestra) cancellava quello che
  // l'utente stava scrivendo. Si resetta solo se cambia il CONTENUTO.
  const chiaveDati = JSON.stringify([open, companyId, editingContactId, initialData]);
  const [iniziale, setIniziale] = useState(chiaveDati);
  if (chiaveDati !== iniziale) {
    setIniziale(chiaveDati);
    setExtra({});
    setForm({ ...emptyForm, ...initialData });
    setErrors({});
    setAltriDati(false);
  }

  const hasEmailOrPhone = form.email.trim() !== "" || form.phone.trim() !== "";

  const validate = (): FormErrors => {
    const errs: FormErrors = {};
    const email = form.email.trim();
    const phone = form.phone.trim();

    if (!email && !phone) {
      errs.general = t("Inserisci almeno un'email o un telefono");
    }
    if (email && !EMAIL_REGEX.test(email)) {
      errs.email = t("Formato email non valido");
    }
    if (phone && !isValidItalianPhone(phone)) {
      errs.phone = t("Formato non valido. Es: +39 3xx xxxxxxx, 3xxxxxxxxx, 0x xxxxxxx");
    }
    return errs;
  };

  const checkDuplicates = async (): Promise<string | null> => {
    if (!companyId) return null;
    const excludeId = editingContactId || "00000000-0000-0000-0000-000000000000";
    const email = form.email.trim().toLowerCase();
    const phone = cleanPhone(form.phone);

    if (email) {
      const { data, error } = await supabase
        .from("marketing_contacts")
        .select("id, first_name, last_name")
        .eq("company_id", companyId)
        .eq("email", email)
        .neq("id", excludeId)
        .limit(1);
      if (error) throw error;
      if (data && data.length > 0) {
        const c = data[0];
        return t("Email già presente per {nome}", { nome: `${c.first_name || ""} ${c.last_name || ""}`.trim() }).trim();
      }
    }
    if (phone) {
      const { data, error } = await supabase
        .from("marketing_contacts")
        .select("id, first_name, last_name")
        .eq("company_id", companyId)
        .eq("phone", phone)
        .neq("id", excludeId)
        .limit(1);
      if (error) throw error;
      if (data && data.length > 0) {
        const c = data[0];
        return t("Telefono già presente per {nome}", { nome: `${c.first_name || ""} ${c.last_name || ""}`.trim() }).trim();
      }
    }
    return null;
  };

  const handleSubmit = async () => {
    if (savingRef.current) return;
    if (!isEditing && (caricamento || riprova)) return;
    const validationErrors = validate();
    const problema = verifica(rapidi, extra);
    if (problema) validationErrors.general = problema;
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }
    setErrors({});
    savingRef.current = true;
    setSaving(true);
    try {
      const duplicate = await checkDuplicates();
      if (duplicate) {
        toast.error(duplicate);
        return;
      }
      // Normalize phone before saving
      const normalizedForm = {
        ...form,
        phone: form.phone.trim() ? cleanPhone(form.phone) : "",
        email: form.email.trim().toLowerCase(),
      };
      await onSave(rapidi.length ? {...normalizedForm, valoriExtra: valoriCompilati(rapidi, extra)} : normalizedForm);
      onOpenChange(false);
    } catch {
      setErrors({ general: t("Impossibile salvare il contatto. Riprova.") });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // Sul telefono un contatto nuovo chiede nome e recapito; il resto è a un tocco.
  const breve = telefono && !isEditing && !altriDati;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!savingRef.current) onOpenChange(next); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? t("Modifica Contatto") : t("Nuovo Contatto")}</DialogTitle>
        </DialogHeader>
        <fieldset disabled={saving} aria-busy={saving} className="space-y-4 max-md:space-y-3 max-md:[&_input]:h-12 max-md:[&_input]:text-base">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-first_name`}>{t("Nome *")}</Label>
              <Input id={`${formId}-first_name`} value={form.first_name} onChange={(e) => setForm((f) => ({ ...f, first_name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-last_name`}>{t("Cognome")}</Label>
              <Input id={`${formId}-last_name`} value={form.last_name} onChange={(e) => setForm((f) => ({ ...f, last_name: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-phone`}>{t("Telefono")} {!breve && !form.email.trim() ? "*" : ""}</Label>
              <Input
                type="tel"
                id={`${formId}-phone`}
                aria-invalid={!!errors.phone}
                aria-describedby={errors.phone ? `${formId}-phone-error` : undefined}
                value={form.phone}
                onChange={(e) => { setForm((f) => ({ ...f, phone: e.target.value })); setErrors((prev) => ({ ...prev, phone: undefined, general: undefined })); }}
                placeholder="+39 3xx xxxxxxx"
              />
              {errors.phone && <p id={`${formId}-phone-error`} role="alert" className="text-xs text-destructive">{errors.phone}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-email`}>Email {!breve && !form.phone.trim() ? "*" : ""}</Label>
              <Input
                type="email"
                id={`${formId}-email`}
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? `${formId}-email-error` : undefined}
                value={form.email}
                onChange={(e) => { setForm((f) => ({ ...f, email: e.target.value })); setErrors((prev) => ({ ...prev, email: undefined, general: undefined })); }}
              />
              {errors.email && <p id={`${formId}-email-error`} role="alert" className="text-xs text-destructive">{errors.email}</p>}
            </div>
          </div>
          {/* Due asterischi facevano credere che servissero tutti e due. */}
          {breve && !errors.general && !form.phone.trim() && !form.email.trim() && <p className="text-sm text-muted-foreground">{t("Inserisci almeno un'email o un telefono")}</p>}
          {errors.general && <p role="alert" className="text-sm text-destructive">{errors.general}</p>}
          {breve && <Button type="button" variant="ghost" className="h-11 max-md:h-11 w-full justify-start px-2 text-[15px] text-primary" onClick={() => setAltriDati(true)}><Plus className="mr-1.5 size-4" aria-hidden="true" />{t("Altri dati")}</Button>}
          {!breve && <>
          <div className="space-y-1.5">
            <Label htmlFor={`${formId}-company_name`}>{t("Azienda")}</Label>
            <Input id={`${formId}-company_name`} value={form.company_name} onChange={(e) => setForm((f) => ({ ...f, company_name: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="contatto-cf">{t("Codice fiscale")}</Label>
              <Input id="contatto-cf" className="font-mono [&:not(:placeholder-shown)]:uppercase" maxLength={20} placeholder={t("16 caratteri")} value={form.fiscal_code ?? ""} onChange={(e) => setForm((f) => ({ ...f, fiscal_code: e.target.value }))} />
              {avvisi.codiceFiscale && <p role="status" className="text-xs text-amber-700">{avvisi.codiceFiscale}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contatto-piva">{t("Partita IVA")}</Label>
              <Input id="contatto-piva" className="font-mono" inputMode="numeric" maxLength={20} placeholder={t("Se è un'azienda")} value={form.vat_number ?? ""} onChange={(e) => setForm((f) => ({ ...f, vat_number: e.target.value }))} />
              {avvisi.partitaIva && <p role="status" className="text-xs text-amber-700">{avvisi.partitaIva}</p>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-city`}>{t("Città")}</Label>
              <ComuneAutocomplete
                id={`${formId}-city`}
                value={form.city}
                onValueChange={(v) => setForm((f) => ({ ...f, city: v }))}
                onSelect={(c) => setForm((f) => ({ ...f, city: c.comune, province: c.provinciaSigla }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-province`}>{t("Provincia")}</Label>
              <Input id={`${formId}-province`} value={form.province} onChange={(e) => setForm((f) => ({ ...f, province: e.target.value }))} placeholder={t("Es: MI, RM, NA")} maxLength={2} />
            </div>
          </div>
          {/* Mobile no: tag e sede si sistemano dalla scheda o dal computer. */}
          <div className="space-y-1.5 max-sm:hidden">
            <Label>{t("Tag")}</Label>
            <TagSelector
              selectedTags={form.tags}
              onTagsChange={(tags) => setForm((f) => ({ ...f, tags }))}
            />
          </div>
          {/* v8.6.42 — Sede operativa di pertinenza (per LeadPerSedeChart) */}
          <SedeSelect
            id={`${formId}-sede`}
            label={t("Sede operativa")}
            placeholder={t("Sede operativa (opzionale)")}
            value={form.sede_id}
            onChange={(id) => setForm((f) => ({ ...f, sede_id: id }))}
            className="space-y-1.5 max-sm:hidden"
          />
          <div className="space-y-1.5">
            <Label htmlFor={`${formId}-notes`}>{t("Note")}</Label>
            <TestoCheCresce id={`${formId}-notes`} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} minRighe={3} maxAltezza={280} className="max-sm:min-h-[60px]" />
          </div>
          </>}
          {!isEditing && riprova && <div role="alert">Campi non disponibili <Button type="button" onClick={riprova}>Riprova</Button></div>}
          {rapidi.map(c => <CustomFieldInput key={c.id} fieldId={formId + c.id} label={c.name} type={c.field_type} required={c.is_required} helpText={c.help_text} options={c.options} value={extra[c.id]} onChange={v => setExtra(prev => ({...prev, [c.id]: v}))} />)}
        </fieldset>
        <DialogFooter className="max-md:flex-row max-md:gap-2 max-md:[&>button]:h-12 max-md:[&>button]:flex-1 max-md:[&>button]:text-base">
          <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>{t("Annulla")}</Button>
          <Button onClick={handleSubmit} disabled={saving || (!isEditing && !!(caricamento || riprova)) || !form.first_name.trim() || !hasEmailOrPhone}>
            {saving ? t("Salvataggio...") : isEditing ? t("Salva") : t("Aggiungi")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
