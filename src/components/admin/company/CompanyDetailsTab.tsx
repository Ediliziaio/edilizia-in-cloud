import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { riempiCampi, type IndirizzoTrovato } from "@/lib/indirizzi/ricercaIndirizzi";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { ExternalLink, Loader2, Save, Download, AlertTriangle, CheckCircle2, Mail, Phone, Globe, Map, Copy, Check } from "lucide-react";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ElencoDati, Riquadro } from "./Riquadro";
import { CompanyLogoUploader } from "./CompanyLogoUploader";
import { format, formatDistanceToNow, differenceInDays } from "date-fns";
import { it } from "date-fns/locale";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import type { Company, CompanyStatus } from "@/types/auth";
import { sectorLabels, sectors, statusConfig } from "@/lib/companyUtils";
import type { UseFormReturn } from "react-hook-form";
import { validatePartitaIva, validateCodiceFiscale, validateCAP, validateProvincia, validateSDI, validatePEC, validateEmail, validateWebsite, validatePhone } from "@/lib/italianFiscalValidation";
import { getEffectivePaymentStatus, PAYMENT_STATUS_META } from "@/lib/paymentStatus";
import { cn } from "@/lib/utils";

const CAMPI_SEDE = {
  legal: { via: "legal_address", citta: "legal_city", provincia: "legal_province", cap: "legal_postal_code" },
  operational: { via: "operational_address", citta: "operational_city", provincia: "operational_province", cap: "operational_postal_code" },
} as const;

interface CompanyDetailsTabProps {
  company: Company;
  form: UseFormReturn<any>;
  onSubmit: (data: any) => void;
  isSaving: boolean;
  sameAsLegal: boolean;
  onSameAsLegalChange: (v: boolean) => void;
  currentPlanName: string | null;
  stats: { ordersCount: number; customersCount: number } | null;
  totalTeam: number;
  onLogoUpdated?: () => void;
}

type Esito = { ok: boolean; hint?: string };

/** Avviso sotto un campo mentre si scrive: verde se torna, rosso se no. */
function ValidationHint({ hint, ok }: Esito) {
  if (!hint) return null;
  const Icona = ok ? CheckCircle2 : AlertTriangle;
  return (
    <p className={cn("mt-1 flex items-center gap-1 text-xs", ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
      <Icona className="h-3 w-3" />{hint}
    </p>
  );
}

const maiuscolo = (v: string) => v.replace(/\s/g, "").toUpperCase();

/** Un campo di testo del modulo. `pulisci` sistema quello che si è scritto quando si esce dal campo. */
function CampoTesto({ form, name, label, esito, pulisci, className, ...input }: {
  form: UseFormReturn<any>; name: string; label: string; esito?: Esito; pulisci?: (v: string) => string; className?: string;
} & Pick<ComponentProps<typeof Input>, "type" | "placeholder" | "maxLength">) {
  return (
    <FormField control={form.control} name={name} render={({ field }) => (
      <FormItem className={className}>
        <FormLabel>{label}</FormLabel>
        <FormControl>
          <Input {...input} {...field} onBlur={(e) => {
            const pulito = pulisci?.(e.target.value) ?? e.target.value;
            if (pulito !== e.target.value) field.onChange(pulito);
            field.onBlur();
          }} />
        </FormControl>
        {esito && field.value && <ValidationHint {...esito} />}
        <FormMessage />
      </FormItem>
    )} />
  );
}

/** Bottone copia con feedback "copiato" 1.5s. */
function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(`${label} copiato`);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Impossibile copiare");
    }
  };
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-6 w-6"
      onClick={handleCopy}
      title={`Copia ${label}`}
      aria-label={`Copia ${label}`}
    >
      {copied ? (
        <Check className="h-3 w-3 text-emerald-600" />
      ) : (
        <Copy className="h-3 w-3" />
      )}
    </Button>
  );
}

