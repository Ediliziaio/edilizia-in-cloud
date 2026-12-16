import { useMemo, useState } from "react";
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { riempiCampi, type IndirizzoTrovato } from "@/lib/indirizzi/ricercaIndirizzi";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import "./company-details.css";
import { stamp } from "./companyLedgerTime";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from "@/components/ui/form";
import type { CompanyFormData } from "@/hooks/useCompanyDetail";
import {
  Loader2, Download,
  AlertTriangle, CheckCircle2, ExternalLink, Mail, Phone, Globe, Map,
  Copy, Check,
} from "lucide-react";
import { CompanyLogoUploader } from "./CompanyLogoUploader";

import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import type { Company, CompanyStatus } from "@/types/auth";
import { sectorLabels, sectors, statusConfig } from "@/lib/companyUtils";
import type { UseFormReturn } from "react-hook-form";
import {
  validatePartitaIva, validateCodiceFiscale, validateCAP, validateProvincia,
  validateSDI, validatePEC, validateEmail, validateWebsite, validatePhone,
} from "@/lib/italianFiscalValidation";
import {
  getEffectivePaymentStatus, PAYMENT_STATUS_META,
} from "@/lib/paymentStatus";
import { cn } from "@/lib/utils";

const CAMPI_SEDE = {
  legal: { via: "legal_address", citta: "legal_city", provincia: "legal_province", cap: "legal_postal_code" },
  operational: { via: "operational_address", citta: "operational_city", provincia: "operational_province", cap: "operational_postal_code" },
} as const;

interface CompanyDetailsTabProps {
  company: Company;
  form: UseFormReturn<CompanyFormData>;
  onSubmit: (data: CompanyFormData) => void;
  isSaving: boolean;
  sameAsLegal: boolean;
  onSameAsLegalChange: (v: boolean) => void;
  currentPlanName: string | null;
  stats: { ordersCount: number; customersCount: number } | null;
  totalTeam: number;
  onLogoUpdated?: () => void;
}

/**
 * Hint inline sotto un campo (warning/success). Render minimale, font 11px.
 */
