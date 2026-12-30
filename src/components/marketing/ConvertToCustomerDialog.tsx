import { useEntityCustomFields } from "@/hooks/useEntityCustomFields";
import { compatibili, regole, valoriCompilati, verifica, vuoto, type Campo } from "@/lib/custom-fields/anagrafica";
import { CustomFieldInput } from "@/components/shared/CustomFieldInput";
import { refreshCrmContacts } from "@/lib/refreshCrmContacts";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { riempiCampi } from "@/lib/indirizzi/ricercaIndirizzi";
import { Loader2, UserCheck, AlertTriangle } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AvvisoClienteEsistente } from "@/components/clients/AvvisoClienteEsistente";
import { useClientiSimili } from "@/hooks/useClientiSimili";
import { descriviMotivi } from "@/lib/clienti/duplicati";

interface ConvertToCustomerDialogProps {
  campi?: Campo[]; valori?: Record<string,string>; pronti?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: {
    id: string;
    first_name: string;
    last_name: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    city: string | null;
    province: string | null;
    postal_code: string | null;
    fiscal_code: string | null;
    vat_number: string | null;
    company_name: string | null;
    // 2026-05-27: campi opzionali addizionali letti dal contatto
    // (se presenti nel record source) e copiati nel cliente.
    country?: string | null;
    site_address?: string | null;
    site_city?: string | null;
    site_postal_code?: string | null;
    site_province?: string | null;
  };
  companyId: string;
  onSuccess: (customerId: string) => void;
}

type Step = "form" | "loading" | "success";

