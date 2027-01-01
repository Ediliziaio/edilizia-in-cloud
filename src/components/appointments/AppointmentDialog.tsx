import { ricercaCommesse } from "@/lib/orders/ricercaCommesse";
import { useDebounce } from "@/hooks/useDebounce";
import { bookingEditQueuesOutbox } from '@/lib/commercial/booking';
import { commercialRpc } from "@/lib/commercial/api";
import { CompanyWhatsappContactAction } from "@/components/whatsapp-locale/CompanyWhatsappContactAction";
import { useState, useEffect, useMemo, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Calendar } from "@/components/ui/calendar";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, CalendarDays, Check, ChevronDown, ChevronsUpDown, LifeBuoy, Settings, Trash2 } from "lucide-react";
import { durataTra, durateDisponibili, etichettaDurata, sovrapposizioni, titoloProposto } from "@/lib/appuntamenti/orari";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useMembriMieSquadre } from "@/hooks/useMembriMieSquadre";
import { toast } from "@/hooks/use-toast";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useGoogleCalendarSync } from "@/hooks/useGoogleCalendarSync";
import AddressAutocomplete, { emptyAddress, type AddressData } from "@/components/shared/AddressAutocomplete";
import { EntityCustomFieldsSection } from "@/components/shared/EntityCustomFieldsSection";
import { RilievoAppuntamentoCampo } from "@/components/sopralluoghi/RilievoAppuntamento";
import { useRilievoAppuntamento } from "@/hooks/useRilievoAppuntamento";
import { useTecniciAzienda } from "@/hooks/useTecniciAzienda";
import { ordinaPerTecnico } from "@/lib/sopralluoghi/sceltaTecnico";
import { appuntamentoConRilievo } from "@/lib/surveys/rilievoAppuntamento";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

export interface AppointmentData {
  id?: string;
  title: string;
  description: string | null;
  cancelled_reason?: string | null;
  booking_pending_assignment?: boolean;
  appointment_date: string;
  appointment_time: string | null;
  appointment_end_time?: string | null;
  appointment_type: string;
  assigned_to: string | null;
  order_id: string | null;
  ticket_id?: string | null;
  is_completed: boolean;
  calendar_id?: string | null;
  contact_id?: string | null;
  status?: string;
  reminder_minutes?: number | null;
  formatted_address?: string | null;
  address_line?: string | null;
  address_city?: string | null;
  address_postal_code?: string | null;
  address_province?: string | null;
  address_country?: string | null;
  address_notes?: string | null;
  place_id?: string | null;
  lat?: number | null;
  lng?: number | null;
}

interface AppointmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment?: AppointmentData | null;
  initialData?: AppointmentData | null;
  onSaved: () => void;
  onDeleted?: () => void;
  defaultOrderId?: string;
  showOrderSelect?: boolean;
  defaultDate?: string;
  defaultTime?: string;
  defaultAppointmentType?: string;
  defaultTitle?: string;
  /** Codice della commessa: il titolo proposto diventa «Tipo — codice» e segue il tipo. */
  riferimentoTitolo?: string | null;
  defaultAddress?: string | null;
  defaultCity?: string | null;
  defaultProvince?: string | null;
  defaultAssignedTo?: string | null;
  requireTime?: boolean;
  hideMarketingFields?: boolean;
  readOnly?: boolean;
  dialogHeading?: string;
}

interface WorkEmployeeRow {
  user_id: string | null;
  area: string | null;
  role_type: string | null;
}

interface OrderOperationalUserRow {
  user_id?: string | null;
  campo_user_id?: string | null;
}

interface AvailabilityAppointment {
  id: string;
  title: string;
  appointment_time: string | null;
  appointment_end_time?: string | null;
  status?: string | null;
}

type ReferenceType = "none" | "order" | "ticket" | "maintenance";

interface AppointmentTicketReference {
  id: string;
  subject: string;
  status: string | null;
  priority: string | null;
  tipo: string | null;
  order_id: string | null;
  assigned_to: string | null;
  indirizzo_intervento: string | null;
}

interface MaintenancePlanReference {
  id: string;
  titolo: string;
  prossima_scadenza: string | null;
  tecnico_preferito: string | null;
  frequenza_tipo: string | null;
}

interface AppointmentOrderReference {
  id: string;
  description: string | null;
  order_code: string | null;
  order_employees?: Array<{
    employee?: {
      id: string;
      first_name: string | null;
      last_name: string | null;
      user_id: string | null;
    } | null;
  }> | null;
  order_external_teams?: Array<{
    external_team?: {
      id: string;
      name: string | null;
    } | null;
  }> | null;
}

type AppointmentPayload = {
  company_id: string;
  title: string;
  description: string | null;
  appointment_date: string;
  appointment_time: string | null;
  appointment_end_time: string | null;
  appointment_type: string;
  assigned_to: string | null;
  order_id: string | null;
  ticket_id: string | null;
  calendar_id: string | null;
  contact_id: string | null;
  status: string;
  reminder_minutes: number | null;
  reminder_sent: boolean;
  formatted_address: string | null;
  address_line: string | null;
  address_city: string | null;
  address_postal_code: string | null;
  address_province: string | null;
  address_country: string | null;
  address_notes: string | null;
  place_id: string | null;
  lat: number | null;
  lng: number | null;
  created_by?: string;
};

// M16 — Tipi appuntamento con gruppi (acquisizione, esecuzione, post-vendita, altro)
const APPOINTMENT_TYPES = [
  // Acquisizione
  { value: "sopralluogo_preventivo", label: "Sopralluogo Preventivo",  group: "Acquisizione" },
  { value: "rilievo_tecnico",        label: "Rilievo Tecnico",          group: "Acquisizione" },
  { value: "misurazione",            label: "Misurazione",              group: "Acquisizione" },
  { value: "conferma_ordine",        label: "Conferma Ordine",          group: "Acquisizione" },
  // Esecuzione
  { value: "verifica_cantiere",      label: "Verifica Cantiere",        group: "Esecuzione" },
  { value: "inizio_lavori",          label: "Inizio Lavori",            group: "Esecuzione" },
  { value: "fine_lavori",            label: "Fine Lavori",              group: "Esecuzione" },
  { value: "posa_prova",             label: "Posa di Prova",            group: "Esecuzione" },
  { value: "consegna",               label: "Consegna",                 group: "Esecuzione" },
  { value: "collaudo",               label: "Collaudo",                 group: "Esecuzione" },
  // Post-vendita
  { value: "assistenza",             label: "Assistenza Post-Vendita",  group: "Post-Vendita" },
  { value: "manutenzione",           label: "Manutenzione",             group: "Post-Vendita" },
  { value: "ispezione",              label: "Ispezione Tecnica",        group: "Post-Vendita" },
  // Altro
  { value: "sopralluogo",            label: "Sopralluogo",              group: "Altro" },
  { value: "riunione",               label: "Riunione",                 group: "Altro" },
  { value: "cliente",                label: "Appuntamento Cliente",     group: "Altro" },
  { value: "generico",               label: "Generico",                 group: "Altro" },
  // Ci sono appuntamenti con questi tipi: senza, la tendina resterebbe vuota.
  { value: "videocall",              label: "Videochiamata",            group: "Altro" },
  // «Telefonata» mancava, e la scrive solo l'agente AI con prenota_chiamata:
  // una chiamata fissata a mano nasceva «generico», e i promemoria la
  // trattavano come una visita in showroom (Il Bagno Group, 11/11/2026).
  { value: "telefonata",             label: "Telefonata",               group: "Altro" },
  { value: "altro",                  label: "Altro",                    group: "Altro" },
];

