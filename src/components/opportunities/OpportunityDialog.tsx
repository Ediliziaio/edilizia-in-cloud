import { regolaCampo, visibili } from "./regolePopup";
import { verifica, valoriCompilati } from "@/lib/custom-fields/anagrafica";
import { useCommercialCapabilities } from "@/hooks/useCommercialAccess";
import { useState, useEffect, useId, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDebounce } from "@/hooks/useDebounce";
import { filtriRicercaContatti } from "@/lib/ricerca/ricercaContatti";
import { useAuth } from "@/contexts/AuthContext";
import { useCreateOpportunity, useCompanyStaff, useCompanySalespeople, useCompanyCallCenterUsers } from "@/hooks/useOpportunitiesData";
import { useOpportunityCustomFields } from "@/hooks/useOpportunityDetailData";
import { useIsPlatformCrm } from "@/hooks/useIsPlatformCrm";
import { ServizioAedixFields } from "./ServizioAedixFields";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, User, UserPlus, Settings2, DatabaseZap, Plus } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TagSelector } from "@/components/marketing/TagSelector";
import { CustomFieldInput } from "@/components/shared/CustomFieldInput";
import { serializeFieldValue } from "@/lib/custom-fields/values";
import { useNavigate } from "react-router-dom";
import { syncTagsToContact } from "@/hooks/useTagSync";
import { STATUS_OPTIONS, inferOpportunityStatusFromStage } from "@/types/opportunities";
import { cleanPhone } from "@/lib/contactUtils";
import { usePermissions } from "@/hooks/usePermissions";
import { normalizeTagList } from "@/lib/marketingTags";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pipelineId: string;
  pipelineName?: string;
  stages: { id: string; name: string; auto_status?: string | null }[];
  /** Fase pre-selezionata (quick-add "+" dalla colonna kanban). */
  initialStageId?: string | null;
  /** Contatto pre-selezionato (deep-link "Nuova opportunità" dalla scheda contatto). */
  initialContactId?: string | null;
}

type ContactSearchResult = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  company_name: string | null;
  deleted_at?: string | null;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9\s().-]{6,20}$/;