export function ConvertToCustomerDialog({
  open, campi = [], valori = {}, pronti = true,
  onOpenChange,
  contact,
  companyId,
  onSuccess,
}: ConvertToCustomerDialogProps) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Portale clienti: se è spento il cliente nasce solo in anagrafica, senza
  // accesso né email (lo decide anche il server: questo serve a dirlo bene).
  const { effectiveCompany } = useAuth();
  const portaleAttivo = (effectiveCompany as { customer_portal_enabled?: boolean } | null)
    ?.customer_portal_enabled === true;

  // Pre-compila i campi dai dati del contatto marketing
  const [firstName, setFirstName] = useState(contact.first_name || "");
  const [lastName, setLastName] = useState(contact.last_name || "");
  const [email, setEmail] = useState(contact.email || "");
  const [phone, setPhone] = useState(contact.phone || "");

  // 2026-05-27: prima l'indirizzo veniva CONCATENATO in una stringa unica
  // ("Via Roma, Milano, (MI), 20100") → nella scheda cliente erano impossibili
  // i filtri per città/provincia perché tutto stava nel campo `address`.
  // Ora teniamo l'address come solo "via + civico" e copiamo separatamente
  // city/province/postal_code/country. Idem per indirizzo cantiere.
  const [address, setAddress] = useState(contact.address || "");
  const [city, setCity] = useState(contact.city || "");
  const [postalCode, setPostalCode] = useState(contact.postal_code || "");
  const [provinceState, setProvinceState] = useState(contact.province || "");
  const [country, setCountry] = useState(contact.country || "Italia");
  const [siteAddress] = useState(contact.site_address || "");
  const [siteCity] = useState(contact.site_city || "");
  const [sitePostalCode] = useState(contact.site_postal_code || "");
  const [siteProvinceState] = useState(contact.site_province || "");

  const [azienda, setAzienda] = useState(contact.company_name || "");
  const [fiscalCode, setFiscalCode] = useState(contact.fiscal_code || "");
  const [iva, setIva] = useState(contact.vat_number || "");
  const societa = !!azienda.trim();
  const [bozza, setBozza] = useState<Record<string, unknown>>({});
  const profilo = useEntityCustomFields("customer", open, "conversione");
  const destinazioni = (profilo.data ?? []).filter(c => regole(c).ambito !== "committente" && c.field_type !== "file")
    .map(c => ({...c, is_required: c.is_required || !!regole(c).conversione}));
  const mancanti = campi.filter(c => (c.is_required || regole(c).conversione) && vuoto(valori[c.id]));
  const copie = campi.filter(c => regole(c).destinazione && !vuoto(valori[c.id]));
  const anteprima: Record<string, unknown> = {};
  const origine = new Map<string,string>();
  let conflitto = "";
  for (const c of copie) {
    const d = destinazioni.find(x => x.id === regole(c).destinazione);
    if (!d || !compatibili(c, d) || origine.has(d.id)) {
      conflitto = "Controlla la destinazione del campo " + c.name + " nelle impostazioni.";
      break;
    }
    origine.set(d.id, c.name);
    anteprima[d.id] = valori[c.id];
  }
  const dati = {...anteprima, ...bozza};
  const lock = useRef(false);
  // company_name nelle note come riferimento (oltre che salvato in business_name)
  const [notes, setNotes] = useState(
    contact.company_name ? `Azienda: ${contact.company_name}` : "",
  );

  const [step, setStep] = useState<Step>("form");
  const [esito, setEsito] = useState("");
  const [createdCustomerId, setCreatedCustomerId] = useState("");
  // Il server si ferma solo sulla stessa email: telefono, nome, P.IVA e codice fiscale si guardano qui, come in «Nuovo cliente».
  const { simili } = useClientiSimili({
    companyId: open && step === "form" ? companyId : null,
    vatNumber: iva, fiscalCode, phone, email,
    nome: azienda.trim() || `${firstName} ${lastName}`,
  });
  const handleConvert = async () => {
    if (lock.current || !pronti || profilo.isError || profilo.isLoading || conflitto || mancanti.length) return;
    if ((portaleAttivo || email.trim()) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error(t("Inserisci un indirizzo email valido"));
      return;
    }
    if (!societa && (!firstName.trim() || !lastName.trim())) {
      toast.error(t("Indica nome e cognome oppure la ragione sociale"));
      return;
    }
    const problema = verifica(destinazioni, dati);
    if (problema) { toast.error(problema); return; }
    lock.current = true;
    setStep("loading");

    try {
      const { data, error } = await supabase.functions.invoke(
        "convert-contact-to-customer",
        {
          body: {
            contact_id: contact.id,
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            email: email.trim().toLowerCase(),
            phone: phone.trim() || null,
            address: address.trim() || null,
            campi_profilo: valoriCompilati(destinazioni, dati),
            vat_number: iva.trim() || null,
            fiscal_code: fiscalCode.trim() || null,
            notes: notes.trim() || null,
            company_id: companyId,
            // 2026-05-27: pass-through campi estesi → cliente nasce
            // con dati completi (no ridigitazione city/provincia/CAP/cantiere)
            is_business: societa || !!iva.trim(),
            business_name: azienda.trim() || null,
            city: city || null,
            postal_code: postalCode || null,
            province: provinceState || null,
            country: country || null,
            site_address: siteAddress || null,
            site_city: siteCity || null,
            site_postal_code: sitePostalCode || null,
            site_province: siteProvinceState || null,
          },
        },
      );

      if (error) {
        const risposta = await error.context?.json?.().catch((): null => null);
        throw new Error(risposta?.error || error.message);
      }
      if (!data?.customer_id || data.contact_updated !== true) throw new Error(data?.error || "Collegamento non confermato. Riprova.");
      void refreshCrmContacts(queryClient, companyId, contact.id);
      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      setEsito(data.already_linked ? t("Il cliente era già collegato. Nessun nuovo invito.") :
        !data.portal_account_created ? t("Cliente salvato in anagrafica senza accesso al portale.") :
        data.welcome_email_sent ? t("Invito al portale inviato.") : t("Accesso creato. Invio dell’invito non confermato."));
      setCreatedCustomerId(data.customer_id);
      setStep("success");
      onSuccess(data.customer_id);
    } catch (err: unknown) {
      lock.current = false;
      setStep("form");
      const message = err instanceof Error ? err.message : "Errore durante la conversione";
      toast.error(message);
    }
  };

  const handleGoToCustomer = () => {
    onOpenChange(false);
    navigate(`/azienda/clienti/${createdCustomerId}`);
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (step !== "loading") onOpenChange(v); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        {step === "success" ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-emerald-600" />
                {t("Cliente collegato")}
              </DialogTitle>
              <DialogDescription>{esito}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={handleGoToCustomer}>
                <UserCheck className="h-4 w-4 mr-2" />
                {t("Vai alla scheda cliente")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-emerald-600" />
                {t("Converti in Cliente")}
              </DialogTitle>
              <DialogDescription>
                {t("Verifica i dati prima di confermare.")}
                {portaleAttivo
                  ? ` ${t("Il cliente riceverà un'email per scegliere la password del portale.")}`
                  : ` ${t("Il portale clienti non è attivo: il cliente viene salvato solo in anagrafica, senza accesso e senza email.")}`}
              </DialogDescription>
            </DialogHeader>

            {/* Alert se email mancante */}
            {portaleAttivo && !contact.email && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                <p className="text-sm text-amber-700">
                  {t("Il contatto non ha un'email. Inseriscila per creare l'account.")}
                </p>
              </div>
            )}

            {simili.length > 0 && <AvvisoClienteEsistente
              simili={simili.slice(0, 4).map(({ cliente, motivi }) => ({ cliente, motivo: descriviMotivi(motivi, t) }))} />}

            <div className="space-y-3">
              <Label htmlFor="cc-azienda">Ragione sociale</Label>
              <Input id="cc-azienda" value={azienda} onChange={e => setAzienda(e.target.value)} />
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="cc-fn">{t(societa ? "Nome referente" : "Nome *")}</Label>
                  <Input
                    id="cc-fn"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cc-ln">{t(societa ? "Cognome referente" : "Cognome *")}</Label>
                  <Input
                    id="cc-ln"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="cc-email">
                  {t(portaleAttivo ? "Email *" : "Email")}{" "}
                  {portaleAttivo && !contact.email && (
                    <span className="text-amber-600">{t("(obbligatoria)")}</span>
                  )}
                </Label>
                <Input
                  id="cc-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cc-phone">{t("Telefono")}</Label>
                <Input
                  id="cc-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cc-addr">{t("Indirizzo")}</Label>
                <CampoIndirizzo
                  id="cc-addr"
                  value={address}
                  onChange={setAddress}
                  onScegli={(a) => riempiCampi(a, (campo, valore) =>
                    ({ via: setAddress, citta: setCity, cap: setPostalCode, provincia: setProvinceState })[campo](valore))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cc-cf">{t("Codice fiscale")}</Label>
                <Input
                  id="cc-cf"
                  value={fiscalCode}
                  onChange={(e) => setFiscalCode(e.target.value)}
                  maxLength={16}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cc-iva">Partita IVA</Label>
                <Input id="cc-iva" value={iva} onChange={e => setIva(e.target.value)} />
                <Label htmlFor="cc-paese">Paese</Label>
                <Input id="cc-paese" value={country} onChange={e => setCountry(e.target.value)} />
                <Label htmlFor="cc-notes">{t("Note")}</Label>
                <Textarea
                  id="cc-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                />
              </div>
              {profilo.isError && <p role="alert">Campi cliente non disponibili <Button onClick={() => void profilo.refetch()}>Riprova</Button></p>}
              {conflitto && <p role="alert">{conflitto}</p>}
              {!!mancanti.length && <p role="alert">Completa prima nel contatto {mancanti.map(c => c.name).join(", ")}</p>}
              {!!destinazioni.length && <h4 className="font-semibold">Campi del nuovo cliente</h4>}
              {destinazioni.map(c => <CustomFieldInput key={c.id} fieldId={"nuovo-" + c.id} type={c.field_type}
                options={c.options} label={c.name} value={dati[c.id]} required={c.is_required}
                helpText={[origine.has(c.id) && "Copia dal CRM · " + origine.get(c.id), c.help_text].filter(Boolean).join(" · ")}
                onChange={v => setBozza(prev => ({...prev,[c.id]:v}))} />)}
            </div>

            <DialogFooter>
              <Button variant="outline" disabled={step === "loading"} onClick={() => onOpenChange(false)}>
                {t("Annulla")}
              </Button>
              <Button
                className="bg-emerald-600 hover:bg-emerald-700"
                onClick={handleConvert}
                disabled={!pronti || !!mancanti.length || !!conflitto || profilo.isLoading || profilo.isError || step === "loading"}
              >
                {step === "loading" && (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                )}
                {t("Crea cliente")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