const STATI_APPUNTAMENTO: Array<{ value: string; label: string }> = [
  { value: "confermato", label: "Confermato" },
  { value: "in_attesa", label: "In attesa" },
  { value: "riprogrammato", label: "Riprogrammato" },
  { value: "completato", label: "Completato" },
  { value: "annullato", label: "Annullato" },
];
const RUOLI_LEGGIBILI: Record<string, string> = {
  company_admin: "Amministratore", employee: "Dipendente", worker: "Operaio", subcontractor: "Subappaltatore", super_admin: "Amministratore di piattaforma",
};
const DURATE_FISSE = [30, 60, 90, 120, 180, 240, 480];
const etichettaTipo = (tipo: string) => APPOINTMENT_TYPES.find((t) => t.value === tipo)?.label ?? tipo.replace(/_/g, " ");
const etichettaCodice = (v: string) => { const t = v.replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };

// Tipi che mostrano la sezione Luogo (sopralluoghi e associazione ordini)
const SOPRALLUOGO_TYPES = new Set([
  'sopralluogo_preventivo', 'rilievo_tecnico', 'misurazione', 'verifica_cantiere',
  'inizio_lavori', 'fine_lavori', 'posa_prova', 'collaudo', 'consegna', 'assistenza', 'manutenzione', 'ispezione', 'sopralluogo',
]);

// Tipi che richiedono un tecnico assegnato
const REQUIRES_TECHNICIAN = new Set([
  "rilievo_tecnico", "misurazione", "verifica_cantiere",
  "conferma_ordine", "inizio_lavori", "fine_lavori", "posa_prova", "collaudo", "assistenza", "manutenzione", "ispezione",
]);

const APPOINTMENT_TYPE_GROUPS = ["Acquisizione", "Esecuzione", "Post-Vendita", "Altro"] as const;
const DEFAULT_DURATION_MINUTES = 60;
const APPOINTMENT_SLOT_MINUTES = 15;
const WORKING_SLOT_STARTS = Array.from({ length: ((18 - 8) * 60) / APPOINTMENT_SLOT_MINUTES + 1 }, (_, index) => {
  const totalMinutes = 8 * 60 + index * APPOINTMENT_SLOT_MINUTES;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
});

function toTimeValue(value?: string | null) {
  return value ? value.slice(0, 5) : "";
}

function timeToMinutes(value?: string | null) {
  if (!value) return null;
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}

