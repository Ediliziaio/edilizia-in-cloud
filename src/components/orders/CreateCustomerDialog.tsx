import { useEffect, useMemo, useState } from "react";
import { Building2, Check, Copy, FileCheck2, Landmark, MapPin, Receipt, ShieldCheck, ShieldOff, StickyNote, User } from "lucide-react";
import { DocumentiClienteInput } from "@/components/clients/DocumentiClienteInput";
import { caricaDocumentiCliente, contaFileDocumentiCliente, type FileDocumentiCliente } from "@/lib/clienti/documentiCliente";
import { supabase } from "@/integrations/supabase/client";
import { salvaClienteFiscale } from "@/lib/clienti/salvaClienteFiscale";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { logger } from "@/utils/logger";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { companyCustomersKeys, useCompanyCustomers, type CompanyCustomer } from "@/hooks/useCompanyCustomers";
import { AvvisoClienteEsistente } from "@/components/clients/AvvisoClienteEsistente";
import { SezioneFacoltativa } from "@/components/clients/SezioneFacoltativa";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { clientiSimili } from "@/lib/orders/nuovaCommessaProposte";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  CustomerAddressFields,
  type CustomerAddresses,
  makeEmptyCustomerAddresses,
  billingToProfileFields,
  siteToProfileFields,
  hasAnyAddress,
} from "@/components/customers/CustomerAddressFields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { messaggioErrore } from "@/lib/messaggioErrore";

const PHONE_CLEAN_REGEX = /[\u200B-\u200D\uFEFF]/g;
const PHONE_ALLOWED = /^[0-9+\-\s().]+$/;

/** Divide un nome completo / ragione sociale in nome + cognome (best-effort:
 *  primo token = nome, resto = cognome; parola singola → tutto nel nome). */
function splitFullName(full: string): { first: string; last: string } {
  const tokens = full.trim().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return { first: tokens[0] ?? "", last: "" };
  return { first: tokens[0], last: tokens.slice(1).join(" ") };
}

interface CreateCustomerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCustomerCreated: (customerId: string, customerName: string, customer?: CompanyCustomer) => void;
  /** Precompila i campi all'apertura (es. dal contatto di un preventivo). */
  initialValues?: {
    /** Nome completo / ragione sociale — diviso in automatico in nome/cognome. */
    fullName?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    address?: string;
    fiscalCode?: string;
    vatNumber?: string;
    isBusiness?: boolean;
    /** Tipo fiscale scelto altrove (preventivo): Privato, Azienda o Pubblica Amministrazione. */
    tipo?: "B2C" | "B2B" | "PA";
    city?: string;
    postalCode?: string;
    country?: string;
  };
  /** Default per il toggle "crea account portale" (es. dal preventivo: OFF → solo
   *  anagrafica, niente email di benvenuto a sorpresa). Se assente usa companyPortalEnabled. */
  defaultCreatePortalAccount?: boolean;
  /** Recupero storico: niente accesso portale/email, identità verificata e riuso sul server. */
  importedInvoiceId?: string;
  /**
   * Se c'è, quando il cliente sembra già in anagrafica (stesso telefono, email, P.IVA o nome)
   * compare «Usa questo»: si sceglie quello invece di crearne un doppione.
   */
  onClienteEsistente?: (customer: CompanyCustomer) => void;
}

