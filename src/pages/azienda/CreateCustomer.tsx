import { haPaginaPrima } from "@/lib/ui/indietro";
import { useIsMobile } from "@/hooks/use-mobile";
import { BOTTONE_SECONDARIO, TestataScheda } from "@/components/orders/TestataScheda";
import { AvvisoClienteEsistente } from "@/components/clients/AvvisoClienteEsistente";
import { SezioneFacoltativa } from "@/components/clients/SezioneFacoltativa";
import { useState, useMemo, useEffect, useRef } from "react";
import { logger } from "@/utils/logger";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Copy, FileCheck2, Loader2, Mail, MapPin, Receipt, ShieldCheck, ShieldOff, StickyNote } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { DocumentiClienteInput } from "@/components/clients/DocumentiClienteInput";
import { caricaDocumentiCliente, contaFileDocumentiCliente, type FileDocumentiCliente } from "@/lib/clienti/documentiCliente";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CustomerAddressFields,
  type CustomerAddresses,
  makeEmptyCustomerAddresses,
  billingToProfileFields,
  siteToProfileFields,
} from "@/components/customers/CustomerAddressFields";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAppaltatoreModuleEnabled } from "@/hooks/useAppaltatoreModule";
import { validatePartitaIva, validateCodiceFiscale } from "@/lib/italianFiscalValidation";
import { useClientiSimili } from "@/hooks/useClientiSimili";
import { descriviMotivi } from "@/lib/clienti/duplicati";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { CampiClienteFiscale, SceltaTipoCliente } from "@/components/clients/CampiClienteFiscale";
import { problemiClienteFiscale, type ClienteFiscaleForm, type TipoClienteFiscale } from "@/lib/clienti/clienteFiscale";
import { salvaClienteFiscale } from "@/lib/clienti/salvaClienteFiscale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// Regex client-side (resta comunque validato server-side)
const PHONE_CLEAN_REGEX = /[\u200B-\u200D\uFEFF]/g; // caratteri invisibili
const PHONE_ALLOWED = /^[0-9+\-\s().]+$/;