function minutesToTime(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function addMinutesToTime(value: string, minutes: number) {
  const start = timeToMinutes(value);
  if (start == null) return "";
  return minutesToTime(start + minutes);
}

function getReferenceLabel(
  referenceType: ReferenceType,
  orderId: string,
  ticket?: AppointmentTicketReference,
  maintenancePlan?: MaintenancePlanReference,
) {
  if (referenceType === "order" && orderId && orderId !== "none") return "Commessa collegata";
  if (referenceType === "ticket" && ticket) return `Assistenza: ${ticket.subject}`;
  if (referenceType === "maintenance" && maintenancePlan) return `Manutenzione: ${maintenancePlan.titolo}`;
  return "";
}

function withReferenceNote(description: string, referenceLabel: string) {
  const cleaned = description
    .split("\n")
    .filter((line) => !line.trim().startsWith("[Riferimento]"))
    .join("\n")
    .trim();
  if (!referenceLabel) return cleaned;
  return [cleaned, `[Riferimento] ${referenceLabel}`].filter(Boolean).join("\n");
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Operazione non riuscita";
}

function getUserName(user: { first_name?: string | null; last_name?: string | null } | undefined) {
  return [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim() || "Senza nome";
}

function getOrderDateSyncPatch(appointmentType: string, appointmentDateValue: string) {
  if (appointmentType === "inizio_lavori") return { work_start_date: appointmentDateValue };
  if (appointmentType === "fine_lavori") return { work_end_date: appointmentDateValue };
  return null;
}

const COLONNE_COMMESSA_APPUNTAMENTO = "id, description, order_code, order_employees(employee:employees(id, first_name, last_name, user_id)), order_external_teams(external_team:external_teams(id, name))";

type SearchableOption = {
  value: string;
  label: string;
  description?: string;
  badge?: string;
};

function SearchableSelect({
  id,
  value,
  options,
  placeholder,
  searchPlaceholder,
  emptyLabel,
  disabled,
  onChange,
  onSearch,
}: {
  id?: string;
  value: string;
  options: SearchableOption[];
  /** L'elenco lo filtra il server: il testo scritto esce da qui e le voci arrivano già scelte. */
  onSearch?: (testo: string) => void;
  placeholder: string;
  searchPlaceholder: string;
  emptyLabel: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);

  return (
    <Popover open={open} onOpenChange={(aperto) => { setOpen(aperto); if (!aperto) onSearch?.(""); }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          id={id}
          aria-expanded={open}
          disabled={disabled}
          className="w-full justify-between gap-2 px-3 font-normal"
        >
          <span className={cn("truncate", !selected && "text-muted-foreground")}>
            {selected?.label || placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(560px,calc(100vw-2rem))] p-0" align="start">
        <Command shouldFilter={!onSearch}>
          <CommandInput placeholder={searchPlaceholder} onValueChange={onSearch} />
          <CommandList className="max-h-72">
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={`${option.label} ${option.description ?? ""} ${option.badge ?? ""}`}
                  onSelect={() => {
                    onChange(option.value);
                    setOpen(false);
                    onSearch?.("");
                  }}
                  className="items-start gap-2"
                >
                  <Check className={cn("mt-0.5 h-4 w-4 shrink-0", option.value === value ? "opacity-100" : "opacity-0")} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{option.label}</span>
                      {option.badge && <Badge variant="outline" className="shrink-0 text-[10px]">{option.badge}</Badge>}
                    </div>
                    {option.description && <p className="truncate text-xs text-muted-foreground">{option.description}</p>}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const CITY_TO_PROVINCE: Record<string, string> = {
  verona: "VR",
  milano: "MI",
  roma: "RM",
  torino: "TO",
  bologna: "BO",
  napoli: "NA",
  firenze: "FI",
  venezia: "VE",
  padova: "PD",
  vicenza: "VI",
  treviso: "TV",
  bergamo: "BG",
  brescia: "BS",
};

function inferAddressParts(formattedAddress?: string | null, city?: string | null, province?: string | null): AddressData {
  const formatted = formattedAddress?.trim() || "";
  const explicitCity = city?.trim() || "";
  const explicitProvince = province?.trim() || "";
  const postalAndCity = formatted.match(/\b\d{5}\s+([A-Za-zÀ-ÖØ-öø-ÿ' -]+)(?:\s+[A-Z]{2})?(?:,|$)/);
  const trailingCity = formatted.match(/,\s*([A-Za-zÀ-ÖØ-öø-ÿ' -]+)(?:\s+[A-Z]{2})?$/);
  const inferredCity = explicitCity || postalAndCity?.[1]?.trim() || trailingCity?.[1]?.trim() || "";
  const normalizedCity = inferredCity.toLowerCase();
  const inferredProvince = explicitProvince || CITY_TO_PROVINCE[normalizedCity] || "";

  return {
    ...emptyAddress,
    address_line: formatted,
    address_city: inferredCity,
    address_province: inferredProvince,
    formatted_address: formatted,
  };
}

export function AppointmentDialog({
  open,
  onOpenChange,
  appointment,
  initialData,
  onSaved,
  onDeleted,
  defaultOrderId,
  showOrderSelect = false,
  defaultDate,
  defaultTime,
  defaultAppointmentType = "generico",
  defaultTitle = "",
  riferimentoTitolo,
  defaultAddress,
  defaultCity,
  defaultProvince,
  defaultAssignedTo,
  requireTime = false,
  hideMarketingFields = false,
  readOnly = false,
  dialogHeading,
}: AppointmentDialogProps) {
  const tr = useT();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  const currentAppointment = appointment ?? initialData ?? null;
  const isEditing = !!currentAppointment?.id;
  const savedTicketId = currentAppointment?.ticket_id;
  const savedTicketLabel = currentAppointment?.description?.match(/^\[Riferimento\] (Assistenza: .+)$/m)?.[1];
  const { onlyAssigned: onlyAssignedCrm, solaLettura: accountReadOnly } = usePermissions();
  const solaLettura = accountReadOnly || readOnly;
  // Con «Solo i propri» l'appuntamento è di chi lo crea; il responsabile di una
  // squadra (Impostazioni → Team) lo può dare anche ai membri, di cui vede e
  // lavora gli appuntamenti.
  // In sola lettura l'appuntamento si consulta: la policy RESTRICTIVE su
  // appointments rifiuterebbe comunque il salvataggio.
  const bloccoTitle = solaLettura ? tr("Sei in sola lettura") : undefined;
  // 2026-05-27: hasAnyCompanyGoogleConnection invece di isGoogleConnected
  // così l'admin (anche se lui non ha Google) può creare un appointment
  // per un posatore connesso. La edge function risolve il push verso il
  // Google del posatore via assigned_to.
  // 24/12/2026: la finestra legge quando si apre. Finché la risposta manca si prova lo stesso: è l'invio ad aspettarla.
  const { hasAnyCompanyGoogleConnection: aziendaCollegata, collegamentoInLettura, pushEvent: gcalPush, updateEvent: gcalUpdate, deleteEvent: gcalDelete } = useGoogleCalendarSync();
  const hasAnyCompanyGoogleConnection = aziendaCollegata || !!collegamentoInLettura;

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [appointmentDate, setAppointmentDate] = useState<Date | undefined>();
  const [appointmentTime, setAppointmentTime] = useState("");
  const [appointmentEndTime, setAppointmentEndTime] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(String(DEFAULT_DURATION_MINUTES));
  const [appointmentType, setAppointmentType] = useState("generico");
  const [assignedTo, setAssignedTo] = useState("");
  const [orderId, setOrderId] = useState("");
  // Il rilievo che nasce con l'appuntamento di sopralluogo (piano sopralluoghi, lotto 1).
  const rilievo = useRilievoAppuntamento({ companyId, appointmentId: currentAppointment?.id, appointmentType, spento: solaLettura || !open });
  const onlyAssigned = onlyAssignedCrm && !(hideMarketingFields || defaultOrderId || orderId || currentAppointment?.order_id);
  const { data: membriSquadra = [] } = useMembriMieSquadre(open && onlyAssigned);
  const [referenceType, setReferenceType] = useState<ReferenceType>("none");
  const [ticketId, setTicketId] = useState("");
  const [maintenancePlanId, setMaintenancePlanId] = useState("");
  const [calendarId, setCalendarId] = useState("");
  const [contactId, setContactId] = useState("");
  const [status, setStatus] = useState("confermato");
  const [reminderMinutes, setReminderMinutes] = useState<string>("none");
  const [addressData, setAddressData] = useState<AddressData>(emptyAddress);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [dataAperta, setDataAperta] = useState(false);
  const [luogoAperto, setLuogoAperto] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate the form when opening or selecting a different saved appointment.
    setLuogoAperto(false);
    if (currentAppointment) {
      setTitle(currentAppointment.title);
      setDescription(currentAppointment.description || "");
      setAppointmentDate(currentAppointment.appointment_date ? new Date(currentAppointment.appointment_date) : undefined);
      setAppointmentTime(toTimeValue(currentAppointment.appointment_time));
      setAppointmentEndTime(toTimeValue(currentAppointment.appointment_end_time));
      const start = timeToMinutes(currentAppointment.appointment_time);
      const end = timeToMinutes(currentAppointment.appointment_end_time);
      setDurationMinutes(String(start != null && end != null && end > start ? end - start : DEFAULT_DURATION_MINUTES));
      setAppointmentType(currentAppointment.appointment_type);
      setAssignedTo(currentAppointment.assigned_to || "");
      setOrderId(currentAppointment.order_id || "");
      setReferenceType(savedTicketId || savedTicketLabel ? "ticket" : currentAppointment.order_id ? "order" : "none");
      setTicketId(savedTicketId ?? "");
      setMaintenancePlanId("");
      setCalendarId(currentAppointment.calendar_id || "");
      setContactId(currentAppointment.contact_id || "");
      setStatus(currentAppointment.status || "confermato");
      setReminderMinutes(currentAppointment.reminder_minutes != null ? String(currentAppointment.reminder_minutes) : "none");
      setAddressData({
        ...emptyAddress,
        address_line: currentAppointment.address_line || currentAppointment.formatted_address || "",
        address_city: currentAppointment.address_city || "",
        address_postal_code: currentAppointment.address_postal_code || "",
        address_province: currentAppointment.address_province || "",
        address_country: currentAppointment.address_country || "IT",
        address_notes: currentAppointment.address_notes || "",
        formatted_address: currentAppointment.formatted_address || currentAppointment.address_line || "",
        lat: currentAppointment.lat ?? null,
        lng: currentAppointment.lng ?? null,
        place_id: currentAppointment.place_id || "",
      });
    } else {
      setTitle(riferimentoTitolo ? titoloProposto(etichettaTipo(defaultAppointmentType), riferimentoTitolo) : defaultTitle);
      setDescription("");
      setAppointmentDate(defaultDate ? new Date(defaultDate) : undefined);
      setAppointmentTime(defaultTime || "");
      setAppointmentEndTime(defaultTime ? addMinutesToTime(defaultTime, DEFAULT_DURATION_MINUTES) : "");
      setDurationMinutes(String(DEFAULT_DURATION_MINUTES));
      setAppointmentType(defaultAppointmentType);
      setAssignedTo(defaultAssignedTo || (onlyAssigned && user?.id ? user.id : ""));
      setOrderId(defaultOrderId || "");
      setReferenceType(defaultOrderId ? "order" : "none");
      setTicketId("");
      setMaintenancePlanId("");
      setCalendarId("");
      setContactId("");
      setStatus("confermato");
      setReminderMinutes("none");
      setAddressData(inferAddressParts(defaultAddress, defaultCity, defaultProvince));
    }
  }, [
    currentAppointment,
    savedTicketId,
    savedTicketLabel,
    open,
    defaultOrderId,
    onlyAssigned,
    user?.id,
    defaultDate,
    defaultTime,
    defaultAppointmentType,
    defaultTitle,
    riferimentoTitolo,
    defaultAddress,
    defaultCity,
    defaultProvince,
    defaultAssignedTo,
  ]);

  // FIX: centralizzato via useCompanyStaffUsers (esclude customer/referrer)
  const { data: staffUsers = [] } = useCompanyStaffUsers(
    open ? companyId : null
  );

  const isOperationalAppointment = hideMarketingFields || !!defaultOrderId || !!orderId;

  const { data: workEmployeeUserIds = [] } = useQuery({
    queryKey: ["appointment-work-users", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("employees")
        .select("user_id, area, role_type")
        .eq("company_id", companyId)
        .not("user_id", "is", null);
      if (error) throw error;
      return ((data || []) as WorkEmployeeRow[])
        .filter((employee) => {
          const area = String(employee.area || "").toLowerCase();
          const roleType = String(employee.role_type || "").toLowerCase();
          if (area === "cantiere" || area === "tecnico") return true;
          if (area === "commerciale" || area === "amministrazione") return false;
          return roleType !== "staff_interno";
        })
        .map((employee) => employee.user_id)
        .filter((userId): userId is string => !!userId);
    },
    enabled: open && !!companyId && isOperationalAppointment,
    staleTime: 5 * 60 * 1000,
  });

  const { data: orderOperationalUserIds = [] } = useQuery({
    queryKey: ["appointment-order-operational-users", companyId, orderId],
    queryFn: async () => {
      if (!companyId || !orderId) return [];
      const [assignmentsRes, subappaltatoriRes] = await Promise.all([
        supabase
          .from("order_campo_assignments")
          .select("user_id, role_type")
          .eq("company_id", companyId)
          .eq("order_id", orderId),
        supabase
          .from("v_subappaltatori_dashboard")
          .select("campo_user_id")
          .eq("company_id", companyId)
          .eq("order_id", orderId)
          .not("campo_user_id", "is", null),
      ]);
      if (assignmentsRes.error) throw assignmentsRes.error;
      if (subappaltatoriRes.error) throw subappaltatoriRes.error;
      const ids = [
        ...((assignmentsRes.data || []) as OrderOperationalUserRow[]).map((row) => row.user_id),
        ...((subappaltatoriRes.data || []) as OrderOperationalUserRow[]).map((row) => row.campo_user_id),
      ];
      return Array.from(new Set(ids.filter((id): id is string => !!id)));
    },
    enabled: open && !!companyId && !!orderId && isOperationalAppointment,
    staleTime: 60 * 1000,
  });

  // Sopralluogo: tecnici (area «Tecnico» in Utenti e permessi) in cima e sempre ammessi,
  // anche quando l'appuntamento operativo mostra solo gli operai.
  const eSopralluogo = appuntamentoConRilievo(appointmentType);
  const tecnici = useTecniciAzienda(companyId, open && eSopralluogo);
  const assignableUsers = useMemo(() => {
    const allowed = new Set(workEmployeeUserIds);
    if (eSopralluogo) tecnici.forEach((id) => allowed.add(id));
    orderOperationalUserIds.forEach((id) => allowed.add(id));
    const perTipo = !isOperationalAppointment ? staffUsers : staffUsers.filter((u) => {
      if (allowed.has(u.id)) return true;
      const roles = u.roles || [];
      if (roles.includes("employee") || roles.includes("worker") || roles.includes("subcontractor")) return true;
      return roles.length === 0 && workEmployeeUserIds.length === 0 && orderOperationalUserIds.length === 0;
    });
    const ordinati = eSopralluogo ? ordinaPerTecnico(perTipo, tecnici) : perTipo;
    if (!onlyAssigned || membriSquadra.length === 0) return ordinati;
    const ammessi = new Set([user?.id, ...membriSquadra]);
    return ordinati.filter((u) => ammessi.has(u.id));
  }, [isOperationalAppointment, orderOperationalUserIds, staffUsers, workEmployeeUserIds, onlyAssigned, membriSquadra, user?.id, eSopralluogo, tecnici]);

  const selectedDateStr = appointmentDate ? format(appointmentDate, "yyyy-MM-dd") : null;
  const { data: dayAppointments = [] } = useQuery<AvailabilityAppointment[]>({
    queryKey: ["appointments-availability", companyId, selectedDateStr, assignedTo, currentAppointment?.id],
    queryFn: async () => {
      if (!companyId || !selectedDateStr || !assignedTo || assignedTo === "none") return [];
      let query = supabase
        .from("appointments")
        .select("id, title, appointment_time, appointment_end_time, status")
        .eq("company_id", companyId)
        .eq("appointment_date", selectedDateStr)
        .eq("assigned_to", assignedTo)
        .neq("status", "annullato")
        .order("appointment_time", { ascending: true });
      if (currentAppointment?.id) query = query.neq("id", currentAppointment.id);
      const { data, error } = await query;
      if (error) throw error;
      return (data || []) as AvailabilityAppointment[];
    },
    enabled: open && !!companyId && !!selectedDateStr && !!assignedTo && assignedTo !== "none",
    staleTime: 30 * 1000,
  });

  const availabilitySlots = useMemo(() => {
    const duration = Number(durationMinutes) || DEFAULT_DURATION_MINUTES;
    return WORKING_SLOT_STARTS.map((start) => {
      const startMin = timeToMinutes(start)!;
      const endMin = startMin + duration;
      const blocker = dayAppointments.find((apt) => {
        const aptStart = timeToMinutes(apt.appointment_time);
        if (aptStart == null) return false;
        const aptEnd = timeToMinutes(apt.appointment_end_time) ?? aptStart + DEFAULT_DURATION_MINUTES;
        return aptStart < endMin && aptEnd > startMin;
      });
      return {
        start,
        end: minutesToTime(endMin),
        available: !blocker,
        blocker,
      };
    });
  }, [dayAppointments, durationMinutes]);

  // Si cerca sul server fra tutte le commesse (prima solo fra le ultime 100), anche per cliente.
  const [testoCommessa, setTestoCommessa] = useState("");
  const commessaCercata = useDebounce(testoCommessa.trim());
  const { data: commesseTrovate = [] } = useQuery({
    queryKey: ["appointment-orders", companyId, commessaCercata],
    queryFn: async () => {
      if (!companyId) return [];
      const ricerca = ricercaCommesse(commessaCercata, ["order_code", "description", "client_name"]);
      const { data, error } = await ricerca.applica(supabase
        .from("orders")
        .select(COLONNE_COMMESSA_APPUNTAMENTO + ricerca.colonne)
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(50));
      if (error) throw error;
      return (data || []) as unknown as AppointmentOrderReference[];
    },
    enabled: open && !!companyId && showOrderSelect,
    placeholderData: (prima, lettura) => (lettura?.queryKey[1] === companyId ? prima : undefined),
  });
  // La commessa già collegata può non essere fra quelle trovate: si legge da sola.
  const commessaFuoriElenco = !!orderId && !commesseTrovate.some((order) => order.id === orderId);
  const { data: commessaCollegata } = useQuery({
    queryKey: ["appointment-orders", companyId, "collegata", orderId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select(COLONNE_COMMESSA_APPUNTAMENTO)
        .eq("company_id", companyId!)
        .eq("id", orderId)
        .maybeSingle();
      if (error) throw error;
      return data as unknown as AppointmentOrderReference | null;
    },
    enabled: open && !!companyId && showOrderSelect && commessaFuoriElenco,
  });
  const orders = useMemo(
    () => (commessaFuoriElenco && commessaCollegata?.id === orderId ? [commessaCollegata, ...commesseTrovate] : commesseTrovate),
    [commessaFuoriElenco, commessaCollegata, commesseTrovate, orderId],
  );

  const { data: tickets = [] } = useQuery({
    queryKey: ["appointment-ticket-references", companyId, savedTicketId],
    queryFn: async () => {
      if (!companyId) return [];
      const selezione = "id, subject, status, priority, tipo, order_id, assigned_to, indirizzo_intervento";
      const { data, error } = await supabase
        .from("tickets")
        .select(selezione)
        .eq("company_id", companyId)
        .order("updated_at", { ascending: false })
        .limit(150);
      if (error) throw error;
      const recenti = data ?? [];
      if (!savedTicketId || recenti.some((ticket) => ticket.id === savedTicketId)) return recenti;
      const { data: collegato } = await supabase
        .from("tickets")
        .select(selezione)
        .eq("company_id", companyId)
        .eq("id", savedTicketId)
        .maybeSingle();
      return collegato ? [collegato, ...recenti] : recenti;
    },
    enabled: open && !!companyId && showOrderSelect,
    staleTime: 60 * 1000,
  });

  const { data: maintenancePlans = [] } = useQuery({
    queryKey: ["appointment-maintenance-references", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("piani_manutenzione")
        .select("id, titolo, prossima_scadenza, tecnico_preferito, frequenza_tipo")
        .eq("company_id", companyId)
        .eq("attivo", true)
        .order("prossima_scadenza", { ascending: true, nullsFirst: false })
        .limit(150);
      if (error) throw error;
      return (data || []) as MaintenancePlanReference[];
    },
    enabled: open && !!companyId && showOrderSelect,
    staleTime: 60 * 1000,
  });

  const selectedTicket = useMemo(
    () => tickets.find((ticket) => ticket.id === ticketId),
    [ticketId, tickets],
  );

  const selectedMaintenancePlan = useMemo(
    () => maintenancePlans.find((plan) => plan.id === maintenancePlanId),
    [maintenancePlanId, maintenancePlans],
  );

  const selectedOrder = useMemo(
    () => orders.find((order) => order.id === orderId),
    [orderId, orders],
  );

  const selectedAssignee = useMemo(
    () => staffUsers.find((staffUser) => staffUser.id === assignedTo),
    [assignedTo, staffUsers],
  );

  const selectedOrderTeam = useMemo(() => {
    const internal = selectedOrder?.order_employees
      ?.map((assignment) => assignment.employee)
      .filter((employee): employee is NonNullable<typeof employee> => !!employee) ?? [];
    const external = selectedOrder?.order_external_teams
      ?.map((assignment) => assignment.external_team)
      .filter((team): team is NonNullable<typeof team> => !!team) ?? [];
    return { internal, external };
  }, [selectedOrder]);

  const assigneeTeamWarning = useMemo(() => {
    if (!selectedOrder || !assignedTo || assignedTo === "none") return null;
    const hasConfiguredTeam = selectedOrderTeam.internal.length > 0 || selectedOrderTeam.external.length > 0 || orderOperationalUserIds.length > 0;
    if (!hasConfiguredTeam) return null;
    const allowedUserIds = new Set([
      ...orderOperationalUserIds,
      ...selectedOrderTeam.internal.map((employee) => employee.user_id).filter((id): id is string => !!id),
    ]);
    if (allowedUserIds.has(assignedTo)) return null;
    const internalNames = selectedOrderTeam.internal.map((employee) => `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim()).filter(Boolean);
    const externalNames = selectedOrderTeam.external.map((team) => team.name).filter(Boolean);
    const configuredNames = [...internalNames, ...externalNames].slice(0, 4).join(", ");
    return {
      assignee: getUserName(selectedAssignee),
      team: configuredNames || "squadra commessa",
    };
  }, [assignedTo, orderOperationalUserIds, selectedAssignee, selectedOrder, selectedOrderTeam]);

  const mioId = user?.id;
  const assigneeOptions = useMemo<SearchableOption[]>(() => [
    { value: "none", label: tr("Nessun assegnatario") },
    // Chi crea l'appuntamento c'è sempre, anche se non è tra operai e tecnici: dal proprio
    // calendario l'appuntamento nasce suo, e il campo diceva «Nessun assegnatario».
    ...(mioId && !assignableUsers.some((u) => u.id === mioId) ? [{ value: mioId, label: tr("Io") }] : []),
    ...assignableUsers.map((persona) => ({
      value: persona.id,
      label: getUserName(persona),
      description: persona.roles?.map((ruolo) => (RUOLI_LEGGIBILI[ruolo] ? tr(RUOLI_LEGGIBILI[ruolo]) : etichettaCodice(ruolo))).join(", ") || undefined,
      badge: eSopralluogo && tecnici.has(persona.id) ? tr("Tecnico") : persona.roles?.includes("subcontractor") ? tr("Subapp.") : persona.roles?.includes("employee") ? tr("Operaio") : undefined,
    })),
  ], [assignableUsers, mioId, eSopralluogo, tecnici, tr]);

  const orderOptions = useMemo<SearchableOption[]>(() => [
    { value: "none", label: tr("Nessuna commessa") },
    ...orders.map((order) => ({
      value: order.id,
      label: `${order.order_code ? `${order.order_code} - ` : ""}${order.description?.slice(0, 80) || tr("Senza descrizione")}`,
      description: [
        order.order_employees?.length ? `${order.order_employees.length} operai` : null,
        order.order_external_teams?.length ? tr("{n} squadre esterne", { n: order.order_external_teams.length }) : null,
      ].filter(Boolean).join(" · ") || undefined,
    })),
  ], [orders, tr]);

  const ticketOptions = useMemo<SearchableOption[]>(() => [
    { value: "none", label: tr("Nessuna assistenza") },
    ...tickets.map((ticket) => ({
      value: ticket.id,
      label: ticket.subject,
      description: [ticket.tipo, ticket.priority].filter(Boolean).join(" · ") || undefined,
      badge: ticket.status || undefined,
    })),
  ], [tickets, tr]);

  const maintenanceOptions = useMemo<SearchableOption[]>(() => [
    { value: "none", label: tr("Nessuna manutenzione") },
    ...maintenancePlans.map((plan) => ({
      value: plan.id,
      label: plan.titolo,
      description: plan.prossima_scadenza ? tr("Scadenza {valore}", { valore: format(new Date(plan.prossima_scadenza), "dd/MM/yyyy") }) : undefined,
      badge: plan.frequenza_tipo || undefined,
    })),
  ], [maintenancePlans, tr]);

  const handleTicketChange = (value: string) => {
    const ticket = tickets.find((option) => option.id === value);
    setTicketId(ticket?.id ?? "");
    setOrderId(ticket?.order_id ?? "");
    if (!ticket) {
      setReferenceType("none");
      return;
    }
    if (ticket.assigned_to && !assignedTo) setAssignedTo(ticket.assigned_to);
    if (ticket.indirizzo_intervento && !addressData.formatted_address) {
      setAddressData(inferAddressParts(ticket.indirizzo_intervento));
    }
    if (!title.trim()) setTitle(`Assistenza · ${ticket.subject}`);
    if (appointmentType === "generico") setAppointmentType("assistenza");
  };

  useEffect(() => {
    if (!open || referenceType !== "maintenance" || !selectedMaintenancePlan) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- A selected maintenance record uses its own context instead of an order reference.
    setOrderId("");
    if (selectedMaintenancePlan.tecnico_preferito && !assignedTo) {
      setAssignedTo(selectedMaintenancePlan.tecnico_preferito);
    }
    if (!title.trim()) setTitle(`Manutenzione · ${selectedMaintenancePlan.titolo}`);
    if (appointmentType === "generico" || appointmentType === "assistenza") {
      setAppointmentType("manutenzione");
    }
  }, [appointmentType, assignedTo, open, referenceType, selectedMaintenancePlan, title]);

  const { data: marketingCalendars = [] } = useQuery({
    queryKey: ["appointment-calendars", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data } = await supabase
        .from("marketing_calendars")
        .select("id, name")
        .eq("company_id", companyId)
        .eq("is_active", true)
        .order("name");
      return data || [];
    },
    enabled: open && !!companyId,
  });

  const { data: contacts = [] } = useQuery({
    queryKey: ["appointment-contacts", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data } = await supabase
        .from("marketing_contacts")
        .select("id, first_name, last_name")
        .eq("company_id", companyId)
        .order("last_name")
        .limit(200);
      return data || [];
    },
    enabled: open && !!companyId,
  });

  const handleSave = async () => {
    if (savingRef.current || solaLettura) return;
    if (!title.trim()) {
      toast({ title: tr("Inserisci un titolo"), variant: "destructive" });
      return;
    }
    if (!appointmentDate) {
      toast({ title: tr("Inserisci una data"), variant: "destructive" });
      return;
    }
    if (requireTime && !appointmentTime) {
      toast({ title: tr("Inserisci un orario"), variant: "destructive" });
      return;
    }
    if (appointmentTime && appointmentEndTime) {
      const startMin = timeToMinutes(appointmentTime);
      const endMin = timeToMinutes(appointmentEndTime);
      if (startMin != null && endMin != null && endMin <= startMin) {
        toast({ title: tr("L'orario di fine deve essere successivo all'inizio"), variant: "destructive" });
        return;
      }
    }
    if (!companyId || !user) return;

    savingRef.current = true;
    setSaving(true);
    try {
      if(currentAppointment?.id&&currentAppointment.booking_pending_assignment){
        if(!assignedTo||assignedTo==="none")throw new Error(tr("Scegli un commerciale per confermare la richiesta"));
        await commercialRpc("commercial_assign_booking",{p_appointment:currentAppointment.id,p_user:assignedTo});
        void queryClient.invalidateQueries({queryKey:["marketing-appointments"]});void queryClient.invalidateQueries({queryKey:["appointments"]});onSaved();onOpenChange(false);return;
      }
      const effectiveOrderId = referenceType === "maintenance" ? "" : orderId;
      const referenceLabel = getReferenceLabel(referenceType, effectiveOrderId, selectedTicket, selectedMaintenancePlan)
        || (referenceType === "ticket" ? savedTicketLabel ?? "" : "");
      const finalDescription = withReferenceNote(description, referenceLabel);
      const appointmentDateValue = format(appointmentDate, "yyyy-MM-dd");
      const effectiveEndTime = appointmentEndTime || (appointmentTime ? addMinutesToTime(appointmentTime, Number(durationMinutes) || DEFAULT_DURATION_MINUTES) : null);

      const payload: AppointmentPayload = {
        company_id: companyId,
        title: title.trim(),
        description: finalDescription || null,
        appointment_date: appointmentDateValue,
        appointment_time: appointmentTime || null,
        appointment_end_time: effectiveEndTime,
        appointment_type: appointmentType,
        // Chi vede «Solo i propri» non può lasciare l'appuntamento senza
        // assegnatario: gli sparirebbe dalla vista appena salvato.
        assigned_to: assignedTo && assignedTo !== "none" ? assignedTo : (onlyAssigned ? (user?.id ?? null) : null),
        order_id: effectiveOrderId && effectiveOrderId !== "none" ? effectiveOrderId : null,
        ticket_id: referenceType === "ticket" && ticketId ? ticketId : null,
        calendar_id: hideMarketingFields ? null : (calendarId && calendarId !== "none" ? calendarId : null),
        contact_id: hideMarketingFields ? null : (contactId && contactId !== "none" ? contactId : null),
        status: status,
        reminder_minutes: reminderMinutes !== "none" ? parseInt(reminderMinutes) : null,
        reminder_sent: false,
        formatted_address: addressData.formatted_address.trim() || null,
        address_line: addressData.address_line.trim() || null,
        address_city: addressData.address_city.trim() || null,
        address_postal_code: addressData.address_postal_code.trim() || null,
        address_province: addressData.address_province.trim() || null,
        address_country: addressData.address_country.trim() || "IT",
        address_notes: addressData.address_notes.trim() || null,
        place_id: addressData.place_id.trim() || null,
        lat: addressData.lat ?? null,
        lng: addressData.lng ?? null,
      };

      let idSalvato: string | null = null;
      if (isEditing && currentAppointment?.id) {
        const { data:updated,error } = await supabase.from("appointments").update(payload).eq("id", currentAppointment.id).eq("company_id",companyId!).select('id,booking_outbox_managed').single();
        if (error) throw error;
        const saved=updated as unknown as {id?:string;booking_outbox_managed?:boolean}|null;
        if(!saved?.id)throw new Error(tr('Appuntamento non aggiornato: verifica i permessi e riprova.'));
        const outboxManaged=saved.booking_outbox_managed===true&&bookingEditQueuesOutbox(currentAppointment as unknown as Record<string,unknown>,payload as Record<string,unknown>);
        idSalvato = currentAppointment.id;
        toast({ title: tr("Appuntamento aggiornato") });
        // Fire-and-forget Google sync
        if (hasAnyCompanyGoogleConnection&&!outboxManaged) {
          if(status==='annullato')gcalDelete(currentAppointment.id).catch(()=>{});
          else gcalUpdate(currentAppointment.id).catch(() => {});
        }
      } else {
        const { data: inserted, error } = await supabase.from("appointments").insert({ ...payload, created_by: user.id }).select("id").single();
        if (error) throw error;
        idSalvato = inserted?.id ?? null;
        toast({ title: tr("Appuntamento creato") });
        // Diary log (fire-and-forget, solo se collegato a un ordine)
        if (payload.order_id) {
          void supabase.from("order_events" as never).insert({
            order_id: payload.order_id,
            company_id: companyId,
            event_type: "appuntamento_creato",
            actor_id: user.id,
            actor_name: user.email || "Utente",
            payload: {
              title: payload.title,
              date: payload.appointment_date,
              time: payload.appointment_time,
              type: payload.appointment_type,
            },
          } as never);
        }
        // Fire-and-forget Google sync
        if (hasAnyCompanyGoogleConnection && inserted?.id) {
          gcalPush(inserted.id).catch(() => {});
        }
      }

      if (payload.order_id) {
        const orderDatePatch = getOrderDateSyncPatch(payload.appointment_type, appointmentDateValue);
        if (orderDatePatch) {
          const { error: orderSyncError } = await supabase
            .from("orders")
            .update(orderDatePatch)
            .eq("id", payload.order_id)
            .eq("company_id", companyId);
          if (orderSyncError) throw orderSyncError;
          queryClient.invalidateQueries({ queryKey: ["order", payload.order_id] });
          queryClient.invalidateQueries({ queryKey: ["orders"] });
          queryClient.invalidateQueries({ queryKey: ["calendar-orders"] });
        }
      }

      // L'appuntamento è salvato comunque: se il rilievo non si prepara, lo si dice e basta.
      if (idSalvato) {
        try {
          const rilievoId = await rilievo.prepara(idSalvato);
          if (rilievoId) {
            toast({ title: rilievo.tipo === "commerciale" ? tr("Rilievo commerciale pronto") : tr("Rilievo pronto per il tecnico") });
            for (const key of [["order-surveys"], ["sopralluoghi-bacheca"], ["rilievo-appuntamento"], ["field-surveys"]]) {
              void queryClient.invalidateQueries({ queryKey: key });
            }
          }
        } catch (e: unknown) {
          toast({ title: tr("Appuntamento salvato, rilievo non preparato"), description: getErrorMessage(e), variant: "destructive" });
        }
      }

      onSaved();
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      queryClient.invalidateQueries({ queryKey: ["ticket"] });
      queryClient.invalidateQueries({ queryKey: ["maintenance"] });
      queryClient.invalidateQueries({ queryKey: ["appointment-ticket-references"] });
      queryClient.invalidateQueries({ queryKey: ["appointment-maintenance-references"] });
      onOpenChange(false);
    } catch (e: unknown) {
      toast({ title: tr("Errore"), description: getErrorMessage(e), variant: "destructive" });
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  // Annulla, non elimina: l'appuntamento resta nello storico come «annullato»
  // e sparisce solo dai calendari esterni. Prima la riga veniva cancellata e
  // di quell'appuntamento non restava traccia da nessuna parte (18/09/2026).
  const handleDelete = async () => {
    if (savingRef.current || solaLettura || !currentAppointment?.id) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if(!companyId)throw new Error(tr('Azienda non disponibile'));
      const cancelled=await commercialRpc<{id:string;outbox_managed:boolean}>('commercial_cancel_booking',{p_appointment:currentAppointment.id,p_company_id:companyId});
      if(!cancelled?.id)throw new Error(tr('Appuntamento non annullato'));
      if(!cancelled.outbox_managed&&hasAnyCompanyGoogleConnection)gcalDelete(currentAppointment.id).catch(()=>{});
      toast({ title: tr("Appuntamento annullato"), description: tr("Resta nello storico, segnato come annullato.") });
      if (onDeleted) onDeleted();
      else onSaved();
      onOpenChange(false);
    } catch (e: unknown) {
      toast({ title: tr("Errore"), description: getErrorMessage(e), variant: "destructive" });
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  const conflitti = appointmentTime ? sovrapposizioni(appointmentTime, appointmentEndTime, dayAppointments) : [];
  const durata = Number(durationMinutes) || DEFAULT_DURATION_MINUTES;
  const persona = assignedTo && assignedTo !== "none" ? getUserName(selectedAssignee) : null;
  const luogoTesto = addressData.formatted_address.trim() || addressData.address_line.trim();
  const mostraLuogo = SOPRALLUOGO_TYPES.has(appointmentType) || !!luogoTesto;
  // Dalla commessa il calendario è un dettaglio; dall'agenda è la prima cosa che si sceglie.
  const calendarioInVista = !hideMarketingFields && !orderId && marketingCalendars.length > 0;
  const riassuntoDettagli = [
    STATI_APPUNTAMENTO.find((x) => x.value === status)?.label ?? etichettaCodice(status),
    reminderMinutes !== "none" ? "con promemoria" : null,
    contactId && contactId !== "none" ? "contatto collegato" : null,
    !calendarioInVista && calendarId && calendarId !== "none" ? "in calendario" : null,
  ].filter(Boolean).join(" · ");
  const selettoreCalendario = (
    <div className="space-y-1">
      <Label htmlFor="apt-calendar" className="text-xs">{tr("Calendario")}</Label>
      <Select value={calendarId} onValueChange={setCalendarId}>
        <SelectTrigger id="apt-calendar" className="h-9"><SelectValue placeholder={tr("Nessun calendario")} /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{tr("Nessuno")}</SelectItem>
          {marketingCalendars.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!savingRef.current) onOpenChange(next); }}>
      <DialogContent className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="border-b py-2.5 pl-4 pr-11 text-left">
          <DialogTitle className="text-sm font-semibold">{dialogHeading || (isEditing ? tr("Modifica appuntamento") : tr("Nuovo appuntamento"))}</DialogTitle>
          {/* Ripeteva il titolo: resta solo per i lettori di schermo. */}
          <DialogDescription className="sr-only">
            {isEditing ? tr("Modifica i dettagli dell'appuntamento") : tr("Compila i campi per creare un nuovo appuntamento")}
          </DialogDescription>
        </DialogHeader>

        {currentAppointment?.id && <div className="px-4 pt-3"><CompanyWhatsappContactAction companyId={companyId} context={{type:"appointment",id:currentAppointment.id}} recipientLabel="Contatto dell’appuntamento salvato" canSend={!solaLettura} compact /></div>}

        <fieldset disabled={saving || solaLettura} className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <div className="space-y-1">
            <Label htmlFor="apt-title" className="text-xs">{tr("Titolo *")}</Label>
            <Input id="apt-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr("Es. Sopralluogo tecnico")} className="h-9" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="apt-type" className="text-xs">{tr("Tipo")}</Label>
              <Select
                value={appointmentType}
                onValueChange={(nuovo) => {
                  // Il titolo proposto segue il tipo; uno scritto a mano resta.
                  if (riferimentoTitolo && title === titoloProposto(etichettaTipo(appointmentType), riferimentoTitolo)) {
                    setTitle(titoloProposto(etichettaTipo(nuovo), riferimentoTitolo));
                  }
                  setAppointmentType(nuovo);
                }}
              >
                <SelectTrigger id="apt-type" className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {APPOINTMENT_TYPE_GROUPS.map(group => {
                    const groupTypes = APPOINTMENT_TYPES.filter(t => t.group === group);
                    return (
                      <SelectGroup key={group}>
                        <SelectLabel className="text-xs text-muted-foreground">{tr(group).toUpperCase()}</SelectLabel>
                        {groupTypes.map(t => (
                          <SelectItem key={t.value} value={t.value}>{tr(t.label)}</SelectItem>
                        ))}
                      </SelectGroup>
                    );
                  })}
                  {!APPOINTMENT_TYPES.some((t) => t.value === appointmentType) && (
                    <SelectItem value={appointmentType}>{etichettaTipo(appointmentType)}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="apt-assignee" className="text-xs">{tr("Assegna a")}</Label>
              <SearchableSelect
                id="apt-assignee"
                value={assignedTo || "none"}
                options={assigneeOptions}
                placeholder={tr("Nessun assegnatario")}
                searchPlaceholder="Cerca operaio, tecnico o subappaltatore..."
                emptyLabel="Nessun assegnatario trovato"
                disabled={onlyAssigned && membriSquadra.length === 0}
                onChange={(value) => setAssignedTo(value === "none" ? "" : value)}
              />
              {REQUIRES_TECHNICIAN.has(appointmentType) && !assignedTo && (
                <p className="flex items-center gap-1 text-xs text-allerta-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {tr("Questo tipo richiede un tecnico")}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.5fr_1fr_1fr_1fr]">
            <div className="space-y-1 max-sm:col-span-2">
              <Label htmlFor="apt-date" className="text-xs">{tr("Data *")}</Label>
              <Popover open={dataAperta} onOpenChange={setDataAperta}>
                <PopoverTrigger asChild>
                  <Button id="apt-date" variant="outline" className={cn("h-9 w-full justify-start px-2.5 text-left font-normal", !appointmentDate && "text-muted-foreground")}>
                    <CalendarDays className="mr-1.5 h-4 w-4 shrink-0" />
                    <span className="truncate">{appointmentDate ? format(appointmentDate, "EEE d MMM yyyy", { locale: dateFnsCampo() }) : tr("Seleziona data")}</span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar mode="single" selected={appointmentDate} onSelect={(d) => { setAppointmentDate(d); setDataAperta(false); }} locale={it} />
                </PopoverContent>
              </Popover>
            </div>
            <div className="space-y-1">
              <Label htmlFor="apt-time" className="text-xs">{requireTime ? tr("Inizio *") : tr("Inizio")}</Label>
              <Input
                id="apt-time"
                type="time"
                step={APPOINTMENT_SLOT_MINUTES * 60}
                value={appointmentTime}
                className="h-9 px-2"
                onChange={(e) => {
                  const value = e.target.value;
                  setAppointmentTime(value);
                  setAppointmentEndTime(value ? addMinutesToTime(value, durata) : "");
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="apt-end-time" className="text-xs">{tr("Fine")}</Label>
              <Input
                id="apt-end-time"
                type="time"
                step={APPOINTMENT_SLOT_MINUTES * 60}
                value={appointmentEndTime}
                className="h-9 px-2"
                onChange={(e) => {
                  setAppointmentEndTime(e.target.value);
                  const diff = durataTra(appointmentTime, e.target.value);
                  if (diff) setDurationMinutes(String(diff));
                }}
              />
            </div>
            <div className="space-y-1 max-sm:col-span-2">
              <Label htmlFor="apt-duration" className="text-xs">{tr("Durata")}</Label>
              <Select
                value={durationMinutes}
                onValueChange={(value) => {
                  setDurationMinutes(value);
                  if (appointmentTime) setAppointmentEndTime(addMinutesToTime(appointmentTime, Number(value)));
                }}
              >
                <SelectTrigger id="apt-duration" className="h-9 px-2"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {durateDisponibili(DURATE_FISSE, durata).map((m) => <SelectItem key={m} value={String(m)}>{etichettaDurata(m)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {conflitti.length > 0 && (
            <p className="flex items-start gap-1.5 rounded-md bg-allerta-50 px-2.5 py-1.5 text-xs text-allerta-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{tr("{persona} ha già: {elenco}.", { persona: String(persona ?? ""), elenco: conflitti.map((c) => `${toTimeValue(c.appointment_time)} ${c.title}`).join(", ") })}</span>
            </p>
          )}

          {selectedDateStr && persona && (
            <div className="rounded-md bg-slate-50 px-2.5 py-2">
              <p className="pb-1.5 text-xs text-muted-foreground">
                {tr("Orari liberi di")} <span className="font-medium text-foreground">{persona}</span> {tr("per")} {etichettaDurata(durata)}
                {dayAppointments.length > 0 && tr(" · {n} già in agenda", { n: dayAppointments.length })}
              </p>
              <div className="flex flex-wrap gap-1">
                {availabilitySlots.filter((slot) => slot.available && Number(slot.start.slice(3)) % 30 === 0).map((slot) => (
                  <button
                    key={slot.start}
                    type="button"
                    title={tr("Libero {start}-{end}", { start: String(slot.start ?? ""), end: String(slot.end ?? "") })}
                    aria-pressed={appointmentTime === slot.start}
                    onClick={() => { setAppointmentTime(slot.start); setAppointmentEndTime(slot.end); }}
                    className={cn("rounded border px-1.5 py-0.5 text-xs tabular-nums transition-colors", appointmentTime === slot.start ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "bg-white hover:border-slate-400")}
                  >
                    {slot.start}
                  </button>
                ))}
                {!availabilitySlots.some((slot) => slot.available) && <span className="text-xs text-muted-foreground">{tr("Nessun orario libero tra le 8 e le 18.")}</span>}
              </div>
            </div>
          )}

          {showOrderSelect && (
            // Senza riquadro e senza la frase di spiegazione, come sul telefono.
            <div>
              <div className="mb-2 flex items-start justify-between gap-3">
                <Label>{tr("Riferimento operativo")}</Label>
                {referenceType === "ticket" && <LifeBuoy className="mt-0.5 h-4 w-4 text-purple-600" />}
                {referenceType === "maintenance" && <Settings className="mt-0.5 h-4 w-4 text-orange-600" />}
              </div>

              <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
                <div className="space-y-2">
                  <Label htmlFor="apt-reference-type">{tr("Tipo riferimento")}</Label>
                  <Select
                    value={referenceType}
                    onValueChange={(value) => {
                      const next = value as ReferenceType;
                      setReferenceType(next);
                      if (next !== "order") setOrderId("");
                      if (next !== "ticket") setTicketId("");
                      if (next !== "maintenance") setMaintenancePlanId("");
                      if (next === "ticket" && appointmentType === "generico") setAppointmentType("assistenza");
                      if (next === "maintenance") setAppointmentType("manutenzione");
                    }}
                  >
                    <SelectTrigger id="apt-reference-type"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{tr("Nessun riferimento")}</SelectItem>
                      <SelectItem value="order">{tr("Commessa")}</SelectItem>
                      <SelectItem value="ticket">{tr("Assistenza")}</SelectItem>
                      <SelectItem value="maintenance">{tr("Manutenzione")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {referenceType === "order" && (
                  <div className="space-y-2">
                    <Label htmlFor="apt-order">{tr("Commessa collegata")}</Label>
                    <SearchableSelect
                      id="apt-order"
                      value={orderId || "none"}
                      options={orderOptions}
                      placeholder={tr("Nessuna commessa")}
                      searchPlaceholder="Cerca codice, cliente o descrizione..."
                      emptyLabel="Nessuna commessa trovata"
                      onSearch={setTestoCommessa}
                      onChange={(value) => setOrderId(value === "none" ? "" : value)}
                    />
                  </div>
                )}

                {referenceType === "ticket" && (
                  <div className="space-y-2">
                    <Label htmlFor="apt-ticket">{tr("Assistenza collegata")}</Label>
                    <SearchableSelect
                      id="apt-ticket"
                      value={ticketId || "none"}
                      options={ticketOptions}
                      placeholder={savedTicketLabel ?? (ticketId ? tr("Ticket collegato") : tr("Nessuna assistenza"))}
                      searchPlaceholder="Cerca assistenza, stato o priorità..."
                      emptyLabel="Nessuna assistenza trovata"
                      onChange={handleTicketChange}
                    />
                    {savedTicketLabel && !ticketId && (
                      <p className="text-xs text-muted-foreground">{tr("Seleziona il ticket per ripristinare il collegamento.")}</p>
                    )}
                    {selectedTicket?.order_id && (
                      <p className="text-xs text-muted-foreground">{tr("La commessa del ticket viene collegata automaticamente.")}</p>
                    )}
                  </div>
                )}

                {referenceType === "maintenance" && (
                  <div className="space-y-2">
                    <Label htmlFor="apt-maintenance">{tr("Manutenzione collegata")}</Label>
                    <SearchableSelect
                      id="apt-maintenance"
                      value={maintenancePlanId || "none"}
                      options={maintenanceOptions}
                      placeholder={tr("Nessuna manutenzione")}
                      searchPlaceholder="Cerca manutenzione o scadenza..."
                      emptyLabel="Nessuna manutenzione trovata"
                      onChange={(value) => setMaintenancePlanId(value === "none" ? "" : value)}
                    />
                  </div>
                )}
              </div>

              {assigneeTeamWarning && (
                <div className="mt-3 rounded-md border border-allerta-200 bg-allerta-50 px-3 py-2 text-sm text-allerta-900">
                  <div className="flex gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-medium">{tr("Assegnatario diverso dalla squadra commessa")}</p>
                      <p className="text-xs">{tr("Hai selezionato {assignee}, ma nella commessa risultano {team}. Verifica se vuoi aggiornare la squadra della commessa o cambiare assegnatario.", { assignee: String(assigneeTeamWarning.assignee ?? ""), team: String(assigneeTeamWarning.team ?? "") })}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {mostraLuogo && (
            luogoTesto && !luogoAperto ? (
              <div className="flex items-center gap-2 text-sm">
                <span className="shrink-0 text-xs font-medium">{tr("Luogo")}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground" title={luogoTesto}>{luogoTesto}</span>
                <button type="button" className="shrink-0 text-xs font-medium text-primary hover:underline" onClick={() => setLuogoAperto(true)}>{tr("Cambia")}</button>
              </div>
            ) : (
              <AddressAutocomplete value={addressData} onChange={setAddressData} />
            )
          )}

          <RilievoAppuntamentoCampo stato={rilievo} />

          {calendarioInVista && selettoreCalendario}

          <div className="space-y-1">
            <Label htmlFor="apt-desc" className="text-xs">{tr("Note")}</Label>
            <Textarea id="apt-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={tr("Dettagli aggiuntivi...")} rows={2} />
          </div>
          {currentAppointment?.cancelled_reason && (
            <div className="space-y-1 text-sm">
              <p className="text-xs font-medium text-muted-foreground">{tr("Motivo della disdetta")}</p>
              <p className="whitespace-pre-wrap break-words">{currentAppointment.cancelled_reason}</p>
            </div>
          )}

          <details className="group/altri" open={isEditing || undefined}>
            <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
              <ChevronDown className="h-3.5 w-3.5 -rotate-90 transition-transform group-open/altri:rotate-0" aria-hidden="true" />
              {tr("Altri dettagli")}
              <span className="font-normal">· {riassuntoDettagli}</span>
            </summary>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="apt-status" className="text-xs">{tr("Stato")}</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger id="apt-status" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {STATI_APPUNTAMENTO.map((x) => <SelectItem key={x.value} value={x.value}>{tr(x.label)}</SelectItem>)}
                    {!STATI_APPUNTAMENTO.some((x) => x.value === status) && <SelectItem value={status}>{etichettaCodice(status)}</SelectItem>}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="apt-reminder" className="text-xs">{tr("Promemoria")}</Label>
                <Select value={reminderMinutes} onValueChange={setReminderMinutes}>
                  <SelectTrigger id="apt-reminder" className="h-9"><SelectValue placeholder={tr("Nessun promemoria")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{tr("Nessuno")}</SelectItem>
                    <SelectItem value="60">{tr("1 ora prima")}</SelectItem>
                    <SelectItem value="120">{tr("2 ore prima")}</SelectItem>
                    <SelectItem value="1440">{tr("24 ore prima")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {!hideMarketingFields && !calendarioInVista && selettoreCalendario}
              {!hideMarketingFields && (
                <div className="space-y-1">
                  <Label htmlFor="apt-contact" className="text-xs">{tr("Contatto CRM")}</Label>
                  <Select value={contactId} onValueChange={setContactId}>
                    <SelectTrigger id="apt-contact" className="h-9"><SelectValue placeholder={tr("Nessun contatto")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{tr("Nessuno")}</SelectItem>
                      {contacts.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.first_name} {c.last_name || ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </details>

          {/* v8.6.113 — Custom fields appuntamento. */}
          {isEditing && appointment?.id && (
            <div className="pt-3 border-t">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                {tr("Campi personalizzati")}
              </p>
              <EntityCustomFieldsSection entityType="appointment" entityId={appointment.id} disabled={solaLettura} />
            </div>
          )}
        </fieldset>

        <DialogFooter className="shrink-0 gap-2 border-t px-4 py-2.5">
          {isEditing && (
            <Button variant="destructive" size="sm" onClick={handleDelete} disabled={saving || solaLettura} title={bloccoTitle} className="sm:mr-auto">
              <Trash2 className="h-4 w-4 mr-2" />
              {tr("Annulla appuntamento")}
            </Button>
          )}
          {/* Mobile: chiude la X in alto. */}
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={saving} className="max-sm:hidden">
            {tr("Annulla")}
          </Button>
          <Button size="sm" onClick={handleSave} disabled={saving || solaLettura} title={bloccoTitle}>
            {saving ? tr("Salvataggio...") : currentAppointment?.booking_pending_assignment?tr("Conferma"):isEditing ? tr("Salva modifiche") : tr("Crea appuntamento")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