export function OpportunityDialog({ open, onOpenChange, pipelineId, pipelineName, stages, initialStageId, initialContactId }: Props) {
  const t = useT();
  const fieldId = useId();
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Il contatto che esiste già con la stessa email o telefono: si mostra e si può usare, senza ricercarlo.
  const [doppione, setDoppione] = useState<ContactSearchResult | null>(null);
  const queryClient = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const isPlatformCrm = useIsPlatformCrm();
  const permissions = usePermissions();
  const commercialAccess=useCommercialCapabilities(companyId,"pipeline",[pipelineId]);
  const canEditOpportunities = !permissions.isLoading && !permissions.loadError && !permissions.solaLettura && permissions.canEditMarketingOpportunities&&commercialAccess.can(pipelineId,"create");
  const canSeeValue=commercialAccess.can(pipelineId,"view_values");
  const canEditContacts = permissions.canEditMarketingContacts;
  const createOpportunity = useCreateOpportunity();
  const navigate = useNavigate();

  const [selectedContactId, setSelectedContactId] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  const [showNewContact, setShowNewContact] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [newContactFirstName, setNewContactFirstName] = useState("");
  const [newContactLastName, setNewContactLastName] = useState("");
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");

  const [oppName, setOppName] = useState("");
  const [nameManuallySet, setNameManuallySet] = useState(false);
  const [stageId, setStageId] = useState(stages[0]?.id || "");
  const [status, setStatus] = useState("open");
  const [value, setValue] = useState("");
  const [source, setSource] = useState("");
  const [oppCompanyName, setOppCompanyName] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [followerId, setFollowerId] = useState("");
  const [callCenterId, setCallCenterId] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  // Servizio AEDIX venduto — solo nel CRM di piattaforma.
  const [productLineId, setProductLineId] = useState<string | null>(null);
  const [packageId, setPackageId] = useState<string | null>(null);
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, string>>({});

  // Quick-add dalla colonna: all'apertura pre-seleziona la fase richiesta.
  useEffect(() => {
    if (open && initialStageId && stages.some(s => s.id === initialStageId)) {
      setStageId(initialStageId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialStageId]);

  // Deep-link dalla scheda contatto: carica il contatto per id e pre-selezionalo.
  // Fetch diretto (non la ricerca): il contatto potrebbe non stare nei primi 20.
  useEffect(() => {
    if (!open || !initialContactId || !companyId) return;
    let annullato = false;
    supabase
      .from("marketing_contacts")
      .select("id, first_name, last_name, email, phone, city, company_name")
      .eq("id", initialContactId)
      .eq("company_id", companyId)
      .maybeSingle()
      .then(({ data }) => {
        if (annullato || !data) return;
        const nome = `${data.first_name} ${data.last_name || ""}`.trim();
        setSelectedContactId(data.id);
        setShowNewContact(false);
        setContactSearch(nome);
        setNewContactEmail(data.email || "");
        setNewContactPhone(data.phone || "");
        // L'auto-nome guarda i risultati della ricerca, dove questo contatto
        // non c'è: il nome dell'opportunità va composto qui.
        setOppName(nome);
      });
    return () => { annullato = true; };
  }, [open, initialContactId, companyId]);

  // Fix: sync stageId when stages load async
  useEffect(() => {
    if (stages.length > 0 && !stages.some(s => s.id === stageId)) {
      setStageId(stages[0].id);
    }
  }, [stages, stageId]);

  // Fetch contacts
  // La ricerca parte 300 ms dopo l'ultima lettera, non a ogni tasto: il 15/09/2026
  // con il database saturo ogni lettera diventava una query da 8 secondi.
  const ricercaContatti = useDebounce(contactSearch, 300);
  const { data: contacts = [], isLoading: contactsLoading, isError: contactsError, refetch: refetchContacts } = useQuery({
    queryKey: ["marketing_contacts_search", companyId, ricercaContatti],
    queryFn: async () => {
      let query = supabase
        .from("marketing_contacts")
        .select("id, first_name, last_name, email, phone, city, company_name")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .limit(20);
      for (const filtro of filtriRicercaContatti(ricercaContatti)) query = query.or(filtro);
      const { data, error } = await query.order("first_name");
      if (error) throw error;
      return data as ContactSearchResult[];
    },
    enabled: !!companyId && open,
  });

  const { data: staff = [] } = useCompanyStaff();
  const { data: salespeople = [] } = useCompanySalespeople();
  const { data: callCenterUsers = [] } = useCompanyCallCenterUsers();
  const definizioni = useOpportunityCustomFields();
  const customFields = visibili((definizioni.data ?? []).filter(c=>
    !regolaCampo(c).pipeline || regolaCampo(c).pipeline===pipelineId), customFieldValues, stageId);
  const [creata, setCreata] = useState<string | null>(null);

  // Auto-name from contact
  const selectedContact = contacts.find((c) => c.id === selectedContactId);

  // Il nome dell'opportunità segue nome e cognome del contatto (esistente o
  // appena scritto), finché non lo si cambia a mano.
  useEffect(() => {
    if (nameManuallySet) return;
    if (showNewContact) {
      setOppName(`${newContactFirstName.trim()} ${newContactLastName.trim()}`.trim());
    } else if (selectedContact) {
      setOppName(`${selectedContact.first_name ?? ""} ${selectedContact.last_name || ""}`.trim());
    }
  }, [selectedContactId, selectedContact, nameManuallySet, showNewContact, newContactFirstName, newContactLastName]);

  // Apre la scheda «nuovo contatto» riportando quello che si era già scritto
  // nella ricerca: la prima parola è il nome, il resto il cognome.
  const apriNuovoContatto = () => {
    const parti = contactSearch.trim().split(/\s+/).filter(Boolean);
    const sembraContatto = parti.length > 0 && !contactSearch.includes("@") && !/^\+?[0-9\s]+$/.test(contactSearch.trim());
    setShowNewContact(true);
    setSelectedContactId("");
    setShowDropdown(false);
    if (sembraContatto) {
      setNewContactFirstName(parti[0]);
      setNewContactLastName(parti.slice(1).join(" "));
    } else if (contactSearch.includes("@")) {
      setNewContactEmail(contactSearch.trim());
    } else if (contactSearch.trim()) {
      setNewContactPhone(contactSearch.trim());
    }
  };

  const resetForm = () => {
    setCreata(null);
    setSubmitError(null);
    setDoppione(null);
    setSelectedContactId("");
    setContactSearch("");
    setShowNewContact(false);
    setNewContactFirstName("");
    setNewContactLastName("");
    setNewContactEmail("");
    setNewContactPhone("");
    setOppName("");
    setNameManuallySet(false);
    setStageId(stages[0]?.id || "");
    setStatus("open");
    setValue("");
    setSource("");
    setOppCompanyName("");
    setAssignedTo("");
    setFollowerId("");
    setCallCenterId("");
    setTags([]);
    setCustomFieldValues({});
  };

  const handleSelectContact = (c: ContactSearchResult) => {
    setSelectedContactId(c.id);
    setShowNewContact(false);
    setContactSearch(`${c.first_name} ${c.last_name || ""}`.trim());
    setNewContactEmail(c.email || "");
    setNewContactPhone(c.phone || "");
  };

  const normalizeContactPayload = () => {
    const email = newContactEmail.trim().toLowerCase() || null;
    const phone = newContactPhone.trim() ? cleanPhone(newContactPhone) : null;
    return { email, phone };
  };

  const validateContactPayload = (email: string | null, phone: string | null) => {
    if (!email && !phone) return t("Inserisci almeno email o telefono del contatto");
    if (email && !EMAIL_RE.test(email)) return t("Email del contatto non valida");
    if (phone && !PHONE_RE.test(phone)) return t("Telefono del contatto non valido");
    return null;
  };

  const findDuplicateContact = async (email: string | null, phone: string | null, excludeId?: string) => {
    // Il builder PostgREST è "thenable", non una Promise: Promise.all lo accetta,
    // il tipo no → si dichiara come PromiseLike.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type ContactCheck = PromiseLike<{ data: ContactSearchResult[] | null; error: any }>;
    const checks: ContactCheck[] = [];
    if (email) {
      checks.push(
        supabase
          .from("marketing_contacts")
          .select("id, first_name, last_name, email, phone, city, company_name, deleted_at")
          .eq("company_id", companyId!)
          .eq("email", email)
          .limit(1) as unknown as ContactCheck
      );
    }
    if (phone) {
      checks.push(
        supabase
          .from("marketing_contacts")
          .select("id, first_name, last_name, email, phone, city, company_name, deleted_at")
          .eq("company_id", companyId!)
          .eq("phone", phone)
          .limit(1) as unknown as ContactCheck
      );
    }

    const results = await Promise.all(checks);
    const error = results.find((result) => result.error)?.error;
    if (error) throw error;

    return results
      .flatMap((result) => result.data || [])
      .find((contact) => contact.id !== excludeId) || null;
  };

  const submitOpportunity = async () => {
    if (!canEditOpportunities) {
      toast.error(t("Non hai i permessi per creare opportunità"));
      return;
    }
    if (!companyId) {
      toast.error(t("Azienda non selezionata"));
      return;
    }
    if (definizioni.isError || definizioni.isLoading) return;
    if (!showNewContact && !selectedContactId && contactSearch.trim() && canEditContacts) {
      apriNuovoContatto();
      toast.info(t("Contatto non trovato"), {description:t("Completa i dati per crearlo: basta email o telefono.")});
      return;
    }
    const problema = verifica(customFields.filter(c => c.field_type !== "file"), customFieldValues);
    if (problema) { setSubmitError(problema); return; }
    if (!stageId) {
      toast.error(t("Seleziona una fase"));
      return;
    }
    if (!oppName.trim()) {
      toast.error(t("Inserisci il nome dell'opportunità"));
      return;
    }
    const numericValue = canSeeValue&&value.trim() ? Number(value) : 0;
    if (!Number.isFinite(numericValue) || numericValue < 0) {
      toast.error(t("Il valore economico deve essere un numero positivo"));
      return;
    }

    let contactId = selectedContactId;

    if (showNewContact) {
      if (!canEditContacts) {
        toast.error(t("Non hai i permessi per creare contatti"));
        return;
      }
      if (!newContactFirstName.trim()) {
        toast.error(t("Inserisci il nome del contatto"));
        return;
      }
      const { email, phone } = normalizeContactPayload();
      const contactError = validateContactPayload(email, phone);
      if (contactError) {
        toast.error(contactError);
        return;
      }
      const duplicate = await findDuplicateContact(email, phone);
      if (duplicate) {
        // Un contatto nel cestino blocca il doppione ma non si propone.
        if (!duplicate.deleted_at) setDoppione(duplicate);
        else toast.error(t("Contatto già presente"), { description: t("Seleziona il contatto esistente per evitare duplicati nel CRM.") });
        return;
      }
      const firstName = newContactFirstName.trim();
      const lastName = newContactLastName.trim() || null;

      const { data: newContact, error } = await supabase
        .from("marketing_contacts")
        .insert({
          company_id: companyId!,
          first_name: firstName,
          last_name: lastName,
          email,
          phone,
        })
        .select("id")
        .single();

      if (error) { toast.error(error.message); return; }
      contactId = newContact.id;
      // Se poi l'opportunità non si salva, riprovando si riusa questo contatto
      // invece di trovarlo «già presente».
      setSelectedContactId(newContact.id);
      setShowNewContact(false);
      setContactSearch(`${firstName} ${lastName ?? ""}`.trim());
      queryClient.invalidateQueries({ queryKey: ["marketing_contacts_search"] });
    }

    if (!contactId) {
      // Scritto un nome senza sceglierlo: si apre la creazione con quel nome.
      if (contactSearch.trim() && canEditContacts) {
        apriNuovoContatto();
        toast.info(t("Contatto non trovato"), { description: t("Completa i dati per crearlo: basta email o telefono.") });
      } else {
        toast.error(t("Seleziona o crea un contatto"));
      }
      return;
    }

    if (selectedContactId && selectedContact) {
      const { email: nextEmail, phone: nextPhone } = normalizeContactPayload();
      if ((selectedContact.email || null) !== nextEmail || (selectedContact.phone || null) !== nextPhone) {
        if (!canEditContacts) {
          toast.error(t("Non hai i permessi per modificare i contatti"));
          return;
        }
        const contactError = validateContactPayload(nextEmail, nextPhone);
        if (contactError) {
          toast.error(contactError);
          return;
        }
        const duplicate = await findDuplicateContact(nextEmail, nextPhone, selectedContactId);
        if (duplicate) {
          toast.error(t("Email o telefono già usati da un altro contatto"));
          return;
        }
        const { error } = await supabase
          .from("marketing_contacts")
          .update({
            email: nextEmail,
            phone: nextPhone,
            updated_at: new Date().toISOString(),
          })
          .eq("id", selectedContactId)
          .eq("company_id", companyId!).select("id").single();
        if (error) {
          toast.error(t("Contatto non aggiornato"), { description: error.message });
          return;
        }
      }
    }

    const data = creata ? {id:creata} : await createOpportunity.mutateAsync(
      {
        contact_id: contactId,
        pipeline_id: pipelineId,
        stage_id: stageId,
        name: oppName.trim(),
        value: numericValue,
        status,
        source: source || undefined,
        assigned_to: assignedTo || undefined,
        follower_id: followerId || undefined,
        call_center_id: callCenterId || undefined,
        company_name: oppCompanyName || undefined,
      }
    );
    const oppId = data?.id;
    if (!oppId) throw new Error("Creazione non confermata");
    setCreata(oppId);
    try {
      // Servizio AEDIX: come per i tag, si scrive dopo la creazione perche'
      // la mutation condivisa non porta questi campi (esistono solo per il
      // CRM di piattaforma).
      if (isPlatformCrm && productLineId) {
        const { error: svcErr } = await supabase
          .from("marketing_opportunities")
          .update({ product_line_id: productLineId, package_id: packageId })
          .eq("id", oppId)
          .eq("company_id", companyId!).select("id").single();
        if (svcErr) throw svcErr;
      }
      const normalizedTags = normalizeTagList(tags);
      if (normalizedTags.length > 0) {
        const {error} = await supabase.from("marketing_opportunities").update({ tags: normalizedTags })
          .eq("id", oppId).eq("company_id", companyId).select("id").single();
        if (error) throw error;
        if (canEditContacts) await syncTagsToContact(contactId, normalizedTags, companyId);
      }
      const rows = Object.entries(valoriCompilati(customFields, customFieldValues))
        .map(([field_id, value]) => ({opportunity_id:oppId, field_id, value}));
      if (rows.length) {
        const {error, data: salvati} = await supabase.from("marketing_opportunity_field_values")
          .upsert(rows,{onConflict:"opportunity_id,field_id"}).select("field_id");
        if (error || salvati?.length !== rows.length) throw new Error("Campi non confermati");
      }
    } catch {
      setSubmitError(t("Opportunità creata. Alcuni dettagli non sono stati salvati. Riprova per completarli senza creare duplicati."));
      return;
    } finally {
      // Ri-invalida DOPO tag/campi custom: l'onSuccess del hook aveva
      // già invalidato prima di queste scritture → la card appariva
      // in kanban senza etichette fino allo scadere dello staleTime.
      queryClient.invalidateQueries({ queryKey: ["marketing-opportunities"] });
    }
    toast.success(t("Opportunità creata"));
    resetForm();
    onOpenChange(false);
  };

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setDoppione(null);
    try {
      await submitOpportunity();
    } catch {
      setSubmitError(t("Impossibile completare il salvataggio. Controlla i dati e riprova."));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const searchTrimmed = contactSearch.trim();

  const statusOptions = STATUS_OPTIONS;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (submittingRef.current) return; if (!v) resetForm(); onOpenChange(v); }}>
      <DialogContent className="max-w-3xl max-h-[92vh] flex flex-col p-0 gap-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-screen max-sm:max-w-none max-sm:rounded-none">
        {/* Header */}
        <div className="border-b px-4 py-3 pr-12 sm:px-5">
          <DialogTitle className="text-base font-semibold sm:text-lg">{t("Nuova opportunità")}</DialogTitle>
          <DialogDescription className="truncate text-xs text-muted-foreground">{t("Sequenza")}: <span className="font-medium text-foreground">{pipelineName || "Pipeline"}</span></DialogDescription>
        </div>

        {/* Body */}
        <div className="flex flex-1 min-h-0">
          <ScrollArea className="flex-1">
            <fieldset disabled={submitting || !!creata} aria-busy={submitting} className="space-y-4 p-4 sm:px-5">
              {submitError && <p role="alert" className="text-sm text-destructive">{submitError}</p>}
              {/* Section 1: Contatto Dettagli */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-foreground">{t("Dettagli contatto")}</h3>

                {/* Contact combobox */}
                <div className={selectedContactId && selectedContact ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : ""}>
                <div className={selectedContactId && selectedContact ? "space-y-1 max-sm:col-span-2" : "space-y-1"}>
                  <Label htmlFor={`${fieldId}-contact`} className="text-xs font-medium">
                    {t("Nome del contatto primario")} <span className="text-destructive">*</span>
                  </Label>
                  {!showNewContact && (
                  <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Input
                      id={`${fieldId}-contact`}
                      placeholder={t("Cerca per nome o email...")}
                      value={contactSearch}
                      onChange={(e) => {
                        setContactSearch(e.target.value);
                        setShowDropdown(true);
                        if (selectedContactId) {
                          setSelectedContactId("");
                          setNameManuallySet(false);
                        }
                      }}
                      // Non al focus: aprendo la finestra il campo lo prende da solo e l'elenco copriva il resto.
                      onClick={() => setShowDropdown(true)}
                      onKeyDown={(e) => { if (e.key === "ArrowDown") setShowDropdown(true); }}
                      onBlur={() => setTimeout(() => setShowDropdown(false), 300)}
                      className="h-10 text-sm sm:h-9"
                    />
                    {showDropdown && !showNewContact && (
                      <div className="absolute z-50 w-full mt-1 border rounded-lg bg-popover shadow-lg max-h-[220px] overflow-y-auto">
                        {contactsError ? (
                          <div role="alert" className="p-3 text-sm">
                            <p>{t("Impossibile caricare i contatti.")}</p>
                            <Button type="button" variant="outline" size="sm" onClick={() => refetchContacts()}>{t("Riprova")}</Button>
                          </div>
                        ) : contactsLoading ? (
                          <p role="status" className="p-3 text-sm text-muted-foreground">{t("Caricamento contatti…")}</p>
                        ) : contacts.length > 0 ? (
                          contacts.map((c) => (
                            <button
                              key={c.id}
                              className={`w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors border-b last:border-b-0 flex items-center gap-2 ${selectedContactId === c.id ? "bg-primary/10 text-primary" : ""}`}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                handleSelectContact(c);
                                setShowDropdown(false);
                              }}
                            >
                              <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                              <div className="min-w-0">
                                <p className="font-medium text-xs truncate">{c.first_name} {c.last_name || ""}</p>
                                {c.email && <p className="text-[11px] text-muted-foreground truncate">{c.email}</p>}
                              </div>
                            </button>
                          ))
                        ) : (
                          <div className="flex flex-col items-center py-6 text-muted-foreground">
                            <DatabaseZap className="h-8 w-8 mb-2 opacity-40" />
                            <p className="text-xs">{t("Nessun contatto trovato")}</p>
                          </div>
                        )}
                        {/* Create new contact option */}
                        <button
                          className="w-full text-left px-3 py-2.5 text-sm hover:bg-accent transition-colors flex items-center gap-2 text-primary font-medium border-t"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={apriNuovoContatto}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          + {searchTrimmed || ""} {t("(Crea nuovo contatto)")}
                        </button>
                      </div>
                    )}
                  </div>
                  {canEditContacts && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-10 w-10 shrink-0 sm:h-9 sm:w-9"
                      onClick={apriNuovoContatto}
                      title={t("Crea un nuovo contatto")}
                      aria-label={t("Crea un nuovo contatto")}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  )}
                  </div>
                  )}
                </div>
                {/* Email + Phone (shown after selecting existing contact) */}
                {selectedContactId && selectedContact && (
                  <>
                    <div className="space-y-1">
                      <Label htmlFor={`${fieldId}-primary-email`} className="text-xs font-medium">{t("Email primaria")}</Label>
                      <Input id={`${fieldId}-primary-email`}
                        value={newContactEmail}
                        onChange={(e) => setNewContactEmail(e.target.value)}
                        placeholder={t("Inserisci email")}
                        className="h-10 text-sm sm:h-9"
                        type="email"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`${fieldId}-primary-phone`} className="text-xs font-medium">{t("Telefono primario")}</Label>
                      <Input id={`${fieldId}-primary-phone`}
                        value={newContactPhone}
                        onChange={(e) => setNewContactPhone(e.target.value)}
                        placeholder={t("Telefono")}
                        className="h-10 text-sm sm:h-9"
                        type="tel"
                      />
                    </div>
                  </>
                )}
                </div>

                {/* New contact inline form */}
                {showNewContact && (
                  <div className="space-y-2 p-3 rounded-lg border border-dashed bg-muted/30">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-semibold flex items-center gap-1.5"><UserPlus className="h-3.5 w-3.5" /> {t("Nuovo contatto")}</Label>
                      <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setShowNewContact(false)}>{t("Cerca un contatto esistente")}</button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <Input aria-label={t("Nome *")} placeholder={t("Nome *")} value={newContactFirstName} onChange={(e) => setNewContactFirstName(e.target.value)} className="h-10 text-sm sm:h-9" autoFocus />
                      <Input aria-label={t("Cognome")} placeholder={t("Cognome")} value={newContactLastName} onChange={(e) => setNewContactLastName(e.target.value)} className="h-10 text-sm sm:h-9" />
                      <Input aria-label="Email" placeholder="Email" value={newContactEmail} onChange={(e) => setNewContactEmail(e.target.value)} className="h-10 text-sm sm:h-9" type="email" />
                      <Input aria-label={t("Telefono")} placeholder={t("Telefono")} value={newContactPhone} onChange={(e) => setNewContactPhone(e.target.value)} className="h-10 text-sm sm:h-9" type="tel" />
                    </div>
                    {doppione ? (
                      <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-xs text-orange-800 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-200">
                        <span className="min-w-0 flex-1 basis-[180px] break-words">
                          {t("Contatto già presente")}: <strong>{`${doppione.first_name ?? ""} ${doppione.last_name ?? ""}`.trim() || doppione.email || doppione.phone}</strong>
                          {[doppione.phone, doppione.email].filter(Boolean).map((v) => ` · ${v}`).join("")}
                        </span>
                        <Button type="button" size="sm" variant="outline" className="h-8 sm:h-7" onClick={() => { handleSelectContact(doppione); setDoppione(null); }}>{t("Usa questo")}</Button>
                      </div>
                    ) : <p className="text-[11px] text-muted-foreground">{t("Email o telefono: ne basta uno.")}</p>}
                  </div>
                )}

              </div>

              {/* Section 2: Opportunità Dettagli */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-foreground">{t("Dettagli opportunità")}</h3>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-4">
                  <div className="col-span-2 space-y-1">
                  <Label htmlFor={`${fieldId}-name`} className="text-xs font-medium">
                    {t("Nome opportunità")} <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id={`${fieldId}-name`}
                    value={oppName}
                    onChange={(e) => { setOppName(e.target.value); setNameManuallySet(true); }}
                    placeholder={t("Auto: nome e cognome del contatto")}
                    className="h-10 text-sm sm:h-9"
                  />
                </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${fieldId}-stage`} className="text-xs font-medium">{t("Fase")}</Label>
                    <Select value={stageId} onValueChange={(v) => {
                      setStageId(v);
                      const stage = stages.find((s) => s.id === v);
                      setStatus(inferOpportunityStatusFromStage(stage, "open"));
                    }}>
                      <SelectTrigger id={`${fieldId}-stage`} className="h-10 text-sm sm:h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {stages.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${fieldId}-value`} className="text-xs font-medium">{t("Valore")}</Label>
                    {canSeeValue?<div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">€</span>
                      <Input id={`${fieldId}-value`}
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        placeholder="0"
                        className="h-10 text-sm sm:h-9 pl-7"
                        type="number" min="0" inputMode="decimal"
                      />
                    </div>:<p className="text-sm">{t("Valore riservato")}</p>}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${fieldId}-status`} className="text-xs font-medium">{t("Stato")}</Label>
                    <Select value={status} onValueChange={setStatus}>
                      <SelectTrigger id={`${fieldId}-status`} className="h-10 text-sm sm:h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {statusOptions.map((s) => <SelectItem key={s.value} value={s.value}>{t(s.label)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${fieldId}-owner`} className="text-xs font-medium">{t("Venditore")}</Label>
                    <Select value={assignedTo || "none"} onValueChange={(v) => setAssignedTo(v === "none" ? "" : v)}>
                      <SelectTrigger id={`${fieldId}-owner`} className="h-10 text-sm sm:h-9"><SelectValue placeholder={t("Non assegnato")} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{t("Non assegnato")}</SelectItem>
                        {salespeople.length > 0 && salespeople[0]?.source === "all" && (
                          <div className="px-2 py-1 text-[10px] text-orange-700 dark:text-orange-300 font-medium">{t("⚠ Nessun venditore configurato — mostro tutto lo staff")}</div>
                        )}
                        {salespeople.map((s: { id: string; name: string; source?: string }) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${fieldId}-callcenter`} className="text-xs font-medium">{t("Call Center")}</Label>
                    <Select value={callCenterId || "none"} onValueChange={(v) => setCallCenterId(v === "none" ? "" : v)}>
                      <SelectTrigger id={`${fieldId}-callcenter`} className="h-10 text-sm sm:h-9"><SelectValue placeholder={t("Nessuno")} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{t("Nessuno")}</SelectItem>
                        {callCenterUsers.length > 0 && callCenterUsers[0]?.source === "all" && (
                          <div className="px-2 py-1 text-[10px] text-orange-700 dark:text-orange-300 font-medium">{t("⚠ Nessun call center configurato — mostro tutto lo staff")}</div>
                        )}
                        {callCenterUsers.map((s: { id: string; name: string; source?: string }) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${fieldId}-follower`} className="text-xs font-medium">{t("Follower")}</Label>
                    <Select value={followerId || "none"} onValueChange={(v) => setFollowerId(v === "none" ? "" : v)}>
                      <SelectTrigger id={`${fieldId}-follower`} className="h-10 text-sm sm:h-9"><SelectValue placeholder={t("Nessuno")} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{t("Nessuno")}</SelectItem>
                        {staff.map((s: { id: string; name: string }) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor={`${fieldId}-source`} className="text-xs font-medium">{t("Fonte")}</Label>
                    <Input id={`${fieldId}-source`} value={source} onChange={(e) => setSource(e.target.value)} placeholder={t("es. Passaparola")} className="h-10 text-sm sm:h-9" />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor={`${fieldId}-company`} className="text-xs font-medium">{t("Azienda")}</Label>
                    <Input id={`${fieldId}-company`} value={oppCompanyName} onChange={(e) => setOppCompanyName(e.target.value)} placeholder={t("Nome azienda")} className="h-10 text-sm sm:h-9" />
                  </div>
                </div>

                {/* CRM di piattaforma: quale servizio AEDIX si sta vendendo.
                    Taggarlo qui evita di doverlo indovinare alla conversione in
                    cliente-servizio quando la trattativa si chiude. */}
                {isPlatformCrm && (
                  <ServizioAedixFields
                    productLineId={productLineId}
                    packageId={packageId}
                    onChange={({ productLineId: pl, packageId: pk }) => { setProductLineId(pl); setPackageId(pk); }}
                  />
                )}

                {/* Tags */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">{t("Etichette")}</Label>
                  <TagSelector selectedTags={tags} onTagsChange={setTags} />
                </div>

                {/* Custom fields — v8.6.44: usa CustomFieldInput unificato
                    per supportare tutti i tipi (text/number/date/select/
                    radio/multiselect/checkbox/email/phone/url/time/currency/
                    percent/textarea). Prima il render gestiva solo select
                    e textbox generica, ignorando 11 tipi. */}
                {definizioni.isError && <p role="alert" className="text-sm">{t("Campi non disponibili")} <Button size="sm" variant="outline" onClick={() => void definizioni.refetch()}>{t("Riprova")}</Button></p>}
                {customFields && customFields.length > 0 && (
                  <div className="grid gap-x-3 gap-y-2.5 border-t pt-3 sm:grid-cols-2">
                    <Label className="text-sm font-semibold sm:col-span-2">{t("Campi personalizzati dell'opportunità")}</Label>
                    {customFields.map((field) => (
                      <CustomFieldInput
                        key={field.id}
                        fieldId={field.id}
                        label={field.name}
                        required={field.is_required} helpText={field.help_text}
                        type={field.field_type}
                        options={field.options}
                        value={customFieldValues[field.id] || ""}
                        onChange={(v) => setCustomFieldValues((prev) => ({
                          ...prev,
                          [field.id]: serializeFieldValue(v),
                        }))}
                      />
                    ))}
                  </div>
                )}
              </div>
            </fieldset>
          </ScrollArea>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t gap-2 px-4 py-2.5 sm:px-5">
          <button
            disabled={submitting}
            className="text-xs text-primary hover:underline flex items-center gap-1"
            onClick={() => {
              onOpenChange(false);
              navigate(isPlatformCrm ? "/admin/impostazioni/campi-personalizzati" : "/azienda/impostazioni/campi-personalizzati");
            }}
          >
            <Settings2 className="h-3.5 w-3.5" />
            {t("Aggiungi/gestisci campi")}
          </button>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={submitting} onClick={() => { resetForm(); onOpenChange(false); }}>{t("Annulla")}</Button>
            <Button size="sm" onClick={handleSubmit} disabled={submitting || definizioni.isError || definizioni.isLoading || createOpportunity.isPending || !canEditOpportunities}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {creata ? t("Riprova") : t("Crea")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
