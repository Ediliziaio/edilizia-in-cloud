import { GruppoAnagrafica } from "@/components/shared/GruppoAnagrafica";
import { useCampiProfilo } from "@/hooks/useCampiProfilo";
import { trova } from "@/lib/custom-fields/anagrafica";
import { CustomFieldValueEditor } from "@/components/shared/CustomFieldValueEditor";
/**
 * CustomerProfileCard — sidebar dettaglio cliente.
 *
 * 2026-05-27 (richiesta utente "coerente con pagina contatti marketing"):
 * REFACTOR COMPLETO. Prima era una card "passport-style" (avatar grande
 * centrato + righe info + form modale edit). Ora segue la struttura
 * IDENTICA alla sidebar di MarketingContactDetail.tsx:
 *   - Header "Anagrafica completa"
 *   - Block top: Titolare (salesperson) select dropdown
 *   - Tabs "Tutti i campi | Azioni"
 *   - Search box
 *   - Collapsible Anagrafica: Nome, Cognome, Email, Telefono, CF, Tipo
 *   - Collapsible Indirizzi: residenza/sede legale + cantiere
 *   - Collapsible Marketing (se linkedContact)
 *
 * Edit inline via InlineField → mutation singolo campo, no più modale
 * "modifica tutto". Pattern marketing standard.
 */
import { useState, type ReactNode } from "react";
import { emailDaMostrare } from "@/lib/orders/nuovaCommessaProposte";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  ChevronDown, Search, User, ExternalLink, Calendar, Lock, Building2, ClipboardCheck, X as XIcon } from "lucide-react";
import { format } from "date-fns";
import { InlineField } from "@/components/marketing/contacts/InlineField";
import type { IndirizzoTrovato } from "@/lib/indirizzi/ricercaIndirizzi";
import { validatePartitaIva, validateCodiceFiscale } from "@/lib/italianFiscalValidation";
import { queryKeys } from "@/lib/queryKeys";
import { geocodeBestEffort } from "@/lib/geo/geocodeBestEffort";
import { campiDaCompletare, sembraAzienda } from "@/lib/clienti/anagraficaCliente";
import { DatiFatturaCliente } from "@/components/clients/DatiFatturaCliente";
import { useAnagraficaFiscaleCliente } from "@/hooks/useAnagraficaFiscaleCliente";
import { etichettaTipoCliente, formDaAnagrafica, problemiClienteFiscale, type ClienteFiscaleForm } from "@/lib/clienti/clienteFiscale";
import { salvaClienteFiscale } from "@/lib/clienti/salvaClienteFiscale";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Valore della voce «Non assegnato»: Radix Select non accetta la stringa vuota. */
const NESSUN_AGENTE = "__nessuno";

/** Città, CAP, provincia e coordinate dell'indirizzo scelto, coi nomi della residenza ("") o del cantiere ("site_"). */
function altriCampi(a: IndirizzoTrovato, prefisso: "" | "site_"): Record<string, string | number | null> {
  const [lat, lng] = prefisso === "" ? ["address_lat", "address_lng"] : ["site_lat", "site_lng"];
  return {
    ...(a.citta ? { [`${prefisso}city`]: a.citta } : {}),
    ...(a.cap ? { [`${prefisso}postal_code`]: a.cap } : {}),
    ...(a.provincia ? { [`${prefisso}province`]: a.provincia } : {}),
    ...(a.lat != null && a.lng != null ? { [lat]: a.lat, [lng]: a.lng } : {}),
  };
}

interface LinkedContact {
  id: string;
  first_name: string | null;
  last_name: string | null;
  source: string | null;
  lead_score: number | null;
  attr_campaign: string | null;
  tags: string[] | null;
}

interface CustomerProfileCardProps {
  /** Al computer chiude la colonna di lato. */
  onChiudi?: () => void;
  customer: {
    id: string;
    first_name: string | null;
    last_name: string;
    email: string;
    phone: string | null;
    address: string | null;
    site_address: string | null;
    fiscal_code: string | null;
    vat_number: string | null;
    notes: string | null;
    created_at: string;
    salesperson_id: string | null;
    marketing_contact_id?: string | null;
    is_business?: boolean | null;
    business_name?: string | null;
    city?: string | null;
    postal_code?: string | null;
    province?: string | null;
    country?: string | null;
    site_city?: string | null;
    site_postal_code?: string | null;
    site_province?: string | null;
  };
  riprovaCRM?: () => void;
  linkedContact?: LinkedContact | null;
  onSaved?: () => void;
  /** Sulla scheda di un committente: è sempre un'impresa e non ha un cantiere suo. */
  perCommittente?: boolean;
  /** Mostrato subito sotto «Dati per la fattura» (scheda cliente: i riferimenti d'appalto). */
  dopoDatiFattura?: ReactNode;
}