export function CompanyDetailsTab({
  company, form, onSubmit, isSaving,
  sameAsLegal, onSameAsLegalChange,
  currentPlanName, stats, totalTeam, onLogoUpdated,
}: CompanyDetailsTabProps) {
  const companyStatus = (company.status || "trial") as CompanyStatus;
  const statusCfg = statusConfig[companyStatus] || statusConfig.trial;

  const [exporting, setExporting] = useState(false);
  const [adesso] = useState(() => Date.now());

  // Watch live dei valori per validazione real-time. react-hook-form re-render
  // automatico → niente useState extra.
  const watchedVat = form.watch("vat_number") as string | undefined;
  const watchedCF = form.watch("fiscal_code") as string | undefined;
  const watchedPec = form.watch("pec") as string | undefined;
  const watchedSdi = form.watch("sdi_code") as string | undefined;
  const watchedEmail = form.watch("email") as string | undefined;
  const watchedPhone = form.watch("phone") as string | undefined;
  const watchedWebsite = form.watch("website") as string | undefined;
  const watchedLegalCap = form.watch("legal_postal_code") as string | undefined;
  const watchedLegalProv = form.watch("legal_province") as string | undefined;
  const watchedOpCap = form.watch("operational_postal_code") as string | undefined;
  const watchedOpProv = form.watch("operational_province") as string | undefined;

  // L'indirizzo scelto dalla ricerca compila anche città, provincia e CAP della stessa sede.
  const scegliSede = (sede: keyof typeof CAMPI_SEDE) => (a: IndirizzoTrovato) =>
    riempiCampi(a, (campo, valore) => form.setValue(CAMPI_SEDE[sede][campo], valore, { shouldDirty: true, shouldValidate: true }));

  const v = useMemo(
    () => ({
      vat: validatePartitaIva(watchedVat),
      cf: validateCodiceFiscale(watchedCF),
      pec: validatePEC(watchedPec),
      sdi: validateSDI(watchedSdi),
      email: validateEmail(watchedEmail),
      phone: validatePhone(watchedPhone),
      website: validateWebsite(watchedWebsite),
      legalCap: validateCAP(watchedLegalCap),
      legalProv: validateProvincia(watchedLegalProv),
      opCap: validateCAP(watchedOpCap),
      opProv: validateProvincia(watchedOpProv),
    }),
    [
      watchedVat, watchedCF, watchedPec, watchedSdi, watchedEmail, watchedPhone,
      watchedWebsite, watchedLegalCap, watchedLegalProv, watchedOpCap, watchedOpProv,
    ],
  );

  // Indicatore "completezza dati fiscali" per la sidebar
  const fiscalCompleteness = useMemo(() => {
    const fields = [
      { name: "P.IVA", value: company.vat_number },
      { name: "CF", value: company.fiscal_code },
      { name: "PEC", value: company.pec },
      { name: "SDI", value: company.sdi_code },
      { name: "Sede legale", value: company.legal_address },
    ];
    const filled = fields.filter((f) => f.value && f.value.trim()).length;
    const missing = fields.filter((f) => !f.value || !f.value.trim()).map((f) => f.name);
    return {
      pct: Math.round((filled / fields.length) * 100),
      missing,
    };
  }, [company]);

  // Stato pagamento per il sidebar (riusa helper centrale)
  const effectiveStatus = getEffectivePaymentStatus({
    status: company.status,
    payment_method: company.payment_method,
    trial_ends_at: company.trial_ends_at,
  });
  const paymentMeta = PAYMENT_STATUS_META[effectiveStatus];

  // Età cliente
  const daysSinceSignup = Math.max(
    0,
    differenceInDays(new Date(), new Date(company.created_at)),
  );
  const monthsSinceSignup = Math.max(
    1,
    Math.round(
      (adesso - new Date(company.created_at).getTime()) /
        (30 * 24 * 60 * 60 * 1000),
    ),
  );
  const ageLabel =
    daysSinceSignup < 30
      ? `${daysSinceSignup} giorn${daysSinceSignup === 1 ? "o" : "i"}`
      : monthsSinceSignup < 12
        ? `${monthsSinceSignup} mes${monthsSinceSignup === 1 ? "e" : "i"}`
        : `${Math.round((monthsSinceSignup / 12) * 10) / 10} anni`;

  // Apri Google Maps con l'indirizzo (sede legale o operativa)
  const buildAddressString = (which: "legal" | "operational"): string => {
    const parts = [
      company[`${which}_address` as const] as string | null | undefined,
      company[`${which}_city` as const] as string | null | undefined,
      company[`${which}_province` as const] as string | null | undefined,
      company[`${which}_postal_code` as const] as string | null | undefined,
    ].filter(Boolean);
    return parts.join(", ");
  };

  const openMaps = (which: "legal" | "operational") => {
    const addr = buildAddressString(which);
    if (!addr) {
      toast.error("Indirizzo non disponibile");
      return;
    }
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleGDPRExport = async () => {
    if (exporting) return;
    setExporting(true);
    const loadingToast = toast.loading("Preparazione export GDPR...");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        throw new Error("Sessione non valida. Effettua di nuovo il login.");
      }
      const res = await supabase.functions.invoke("gdpr-compliance", {
        body: { action: "admin_export_company_data", company_id: company.id },
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (res.error) throw new Error(await edgeErrorMessage(res.error, "Errore export GDPR"));
      // Senza questo guard, res.data undefined produceva un file con la stringa
      // letterale "undefined" (JSON corrotto) scaricato senza alcun avviso.
      if (res.data == null) throw new Error("Il server non ha restituito dati da esportare.");
      const blob = new Blob([JSON.stringify(res.data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `gdpr-export-${company.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.dismiss(loadingToast);
      toast.success("Export GDPR scaricato");
    } catch (e: unknown) {
      toast.dismiss(loadingToast);
      const err = e instanceof Error ? e : new Error("Errore sconosciuto");
      toast.error("Errore export: " + err.message);
    } finally {
      setExporting(false);
    }
  };

  /** Via con la ricerca, poi città, provincia e CAP: uguale per le due sedi. */
  const campiSede = (sede: keyof typeof CAMPI_SEDE, prov: Esito, cap: Esito) => (
    <div className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-4">
      <FormField control={form.control} name={CAMPI_SEDE[sede].via} render={({ field }) => (
        <FormItem className="col-span-full">
          <FormLabel>Indirizzo</FormLabel>
          <FormControl>
            <CampoIndirizzo placeholder="Via Roma, 1" name={field.name} value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} onScegli={scegliSede(sede)} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )} />
      <CampoTesto form={form} name={CAMPI_SEDE[sede].citta} label="Città" placeholder="Milano" className="col-span-2" />
      <CampoTesto form={form} name={CAMPI_SEDE[sede].provincia} label="Provincia" placeholder="MI" maxLength={2} esito={prov} pulisci={maiuscolo} />
      <CampoTesto form={form} name={CAMPI_SEDE[sede].cap} label="CAP" placeholder="20100" maxLength={5} esito={cap} />
    </div>
  );
  const mappa = (sede: keyof typeof CAMPI_SEDE) => buildAddressString(sede) && (
    <Button type="button" variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={() => openMaps(sede)}><Map />Maps</Button>
  );
  const giorno = (d: string) => format(new Date(d), "dd/MM/yyyy", { locale: it });
  const dati: [string, ReactNode][] = [
    ["Stato", statusCfg.label],
    ["Pagamento", <span key="p" className="cursor-help" title={paymentMeta.description}>{paymentMeta.label}</span>],
    ["Settore", sectorLabels[company.sector] || company.sector],
    ["Piano", currentPlanName || "Nessuno"],
    ["Cliente da", ageLabel],
    ["Creata", giorno(company.created_at)],
    ["Aggiornata", formatDistanceToNow(new Date(company.updated_at), { addSuffix: true, locale: it })],
    ...(companyStatus === "trial" && company.trial_ends_at ? [["Scadenza trial", giorno(company.trial_ends_at)] as [string, ReactNode]] : []),
    ...(company.vat_number ? [["P.IVA", <span key="v" className="flex items-center gap-1 tabular-nums">{company.vat_number}<CopyButton value={company.vat_number} label="P.IVA" /></span>] as [string, ReactNode]] : []),
    ...(stats ? [["Ordini", stats.ordersCount], ["Clienti", stats.customersCount]] as [string, ReactNode][] : []),
    ["Team", totalTeam],
  ];

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
          <Riquadro titolo="Identificazione">
            <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4">
              <CampoTesto form={form} name="business_name" label="Ragione Sociale" placeholder="Ragione sociale..." />
              <CampoTesto form={form} name="name" label="Nome Commerciale *" />
              <CampoTesto form={form} name="email" label="Email *" type="email" esito={v.email} />
              <CampoTesto form={form} name="phone" label="Telefono" placeholder="+39..." esito={v.phone} />
              <FormField control={form.control} name="sector" render={({ field }) => (
                <FormItem>
                  <FormLabel>Settore</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>{sectors.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="management_mode" render={({ field }) => (
                <FormItem className="xl:col-span-3">
                  <FormLabel>Profilo di gestione</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || "complete"}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      <SelectItem value="complete">Completo · cantieri, personale e contabilità</SelectItem>
                      <SelectItem value="accounting">Contabile · fatturazione e finanza</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">Semplifica menu e pagine della società. I permessi delle persone e il piano di abbonamento restano distinti.</p>
                  <FormMessage />
                </FormItem>
              )} />
            </div>
          </Riquadro>

          <Riquadro titolo="Dati Fiscali" nota="Necessari per fatturazione elettronica e documenti ufficiali.">
            <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-5">
              <CampoTesto form={form} name="vat_number" label="Partita IVA" placeholder="12345678901" esito={v.vat} pulisci={(s) => maiuscolo(s).replace(/^IT/, "")} />
              <CampoTesto form={form} name="fiscal_code" label="Codice Fiscale" placeholder="RSSMRA85M01H501Z" esito={v.cf} pulisci={maiuscolo} />
              <CampoTesto form={form} name="pec" label="PEC" placeholder="azienda@pec.it" esito={v.pec} />
              <CampoTesto form={form} name="sdi_code" label="Codice SDI" placeholder="ABCDEFG" maxLength={7} esito={v.sdi} pulisci={maiuscolo} />
              <CampoTesto form={form} name="website" label="Sito Web" placeholder="https://www.esempio.it" esito={v.website} />
            </div>
          </Riquadro>

          <div className="grid items-start gap-3 xl:grid-cols-2">
            <Riquadro titolo="Sede Legale" destra={mappa("legal")}>{campiSede("legal", v.legalProv, v.legalCap)}</Riquadro>
            <Riquadro titolo="Sede Operativa" destra={<>
              {!sameAsLegal && mappa("operational")}
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Checkbox checked={sameAsLegal} onCheckedChange={(val) => onSameAsLegalChange(!!val)} />Uguale alla sede legale
              </label>
            </>}>{!sameAsLegal && campiSede("operational", v.opProv, v.opCap)}</Riquadro>
          </div>

          <Riquadro titolo="Annotazioni amministrative" nota="Accordi e informazioni amministrative riservate. Per contatti e follow-up usa Note CRM.">
            <FormField control={form.control} name="notes" render={({ field }) => (
              <FormItem className="p-3">
                <FormControl><Textarea aria-label="Annotazioni amministrative" placeholder="Annotazioni interne sull'azienda..." rows={3} {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
          </Riquadro>

          <div className="sticky bottom-3 z-10 flex justify-end max-md:bottom-24">
            <Button type="submit" size="sm" disabled={isSaving} className={BOTTONE_NUOVO}>
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Salva Modifiche
            </Button>
          </div>
        </form>
      </Form>

      <div className="space-y-3">
        <Riquadro titolo={company.name} nota={company.business_name}>
          <div className="space-y-2 p-3 text-sm">
            <div className="space-y-1 text-muted-foreground [&_a]:flex [&_a]:items-center [&_a]:gap-1.5 [&_a:hover]:text-foreground [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0">
              <a href={`mailto:${company.email}`}><Mail /><span className="truncate">{company.email}</span></a>
              {company.phone && <a href={`tel:${company.phone.replace(/\s/g, "")}`}><Phone />{company.phone}</a>}
              {company.website && (
                <a href={company.website.startsWith("http") ? company.website : `https://${company.website}`} target="_blank" rel="noopener noreferrer">
                  <Globe /><span className="truncate">{company.website.replace("https://", "").replace("http://", "")}</span><ExternalLink />
                </a>
              )}
            </div>
            <ElencoDati className="border-y" dati={[...dati, ["Completezza dati fiscali", (
              <span key="c" className={cn(fiscalCompleteness.pct < 60 ? "text-destructive" : fiscalCompleteness.pct < 100 && "text-orange-700 dark:text-orange-300")}>{fiscalCompleteness.pct}%</span>
            )]]} />
            {fiscalCompleteness.missing.length > 0 && <p className="text-xs text-muted-foreground">Mancano: {fiscalCompleteness.missing.join(", ")}</p>}
            {/* Export GDPR solo da computer: sul telefono niente esportazioni. */}
            <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={() => void handleGDPRExport()} disabled={exporting}>
              {exporting ? <Loader2 className="animate-spin" /> : <Download />}Esporta Dati Azienda (GDPR)
            </Button>
          </div>
        </Riquadro>

        {onLogoUpdated && <CompanyLogoUploader company={company} onLogoUpdated={onLogoUpdated} />}
      </div>
    </div>
  );
}