function ValidationHint({
  hint, ok,
}: {
  hint?: string;
  ok: boolean;
}) {
  if (ok && !hint) return null;
  if (!hint) return null;
  return (
    <p
      className={cn(
        "text-[11px] mt-1 flex items-center gap-1",
        ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive",
      )}
    >
      {ok ? (
        <CheckCircle2 className="h-3 w-3" />
      ) : (
        <AlertTriangle className="h-3 w-3" />
      )}
      {hint}
    </p>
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

  const fiscalFields = [
    ["Partita IVA", "vat_number"], ["Codice fiscale", "fiscal_code"],
    ["PEC", "pec"], ["Codice SDI", "sdi_code"], ["Sede legale", "legal_address"],
  ] as const;
  const missing = fiscalFields.filter(([,key])=>!form.watch(key)?.trim());
  // Stato pagamento per il sidebar (riusa helper centrale)
  const effectiveStatus = getEffectivePaymentStatus({
    status: company.status,
    payment_method: company.payment_method,
    trial_ends_at: company.trial_ends_at,
  });
  const paymentMeta = PAYMENT_STATUS_META[effectiveStatus];

  const buildAddressString = (which: "legal" | "operational") =>
    Object.values(CAMPI_SEDE[which]).map(key=>form.watch(key)?.trim()).filter(Boolean).join(", ");
  const openMaps = (which: "legal" | "operational") => {
    const addr = which === "legal" ? legalAddress : opAddress;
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

  const legalAddress = buildAddressString("legal");
  const opAddress = buildAddressString("operational");

  return (
    <div className="company-record">
      <section className="rounded-lg border bg-card overflow-hidden">
        <header className="flex items-center flex-wrap gap-3 px-4 py-3">
          {company.logo_url && <img src={company.logo_url} alt="" width="34" height="34" className="object-contain rounded" />}
          <strong className="text-sm break-all">{company.name}</strong>
          <Badge variant={statusCfg.variant}>{statusCfg.label}</Badge>
          <span title={paymentMeta.description}><Badge variant="outline" className={paymentMeta.className}>{paymentMeta.shortLabel}</Badge></span>
          <div className="flex flex-wrap gap-3 text-xs ml-auto min-w-0">
            {company.email && <a className="break-all" href={`mailto:${company.email}`}><Mail/>{company.email}</a>}
            {company.phone && <a href={`tel:${company.phone.replace(/\s/g,"")}`}><Phone/>{company.phone}</a>}
            {company.website && <a href={/^https?:\/\//i.test(company.website)?company.website:`https://${company.website}`} target="_blank" rel="noopener noreferrer"><Globe/>Sito web<ExternalLink/></a>}
          </div>
        </header>
        <div className="overflow-x-auto">
          <table aria-label="Riepilogo azienda">
            <thead><tr><th>Piano</th><th>Settore</th><th>Partita IVA</th><th>Team</th><th>Clienti</th><th>Ordini</th><th>Creazione</th><th>Ultima modifica</th>{companyStatus==="trial"&&<th>Fine prova</th>}</tr></thead>
            <tbody><tr>
              <td>{currentPlanName||"—"}</td><td>{sectorLabels[company.sector]||company.sector||"—"}</td>
              <td>{company.vat_number||"—"}{company.vat_number&&<CopyButton value={company.vat_number} label="P.IVA"/>}</td>
              <td>{totalTeam}</td><td>{stats?.customersCount??"—"}</td><td>{stats?.ordersCount??"—"}</td>
              <td>{stamp(company.created_at)}</td><td>{stamp(company.updated_at)}</td>
              {companyStatus==="trial"&&<td>{stamp(company.trial_ends_at)}</td>}
            </tr></tbody>
          </table>
        </div>
      </section>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="record-fields">
          <div className="record-tools">
            <span className={missing.length?"text-amber-700 dark:text-amber-300":"text-emerald-700 dark:text-emerald-300"}>Dati fiscali compilati · {5-missing.length}/5</span>
            {missing.map(([label,key])=><button type="button" className="text-primary hover:underline" key={key} onClick={(e)=>{const target=e.currentTarget.form?.elements.namedItem(key); if(target instanceof HTMLElement)target.focus();else form.setFocus(key)}}>{label}</button>)}
            <Button type="submit" size="sm" disabled={isSaving} className="ml-auto">{isSaving&&<Loader2 className="animate-spin h-4 w-4"/>}{isSaving?"Salvataggio…":"Salva modifiche"}</Button>
          </div>
            {/* Identificazione */}
            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-base flex items-center gap-2">
                  Identificazione
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField control={form.control} name="business_name" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Ragione sociale</FormLabel>
                      <FormControl><Input placeholder="Ragione sociale..." {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="name" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nome commerciale *</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField control={form.control} name="email" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email *</FormLabel>
                      <FormControl><Input type="email" {...field} /></FormControl>
                      {watchedEmail && <ValidationHint hint={v.email.hint} ok={v.email.ok} />}
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="phone" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Telefono</FormLabel>
                      <FormControl><Input placeholder="+39..." {...field} /></FormControl>
                      {watchedPhone && <ValidationHint hint={v.phone.hint} ok={v.phone.ok} />}
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <FormField control={form.control} name="sector" render={({ field }) => (
                  <FormItem className="sm:w-1/2">
                    <FormLabel>Settore</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {sectors.map((s) => (
                          <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="management_mode" render={({ field }) => (
                  <FormItem>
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
              </CardContent>
            </Card>

            {/* Dati Fiscali */}
            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-base flex items-center gap-2">
                  Dati Fiscali
                </CardTitle>
                <CardDescription className="text-xs">
                  Necessari per fatturazione elettronica e documenti ufficiali.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField control={form.control} name="vat_number" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Partita IVA</FormLabel>
                      <FormControl>
                        {/* Auto-uppercase + trim spazi su blur */}
                        <Input
                          placeholder="12345678901"
                          {...field}
                          onBlur={(e) => {
                            const cleaned = e.target.value
                              .replace(/\s/g, "")
                              .replace(/^IT/i, "")
                              .toUpperCase();
                            if (cleaned !== e.target.value) {
                              field.onChange(cleaned);
                            }
                            field.onBlur();
                          }}
                        />
                      </FormControl>
                      {watchedVat && <ValidationHint hint={v.vat.hint} ok={v.vat.ok} />}
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="fiscal_code" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Codice Fiscale</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="RSSMRA85M01H501Z"
                          {...field}
                          onBlur={(e) => {
                            const cleaned = e.target.value.replace(/\s/g, "").toUpperCase();
                            if (cleaned !== e.target.value) field.onChange(cleaned);
                            field.onBlur();
                          }}
                        />
                      </FormControl>
                      {watchedCF && <ValidationHint hint={v.cf.hint} ok={v.cf.ok} />}
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField control={form.control} name="pec" render={({ field }) => (
                    <FormItem>
                      <FormLabel>PEC</FormLabel>
                      <FormControl><Input placeholder="azienda@pec.it" {...field} /></FormControl>
                      {watchedPec && <ValidationHint hint={v.pec.hint} ok={v.pec.ok} />}
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="sdi_code" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Codice SDI</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="ABCDEFG"
                          maxLength={7}
                          {...field}
                          onBlur={(e) => {
                            const cleaned = e.target.value.replace(/\s/g, "").toUpperCase();
                            if (cleaned !== e.target.value) field.onChange(cleaned);
                            field.onBlur();
                          }}
                        />
                      </FormControl>
                      {watchedSdi && <ValidationHint hint={v.sdi.hint} ok={v.sdi.ok} />}
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <FormField control={form.control} name="website" render={({ field }) => (
                  <FormItem className="sm:w-1/2">
                    <FormLabel>Sito Web</FormLabel>
                    <FormControl><Input placeholder="https://www.esempio.it" {...field} /></FormControl>
                    {watchedWebsite && <ValidationHint hint={v.website.hint} ok={v.website.ok} />}
                    <FormMessage />
                  </FormItem>
                )} />
              </CardContent>
            </Card>

            {/* Sede legale */}
            <Card>
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base flex items-center gap-2">
                    Sede legale
                  </CardTitle>
                  {legalAddress && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => openMaps("legal")}
                    >
                      <Map className="h-3 w-3 mr-1" />
                      Maps
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField control={form.control} name="legal_address" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Indirizzo</FormLabel>
                    <FormControl>
                      <CampoIndirizzo
                        placeholder="Via Roma, 1"
                        name={field.name}
                        value={field.value ?? ""}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        onScegli={scegliSede("legal")}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <div className="grid gap-4 sm:grid-cols-3">
                  <FormField control={form.control} name="legal_city" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Città</FormLabel>
                      <FormControl><Input placeholder="Milano" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="legal_province" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Provincia</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="MI"
                          maxLength={2}
                          {...field}
                          onBlur={(e) => {
                            const cleaned = e.target.value.replace(/\s/g, "").toUpperCase();
                            if (cleaned !== e.target.value) field.onChange(cleaned);
                            field.onBlur();
                          }}
                        />
                      </FormControl>
                      {watchedLegalProv && (
                        <ValidationHint hint={v.legalProv.hint} ok={v.legalProv.ok} />
                      )}
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="legal_postal_code" render={({ field }) => (
                    <FormItem>
                      <FormLabel>CAP</FormLabel>
                      <FormControl><Input placeholder="20100" maxLength={5} {...field} /></FormControl>
                      {watchedLegalCap && (
                        <ValidationHint hint={v.legalCap.hint} ok={v.legalCap.ok} />
                      )}
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            {/* Sede operativa */}
            <Card>
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    Sede operativa
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    {opAddress && !sameAsLegal && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => openMaps("operational")}
                      >
                        <Map className="h-3 w-3 mr-1" />
                        Maps
                      </Button>
                    )}
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="same-as-legal"
                        checked={sameAsLegal}
                        onCheckedChange={(val) => onSameAsLegalChange(!!val)}
                      />
                      <label htmlFor="same-as-legal" className="text-sm text-muted-foreground cursor-pointer">
                        Uguale alla sede legale
                      </label>
                    </div>
                  </div>
                </div>
              </CardHeader>
              {sameAsLegal && <p className="mx-4 mb-4 rounded-md bg-muted p-3 text-sm break-words">{legalAddress||"Compila la sede legale per usare lo stesso indirizzo."}</p>}
              {!sameAsLegal && (
                <CardContent className="space-y-4">
                  <FormField control={form.control} name="operational_address" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Indirizzo</FormLabel>
                      <FormControl>
                        <CampoIndirizzo
                          placeholder="Via Roma, 1"
                          name={field.name}
                          value={field.value ?? ""}
                          onChange={field.onChange}
                          onBlur={field.onBlur}
                          onScegli={scegliSede("operational")}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <div className="grid gap-4 sm:grid-cols-3">
                    <FormField control={form.control} name="operational_city" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Città</FormLabel>
                        <FormControl><Input placeholder="Milano" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="operational_province" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Provincia</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="MI"
                            maxLength={2}
                            {...field}
                            onBlur={(e) => {
                              const cleaned = e.target.value.replace(/\s/g, "").toUpperCase();
                              if (cleaned !== e.target.value) field.onChange(cleaned);
                              field.onBlur();
                            }}
                          />
                        </FormControl>
                        {watchedOpProv && (
                          <ValidationHint hint={v.opProv.hint} ok={v.opProv.ok} />
                        )}
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="operational_postal_code" render={({ field }) => (
                      <FormItem>
                        <FormLabel>CAP</FormLabel>
                        <FormControl><Input placeholder="20100" maxLength={5} {...field} /></FormControl>
                        {watchedOpCap && (
                          <ValidationHint hint={v.opCap.hint} ok={v.opCap.ok} />
                        )}
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                </CardContent>
              )}
            </Card>

            {/* Note */}
            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-base flex items-center gap-2">
                  Annotazioni amministrative
                </CardTitle>
                <CardDescription>Accordi e informazioni amministrative riservate. Per contatti e follow-up usa Note CRM.</CardDescription>
              </CardHeader>
              <CardContent>
                <FormField control={form.control} name="notes" render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Textarea placeholder="Annotazioni interne sull'azienda..." aria-label="Note amministrative" rows={2} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </CardContent>
            </Card>


        </form>
      </Form>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onLogoUpdated && <details className="flex-1 min-w-0"><summary className="text-sm font-medium cursor-pointer py-2">Gestisci logo aziendale</summary>
          <CompanyLogoUploader company={company} onLogoUpdated={onLogoUpdated}/>
        </details>}
        <Button variant="outline" size="sm" disabled={exporting} onClick={()=>void handleGDPRExport()} className="hidden sm:inline-flex">
          {exporting?<Loader2 className="h-4 w-4 animate-spin"/>:<Download className="h-4 w-4"/>} Esporta dati azienda (GDPR)
        </Button>
      </div>
    </div>
  );
}