export function CustomerProfileCard({ riprovaCRM, customer, linkedContact, onSaved, perCommittente = false, onChiudi, dopoDatiFattura }: CustomerProfileCardProps) {
  const t = useT();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const [fieldSearch, setFieldSearch] = useState("");
  // Mobile: i gruppi di campi partono chiusi (aperti la scheda era lunga
  // oltre 1.000px); nome, contatti e indirizzo sono già in testata.
  const isMobile = useIsMobile();

  // Chi può salvare lo decide il database (company_admin o staff con
  // can_edit_customers): gli altri vedevano i campi modificabili e scoprivano
  // il divieto solo al salvataggio. Ora li vedono in sola lettura.
  const permessi = usePermissions();
  const puoModificare = !!companyId && !permessi.loadError && !permessi.isLoading && !permessi.solaLettura && (permessi.isAdmin || permessi.canEditCustomers) && !azioneNegata(permessi, "can_view_customers.3");
  const solaLettura = !puoModificare;

  // Titolare = agente/venditore dell'azienda (tabella salespeople), collegato
  // al cliente da profiles.salesperson_id — come nell'elenco clienti. Prima si
  // cercava in profiles.role, colonna che non esiste: la tendina era sempre vuota.
  // Chiave propria: la stessa chiave con un altro select avvelena la cache.
  const { data: salespeople = [] } = useQuery({
    queryKey: ["salespeople", "titolare-cliente", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("salespeople")
        .select("id, first_name, last_name, is_active")
        .eq("company_id", companyId!)
        .order("last_name");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; first_name: string; last_name: string; is_active: boolean }>;
    },
  });
  // Gli agenti disattivati non si propongono, ma quello già assegnato resta visibile.
  const agentiInTendina = salespeople.filter((s) => s.is_active || s.id === customer.salesperson_id);
  const agenteAssegnato = salespeople.find((s) => s.id === customer.salesperson_id);
  const nomeAgente = (s: { first_name: string | null; last_name: string | null }) =>
    [s.first_name, s.last_name].filter(Boolean).join(" ") || t("Senza nome");

  // L'anagrafica fiscale collegata, se c'è, fa fede per tipo, codice fiscale e partita IVA
  // (15/11/2026): la sezione «Anagrafica» mostrava «—» e «azienda» per un Comune che nei
  // dati per la fattura aveva il codice fiscale ed era «Pubblica Amministrazione».
  const { data: anaFiscale } = useAnagraficaFiscaleCliente(customer.id);
  const codiceFiscaleVisto = anaFiscale?.codice_fiscale || customer.fiscal_code || "";
  const partitaIvaVista = anaFiscale?.partita_iva || customer.vat_number || "";

  // Con l'anagrafica fiscale, codice fiscale e partita IVA si salvano lì e nel profilo
  // insieme (salva_anagrafica_cliente + profilo), così i due non si separano più.
  const salvaCodiceFiscale = useMutation({
    mutationFn: async ({ campo, valore }: { campo: "codiceFiscale" | "partitaIva"; valore: string }) => {
      if (!puoModificare) throw new Error("Non hai il permesso di modificare questo cliente.");
      if (!anaFiscale) throw new Error("Anagrafica fiscale non trovata");
      const form: ClienteFiscaleForm = { ...formDaAnagrafica(anaFiscale as unknown as Record<string, unknown>), [campo]: valore };
      const problema = problemiClienteFiscale(form)[campo];
      if (problema) throw new Error(problema);
      await salvaClienteFiscale({ clienteId: customer.id, anagraficaId: anaFiscale.id, form, aggiornaProfilo: true });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["anagrafica-cliente", customer.id] });
      queryClient.invalidateQueries({ queryKey: ["company-customer-detail", customer.id] });
      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.anagraficheNative.all });
      onSaved?.();
    },
    onError: (e) => toast({ title: t("Errore salvataggio"), description: e instanceof Error ? e.message : t("Riprova"), variant: "destructive" }),
  });

  // Update singolo campo (pattern marketing updateField)
  const updateField = useMutation({
    mutationFn: async ({ field, value, extra }: { field: string; value: string | null; extra?: Record<string, string | number | null> }) => {
      if (!puoModificare) throw new Error("Non hai il permesso di modificare questo cliente.");
      const { data, error } = await supabase
        .from("profiles")
        .update({ [field]: value, ...(extra ?? {}) } as never)
        .eq("id", customer.id).eq("company_id", companyId!)
        .select("id");
      if (error) throw error;
      // Senza permesso la RLS non dà errore: aggiorna zero righe e il valore
      // tornava quello di prima senza che nessuno se ne accorgesse.
      if (!data || data.length === 0) {
        throw new Error("Modifica non salvata: non hai il permesso di modificare questo cliente.");
      }
      return { field, value, extra };
    },
    onSuccess: ({ field, value, extra }) => {
      queryClient.invalidateQueries({ queryKey: ["company-customer-detail", customer.id] });
      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      onSaved?.();

      // Geocoding automatico best-effort: quando cambia un campo indirizzo,
      // aggiorna le coordinate in background (residenza → address_lat/lng,
      // cantiere → site_lat/lng). Fire-and-forget: errori ignorati.
      const residenceFields = ["address", "city", "postal_code", "province"];
      const siteFields = ["site_address", "site_city", "site_postal_code", "site_province"];
      const merged = { ...customer, ...(extra ?? {}), [field]: value };
      // Indirizzo scelto dalla ricerca: le coordinate sono già salvate insieme.
      if (extra && ("address_lat" in extra || "site_lat" in extra)) return;
      if (residenceFields.includes(field)) {
        void geocodeBestEffort([merged.address, merged.postal_code, merged.city, merged.province])
          .then((coords) => {
            if (!coords) return;
            return supabase
              .from("profiles")
              .update({ address_lat: coords.lat, address_lng: coords.lng } as never)
              .eq("id", customer.id).eq("company_id", companyId!);
          });
      } else if (siteFields.includes(field)) {
        void geocodeBestEffort([merged.site_address, merged.site_postal_code, merged.site_city, merged.site_province])
          .then((coords) => {
            if (!coords) return;
            return supabase
              .from("profiles")
              .update({ site_lat: coords.lat, site_lng: coords.lng } as never)
              .eq("id", customer.id).eq("company_id", companyId!);
          });
      }
    },
    onError: (e) => {
      toast({
        title: t("Errore salvataggio"),
        description: e instanceof Error ? e.message : t("Riprova"),
        variant: "destructive",
      });
    },
  });

  // Un nome da condominio o da società salvato come «persona» (23/10/2026):
  // la scheda mostrava Cognome vuoto e niente partita IVA.
  const nomeIntero = [customer.first_name, customer.last_name]
    .map((x) => (x ?? "").trim()).filter((x) => x && x !== "—" && x !== "-").join(" ");
  const proponiAzienda = !perCommittente && !customer.is_business && sembraAzienda(nomeIntero);
  const segnaAzienda = useMutation({
    mutationFn: async () => {
      if (!puoModificare) throw new Error("Non hai il permesso di modificare questo cliente.");
      const { data, error } = await supabase.from("profiles")
        // Il nome passa nella ragione sociale; nome e cognome restano per il referente.
        .update({ is_business: true, business_name: customer.business_name?.trim() || nomeIntero } as never)
        .eq("id", customer.id).eq("company_id", companyId!).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Modifica non salvata: non hai il permesso di modificare questo cliente.");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["company-customer-detail", customer.id] });
      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      onSaved?.();
      toast({ title: t("Segnato come azienda"), description: t("Il nome è la ragione sociale. Aggiungi la partita IVA per fatturare.") });
    },
    onError: (e) => toast({ title: t("Errore salvataggio"), description: e instanceof Error ? e.message : t("Riprova"), variant: "destructive" }),
  });
  // Cosa manca per chiamare, scrivere e fatturare: un tocco filtra la scheda su quel campo.
  const mancano = campiDaCompletare(customer, anaFiscale);

  const crmVisibile = !permessi.isLoading && !permessi.loadError && (permessi.isAdmin || permessi.canViewMarketingContacts);
  const extra = useCampiProfilo(customer.id, !!perCommittente, riprovaCRM ? undefined : linkedContact?.id, fieldSearch);
  const ricerca = !!fieldSearch.trim();
  const valori: Record<string, unknown> = {
    ...(customer.is_business ? {"Ragione sociale": customer.business_name} : {}),
    Nome: customer.first_name, Cognome: customer.last_name, Email: emailDaMostrare(customer.email), Telefono: customer.phone,
    "Codice fiscale": codiceFiscaleVisto, "Partita IVA": partitaIvaVista,
    Indirizzo: customer.address, "Città": customer.city, CAP: customer.postal_code,
    Provincia: customer.province, Paese: customer.country, Note: customer.notes,
    "Dati per la fattura": "fatturazione PEC SDI",
    ...(!perCommittente ? {
      "Tipo cliente": anaFiscale ? etichettaTipoCliente(anaFiscale.tipo_cliente) : customer.is_business ? "azienda" : "privato",
      "Indirizzo cantiere": customer.site_address, "Città cantiere": customer.site_city,
      "CAP cantiere": customer.site_postal_code, "Provincia cantiere": customer.site_province,
    } : {}),
    ...(crmVisibile && !riprovaCRM && linkedContact ? {"Origine Marketing": ["Fonte", linkedContact.source, "Campagna", linkedContact.attr_campaign, "Tag", linkedContact.tags, "Lead score", linkedContact.lead_score]} : {}),
  };
  const matchesSearch = (label: string) => label in valori && trova(fieldSearch, t(label), valori[label]);
  return (
    <div className="rounded-2xl border bg-card shadow-sm flex flex-col h-full">
      {/* Header sticky */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b sticky top-0 bg-card z-10 rounded-t-2xl">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <User className="h-3 w-3" />
          {t("Anagrafica completa")}
        </h3>
        {onChiudi && (
          <Button variant="ghost" size="icon" className="hidden h-6 w-6 lg:inline-flex" onClick={onChiudi} aria-label={t("Chiudi l'anagrafica")}>
            <XIcon className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <ScrollArea className="flex-1">
        <div className="p-3 space-y-4">
          {solaLettura && !permessi.isLoading && (
            <p className="flex items-start gap-1.5 rounded-md border bg-muted/40 px-2 py-1.5 text-[11px] leading-4 text-muted-foreground">
              <Lock className="mt-0.5 h-3 w-3 shrink-0" />
              {perCommittente ? t("Non hai il permesso di modificare i dati del committente") : t("Non hai il permesso di modificare i dati del cliente")}
            </p>
          )}

          {proponiAzienda && !solaLettura && (
            <div className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-2 text-xs dark:border-sky-900/50 dark:bg-sky-950/20">
              <p className="flex items-start gap-1.5 text-sky-900 dark:text-sky-200">
                <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {t("«{nome}» sembra un condominio o un'azienda, ma è salvato come persona.", { nome: nomeIntero })}
              </p>
              <Button size="sm" variant="outline" className="mt-1.5 h-7 w-full text-xs" disabled={segnaAzienda.isPending} onClick={() => segnaAzienda.mutate()}>
                {t("Segna come azienda")}
              </Button>
            </div>
          )}

          {mancano.length > 0 && !solaLettura && (
            <div className="rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
              <p className="flex items-center gap-1.5 font-medium text-amber-900 dark:text-amber-200">
                <ClipboardCheck className="h-3.5 w-3.5 shrink-0" /> {t("Da completare")}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {mancano.map((campo) => (
                  <button
                    key={campo}
                    type="button"
                    onClick={() => setFieldSearch(campo)}
                    className="rounded-full border border-amber-300 bg-background px-2 py-0.5 text-[11px] text-amber-900 hover:bg-amber-100 dark:text-amber-200 dark:hover:bg-amber-900/30"
                  >
                    + {campo}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ─── Block top: Titolare ─── */}
          <div>
            <div className="flex items-center gap-1 mb-0.5">
              <User className="h-3 w-3 text-muted-foreground" />
              <Label className="text-xs text-muted-foreground">{t("Titolare")}</Label>
            </div>
            {solaLettura ? (
              <p className="text-xs min-h-7 flex items-center px-1">
                {agenteAssegnato
                  ? nomeAgente(agenteAssegnato)
                  : <span className="text-muted-foreground">{customer.salesperson_id ? "—" : t("Non assegnato")}</span>}
              </p>
            ) : (
              <Select
                value={customer.salesperson_id || NESSUN_AGENTE}
                onValueChange={(v) => updateField.mutate({
                  field: "salesperson_id",
                  value: v === NESSUN_AGENTE ? null : v,
                })}
              >
                <SelectTrigger className="h-7 text-xs border-dashed">
                  <SelectValue placeholder={t("Non assegnato")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NESSUN_AGENTE} className="text-xs">
                    <span className="text-muted-foreground">{t("Non assegnato")}</span>
                  </SelectItem>
                  {agentiInTendina.length === 0 && (
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      {t("Nessun agente: aggiungili in Impostazioni → Utenti e permessi → Venditori")}
                    </div>
                  )}
                  {agentiInTendina.map((s) => (
                    <SelectItem key={s.id} value={s.id} className="text-xs">
                      {nomeAgente(s)}{s.is_active ? "" : ` ${t("(non attivo)")}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* ─── Data cliente badge ─── */}
          <div>
            <Label className="text-xs text-muted-foreground block mb-1">{perCommittente ? t("Committente dal") : t("Cliente dal")}</Label>
            <Badge variant="outline" className="text-[11px] gap-1 font-normal">
              <Calendar className="h-3 w-3" />
              {format(new Date(customer.created_at), "dd MMM yyyy", { locale: dateFnsCampo() })}
            </Badge>
          </div>

          {/* ─── Tabs Tutti i campi | Azioni ─── */}
          <Tabs defaultValue="all_fields" className="w-full">
            <TabsList className="w-full h-8 p-0.5">
              <TabsTrigger value="all_fields" className="flex-1 text-xs h-7">{t("Tutti i campi")}</TabsTrigger>
              <TabsTrigger value="actions" className="flex-1 text-xs h-7">{t("Azioni")}</TabsTrigger>
            </TabsList>

            <TabsContent value="all_fields" className="mt-2 space-y-2">
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
                <Input
                  placeholder={t("Cerca campi")}
                  value={fieldSearch}
                  onChange={(e) => setFieldSearch(e.target.value)}
                  className="h-7 text-[11px] pl-7"
                />
              </div>

              {ricerca && !Object.keys(valori).some(matchesSearch) && extra.sezioni.every(z => !z.campi.some(c => c.visibile) && !z.errore && !z.loading) &&
                <p role="status" className="text-sm">{t("Nessun campo trovato")}</p>}
              {/* Collapsible: Anagrafica */}
              <GruppoAnagrafica ricerca={!!fieldSearch.trim()} hidden={!['Ragione sociale', 'Nome', 'Cognome', 'Email', 'Telefono', 'Codice fiscale', 'Partita IVA', 'Tipo cliente'].some(matchesSearch)} defaultOpen={!isMobile}>
                <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                  <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                  {t("Anagrafica")}
                </CollapsibleTrigger>
                <CollapsibleContent className="px-1 space-y-0">
                  {customer.is_business && matchesSearch("Ragione sociale") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Ragione sociale")}
                      value={customer.business_name || ""}
                      onSave={(v) => updateField.mutate({ field: "business_name", value: v || null })}
                    />
                  )}
                  {matchesSearch("Nome") && (
                    <InlineField
                      disabled={solaLettura}
                      label={customer.is_business ? t("Referente: nome") : t("Nome")}
                      value={customer.first_name === "—" ? "" : customer.first_name || ""}
                      onSave={(v) => updateField.mutate({ field: "first_name", value: v || null })}
                    />
                  )}
                  {matchesSearch("Cognome") && (
                    <InlineField
                      disabled={solaLettura}
                      label={customer.is_business ? t("Referente: cognome") : t("Cognome")}
                      value={customer.last_name === "—" ? "" : customer.last_name || ""}
                      onSave={(v) => updateField.mutate({ field: "last_name", value: v || null })}
                    />
                  )}
                  {matchesSearch("Email") && (
                    <InlineField
                      disabled={solaLettura}
                      label="Email"
                      value={emailDaMostrare(customer.email) || ""}
                      onSave={(v) => updateField.mutate({ field: "email", value: v || null })}
                      type="email"
                    />
                  )}
                  {matchesSearch("Telefono") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Telefono")}
                      value={customer.phone || ""}
                      onSave={(v) => updateField.mutate({ field: "phone", value: v || null })}
                      type="tel"
                    />
                  )}
                  {/* Codice fiscale e partita IVA sono due campi distinti.
                      Prima ne esisteva uno solo: le società ci scrivevano la
                      P.IVA, che finiva in fiscal_code e non combaciava mai con
                      quella della fattura — il cliente restava irriconoscibile
                      fra commesse e fatturazione. */}
                  {matchesSearch("Codice fiscale") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Codice fiscale")}
                      value={codiceFiscaleVisto}
                      validate={(v) => {
                        const esito = validateCodiceFiscale(v);
                        return esito.ok ? null : (esito.hint ?? "Codice fiscale non valido");
                      }}
                      onSave={(v) => anaFiscale
                        ? salvaCodiceFiscale.mutate({ campo: "codiceFiscale", valore: v })
                        : updateField.mutate({ field: "fiscal_code", value: v ? v.toUpperCase() : null })}
                    />
                  )}
                  {matchesSearch("Partita IVA") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Partita IVA")}
                      value={partitaIvaVista}
                      validate={(v) => {
                        const esito = validatePartitaIva(v);
                        return esito.ok ? null : (esito.hint ?? "Partita IVA non valida");
                      }}
                      onSave={(v) => anaFiscale
                        ? salvaCodiceFiscale.mutate({ campo: "partitaIva", valore: v })
                        : updateField.mutate({
                          field: "vat_number",
                          value: v ? v.toUpperCase().replace(/^IT/, "") : null,
                        })}
                    />
                  )}
                  {!perCommittente && matchesSearch("Tipo cliente") && anaFiscale && (
                    // Il tipo vero è quello fiscale: si cambia da «Dati per la fattura», che
                    // chiede i dati che il nuovo tipo vuole (un ente, un'azienda, un privato).
                    <div>
                      <InlineField disabled label={t("Tipo cliente")} value={etichettaTipoCliente(anaFiscale.tipo_cliente)} onSave={() => {}} />
                      {!solaLettura && <p className="px-1 text-[10px] text-muted-foreground">{t("Si cambia da «Dati per la fattura» → Modifica.")}</p>}
                    </div>
                  )}
                  {!perCommittente && matchesSearch("Tipo cliente") && !anaFiscale && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Tipo cliente")}
                      value={customer.is_business ? "azienda" : "persona"}
                      onSave={(v) => updateField.mutate({ field: "is_business", value: (v === "azienda") as never })}
                      type={solaLettura ? "text" : "select"}
                      options={["persona", "azienda"]}
                    />
                  )}
                </CollapsibleContent>
              </GruppoAnagrafica>

              {/* Collapsible: Dati per la fattura (tipo Privato / Azienda / PA, codici, uffici PA) */}
              <GruppoAnagrafica ricerca={!!fieldSearch.trim()} hidden={!['Dati per la fattura'].some(matchesSearch)} defaultOpen={!isMobile}>
                <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                  <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                  {t("Dati per la fattura")}
                </CollapsibleTrigger>
                <CollapsibleContent className="pt-1">
                  <DatiFatturaCliente customer={customer} puoModificare={puoModificare} />
                </CollapsibleContent>
              </GruppoAnagrafica>

              {!ricerca && dopoDatiFattura}

              {/* Collapsible: Indirizzo residenza / sede legale */}
              <GruppoAnagrafica ricerca={!!fieldSearch.trim()} hidden={!['Indirizzo', 'Città', 'CAP', 'Provincia', 'Paese'].some(matchesSearch)} defaultOpen={!isMobile}>
                <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                  <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                  {customer.is_business ? t("Sede legale") : t("Indirizzo residenza")}
                </CollapsibleTrigger>
                <CollapsibleContent className="px-1 space-y-0">
                  {matchesSearch("Indirizzo") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Indirizzo")}
                      value={customer.address || ""}
                      onSave={(v) => updateField.mutate({ field: "address", value: v || null })}
                      indirizzo
                      onSelectIndirizzo={(a) => updateField.mutate({ field: "address", value: a.via || null, extra: altriCampi(a, "") })}
                    />
                  )}
                  {matchesSearch("Città") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Città")}
                      value={customer.city || ""}
                      onSave={(v) => updateField.mutate({ field: "city", value: v || null })}
                      comuneMode="comune"
                      onSelectComune={(c) => {
                        updateField.mutate({ field: "city", value: c.comune });
                        updateField.mutate({ field: "province", value: c.provinciaSigla });
                        if (!customer.postal_code) updateField.mutate({ field: "postal_code", value: c.cap });
                      }}
                    />
                  )}
                  {matchesSearch("CAP") && (
                    <InlineField
                      disabled={solaLettura}
                      label="CAP"
                      value={customer.postal_code || ""}
                      onSave={(v) => updateField.mutate({ field: "postal_code", value: v || null })}
                      comuneMode="cap"
                      onSelectComune={(c) => {
                        updateField.mutate({ field: "postal_code", value: c.cap });
                        updateField.mutate({ field: "city", value: c.comune });
                        updateField.mutate({ field: "province", value: c.provinciaSigla });
                      }}
                    />
                  )}
                  {matchesSearch("Provincia") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Provincia")}
                      value={customer.province || ""}
                      onSave={(v) => updateField.mutate({ field: "province", value: v ? v.toUpperCase() : null })}
                    />
                  )}
                  {matchesSearch("Paese") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Paese")}
                      value={customer.country || ""}
                      onSave={(v) => updateField.mutate({ field: "country", value: v || null })}
                    />
                  )}
                </CollapsibleContent>
              </GruppoAnagrafica>

              {/* Collapsible: Indirizzo cantiere */}
              {!perCommittente && <GruppoAnagrafica ricerca={!!fieldSearch.trim()} hidden={!['Indirizzo cantiere', 'Città cantiere', 'CAP cantiere', 'Provincia cantiere'].some(matchesSearch)} defaultOpen={!isMobile}>
                <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                  <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                  {t("Indirizzo cantiere")}
                </CollapsibleTrigger>
                <CollapsibleContent className="px-1 space-y-0">
                  {matchesSearch("Indirizzo cantiere") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Indirizzo")}
                      value={customer.site_address || ""}
                      onSave={(v) => updateField.mutate({ field: "site_address", value: v || null })}
                      indirizzo
                      onSelectIndirizzo={(a) => updateField.mutate({ field: "site_address", value: a.via || null, extra: altriCampi(a, "site_") })}
                    />
                  )}
                  {matchesSearch("Città cantiere") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Città")}
                      value={customer.site_city || ""}
                      onSave={(v) => updateField.mutate({ field: "site_city", value: v || null })}
                      comuneMode="comune"
                      onSelectComune={(c) => {
                        updateField.mutate({ field: "site_city", value: c.comune });
                        updateField.mutate({ field: "site_province", value: c.provinciaSigla });
                        if (!customer.site_postal_code) updateField.mutate({ field: "site_postal_code", value: c.cap });
                      }}
                    />
                  )}
                  {matchesSearch("CAP cantiere") && (
                    <InlineField
                      disabled={solaLettura}
                      label="CAP"
                      value={customer.site_postal_code || ""}
                      onSave={(v) => updateField.mutate({ field: "site_postal_code", value: v || null })}
                      comuneMode="cap"
                      onSelectComune={(c) => {
                        updateField.mutate({ field: "site_postal_code", value: c.cap });
                        updateField.mutate({ field: "site_city", value: c.comune });
                        updateField.mutate({ field: "site_province", value: c.provinciaSigla });
                      }}
                    />
                  )}
                  {matchesSearch("Provincia cantiere") && (
                    <InlineField
                      disabled={solaLettura}
                      label={t("Provincia")}
                      value={customer.site_province || ""}
                      onSave={(v) => updateField.mutate({ field: "site_province", value: v ? v.toUpperCase() : null })}
                    />
                  )}
                </CollapsibleContent>
              </GruppoAnagrafica>}

              {/* Collapsible: Note */}
              <GruppoAnagrafica ricerca={!!fieldSearch.trim()} hidden={!['Note'].some(matchesSearch)}>
                <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                  <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                  {t("Note interne")}
                </CollapsibleTrigger>
                <CollapsibleContent className="px-1 space-y-0">
                  <InlineField
                    disabled={solaLettura}
                    label={t("Note")}
                    value={customer.notes || ""}
                    onSave={(v) => updateField.mutate({ field: "notes", value: v || null })}
                  />
                </CollapsibleContent>
              </GruppoAnagrafica>

              {/* Collapsible: Origine Marketing (se linkedContact) */}
              {crmVisibile && riprovaCRM && <div role="alert">Contatto collegato non disponibile <Button size="sm" onClick={riprovaCRM}>Riprova</Button></div>}
              {crmVisibile && !riprovaCRM && linkedContact && (
                <GruppoAnagrafica ricerca={!!fieldSearch.trim()} hidden={!['Origine Marketing'].some(matchesSearch)}>
                  <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                    <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                    {t("Origine Marketing")}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="px-1 space-y-1.5 pt-1.5">
                    {linkedContact.source && (
                      <div className="grid grid-cols-[100px_1fr] items-center gap-1 py-0.5">
                        <Label className="text-xs text-muted-foreground truncate">{t("Fonte")}</Label>
                        <Badge variant="secondary" className="text-[11px] w-fit">{linkedContact.source}</Badge>
                      </div>
                    )}
                    {linkedContact.lead_score != null && (
                      <div className="grid grid-cols-[100px_1fr] items-center gap-1 py-0.5">
                        <Label className="text-xs text-muted-foreground truncate">{t("Lead score")}</Label>
                        <span className="text-xs font-semibold">{linkedContact.lead_score}/100</span>
                      </div>
                    )}
                    {linkedContact.attr_campaign && (
                      <div className="grid grid-cols-[100px_1fr] items-center gap-1 py-0.5">
                        <Label className="text-xs text-muted-foreground truncate">{t("Campagna")}</Label>
                        <span className="text-xs truncate">{linkedContact.attr_campaign}</span>
                      </div>
                    )}
                    {linkedContact.tags && linkedContact.tags.length > 0 && (
                      <div className="grid grid-cols-[100px_1fr] items-start gap-1 py-0.5">
                        <Label className="text-xs text-muted-foreground truncate mt-0.5">{t("Tag")}</Label>
                        <div className="flex flex-wrap gap-1">
                          {linkedContact.tags.slice(0, 5).map((tag) => (
                            <Badge key={tag} variant="outline" className="text-[10px] h-4 px-1">{tag}</Badge>
                          ))}
                        </div>
                      </div>
                    )}
                    {customer.marketing_contact_id && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[11px] w-full justify-start"
                        onClick={() => navigate(`/azienda/marketing/contatti/${customer.marketing_contact_id}`)}
                      >
                        <ExternalLink className="h-3 w-3 mr-1.5" />
                        {t("Apri contatto marketing")}
                      </Button>
                    )}
                  </CollapsibleContent>
                </GruppoAnagrafica>
              )}
            {extra.sezioni.map(z => (
                <div key={String(z.dalCRM)} className="space-y-2">
                  {z.loading && <p role="status">{t("Caricamento campi…")}</p>}
                  {z.errore && <div role="alert">{z.dalCRM ? t("Campi CRM non disponibili") : t("Campi del profilo non disponibili")} <Button variant="outline" size="sm" onClick={z.riprova}>{t("Riprova")}</Button></div>}
                  {!!z.campi.some(c => c.visibile) && <h4 className="text-xs font-semibold">{z.dalCRM ? t("Dal contatto CRM · sola lettura") : t("Campi dell’azienda")}</h4>}
                  {z.campi.map(c => <div key={extra.scope + customer.id + c.id} hidden={!c.visibile}><CustomFieldValueEditor
                    fieldId={c.id} label={c.gruppo ? c.gruppo + " · " + c.name : c.name} type={c.field_type}
                    value={c.value} options={c.options} required={c.is_required} helpText={c.help_text}
                    disabled={z.dalCRM || solaLettura} onSave={v => extra.salva(c.id, v)} /></div>)}
                </div>
              ))}
            </TabsContent>

            <TabsContent value="actions" className="mt-2 space-y-1">
              {perCommittente ? (
                <Button
                  variant="outline" size="sm" className="w-full justify-start h-8 text-xs"
                  onClick={() => navigate(`/azienda/ordini/nuovo-lavoro-appaltatore?committente=${customer.id}`)}
                >
                  {t("Nuovo lavoro in appalto")}
                </Button>
              ) : (
                <>
                <Button
                  variant="outline" size="sm" className="w-full justify-start h-8 text-xs"
                  onClick={() => navigate(`/azienda/ordini/nuovo?customer_id=${customer.id}`)}
                >
                  {t("Crea ordine")}
                </Button>
                <Button
                  variant="outline" size="sm" className="w-full justify-start h-8 text-xs"
                  onClick={() => navigate(`/azienda/marketing/preventivi/nuovo?customer_id=${customer.id}`)}
                >
                  {t("Crea preventivo")}
                </Button>
                <Button
                  variant="outline" size="sm" className="w-full justify-start h-8 text-xs"
                  onClick={() => navigate(`/azienda/assistenza/nuovo?customer_id=${customer.id}`)}
                >
                  {t("Apri ticket assistenza")}
                </Button>
                </>
              )}
              <Button
                variant="outline" size="sm" className="w-full justify-start h-8 text-xs"
                onClick={() => navigate(`/azienda/calendario?customer_id=${customer.id}`)}
              >
                {t("Nuovo appuntamento")}
              </Button>
            </TabsContent>
          </Tabs>
        </div>
      </ScrollArea>
    </div>
  );
}
