import { filtriRicercaContatti, filtriRicercaParole } from "@/lib/ricerca/ricercaContatti";
import { useDebounce } from "@/hooks/useDebounce";
import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Check, ChevronsUpDown, Link2, X, ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface ContactOption {
  id: string;
  first_name: string;
  last_name: string | null;
  company_name: string | null;
  email: string | null;
  phone: string | null;
}

interface OpportunityOption {
  id: string;
  name: string;
  value: number | null;
  status: string | null;
}

interface RenderCrmLinkerProps {
  contactId: string | null;
  opportunityId: string | null;
  onContactChange: (id: string | null) => void;
  onOpportunityChange: (id: string | null) => void;
  onLinksChange?: (contactId: string | null, opportunityId: string | null) => void;
  disabled?: boolean;
}

const COLONNE_CONTATTO = "id, first_name, last_name, company_name, email, phone";

export function RenderCrmLinker({
  contactId,
  opportunityId,
  onContactChange,
  onOpportunityChange,
  onLinksChange,
  disabled = false,
}: RenderCrmLinkerProps) {
  const t = useT();
  const formId = useId();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const [isOpen, setIsOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [oppOpen, setOppOpen] = useState(false);

  // Si cerca sul server: le aziende con decine di migliaia di contatti vedevano solo gli ultimi 500,
  // e quei 500 si scaricavano a ogni apertura della pagina, anche a riquadro chiuso.
  const [testoContatto, setTestoContatto] = useState("");
  const [testoOpp, setTestoOpp] = useState("");
  const contattoCercato = useDebounce(testoContatto.trim());
  const oppCercata = useDebounce(testoOpp.trim());
  const { data: contacts = [] } = useQuery({
    queryKey: ["render-crm-contacts", companyId, contattoCercato],
    queryFn: async () => {
      if (!companyId) return [];
      let q = supabase
        .from("marketing_contacts")
        .select(COLONNE_CONTATTO)
        .eq("company_id", companyId)
        .is("deleted_at", null);
      for (const filtro of filtriRicercaContatti(contattoCercato)) q = q.or(filtro);
      const { data, error } = await q
        .order("last_activity_at", { ascending: false, nullsFirst: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as ContactOption[];
    },
    enabled: !!companyId && isOpen && contactOpen,
    placeholderData: (prima, lettura) => (lettura?.queryKey[1] === companyId ? prima : undefined),
  });
  const { data: contattoCollegato } = useQuery({
    queryKey: ["render-crm-contacts", companyId, "collegato", contactId],
    queryFn: async () => {
      const { data, error } = await supabase.from("marketing_contacts").select(COLONNE_CONTATTO)
        .eq("company_id", companyId!).eq("id", contactId!).maybeSingle();
      if (error) throw error;
      return data as ContactOption | null;
    },
    enabled: !!companyId && isOpen && !!contactId,
  });

  const { data: opportunities = [] } = useQuery({
    queryKey: ["render-crm-opportunities", companyId, contactId, oppCercata],
    queryFn: async () => {
      if (!companyId) return [];
      let q = supabase
        .from("marketing_opportunities")
        .select("id, name, value, status")
        .eq("company_id", companyId)
        .eq("status", "open")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(50);
      if (contactId) {
        q = q.eq("contact_id", contactId);
      }
      for (const filtro of filtriRicercaParole(oppCercata, ["name"])) q = q.or(filtro);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as OpportunityOption[];
    },
    enabled: !!companyId && isOpen && oppOpen,
    placeholderData: (prima, lettura) => (lettura?.queryKey[1] === companyId && lettura?.queryKey[2] === contactId ? prima : undefined),
  });
  const { data: opportunitaCollegata } = useQuery({
    queryKey: ["render-crm-opportunities", companyId, "collegata", opportunityId],
    queryFn: async () => {
      const { data, error } = await supabase.from("marketing_opportunities").select("id, name, value, status")
        .eq("company_id", companyId!).eq("id", opportunityId!).maybeSingle();
      if (error) throw error;
      return data as OpportunityOption | null;
    },
    enabled: !!companyId && isOpen && !!opportunityId,
  });

  const selectedContact = contacts.find((c) => c.id === contactId) ?? (contattoCollegato?.id === contactId ? contattoCollegato : undefined);
  const selectedOpp = opportunities.find((o) => o.id === opportunityId) ?? (opportunitaCollegata?.id === opportunityId ? opportunitaCollegata : undefined);
  const hasLink = !!contactId || !!opportunityId;

  const changeContact = (id: string | null) => {
    if (disabled) return;
    if (onLinksChange) onLinksChange(id, null);
    else {
      onContactChange(id);
      if (opportunityId) onOpportunityChange(null);
    }
  };
  const changeOpportunity = (id: string | null) => {
    if (disabled) return;
    if (onLinksChange) onLinksChange(contactId, id);
    else onOpportunityChange(id);
  };

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <CollapsibleTrigger asChild>
        <Button
          disabled={disabled}
          variant="ghost"
          size="sm"
          className="w-full justify-between text-muted-foreground hover:text-foreground max-md:h-11"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{hasLink ? t("Collegato a CRM") : t("Collega a contatto / opportunità")}</span>
            {hasLink && (
              <Badge variant="secondary" className="ml-1 max-w-[140px] px-1 py-0 text-[10px]">
                {[contactId && t("Contatto"), opportunityId && t("Opportunità")].filter(Boolean).join(" + ")}
              </Badge>
            )}
          </span>
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isOpen ? "rotate-180" : ""}`} />
        </Button>
      </CollapsibleTrigger>

      <CollapsibleContent className="space-y-3 pt-2 px-1">
        {/* Contact selector */}
        <div className="space-y-1">
          <Label htmlFor={`${formId}-contatto`} className="text-xs text-muted-foreground">{t("Contatto")}</Label>
          <div className="flex gap-1.5">
            <Popover open={contactOpen} onOpenChange={setContactOpen}>
              <PopoverTrigger asChild>
                <Button
                  disabled={disabled}
                  variant="outline"
                  id={`${formId}-contatto`}
                  role="combobox"
                  size="sm"
                  className="flex-1 justify-between font-normal text-xs h-8 max-md:h-11 max-md:min-w-0 max-md:text-sm"
                >
                  {selectedContact
                    ? `${selectedContact.first_name} ${selectedContact.last_name || ""}${selectedContact.company_name ? ` (${selectedContact.company_name})` : ""}`
                    : t("Cerca contatto...")}
                  <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[calc(100vw-2rem)] p-0 sm:w-[300px]" align="start">
                <Command shouldFilter={false}>
                  <CommandInput placeholder={t("Nome, azienda, email...")} value={testoContatto} onValueChange={setTestoContatto} />
                  <CommandList>
                    <CommandEmpty>{t("Nessun contatto")}</CommandEmpty>
                    <CommandGroup>
                      {contacts.map((c) => (
                        <CommandItem
                          key={c.id}
                          value={c.id}
                          onSelect={() => {
                            changeContact(c.id);
                            setContactOpen(false);
                          }}
                        >
                          <Check className={`mr-2 h-3.5 w-3.5 ${contactId === c.id ? "opacity-100" : "opacity-0"}`} />
                          <div>
                            <div className="text-sm font-medium">
                              {c.first_name} {c.last_name}
                            </div>
                            {c.company_name && (
                              <div className="text-[11px] text-muted-foreground">{c.company_name}</div>
                            )}
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {contactId && (
              <Button
                disabled={disabled}
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0 max-md:h-11 max-md:w-11"
                aria-label={t("Rimuovi collegamenti a contatto e opportunità")}
                onClick={() => changeContact(null)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>

        {/* Opportunity selector */}
        <div className="space-y-1">
          <Label htmlFor={`${formId}-opportunita`} className="text-xs text-muted-foreground">
            {contactId ? t("Opportunità (filtrate per contatto)") : t("Opportunità")}
          </Label>
          <div className="flex gap-1.5">
            <Popover open={oppOpen} onOpenChange={setOppOpen}>
              <PopoverTrigger asChild>
                <Button
                  disabled={disabled}
                  variant="outline"
                  id={`${formId}-opportunita`}
                  role="combobox"
                  size="sm"
                  className="flex-1 justify-between font-normal text-xs h-8 max-md:h-11 max-md:min-w-0 max-md:text-sm"
                >
                  {selectedOpp ? selectedOpp.name : t("Cerca opportunità...")}
                  <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[calc(100vw-2rem)] p-0 sm:w-[300px]" align="start">
                <Command shouldFilter={false}>
                  <CommandInput placeholder={t("Nome opportunità...")} value={testoOpp} onValueChange={setTestoOpp} />
                  <CommandList>
                    <CommandEmpty>{contactId ? t("Nessuna opportunità per questo contatto") : t("Nessuna opportunità")}</CommandEmpty>
                    <CommandGroup>
                      {opportunities.map((o) => (
                        <CommandItem
                          key={o.id}
                          value={o.id}
                          onSelect={() => {
                            changeOpportunity(o.id);
                            setOppOpen(false);
                          }}
                        >
                          <Check className={`mr-2 h-3.5 w-3.5 ${opportunityId === o.id ? "opacity-100" : "opacity-0"}`} />
                          <div>
                            <div className="text-sm font-medium">{o.name}</div>
                            {o.value != null && o.value > 0 && (
                              <div className="text-[11px] text-muted-foreground">
                                {new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(o.value)}
                              </div>
                            )}
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {opportunityId && (
              <Button
                disabled={disabled}
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0 max-md:h-11 max-md:w-11"
                aria-label={t("Rimuovi collegamento all’opportunità")}
                onClick={() => changeOpportunity(null)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
