import { haPaginaPrima } from "@/lib/ui/indietro";
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useState, useMemo, useEffect, useRef } from "react";
import { logger } from "@/utils/logger";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft, UserPlus, Copy, Check, ShieldCheck, ShieldOff, Mail, Phone, MapPin,
  CreditCard, HardHat, FileText, Loader2, Building2, User as UserIcon,
  FileCheck2, FileWarning,
} from "lucide-react";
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
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useAppaltatoreModuleEnabled } from "@/hooks/useAppaltatoreModule";
import { validatePartitaIva, validateCodiceFiscale } from "@/lib/italianFiscalValidation";
import { useClientiSimili } from "@/hooks/useClientiSimili";
import { descriviMotivi, nomeCliente } from "@/lib/clienti/duplicati";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { CampiClienteFiscale, SceltaTipoCliente } from "@/components/clients/CampiClienteFiscale";
import { etichettaTipoCliente, problemiClienteFiscale, type ClienteFiscaleForm, type TipoClienteFiscale } from "@/lib/clienti/clienteFiscale";
import { salvaClienteFiscale } from "@/lib/clienti/salvaClienteFiscale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// Regex client-side (resta comunque validato server-side)
const PHONE_CLEAN_REGEX = /[\u200B-\u200D\uFEFF]/g; // caratteri invisibili
const PHONE_ALLOWED = /^[0-9+\-\s().]+$/;