export default function CreateCustomer() {
  const tr = useT();
  const telefono = useIsMobile();
  // Da computer gli indirizzi stanno accanto ai dati e partono aperti; più stretto restano una riga.
  const [ampio] = useState(() => typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1024px)").matches);
  const navigate = useNavigate();
  const { effectiveCompany, user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const permissions = usePermissions();
  const canCreate = !permissions.isLoading && !permissions.solaLettura && (permissions.isAdmin || permissions.canEditCustomers);

  // Toggle portale a livello company (letto dal contesto)
  const companyPortalEnabled = (effectiveCompany as { customer_portal_enabled?: boolean } | null)
    ?.customer_portal_enabled === true;

  // ── Modulo Appaltatori (feature flag) ─────────────────────
  const appaltatoreEnabled = useAppaltatoreModuleEnabled();

  // ── Form state ─────────────────────────────────────────────
  // customer_type pilota la UI:
  //   - "privato"     → flusso esistente (Tabs persona/azienda)
  //   - "appaltatore" → forza isBusiness=true, nasconde campi cantiere
  //                     personali, dialog success non offre portale
  // Aggiunto solo se il modulo Appaltatori è attivo.
  // Arrivando dalla divisione Committenti dell'elenco (?tipo=committente) il
  // tipo e' gia' quello: chi ha premuto «Nuovo» da li' non vuole un privato.
  const [customerType, setCustomerType] = useState<"privato" | "appaltatore">(
    new URLSearchParams(window.location.search).get("tipo") === "committente" ? "appaltatore" : "privato",
  );
  const isAppaltatore = appaltatoreEnabled && customerType === "appaltatore";

  // Privato / Azienda / Pubblica Amministrazione (lotto 1, 15/11/2026): il tipo
  // finisce in anagrafiche_native.tipo_cliente e decide il formato della fattura.
  const [tipoFiscale, setTipoFiscale] = useState<TipoClienteFiscale>("B2C");
  const isBusiness = tipoFiscale !== "B2C";
  const isPa = tipoFiscale === "PA";
  const setIsBusiness = (b: boolean) => setTipoFiscale((t) => (b ? (t === "B2C" ? "B2B" : t) : "B2C"));
  // PEC, codice destinatario, contatti amministrativi, IPA, split, primo ufficio.
  const [extraFiscali, setExtraFiscali] = useState<Partial<ClienteFiscaleForm>>({ split: "azienda" });
  const [businessName, setBusinessName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [fiscalCode, setFiscalCode] = useState("");
  const [vatNumber, setVatNumber] = useState("");
  const [custAddresses, setCustAddresses] = useState<CustomerAddresses>(makeEmptyCustomerAddresses());
  const [notes, setNotes] = useState("");
  const [customerDocuments, setCustomerDocuments] = useState<FileDocumentiCliente>({});

  // Portale: default segue setting company, ma admin può disattivare per singolo cliente
  const [createPortalAccount, setCreatePortalAccount] = useState(companyPortalEnabled);
  const [sendWelcomeEmail, setSendWelcomeEmail] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const pendingRef = useRef(false);
  const createdRef = useRef(false);

  const selectedDocumentCount = contaFileDocumentiCliente(customerDocuments);

  const uploadCustomerDocuments = async (customerId: string) => {
    if (!effectiveCompany?.id || !user?.id) return;
    const { caricati, falliti } = await caricaDocumentiCliente({
      companyId: effectiveCompany.id,
      customerId,
      userId: user.id,
      file: customerDocuments,
    });
    if (falliti.length > 0) {
      throw new Error(`Non caricati: ${falliti.join(", ")}${caricati ? ` (${caricati} caricati)` : ""}`);
    }
  };

  // Appaltatore = sempre azienda (P.IVA + ragione sociale obbligatorie).
  // Forziamo isBusiness=true ogni volta che si passa a quel tipo.
  useEffect(() => {
    if (isAppaltatore && !isBusiness) setIsBusiness(true);
  }, [isAppaltatore, isBusiness]);

  useEffect(() => {
    if (!companyPortalEnabled) {
      setCreatePortalAccount(false);
      setSendWelcomeEmail(false);
    }
  }, [companyPortalEnabled]);

  // ── Success dialog ─────────────────────────────────────────
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [portalWasCreated, setPortalWasCreated] = useState(false);
  const [emailWasSent, setEmailWasSent] = useState(false);
  const [passwordCopied, setPasswordCopied] = useState(false);

  // ── Validazioni live ───────────────────────────────────────
  const phoneError = useMemo(() => {
    if (!phone.trim()) return null;
    const cleaned = phone.replace(PHONE_CLEAN_REGEX, "").trim();
    if (!PHONE_ALLOWED.test(cleaned)) {
      return tr("Il telefono può contenere solo cifre, spazi, + - ( ) .");
    }
    const digits = cleaned.replace(/\D/g, "");
    if (digits.length < 6) return tr("Numero troppo corto (minimo 6 cifre)");
    if (digits.length > 15) return tr("Numero troppo lungo (massimo 15 cifre)");
    return null;
  }, [phone, tr]);

  const emailError = useMemo(() => {
    if (!email.trim()) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return tr("Formato email non valido");
    }
    return null;
  }, [email, tr]);

  // `italianFiscalValidation` esisteva già e non era importata da nessuna parte:
  // una P.IVA con checksum sbagliato entrava in anagrafica e usciva in fattura.
  const vatError = useMemo(() => {
    if (!vatNumber.trim()) return null;
    const esito = validatePartitaIva(vatNumber);
    return esito.ok ? null : (esito.hint ?? tr("Partita IVA non valida"));
  }, [vatNumber, tr]);

  const fiscalCodeError = useMemo(() => {
    if (!fiscalCode.trim()) return null;
    const esito = validateCodiceFiscale(fiscalCode);
    return esito.ok ? null : (esito.hint ?? tr("Codice fiscale non valido"));
  }, [fiscalCode, tr]);

  // Con il portale disattivato il server genera un'email tecnica unica: il
  // vincolo di unicità non impedisce più nulla e lo stesso cliente può entrare
  // dieci volte. Qui lo si riconosce prima di salvarlo.
  const { simili } = useClientiSimili({
    companyId: effectiveCompany?.id,
    vatNumber,
    fiscalCode,
    phone,
    nome: isBusiness ? businessName : firstName.trim() && lastName.trim() ? `${firstName} ${lastName}` : "",
    email,
  });

  // Se l'avviso era già in vista quando si preme, il pulsante dice «Crea comunque» e basta un clic.
  // Se è comparso da meno di un attimo si chiede conferma: chi stava premendo non l'ha letto.
  const firmaSimili = simili.map((x) => x.cliente.id).join("|");
  const [firmaConfermata, setFirmaConfermata] = useState("");
  useEffect(() => {
    if (!firmaSimili) return;
    const attesa = setTimeout(() => setFirmaConfermata(firmaSimili), 1200);
    return () => clearTimeout(attesa);
  }, [firmaSimili]);
  const confermaValida = firmaConfermata === firmaSimili;

  const shouldRequireEmail = companyPortalEnabled && createPortalAccount;

  const formFiscale: ClienteFiscaleForm = {
    ...extraFiscali,
    tipo: tipoFiscale,
    nome: firstName,
    cognome: lastName,
    ragioneSociale: businessName,
    partitaIva: vatNumber,
    codiceFiscale: fiscalCode,
    email,
    telefono: phone,
    indirizzoVia: custAddresses.billing.address_line,
    indirizzoCap: custAddresses.billing.address_postal_code,
    indirizzoComune: custAddresses.billing.address_city,
    indirizzoProvincia: custAddresses.billing.address_province,
    indirizzoNazione: custAddresses.billing.address_country || "IT",
  };
  // Nome, email, P.IVA e CF hanno già i loro controlli qui sopra: qui i campi del tipo.
  const erroriFiscali = problemiClienteFiscale(formFiscale);
  const erroreFiscaleBloccante = erroriFiscali.codiceFiscale && isPa
    ? erroriFiscali.codiceFiscale
    : Object.entries(erroriFiscali).find(([k]) =>
        ["pec", "codiceDestinatario", "emailAmministrazione", "codiceIpa", "ufficioCodice"].includes(k))?.[1] ?? null;

  const canSubmit =
    canCreate && !showSuccessDialog &&
    (isBusiness ? businessName.trim().length > 0 : (firstName.trim().length > 0 && lastName.trim().length > 0)) &&
    (!shouldRequireEmail || email.trim().length > 0) &&
    !emailError &&
    !phoneError &&
    !vatError &&
    !fiscalCodeError &&
    !erroreFiscaleBloccante &&
    !!effectiveCompany?.id &&
    !isSubmitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || pendingRef.current || createdRef.current) return;

    if (isBusiness) {
      if (!businessName.trim()) {
        toast({ title: tr("Campo obbligatorio"), description: tr("Inserisci la ragione sociale."), variant: "destructive" });
        return;
      }
    } else {
      if (!firstName.trim()) {
        toast({ title: tr("Campo obbligatorio"), description: tr("Inserisci il nome del cliente."), variant: "destructive" });
        return;
      }
      if (!lastName.trim()) {
        toast({ title: tr("Campo obbligatorio"), description: tr("Inserisci il cognome del cliente."), variant: "destructive" });
        return;
      }
    }
    const shouldCreatePortal = companyPortalEnabled && createPortalAccount;
    if (shouldCreatePortal && !email.trim()) {
      toast({ title: tr("Campo obbligatorio"), description: tr("Inserisci l'email per creare l'accesso al portale."), variant: "destructive" });
      return;
    }
    if (emailError) {
      toast({ title: tr("Email non valida"), description: emailError, variant: "destructive" });
      return;
    }
    if (phoneError) {
      toast({ title: tr("Telefono non valido"), description: phoneError, variant: "destructive" });
      return;
    }
    if (vatError) {
      toast({ title: tr("Partita IVA non valida"), description: vatError, variant: "destructive" });
      return;
    }
    if (fiscalCodeError) {
      toast({ title: tr("Codice fiscale non valido"), description: fiscalCodeError, variant: "destructive" });
      return;
    }
    if (erroreFiscaleBloccante) {
      toast({ title: tr("Dati per la fattura da correggere"), description: erroreFiscaleBloccante, variant: "destructive" });
      return;
    }
    if (simili.length > 0 && !confermaValida) {
      // Non si blocca: si chiede di guardare l'avviso e riconfermare.
      setFirmaConfermata(firmaSimili);
      toast({
        title: simili.length === 1 ? tr("Sembra un cliente già in anagrafica") : tr("Sembrano clienti già in anagrafica"),
        description: tr("Controlla l'avviso: se è davvero un altro cliente premi di nuovo «Crea comunque»."),
        variant: "destructive",
      });
      return;
    }
    if (!effectiveCompany?.id) {
      toast({ title: tr("Errore"), description: tr("Azienda non trovata."), variant: "destructive" });
      return;
    }

    pendingRef.current = true;
    setIsSubmitting(true);

    try {
      const cleanPhone = phone.replace(PHONE_CLEAN_REGEX, "").replace(/\s+/g, " ").trim() || null;

      const { data, error } = await supabase.functions.invoke("create-customer", {
        body: {
          is_business: isBusiness,
          business_name: isBusiness ? businessName.trim() : null,
          // Categoria cliente: "appaltatore" solo se Modulo Appaltatori attivo
          // (server è permissivo: default 'privato' se valore non valido).
          customer_type: customerType,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim().toLowerCase() || null,
          phone: cleanPhone,
          company_id: effectiveCompany.id,
          fiscal_code: fiscalCode.trim() || null,
          vat_number: vatNumber.trim().toUpperCase().replace(/^IT/, "") || null,
          // Indirizzo fatturazione (via/città/CAP/provincia + coordinate)
          ...billingToProfileFields(custAddresses.billing),
          // Indirizzo cantiere (site_*)
          ...siteToProfileFields(custAddresses.site),
          notes: notes.trim() || null,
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
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? "Errore");
      }
      if (!data) throw new Error("Risposta non valida dal server.");
      if (data.error) throw new Error(data.error);

      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });

      const newCustomerId = data?.customer?.id ?? data?.customer_id ?? data?.user_id;

      // Un cliente che fattura ha sempre la sua anagrafica fiscale, collegata.
      if (newCustomerId) {
        try {
          // aggiornaProfilo: il server sposta un CF di 11 cifre nella P.IVA (regola per le società): per un ente è sbagliato.
          await salvaClienteFiscale({ clienteId: newCustomerId, form: formFiscale, conUfficio: isPa, aggiornaProfilo: true, soloCompilati: true });
        } catch (fiscErr) {
          logger.error("Anagrafica fiscale non creata:", fiscErr);
          toast({
            title: tr("Cliente creato, dati per la fattura non salvati"),
            description: `${messaggioErrore(fiscErr)}. Completali dalla scheda cliente.`,
            variant: "destructive",
          });
        }
      }
      if (selectedDocumentCount > 0) {
        if (!newCustomerId) {
          toast({
            title: tr("Cliente creato, documenti non caricati"),
            description: tr("Il server non ha restituito l'ID cliente. Carica i documenti dalla scheda cliente."),
            variant: "destructive",
          });
        } else {
          try {
            await uploadCustomerDocuments(newCustomerId);
            toast({
              title: tr("Documenti cliente caricati"),
              description: tr("{n} file salvati sul cliente: li trovi anche nei documenti delle sue commesse.", { n: selectedDocumentCount }),
            });
          } catch (uploadError) {
            logger.error("Customer documents upload error:", uploadError);
            toast({
              title: tr("Cliente creato, documenti non caricati"),
              description: uploadError instanceof Error ? uploadError.message : tr("Carica i documenti dalla scheda cliente."),
              variant: "destructive",
            });
          }
        }
      }

      setGeneratedPassword(data.password ?? null);
      setPortalWasCreated(!!data.portal_account_created);
      setEmailWasSent(!!data.welcome_email_sent);
      createdRef.current = true;
      setCreatedId(newCustomerId ?? null);
      setShowSuccessDialog(true);
    } catch (e) {
      logger.error("Create customer error:", e);
      toast({
        title: tr("Errore"),
        description: e instanceof Error ? e.message : tr("Si è verificato un errore durante la creazione del cliente."),
        variant: "destructive",
      });
    } finally {
      pendingRef.current = false;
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
      toast({ title: tr("Errore"), description: tr("Impossibile copiare la password."), variant: "destructive" });
    }
  };

  const handleDialogClose = () => {
    setShowSuccessDialog(false);
    navigate("/azienda/clienti");
  };

  const tornaIndietro = () => { if (!pendingRef.current && !createdRef.current) { if (haPaginaPrima()) navigate(-1); else navigate("/azienda/clienti", { replace: true }); } };

  const essenziale = (id: string, etichetta: string, valore: string, cambia: (v: string) => void, opz: {
    errore?: string | null; placeholder?: string; type?: string; autoComplete?: string; maxLength?: number; required?: boolean; inputMode?: "numeric"; largo?: boolean; mezzo?: boolean;
  } = {}) => (
    <div className={`min-w-0 space-y-1 ${opz.largo ? "col-span-2" : opz.mezzo ? "" : "max-sm:col-span-2"}`}>
      <Label htmlFor={id} className="text-xs">{etichetta}</Label>
      <Input
        id={id}
        className="h-9 max-md:h-12 max-md:text-base"
        type={opz.type ?? "text"}
        value={valore}
        onChange={(e) => cambia(e.target.value)}
        placeholder={opz.placeholder}
        autoComplete={opz.autoComplete}
        maxLength={opz.maxLength}
        required={opz.required}
        inputMode={opz.inputMode}
        aria-invalid={!!opz.errore}
        aria-describedby={opz.errore ? `${id}-nota` : undefined}
      />
      {opz.errore && <p id={`${id}-nota`} className="text-xs text-destructive">{opz.errore}</p>}
    </div>
  );

  const erroreCfEnte = isPa && fiscalCode.trim() ? erroriFiscali.codiceFiscale : null;
  const erroriScritti = Object.fromEntries(Object.entries(erroriFiscali).filter(([k, val]) => {
    const scritto = (formFiscale as unknown as Record<string, unknown>)[k];
    return typeof scritto === "string" && scritto.trim() !== "" && !!val;
  }));
  const erroreFatturazione = ["pec", "codiceDestinatario", "emailAmministrazione", "codiceIpa", "ufficioCodice"].map((k) => erroriScritti[k]).find(Boolean) ?? null;
  // Un pulsante spento dice perché (docs/stile-area-azienda.md).
  const cosaManca = isBusiness && !businessName.trim() ? (isPa ? tr("Scrivi la denominazione dell'ente") : tr("Scrivi la ragione sociale"))
    : !isBusiness && (!firstName.trim() || !lastName.trim()) ? tr("Scrivi nome e cognome")
    : isPa && !fiscalCode.trim() ? tr("Scrivi il codice fiscale dell'ente")
    : shouldRequireEmail && !email.trim() ? tr("Per il portale serve l'email")
    : emailError || phoneError || vatError || fiscalCodeError || erroreFiscaleBloccante ? tr("Correggi i campi in rosso")
    : null;
  const riassuntoIndirizzo = (a: CustomerAddresses["billing"]) => [a.address_line, a.address_city].filter(Boolean).join(", ") || a.formatted_address || "";
  const indirizzi = riassuntoIndirizzo(custAddresses.billing) || riassuntoIndirizzo(custAddresses.site);
  const datiFatturazione = [extraFiscali.pec, extraFiscali.codiceDestinatario, extraFiscali.ufficioCodice].filter(Boolean).join(" · ");
  const titolo = isAppaltatore ? tr("Nuovo committente") : tr("Nuovo cliente");

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      {telefono ? (
        <TestataScheda titolo={titolo} indietro={{ etichetta: tr("Torna indietro"), disabled: isSubmitting || showSuccessDialog, onClick: tornaIndietro }} />
      ) : (
        <header className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" disabled={isSubmitting || showSuccessDialog} onClick={tornaIndietro} aria-label={tr("Torna indietro")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-xl font-bold leading-tight tracking-tight">{titolo}</h1>
          <p className="min-w-0 truncate text-xs text-muted-foreground">{tr("Bastano il nome e un recapito: il resto si completa anche dopo.")}</p>
        </header>
      )}

      {permissions.solaLettura && (
        <Alert><AlertDescription>{tr("La modalità sola lettura non consente di creare clienti.")}</AlertDescription></Alert>
      )}
      <form onSubmit={handleSubmit}>
        <fieldset disabled={isSubmitting || showSuccessDialog} className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          {/* Quello che serve per crearlo */}
          <div className="min-w-0 space-y-3 rounded-xl border bg-card p-4 max-md:p-3">
            <div className="space-y-2">
              {appaltatoreEnabled && (
                <Tabs value={customerType} onValueChange={(v) => setCustomerType(v as "privato" | "appaltatore")}>
                  <TabsList className="grid w-full grid-cols-2" aria-label={tr("Cliente o committente")}>
                    <TabsTrigger value="privato" className="text-xs sm:text-sm">{tr("Cliente")}</TabsTrigger>
                    <TabsTrigger value="appaltatore" className="text-xs sm:text-sm">{tr("Committente")}</TabsTrigger>
                  </TabsList>
                </Tabs>
              )}
              {!isAppaltatore ? <SceltaTipoCliente value={tipoFiscale} onChange={setTipoFiscale} /> : (
                <p className="self-center text-xs text-muted-foreground">
                  {tr("Impresa che ti passa lavori in appalto: ha un contratto e un listino suoi. Solo dati aziendali.")}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              {isBusiness ? (
                <>
                  {essenziale("businessName", isPa ? tr("Denominazione dell'ente *") : tr("Ragione sociale *"), businessName, setBusinessName,
                    { placeholder: isPa ? tr("Es. Comune di Bologna") : tr("Es. Rossi Costruzioni S.r.l."), maxLength: 200, required: true, largo: true, autoComplete: "organization" })}
                  {isPa && essenziale("fiscalCode", tr("Codice fiscale dell'ente *"), fiscalCode, (v) => setFiscalCode(v.toUpperCase()),
                    { placeholder: "80012345678", maxLength: 16, errore: fiscalCodeError ?? erroreCfEnte })}
                  {essenziale("vatNumber", isPa ? tr("Partita IVA (facoltativa)") : tr("Partita IVA"), vatNumber, (v) => setVatNumber(v.toUpperCase()),
                    { placeholder: "01234567890", maxLength: 13, inputMode: "numeric", errore: vatError })}
                  {!isPa && essenziale("fiscalCode", tr("Codice fiscale (se diverso dalla P.IVA)"), fiscalCode, (v) => setFiscalCode(v.toUpperCase()),
                    { maxLength: 16, errore: fiscalCodeError })}
                </>
              ) : (
                <>
                  {essenziale("firstName", tr("Nome *"), firstName, setFirstName, { placeholder: "Mario", mezzo: true, autoComplete: "given-name", required: true })}
                  {essenziale("lastName", tr("Cognome *"), lastName, setLastName, { placeholder: "Rossi", mezzo: true, autoComplete: "family-name", required: true })}
                </>
              )}
              {essenziale("phone", tr("Telefono"), phone, setPhone, { type: "tel", placeholder: "+39 333 1234567", autoComplete: "tel", errore: phoneError })}
              {essenziale("email", `Email${shouldRequireEmail ? " *" : ""}`, email, setEmail,
                { type: "email", placeholder: isBusiness ? "info@azienda.it" : "mario.rossi@email.com", autoComplete: "email", required: shouldRequireEmail, errore: emailError })}
              {isBusiness ? (
                <>
                  {essenziale("firstName", tr("Nome referente"), firstName, setFirstName, { placeholder: tr("Opzionale"), mezzo: true, autoComplete: "given-name" })}
                  {essenziale("lastName", tr("Cognome referente"), lastName, setLastName, { placeholder: tr("Opzionale"), mezzo: true, autoComplete: "family-name" })}
                </>
              ) : essenziale("fiscalCode", tr("Codice fiscale (serve per fatturare)"), fiscalCode, (v) => setFiscalCode(v.toUpperCase()),
                { placeholder: "RSSMRA80A01H501U", maxLength: 16, errore: fiscalCodeError })}
            </div>

            <AvvisoClienteEsistente
              simili={simili.slice(0, 4).map(({ cliente, motivi }) => ({ cliente, motivo: descriviMotivi(motivi, tr) }))}
              azione={(cliente) => (
                <Button asChild variant="outline" size="sm" className={`${BOTTONE_SECONDARIO} max-md:h-11`}>
                  <a href={`/azienda/clienti/${cliente.id}`} target="_blank" rel="noreferrer">{tr("Apri la scheda")}</a>
                </Button>
              )}
            />
          </div>

          {/* Quello che si può aggiungere anche dopo: una riga per voce */}
          <div className="min-w-0 overflow-hidden rounded-xl border bg-card">
            <SezioneFacoltativa icona={MapPin} titolo={tr("Indirizzi")} inizioAperta={ampio}
              riassunto={indirizzi || tr("Fatturazione e cantiere")} compilata={!!indirizzi}>
              <CustomerAddressFields value={custAddresses} onChange={setCustAddresses} />
            </SezioneFacoltativa>
            {isBusiness && (
              <SezioneFacoltativa icona={Receipt} titolo={tr("Fattura elettronica")} errore={erroreFatturazione}
                riassunto={datiFatturazione || (isPa ? tr("Codice ufficio, IPA, split payment") : tr("PEC e codice destinatario"))} compilata={!!datiFatturazione}>
                {isPa && <p className="mb-3 text-xs text-muted-foreground">{tr("Ente pubblico: la fattura elettronica va al codice univoco dell'ufficio (FPA12).")}</p>}
                <CampiClienteFiscale
                  soloExtra
                  conUfficio={isPa}
                  value={formFiscale}
                  onChange={(v) =>
                    setExtraFiscali({
                      pec: v.pec,
                      codiceDestinatario: v.codiceDestinatario,
                      referenteAmministrativo: v.referenteAmministrativo,
                      emailAmministrazione: v.emailAmministrazione,
                      codiceIpa: v.codiceIpa,
                      split: v.split,
                      ufficioCodice: v.ufficioCodice,
                      ufficioDescrizione: v.ufficioDescrizione,
                    })
                  }
                  errori={erroriScritti}
                />
              </SezioneFacoltativa>
            )}
            <SezioneFacoltativa icona={FileCheck2} titolo={tr("Documenti personali")} compilata={selectedDocumentCount > 0}
              riassunto={selectedDocumentCount ? tr("{n} file", { n: selectedDocumentCount }) : tr("nessuno")}>
              <p className="mb-2 text-xs text-muted-foreground">
                {tr("Carta d'identità e codice fiscale, anche più file. Compaiono anche nei documenti delle commesse del cliente. Il contratto si carica nella commessa.")}
              </p>
              <DocumentiClienteInput value={customerDocuments} onChange={setCustomerDocuments} idPrefisso="customer-doc" compatto />
            </SezioneFacoltativa>
            <SezioneFacoltativa icona={StickyNote} titolo={tr("Note interne")} riassunto={notes.trim() || tr("Le vede solo il tuo team")} compilata={!!notes.trim()}>
              <Textarea
                id="notes"
                aria-label={tr("Note interne")}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={tr("Preferenze, note di lavorazione, referenze...")}
                rows={3}
                maxLength={500}
              />
              <p className="mt-1 text-right text-xs text-muted-foreground">{notes.length}/500</p>
            </SezioneFacoltativa>
            {companyPortalEnabled ? (
              <div className="space-y-2 px-4 py-2.5">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck aria-hidden="true" className={`h-4 w-4 shrink-0 ${createPortalAccount ? "text-emerald-600" : "text-muted-foreground"}`} />
                  <Label htmlFor="toggle-portal" className="min-w-0 flex-1 text-sm font-semibold">
                    {tr("Crea account portale")}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {createPortalAccount ? tr("Il cliente potrà accedere con email e password.") : tr("Solo anagrafica: nessuna password e nessuna email.")}
                    </span>
                  </Label>
                  <Switch id="toggle-portal" checked={createPortalAccount} onCheckedChange={setCreatePortalAccount} />
                </div>
                {createPortalAccount && (
                  <div className="flex items-center gap-2.5 pl-6">
                    <Label htmlFor="toggle-welcome" className="min-w-0 flex-1 text-sm">
                      {tr("Invia email di benvenuto")}
                      <span className="block text-xs font-normal text-muted-foreground">{tr("Invia email con credenziali (consuma 1 credito).")}</span>
                    </Label>
                    <Switch id="toggle-welcome" checked={sendWelcomeEmail} onCheckedChange={setSendWelcomeEmail} />
                  </div>
                )}
              </div>
            ) : (
              <p className="flex items-center gap-2.5 px-4 py-2.5 text-xs text-muted-foreground">
                <ShieldOff aria-hidden="true" className="h-4 w-4 shrink-0" />
                {tr("Portale clienti disattivato nelle impostazioni: si crea solo l'anagrafica.")}
              </p>
            )}
          </div>

          {/* Il piede resta in vista; da telefono chiude il modulo, senza coprire i campi */}
          <div className="flex min-w-0 items-center gap-2 rounded-xl border bg-card p-2 pl-4 max-md:flex-wrap max-md:p-3 max-md:[&>button]:h-12 max-md:[&>button]:flex-1 max-md:[&>button]:text-base max-md:[&>p]:basis-full max-md:[&>p]:text-[13px] max-md:[&>p:empty]:hidden md:sticky md:bottom-3 md:z-10 lg:col-span-2">
            <p role="status" className={`min-w-0 flex-1 text-xs ${simili.length > 0 && !cosaManca ? "font-semibold text-orange-800 dark:text-orange-300" : "text-muted-foreground"}`}>
              {isSubmitting ? null : cosaManca ?? (simili.length > 0 ? tr("Sembra già in anagrafica") : null)}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => navigate("/azienda/clienti")} disabled={isSubmitting}>
              {tr("Annulla")}
            </Button>
            <Button type="submit" size="sm" disabled={!canSubmit}>
              {isSubmitting ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />{tr("Creazione...")}</>
                : simili.length > 0 ? tr("Crea comunque")
                : isAppaltatore ? tr("Crea committente") : tr("Crea cliente")}
            </Button>
          </div>
        </fieldset>
      </form>

      {/* Success Dialog */}
      <Dialog open={showSuccessDialog} onOpenChange={(open) => !open && handleDialogClose()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Check className="h-5 w-5 text-emerald-500" />
              {tr("Cliente creato con successo")}
            </DialogTitle>
            <DialogDescription>
              <strong>{isBusiness ? businessName : `${firstName} ${lastName}`.trim()}</strong> {tr("è stato aggiunto all'anagrafica.")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {portalWasCreated && generatedPassword ? (
              <>
                {emailWasSent ? (
                  <Alert>
                    <Mail className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      {tr("L'email di benvenuto con le credenziali è stata inviata a")} <strong>{email}</strong>{tr(". Puoi comunque copiare la password qui sotto per comodità.")}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <Alert variant="default" className="border-orange-300 bg-orange-50/60 dark:bg-orange-500/10">
                    <AlertDescription className="text-xs">
                      {tr("Nessuna email inviata. Comunica tu la password al cliente in modo sicuro.")}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input value={email} readOnly className="bg-muted" />
                </div>

                <div className="space-y-2">
                  <Label>{tr("Password generata")}</Label>
                  <div className="flex gap-2">
                    <Input value={generatedPassword} readOnly className="bg-muted font-mono break-all" />
                    <Button type="button" variant="outline" size="icon" onClick={copyPassword} aria-label={tr("Copia password")}>
                      {passwordCopied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Conserva questa password: non sarà più visibile dopo la chiusura.")}
                  </p>
                </div>
              </>
            ) : (
              <Alert>
                <ShieldOff className="h-4 w-4" />
                <AlertDescription className="text-xs">
                  {tr("Cliente creato solo in anagrafica: nessun account portale, nessuna password da comunicare.")}
                </AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={handleDialogClose}>{tr("Chiudi e torna alla lista")}</Button>
            {createdId && <Button onClick={() => navigate(`/azienda/clienti/${createdId}`)}>{tr("Apri la scheda")}</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