export function CreateCustomerDialog({
  open,
  onOpenChange,
  onCustomerCreated,
  initialValues,
  defaultCreatePortalAccount,
  importedInvoiceId,
  onClienteEsistente,
}: CreateCustomerDialogProps) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const { data: clientiEsistenti = [] } = useCompanyCustomers(effectiveCompany?.id, open);
  const queryClient = useQueryClient();

  const companyPortalEnabled = (effectiveCompany as { customer_portal_enabled?: boolean } | null)
    ?.customer_portal_enabled === true;

  // Init dai valori del contatto (es. preventivo). Il RE-mount via `key` lato
  // chiamante rifà l'init quando i dati async arrivano → niente effetto/ref.
  const _initialFullName = initialValues?.fullName ?? [initialValues?.firstName, initialValues?.lastName].filter(Boolean).join(" ");
  const _initialSplit = splitFullName(_initialFullName ?? "");
  const [fullName, setFullName] = useState(_initialFullName ?? "");
  // Un'azienda o un ente arriva col nome intero: niente referente inventato spezzandolo.
  const _inizialeAzienda = !!initialValues?.isBusiness || (!!initialValues?.tipo && initialValues.tipo !== "B2C");
  const [firstName, setFirstName] = useState(initialValues?.firstName ?? (_inizialeAzienda ? "" : _initialSplit.first));
  const [lastName, setLastName] = useState(initialValues?.lastName ?? (_inizialeAzienda ? "" : _initialSplit.last));
  const [email, setEmail] = useState(initialValues?.email ?? "");
  const [phone, setPhone] = useState(initialValues?.phone ?? "");
  const [custAddresses, setCustAddresses] = useState<CustomerAddresses>(() => {
    const base = makeEmptyCustomerAddresses();
    if (initialValues?.address) {
      base.billing.address_line = initialValues.address;
      base.billing.formatted_address = initialValues.address;
    }
    base.billing.address_city = initialValues?.city ?? "";
    base.billing.address_postal_code = initialValues?.postalCode ?? "";
    base.billing.address_country = initialValues?.country ?? "IT";
    return base;
  });
  const [fiscalCode, setFiscalCode] = useState(initialValues?.fiscalCode ?? "");
  const [vatNumber, setVatNumber] = useState(initialValues?.vatNumber ?? "");
  const [notes, setNotes] = useState("");
  // Cliente azienda: il campo diceva «Nome completo / Ragione sociale» e il
  // segnaposto suggeriva «Edilizia Rossi SRL», ma `is_business` e
  // `business_name` non partivano mai. Quel cliente entrava in anagrafica come
  // persona fisica, con nome «Edilizia» e cognome «Rossi SRL». L'edge function
  // li gestisce da sempre — chiede la ragione sociale, rende nome e cognome
  // facoltativi e ci mette dentro il referente: mancava solo chi glieli
  // passasse.
  // Privato / Azienda / Pubblica Amministrazione (17/11/2026): la PA c'era nella pagina
  // «Nuovo cliente» ma non qui, e un ente scelto nel preventivo arrivava come «Privato»
  // col nome spezzato in nome e cognome. Il tipo finisce nell'anagrafica fiscale.
  const [tipoCliente, setTipoCliente] = useState<"B2C" | "B2B" | "PA">(
    initialValues?.tipo ?? (initialValues?.isBusiness ? "B2B" : "B2C"),
  );
  const isBusiness = tipoCliente !== "B2C";
  const isPa = tipoCliente === "PA";
  const setIsBusiness = (b: boolean) => setTipoCliente(b ? "B2B" : "B2C");
  const [customerDocuments, setCustomerDocuments] = useState<FileDocumentiCliente>({});
  const [createPortalAccount, setCreatePortalAccount] = useState(defaultCreatePortalAccount ?? companyPortalEnabled);
  const [sendWelcomeEmail, setSendWelcomeEmail] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Success step state
  const [showSuccessStep, setShowSuccessStep] = useState(false);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
  const [portalWasCreated, setPortalWasCreated] = useState(false);
  const [createdCustomerId, setCreatedCustomerId] = useState("");
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [showConfirmClose, setShowConfirmClose] = useState(false);
  const selectedDocumentCount = contaFileDocumentiCliente(customerDocuments);

  useEffect(() => {
    if (!companyPortalEnabled) {
      setCreatePortalAccount(false);
      setSendWelcomeEmail(false);
    }
  }, [companyPortalEnabled]);

  const uploadCustomerDocuments = async (customerId: string) => {
    if (!effectiveCompany?.id || !user?.id) return;
    const { caricati, falliti } = await caricaDocumentiCliente({
      companyId: effectiveCompany.id,
      customerId,
      userId: user.id,
      file: customerDocuments,
    });
    if (falliti.length > 0) {
      throw new Error(caricati
        ? t("Non caricati: {file} ({n} caricati)", { file: falliti.join(", "), n: caricati })
        : t("Non caricati: {file}", { file: falliti.join(", ") }));
    }
  };

  const phoneError = useMemo(() => {
    if (!phone.trim()) return null;
    const cleaned = phone.replace(PHONE_CLEAN_REGEX, "").trim();
    if (!PHONE_ALLOWED.test(cleaned)) {
      return t("Telefono: solo cifre, spazi, + - ( ) .");
    }
    const digits = cleaned.replace(/\D/g, "");
    if (digits.length < 6) return t("Numero troppo corto");
    if (digits.length > 15) return t("Numero troppo lungo");
    return null;
  }, [phone, t]);

  const emailError = useMemo(() => {
    if (!email.trim()) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return t("Formato email non valido");
    }
    return null;
  }, [email, t]);

  const resetForm = () => {
    setFullName("");
    setFirstName("");
    setLastName("");
    setEmail("");
    setPhone("");
    setCustAddresses(makeEmptyCustomerAddresses());
    setFiscalCode("");
    setVatNumber("");
    setNotes("");
    setIsBusiness(false);
    setCustomerDocuments({});
    setCreatePortalAccount(defaultCreatePortalAccount ?? companyPortalEnabled);
    setSendWelcomeEmail(true);
    setShowSuccessStep(false);
    setGeneratedPassword(null);
    setPortalWasCreated(false);
    setCreatedCustomerId("");
    setPasswordCopied(false);
    setShowConfirmClose(false);
  };

  const isDirty =
    !showSuccessStep &&
    (fullName.trim() !== "" || firstName.trim() !== "" || lastName.trim() !== "" || email.trim() !== "" ||
     phone.trim() !== "" || hasAnyAddress(custAddresses.billing) || fiscalCode.trim() !== "" || vatNumber.trim() !== "" ||
     hasAnyAddress(custAddresses.site) || notes.trim() !== "" || selectedDocumentCount > 0 || isBusiness);
  const shouldRequireEmail = !importedInvoiceId && companyPortalEnabled && createPortalAccount;
  const simili = useMemo(
    () => clientiSimili(clientiEsistenti, { nome: isBusiness ? fullName : `${firstName} ${lastName}`, telefono: phone, email, partitaIva: vatNumber, codiceFiscale: fiscalCode }),
    [clientiEsistenti, isBusiness, fullName, firstName, lastName, phone, email, vatNumber, fiscalCode],
  );

  /** Il nome già scritto passa dall'altra parte: per un privato è nome e cognome, per un'azienda o un ente uno solo. */
  const cambiaTipo = (valore: "B2C" | "B2B" | "PA") => {
    if (valore !== "B2C" && !isBusiness) {
      const scritto = `${firstName} ${lastName}`.trim();
      // Riscritto solo se è cambiato: spezzare e ricomporre «Rossi  S.r.l.» non deve toccare il nome arrivato intero.
      if (scritto && scritto !== fullName.trim().replace(/\s+/g, " ")) setFullName(scritto);
      setFirstName("");
      setLastName("");
    } else if (valore === "B2C" && isBusiness && !firstName.trim() && !lastName.trim()) {
      const parti = splitFullName(fullName);
      setFirstName(parti.first);
      setLastName(parti.last);
    }
    setTipoCliente(valore);
  };

  const indirizzi = [custAddresses.billing, custAddresses.site]
    .map((a) => [a.address_line, a.address_city].filter(Boolean).join(", ") || a.formatted_address).find(Boolean) ?? "";

  const campo = (id: string, etichetta: string, valore: string, cambia: (v: string) => void, opz: {
    errore?: string | null; placeholder?: string; type?: string; autoComplete?: string; maxLength?: number; required?: boolean; inputMode?: "numeric"; largo?: boolean; mezzo?: boolean;
  } = {}) => (
    <div className={`min-w-0 space-y-1 ${opz.largo ? "col-span-2" : opz.mezzo ? "" : "max-sm:col-span-2"}`}>
      <Label htmlFor={id} className="text-xs">{etichetta}</Label>
      <Input id={id} className="h-9 max-sm:h-10" type={opz.type ?? "text"} value={valore} onChange={(e) => cambia(e.target.value)}
        placeholder={opz.placeholder} autoComplete={opz.autoComplete} maxLength={opz.maxLength} required={opz.required} inputMode={opz.inputMode} aria-invalid={!!opz.errore} />
      {opz.errore && <p className="text-xs text-destructive">{opz.errore}</p>}
    </div>
  );

  const handleClose = () => {
    resetForm();
    onOpenChange(false);
  };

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isBusiness && !fullName.trim()) {
      toast.error(t("Campo obbligatorio"), { description: t("Inserisci la ragione sociale dell'azienda.") });
      return;
    }
    if (!isBusiness && !firstName.trim() && !lastName.trim()) {
      toast.error(t("Campo obbligatorio"), { description: t("Inserisci il nome completo del cliente.") });
      return;
    }
    const shouldCreatePortal = !importedInvoiceId && companyPortalEnabled && createPortalAccount;
    if (shouldCreatePortal && !email.trim()) {
      toast.error(t("Campo obbligatorio"), { description: t("Inserisci l'email per creare l'accesso al portale.") });
      return;
    }
    if (emailError) {
      toast.error(t("Email non valida"), { description: emailError });
      return;
    }
    if (phoneError) {
      toast.error(t("Telefono non valido"), { description: phoneError });
      return;
    }
    if (!effectiveCompany?.id) {
      toast.error(t("Errore"), { description: t("Azienda non trovata.") });
      return;
    }

    setIsSubmitting(true);

    try {
      const cleanPhone = phone.replace(PHONE_CLEAN_REGEX, "").replace(/\s+/g, " ").trim() || null;

      const billingFields = billingToProfileFields(custAddresses.billing);
      const siteFields = siteToProfileFields(custAddresses.site);
      const { data, error } = await supabase.functions.invoke("create-customer", {
        body: {
          is_business: isBusiness,
          business_name: isBusiness ? fullName.trim() : null,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim().toLowerCase() || null,
          phone: cleanPhone,
          fiscal_code: fiscalCode.trim() || null,
          vat_number: vatNumber.trim() || null,
          notes: notes.trim() || null,
          company_id: effectiveCompany.id,
          ...(importedInvoiceId ? { imported_invoice_id: importedInvoiceId } : {}),
          // Indirizzo di fatturazione (via/città/CAP/provincia + coordinate)
          ...billingFields,
          // Indirizzo cantiere (site_*)
          ...siteFields,
          create_portal_account: shouldCreatePortal,
          send_welcome_email: shouldCreatePortal && sendWelcomeEmail,
        },
      });

      if (error) {
        let errBody: { error?: string; message?: string } | null = null;
        try {
          const ctx = (error as { context?: unknown }).context;
          if (ctx instanceof Response) errBody = await ctx.json();
        } catch { /* ignore */ }
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? t("Errore"));
      }
      if (data?.error) throw new Error(data.error);

      const newCustomerId = data?.customer?.id ?? data?.user_id ?? data?.customer_id;
      if (!newCustomerId) {
        throw new Error(t("Risposta non valida dal server (ID cliente mancante)."));
      }

      // L'anagrafica fiscale col tipo giusto (come la pagina «Nuovo cliente»): per un ente
      // pubblico è quella che decide la fattura PA. Se non riesce il cliente resta creato.
      if (isBusiness) {
        try {
          await salvaClienteFiscale({
            clienteId: newCustomerId,
            form: {
              tipo: isPa ? "PA" : "B2B", ragioneSociale: fullName.trim(), codiceFiscale: fiscalCode.trim() || undefined,
              partitaIva: vatNumber.trim() || undefined, email: email.trim() || undefined, telefono: cleanPhone ?? undefined,
              indirizzoVia: billingFields.address ?? undefined, indirizzoCap: billingFields.postal_code ?? undefined,
              indirizzoComune: billingFields.city ?? undefined, indirizzoProvincia: billingFields.province ?? undefined,
              indirizzoNazione: billingFields.country,
            },
            conUfficio: isPa,
            aggiornaProfilo: true,
            soloCompilati: true,
          });
        } catch (fiscErr) {
          toast.warning(t("Cliente creato, dati per la fattura da completare"), { description: messaggioErrore(fiscErr) });
        }
      }

      // 🛠️ Cache invalidation v2 (2026-05-10): bug fix "cliente appena creato non visibile"
      //
      // Prima invalidavamo solo `["customers"]` e `customersList.all`, ma il
      // dropdown della creazione commessa usa la query key `companyCustomersKeys`
      // (`["company-customers", companyId]`) → la cache restava stale per 5min
      // e l'utente non vedeva il cliente appena creato.
      //
      // Strategia ottimistica: aggiungiamo subito il cliente alla cache + invalidiamo
      // tutte le 3 query keys per refresh completo nei sub-componenti.
      const optimisticCustomer: CompanyCustomer = {
        id: newCustomerId,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim() || null,
      };
      queryClient.setQueryData<CompanyCustomer[]>(
        companyCustomersKeys.byCompany(effectiveCompany?.id),
        (prev) => {
          const list = prev ?? [];
          // Evita duplicati se per qualche motivo il customer è già lì
          if (list.some((c) => c.id === newCustomerId)) return list;
          return [...list, optimisticCustomer].sort((a, b) => {
            const aLast = (a.last_name ?? "").toLowerCase();
            const bLast = (b.last_name ?? "").toLowerCase();
            if (aLast !== bLast) return aLast < bLast ? -1 : 1;
            const aFirst = (a.first_name ?? "").toLowerCase();
            const bFirst = (b.first_name ?? "").toLowerCase();
            return aFirst < bFirst ? -1 : aFirst > bFirst ? 1 : 0;
          });
        },
      );
      // Invalida le 2 chiavi reali in uso nel codebase:
      //   - companyCustomersKeys.byCompany — alimentata da useCompanyCustomers
      //     (dropdown commesse, ticket, interventi)
      //   - queryKeys.customersList.all — alimentata da CustomersList page
      // La key "customers" legacy è stata rimossa (nessuna query la usava più).
      queryClient.invalidateQueries({ queryKey: companyCustomersKeys.byCompany(effectiveCompany?.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      if (selectedDocumentCount > 0) {
        try {
          await uploadCustomerDocuments(newCustomerId);
          toast.success(t("Documenti cliente caricati"), {
            description: t("{n} file salvati sul cliente: li trovi anche nei documenti delle sue commesse.", { n: selectedDocumentCount }),
          });
        } catch (uploadError) {
          logger.error("Customer documents upload error:", uploadError);
          toast.error(t("Cliente creato, documenti non caricati"), {
            description: uploadError instanceof Error ? uploadError.message : t("Carica i documenti dalla scheda cliente."),
          });
        }
      }
      setCreatedCustomerId(newCustomerId);
      setGeneratedPassword(data.password ?? null);
      setPortalWasCreated(!!data.portal_account_created);

      // Se non è stato creato un account portale (solo anagrafica),
      // non serve mostrare lo step password — seleziona subito il cliente.
      if (!data.portal_account_created) {
        const customerName = isBusiness
          ? fullName.trim()
          : `${firstName.trim()} ${lastName.trim()}`;
        onCustomerCreated(newCustomerId, customerName, optimisticCustomer);
        handleClose();
        toast.success(data.reused ? t("Cliente esistente riutilizzato") : t("Cliente creato"), {
          description: t("{nome} (solo anagrafica) è disponibile per i lavori. Nessuna email inviata.", { nome: customerName }),
        });
        return;
      }

      setShowSuccessStep(true);
    } catch (e) {
      logger.error("Create customer error:", e);
      toast.error(t("Errore"), {
        description: e instanceof Error ? e.message : t("Si è verificato un errore durante la creazione del cliente."),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyPassword = async () => {
    if (!generatedPassword) return;
    try {
      await navigator.clipboard.writeText(generatedPassword);
      setPasswordCopied(true);
      setTimeout(() => setPasswordCopied(false), 2000);
    } catch {
      toast.error(t("Errore"), { description: t("Impossibile copiare la password.") });
    }
  };

  const handleConfirm = () => {
    const customerName = isBusiness
      ? fullName.trim()
      : `${firstName.trim()} ${lastName.trim()}`;
    onCustomerCreated(createdCustomerId, customerName, {
      id: createdCustomerId,
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      email: email.trim() || null,
    });
    handleClose();
    toast.success(t("Cliente creato"), {
      description: t("{nome} è stato selezionato per la commessa.", { nome: customerName }),
    });
  };

  return (
    <>
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) requestClose(); }}>
      <DialogContent
        className="max-w-2xl w-[calc(100vw-1.5rem)] max-h-[92vh] overflow-y-auto p-0 gap-0"
        onPointerDownOutside={(e) => { if (isDirty) { e.preventDefault(); setShowConfirmClose(true); } }}
        onEscapeKeyDown={(e) => { if (isDirty) { e.preventDefault(); setShowConfirmClose(true); } }}
      >
        {!showSuccessStep ? (
          <>
            <DialogHeader className="sticky top-0 z-10 space-y-0.5 border-b bg-background px-5 py-3 pr-12 text-left max-sm:px-4">
              <DialogTitle className="text-base">{t("Nuovo cliente")}</DialogTitle>
              <DialogDescription className="text-xs">
                {t("Bastano il nome e un recapito: il resto si completa anche dopo.")}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit} className="flex min-w-0 flex-col">
              <div className="space-y-3 px-5 py-4 max-sm:px-4">
                <div role="radiogroup" aria-label={t("Tipo di cliente")} className="grid grid-cols-3 gap-1 rounded-xl border p-1 sm:grid-cols-[1fr_1fr_1.4fr]">
                  {([
                    { valore: "B2C", Icona: User, titolo: "Privato", breve: "Privato" },
                    { valore: "B2B", Icona: Building2, titolo: "Azienda", breve: "Azienda" },
                    { valore: "PA", Icona: Landmark, titolo: "Pubblica Amministrazione", breve: "PA" },
                  ] as const).map(({ valore, Icona, titolo, breve }) => (
                    <button
                      key={titolo}
                      type="button"
                      role="radio"
                      aria-checked={tipoCliente === valore}
                      aria-label={t(titolo)}
                      id={valore === "B2B" ? "dialog-isBusiness" : undefined}
                      onClick={() => cambiaTipo(valore)}
                      className={`flex !min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition-colors sm:text-sm ${tipoCliente === valore ? "border-orange-200 bg-orange-50 text-[color:var(--blu)]" : "border-transparent text-muted-foreground hover:bg-slate-50"}`}
                    >
                      <Icona aria-hidden="true" className={`h-4 w-4 shrink-0 max-sm:hidden ${tipoCliente === valore ? "text-orange-600" : ""}`} />
                      <span className="truncate sm:hidden">{t(breve)}</span>
                      <span className="truncate max-sm:hidden">{t(titolo)}</span>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                  {isBusiness ? (
                    <>
                      {campo("dialog-fullName", isPa ? t("Denominazione dell'ente") : t("Ragione sociale"), fullName, setFullName,
                        { placeholder: isPa ? t("Es. Comune di Bologna") : t("Es. Edilizia Rossi S.r.l."), autoComplete: "organization", largo: true })}
                      {campo("dialog-vatNumber", t("Partita IVA"), vatNumber, (v) => setVatNumber(v.toUpperCase().replace(/^IT/, "")),
                        { placeholder: "01234567890", maxLength: 13, inputMode: "numeric" })}
                      {campo("dialog-fiscalCode", t("Codice fiscale"), fiscalCode, (v) => setFiscalCode(v.toUpperCase()), { maxLength: 16 })}
                    </>
                  ) : (
                    <>
                      {campo("dialog-firstName", t("Nome"), firstName, setFirstName, { placeholder: "Mario", mezzo: true, autoComplete: "given-name" })}
                      {campo("dialog-lastName", t("Cognome"), lastName, setLastName, { placeholder: "Rossi", mezzo: true, autoComplete: "family-name" })}
                    </>
                  )}
                  {campo("dialog-phone", t("Telefono"), phone, setPhone, { type: "tel", placeholder: "+39 333 1234567", autoComplete: "tel", errore: phoneError })}
                  {campo("dialog-email", `${t("Email")}${shouldRequireEmail ? " *" : ""}`, email, setEmail,
                    { type: "email", placeholder: isBusiness ? "info@azienda.it" : "mario.rossi@email.com", autoComplete: "email", required: shouldRequireEmail, errore: emailError })}
                </div>

                <AvvisoClienteEsistente
                  simili={simili.map(({ cliente, motivo }) => ({ cliente, motivo: t(motivo) }))}
                  azione={onClienteEsistente && ((cliente) => (
                    <Button type="button" size="sm" variant="outline" className={BOTTONE_SECONDARIO}
                      onClick={() => { onClienteEsistente(cliente); handleClose(); }}>
                      {t("Usa questo")}
                    </Button>
                  ))}
                />
              </div>

              {/* Il resto: una riga per voce, si apre solo chi serve */}
              <div className="border-t">
                <SezioneFacoltativa icona={MapPin} titolo={t("Indirizzi")} inizioAperta={!!indirizzi} riassunto={indirizzi || t("Fatturazione e cantiere")} compilata={!!indirizzi}>
                  <CustomerAddressFields value={custAddresses} onChange={setCustAddresses} />
                </SezioneFacoltativa>
                {/* Codice fiscale e partita IVA restano due campi: quando era uno solo le società ci scrivevano la
                    P.IVA, finiva in fiscal_code e il cliente non combaciava mai con le sue fatture. */}
                <SezioneFacoltativa key={isBusiness ? "azienda" : "privato"} icona={isBusiness ? User : Receipt}
                  titolo={isBusiness ? t("Referente") : t("Dati fiscali")}
                  inizioAperta={!isBusiness && !!(fiscalCode || vatNumber)}
                  riassunto={(isBusiness ? `${firstName} ${lastName}`.trim() : [fiscalCode, vatNumber].filter(Boolean).join(" · ")) || (isBusiness ? t("Con chi si parla") : t("Codice fiscale, per fatturare"))}
                  compilata={isBusiness ? !!`${firstName}${lastName}`.trim() : !!(fiscalCode || vatNumber)}>
                  <div className="grid grid-cols-2 gap-3">
                    {isBusiness ? (
                      <>
                        {campo("dialog-firstName", t("Nome referente"), firstName, setFirstName, { mezzo: true, autoComplete: "given-name" })}
                        {campo("dialog-lastName", t("Cognome referente"), lastName, setLastName, { mezzo: true, autoComplete: "family-name" })}
                      </>
                    ) : (
                      <>
                        {campo("dialog-fiscalCode", t("Codice fiscale"), fiscalCode, (v) => setFiscalCode(v.toUpperCase()), { placeholder: "RSSMRA80A01H501U", maxLength: 16 })}
                        {campo("dialog-vatNumber", t("Partita IVA"), vatNumber, (v) => setVatNumber(v.toUpperCase().replace(/^IT/, "")), { placeholder: "01234567890", maxLength: 13 })}
                      </>
                    )}
                  </div>
                </SezioneFacoltativa>
                <SezioneFacoltativa icona={FileCheck2} titolo={t("Documenti personali")} compilata={selectedDocumentCount > 0}
                  riassunto={selectedDocumentCount ? t("{n} file", { n: selectedDocumentCount }) : t("nessuno")}>
                  <p className="mb-2 text-xs text-muted-foreground">
                    {t("Carta d'identità e codice fiscale, anche più file. Compaiono anche nei documenti delle commesse del cliente. Il contratto si carica nella commessa.")}
                  </p>
                  <DocumentiClienteInput value={customerDocuments} onChange={setCustomerDocuments} idPrefisso="dialog-customer-doc" compatto />
                </SezioneFacoltativa>
                <SezioneFacoltativa icona={StickyNote} titolo={t("Note")} riassunto={notes.trim() || t("Le vede solo il tuo team")} compilata={!!notes.trim()}>
                  <Textarea id="dialog-notes" aria-label={t("Note")} value={notes} onChange={(e) => setNotes(e.target.value)}
                    placeholder={t("Note aggiuntive sul cliente...")} rows={3} maxLength={500} />
                </SezioneFacoltativa>
                {!companyPortalEnabled || importedInvoiceId ? (
                  <p className="flex items-center gap-2.5 px-4 py-2.5 text-xs text-muted-foreground">
                    <ShieldOff aria-hidden="true" className="h-4 w-4 shrink-0" />
                    {importedInvoiceId ? t("Recupero dallo storico: cliente operativo senza accesso al portale e senza email di benvenuto.") : t("Portale clienti disattivato nelle impostazioni: si crea solo l'anagrafica.")}
                  </p>
                ) : (
                  <div className="space-y-2 px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck aria-hidden="true" className={`h-4 w-4 shrink-0 ${createPortalAccount ? "text-emerald-600" : "text-muted-foreground"}`} />
                      <Label htmlFor="dialog-toggle-portal" className="min-w-0 flex-1 text-sm font-semibold">
                        {t("Crea account portale")}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {createPortalAccount ? t("Genera password di accesso per il cliente.") : t("Solo anagrafica: nessuna password e nessuna email.")}
                        </span>
                      </Label>
                      <Switch id="dialog-toggle-portal" checked={createPortalAccount} onCheckedChange={setCreatePortalAccount} />
                    </div>
                    {createPortalAccount && (
                      <div className="flex items-center gap-2.5 pl-6">
                        <Label htmlFor="dialog-toggle-welcome" className="min-w-0 flex-1 text-sm">
                          {t("Invia email di benvenuto")}
                          <span className="block text-xs font-normal text-muted-foreground">{t("Email con credenziali al cliente.")}</span>
                        </Label>
                        <Switch id="dialog-toggle-welcome" checked={sendWelcomeEmail} onCheckedChange={setSendWelcomeEmail} />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <DialogFooter className="sticky bottom-0 z-10 gap-2 border-t bg-background px-5 py-3 max-sm:px-4">
                <Button type="button" variant="outline" onClick={requestClose}>
                  {t("Annulla")}
                </Button>
                <Button type="submit" disabled={isSubmitting || !!emailError || !!phoneError}>
                  {isSubmitting ? t("Creazione...") : simili.length > 0 ? t("Crea comunque") : t("Crea cliente")}
                </Button>
              </DialogFooter>
            </form>
          </>
        ) : (
          <div className="p-6">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Check className="h-5 w-5 text-emerald-500" />
                {t("Cliente creato!")}
              </DialogTitle>
              <DialogDescription>
                {portalWasCreated
                  ? t("Comunica al cliente la password generata per accedere al suo account.")
                  : t("Il cliente è stato creato solo in anagrafica.")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              {portalWasCreated && generatedPassword ? (
                <>
                  <div className="space-y-2">
                    <Label>{t("Email")}</Label>
                    <Input value={email} readOnly className="bg-muted" />
                  </div>
                  <div className="space-y-2">
                    <Label>{t("Password generata")}</Label>
                    <div className="flex gap-2">
                      <Input
                        value={generatedPassword}
                        readOnly
                        className="bg-muted font-mono break-all"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={copyPassword}
                        aria-label={t("Copia password")}
                      >
                        {passwordCopied ? (
                          <Check className="h-4 w-4 text-emerald-500" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("Conserva questa password in un luogo sicuro.")}
                    </p>
                  </div>
                </>
              ) : (
                <Alert>
                  <ShieldOff className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    <strong>{t("Cliente creato solo in anagrafica.")}</strong> {t("Nessun accesso al portale.")}
                  </AlertDescription>
                </Alert>
              )}
            </div>

            <DialogFooter>
              <Button onClick={handleConfirm}>
                {t("Seleziona e Continua")}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>

    {/* Conferma annullamento creazione */}
    <AlertDialog open={showConfirmClose} onOpenChange={setShowConfirmClose}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Annullare la creazione del cliente?")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("Hai inserito dei dati che non sono ancora stati salvati. Se esci ora, tutte le informazioni verranno perse.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Continua creazione")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={confirmDiscardAndClose}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {t("Esci e annulla")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