export default function CreateCustomer() {
  const tr = useT();
  const telefono = useIsMobile();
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
  // Duplicati: si avvisa e si chiede conferma, non si blocca. Le omonimie
  // esistono e due aziende possono davvero condividere un centralino.
  const [duplicatiAccettati, setDuplicatiAccettati] = useState(false);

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
  });

  // Se cambiano i dati su cui si è riconosciuto il duplicato, la conferma già
  // data non vale più: altrimenti basterebbe confermare una volta e poi
  // riscrivere la P.IVA per far passare qualsiasi cosa.
  const firmaSimili = simili.map((x) => x.cliente.id).join("|");
  const [firmaConfermata, setFirmaConfermata] = useState("");
  const confermaValida = duplicatiAccettati && firmaConfermata === firmaSimili;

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
      setDuplicatiAccettati(true);
      setFirmaConfermata(firmaSimili);
      toast({
        title: simili.length === 1 ? tr("Sembra un cliente già in anagrafica") : tr("Sembrano clienti già in anagrafica"),
        description: tr("Controlla l'avviso qui sopra. Premi di nuovo \"Crea cliente\" per inserirlo comunque."),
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
          await salvaClienteFiscale({ clienteId: newCustomerId, form: formFiscale, conUfficio: isPa, aggiornaProfilo: true });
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

  return (
    <div className="space-y-6 max-md:space-y-3">
      {/* Header con pattern h-10 w-10 bg-primary/10 */}
      {telefono ? (
        <TestataScheda titolo={tr("Nuovo Cliente")} indietro={{ etichetta: tr("Torna indietro"), disabled: isSubmitting || showSuccessDialog, onClick: tornaIndietro }} />
      ) : (
      <div className="flex items-start gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="hidden md:inline-flex shrink-0"
          disabled={isSubmitting || showSuccessDialog}
          onClick={tornaIndietro}
          aria-label={tr("Torna indietro")}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
          <UserPlus className="h-5 w-5 text-primary" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-tight sm:text-2xl">{tr("Nuovo Cliente")}</h1>
          <p className="hidden text-sm text-muted-foreground sm:block">
            {tr("Crea un nuovo cliente in anagrafica. L'accesso al portale privato è opzionale.")}
          </p>
        </div>
      </div>
      )}

      {permissions.solaLettura && (
        <Alert><AlertDescription>{tr("La modalità sola lettura non consente di creare clienti.")}</AlertDescription></Alert>
      )}
      <form onSubmit={handleSubmit}>
        <fieldset disabled={isSubmitting || showSuccessDialog} className="min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Colonna principale */}
          <div className="lg:col-span-8 space-y-6">
            {/* Dati anagrafici */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  {tr("Dati anagrafici")}
                </CardTitle>
                <CardDescription className="hidden sm:block">{tr("Informazioni di contatto del cliente")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Categoria cliente — visibile solo se Modulo Appaltatori attivo */}
                {appaltatoreEnabled && (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide flex items-center gap-2">
                      {tr("Cliente o committente")}
                      <Badge variant="outline" className="text-[9px] uppercase tracking-wider">
                        {tr("Modulo Appaltatori")}
                      </Badge>
                    </Label>
                    <Tabs
                      value={customerType}
                      onValueChange={(v) => setCustomerType(v as "privato" | "appaltatore")}
                    >
                      <TabsList className="grid grid-cols-2 w-full">
                        <TabsTrigger value="privato">
                          <UserIcon className="h-3.5 w-3.5 mr-1.5" />
                          {tr("Cliente")}
                        </TabsTrigger>
                        <TabsTrigger value="appaltatore">
                          <HardHat className="h-3.5 w-3.5 mr-1.5" />
                          {tr("Committente")}
                        </TabsTrigger>
                      </TabsList>
                    </Tabs>
                    <p className="text-[11px] text-muted-foreground">
                      {isAppaltatore
                        ? tr("Impresa che ti passa lavori in appalto: ha un contratto e un listino suoi. Solo dati aziendali.")
                        : tr("Cliente finale per fornitura+posa (default, comportamento standard).")}
                    </p>
                  </div>
                )}

                {/* Tipo cliente Privato / Azienda / PA — nascosto se Appaltatore (forzato a azienda) */}
                {!isAppaltatore && (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">{tr("Tipo cliente")}</Label>
                    <SceltaTipoCliente value={tipoFiscale} onChange={setTipoFiscale} />
                    {isPa && (
                      <p className="text-[11px] text-muted-foreground">
                        {tr("Ente pubblico: la fattura elettronica va al codice univoco dell'ufficio (FPA12).")}
                      </p>
                    )}
                  </div>
                )}

                {/* Ragione sociale (solo azienda) */}
                {isBusiness && (
                  <div className="space-y-2">
                    <Label htmlFor="businessName" className="flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5" />
                      {isPa ? tr("Denominazione dell'ente *") : tr("Ragione sociale *")}
                    </Label>
                    <Input
                      id="businessName"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder={isPa ? tr("Es. Comune di Bologna") : tr("Es. Rossi Costruzioni S.r.l.")}
                      maxLength={200}
                      required
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="firstName">
                      {isBusiness ? tr("Nome referente") : tr("Nome *")}
                    </Label>
                    <Input
                      id="firstName"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder={isBusiness ? tr("Opzionale") : "Mario"}
                      autoComplete="given-name"
                      required={!isBusiness}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="lastName">
                      {isBusiness ? tr("Cognome referente") : tr("Cognome *")}
                    </Label>
                    <Input
                      id="lastName"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder={isBusiness ? tr("Opzionale") : "Rossi"}
                      autoComplete="family-name"
                      required={!isBusiness}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="email" className="flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5" />
                    Email {shouldRequireEmail ? "*" : ""}
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={isBusiness ? "info@azienda.it" : "mario.rossi@email.com"}
                    autoComplete="email"
                    required={shouldRequireEmail}
                    aria-invalid={!!emailError}
                  />
                  {!shouldRequireEmail && (
                    <p className="text-xs text-muted-foreground">
                      {tr("Opzionale se crei solo l'anagrafica. Diventa obbligatoria se abiliti il portale clienti.")}
                    </p>
                  )}
                  {emailError && <p className="text-xs text-destructive">{emailError}</p>}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="phone" className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5" />
                    {tr("Telefono")}
                  </Label>
                  <Input
                    id="phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+39 333 1234567"
                    autoComplete="tel"
                    aria-invalid={!!phoneError}
                  />
                  {phoneError && <p className="text-xs text-destructive">{phoneError}</p>}
                </div>

                {isBusiness && (
                  <div className="space-y-2">
                    <Label htmlFor="vatNumber" className="flex items-center gap-1.5">
                      <CreditCard className="h-3.5 w-3.5" />
                      {isPa ? tr("Partita IVA (facoltativa)") : tr("Partita IVA")}
                    </Label>
                    <Input
                      id="vatNumber"
                      value={vatNumber}
                      onChange={(e) => setVatNumber(e.target.value.toUpperCase())}
                      placeholder="01234567890"
                      maxLength={13}
                      inputMode="numeric"
                      aria-invalid={!!vatError}
                    />
                    {vatError && <p className="text-xs text-destructive">{vatError}</p>}
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="fiscalCode" className="flex items-center gap-1.5">
                    <CreditCard className="h-3.5 w-3.5" />
                    {isPa ? tr("Codice fiscale dell'ente *") : isBusiness ? tr("Codice fiscale (se diverso dalla P.IVA)") : tr("Codice Fiscale")}
                  </Label>
                  <Input
                    id="fiscalCode"
                    value={fiscalCode}
                    onChange={(e) => setFiscalCode(e.target.value.toUpperCase())}
                    placeholder={isBusiness ? "01234567890" : "RSSMRA80A01H501U"}
                    maxLength={16}
                    aria-invalid={!!fiscalCodeError}
                  />
                  {fiscalCodeError && <p className="text-xs text-destructive">{fiscalCodeError}</p>}
                  {!fiscalCodeError && isPa && erroriFiscali.codiceFiscale && fiscalCode.trim() && (
                    <p className="text-xs text-destructive">{erroriFiscali.codiceFiscale}</p>
                  )}
                </div>

                {isBusiness && (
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
                    errori={Object.fromEntries(
                      Object.entries(erroriFiscali).filter(([k, val]) => {
                        const scritto = (formFiscale as unknown as Record<string, unknown>)[k];
                        return typeof scritto === "string" && scritto.trim() !== "" && !!val;
                      }),
                    )}
                  />
                )}
              </CardContent>
            </Card>

            {/* Documenti personali del cliente */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileCheck2 className="h-4 w-4 text-emerald-500" />
                  {tr("Documenti personali")}
                  <span className="text-sm font-normal text-muted-foreground">{tr("(facoltativi)")}</span>
                </CardTitle>
                <CardDescription>
                  {tr("Carta d'identità, codice fiscale e altri documenti della persona, anche più file per tipo. Compaiono anche nei documenti di ogni commessa del cliente. Il contratto si carica nella commessa.")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <DocumentiClienteInput value={customerDocuments} onChange={setCustomerDocuments} idPrefisso="customer-doc" />
              </CardContent>
            </Card>

            {/* Indirizzi */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-blue-500" />
                  {tr("Indirizzi")}
                </CardTitle>
                <CardDescription className="hidden sm:block">
                  {isBusiness ? tr("Sede legale e indirizzo del cantiere") : tr("Residenza e indirizzo del cantiere")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {/* Ricerca indirizzo con autocompletamento (via/città/CAP/provincia)
                    per fatturazione e cantiere. Stesso componente del dialog inline. */}
                <CustomerAddressFields value={custAddresses} onChange={setCustAddresses} />
              </CardContent>
            </Card>

            {/* Note */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileText className="h-4 w-4 text-amber-500" />
                  {tr("Note interne")}
                </CardTitle>
                <CardDescription className="hidden sm:block">{tr("Informazioni aggiuntive visibili solo al tuo team")}</CardDescription>
              </CardHeader>
              <CardContent>
                <Textarea
                  id="notes"
                  aria-label={tr("Note interne")}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={tr("Preferenze, note di lavorazione, referenze...")}
                  rows={4}
                  maxLength={500}
                />
                <p className="text-xs text-muted-foreground mt-1">{notes.length}/500</p>
              </CardContent>
            </Card>
          </div>

          {/* Colonna laterale — Portale / Riepilogo (sticky su desktop) */}
          <div className="lg:col-span-4 space-y-6 lg:sticky lg:top-6 lg:self-start">
            {/* Riepilogo live */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  {tr("Riepilogo")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-muted-foreground shrink-0">{tr("Tipo")}</span>
                  <span className="font-medium text-right">
                    {isAppaltatore
                      ? tr("Committente")
                      : etichettaTipoCliente(tipoFiscale)}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-muted-foreground shrink-0">{tr("Nominativo")}</span>
                  <span className="font-medium text-right truncate">
                    {isBusiness
                      ? (businessName.trim() || <em className="text-muted-foreground font-normal">—</em>)
                      : ((`${firstName} ${lastName}`).trim() || <em className="text-muted-foreground font-normal">—</em>)}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-muted-foreground shrink-0">Email</span>
                  <span className="font-medium text-right truncate max-w-[60%]">
                    {email.trim() || <em className="text-muted-foreground font-normal">—</em>}
                  </span>
                </div>
                {phone.trim() && (
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-muted-foreground shrink-0">{tr("Telefono")}</span>
                    <span className="font-medium text-right truncate">{phone.trim()}</span>
                  </div>
                )}
                {isBusiness && vatNumber.trim() && (
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-muted-foreground shrink-0">P.IVA</span>
                    <span className="font-medium text-right truncate font-mono text-[11px]">{vatNumber.trim()}</span>
                  </div>
                )}
                {fiscalCode.trim() && (
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-muted-foreground shrink-0">CF</span>
                    <span className="font-medium text-right truncate font-mono text-[11px]">{fiscalCode.trim()}</span>
                  </div>
                )}
                <Separator className="my-2" />
                <div className="flex items-start justify-between gap-3">
                  <span className="text-muted-foreground shrink-0">{tr("Documenti")}</span>
                  <span className="font-medium text-right">
                    {selectedDocumentCount === 0 ? tr("nessuno") : tr("{n} file", { n: selectedDocumentCount })}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card className={createPortalAccount && companyPortalEnabled ? "border-emerald-200 dark:border-emerald-500/40" : undefined}>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  {createPortalAccount && companyPortalEnabled ? (
                    <ShieldCheck className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <ShieldOff className="h-4 w-4 text-muted-foreground" />
                  )}
                  {tr("Accesso al portale")}
                </CardTitle>
                <CardDescription>
                  {companyPortalEnabled
                    ? tr("Genera credenziali di accesso al portale clienti")
                    : tr("Disattivato dal profilo aziendale")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!companyPortalEnabled ? (
                  <Alert>
                    <ShieldOff className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      {tr("L'area privata clienti è disattivata nelle impostazioni azienda. Il cliente verrà creato solo in anagrafica: non è possibile aprire o creare un accesso al portale finché il portale resta disattivato.")}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <Label htmlFor="toggle-portal" className="text-sm">
                          {tr("Crea account portale")}
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {tr("Il cliente potrà accedere con email e password.")}
                        </p>
                      </div>
                      <Switch
                        id="toggle-portal"
                        checked={createPortalAccount}
                        onCheckedChange={setCreatePortalAccount}
                      />
                    </div>

                    {createPortalAccount && (
                      <>
                        <Separator />
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <Label htmlFor="toggle-welcome" className="text-sm">
                              {tr("Invia email di benvenuto")}
                            </Label>
                            <p className="text-xs text-muted-foreground">
                              {tr("Invia email con credenziali (consuma 1 credito).")}
                            </p>
                          </div>
                          <Switch
                            id="toggle-welcome"
                            checked={sendWelcomeEmail}
                            onCheckedChange={setSendWelcomeEmail}
                          />
                        </div>
                      </>
                    )}

                    {!createPortalAccount && (
                      <Alert variant="default" className="bg-muted/50">
                        <AlertDescription className="text-xs">
                          {tr("Il cliente sarà creato solo in anagrafica: nessuna password, nessuna email, nessun accesso al portale.")}
                        </AlertDescription>
                      </Alert>
                    )}
                  </>
                )}
              </CardContent>
            </Card>

            {/* Possibili duplicati: avviso, non blocco */}
            {simili.length > 0 && (
              <Alert variant="destructive" className="border-amber-300 bg-amber-50 text-amber-900 [&>svg]:text-amber-600">
                <FileWarning className="h-4 w-4" />
                <AlertDescription className="space-y-2">
                  <p className="text-sm font-medium">
                    {simili.length === 1
                      ? tr("In anagrafica c'è già un cliente che sembra questo.")
                      : tr("In anagrafica ci sono già {n} clienti che sembrano questo.", { n: simili.length })}
                  </p>
                  <ul className="space-y-1">
                    {simili.slice(0, 4).map(({ cliente, motivi }) => (
                      <li key={cliente.id} className="text-xs leading-5">
                        <a
                          href={`/azienda/clienti/${cliente.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium underline underline-offset-2"
                        >
                          {nomeCliente(cliente)}
                        </a>
                        <span className="text-amber-800"> — {descriviMotivi(motivi)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs">
                    {tr("Se è davvero un altro cliente, premi \"Crea cliente\" una seconda volta.")}
                  </p>
                </AlertDescription>
              </Alert>
            )}

            {/* Actions */}
            <Card>
              <CardContent className="pt-5 space-y-3">
                <Button type="submit" className="w-full" disabled={!canSubmit}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      {tr("Creazione...")}
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-4 w-4 mr-2" />
                      {tr("Crea cliente")}
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => navigate("/azienda/clienti")}
                  disabled={isSubmitting}
                >
                  {tr("Annulla")}
                </Button>
              </CardContent>
            </Card>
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
                  <Alert variant="default" className="border-amber-300 bg-amber-50/50 dark:bg-amber-900/10">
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
            <Button onClick={handleDialogClose}>{tr("Chiudi e torna alla lista")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
