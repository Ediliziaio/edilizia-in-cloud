import { bookingAttribution, bookingRequestKey, forgetBookingRequestKey, authoritativeBookingInstant, validateBookingCustomFields, type BookingSettings } from '@/lib/commercial/booking';
import { useRef } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { format, addDays, isBefore, startOfDay, isAfter } from "date-fns";
import { it } from "date-fns/locale";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ArrowLeft, CalendarDays, CheckCircle2, Clock, ExternalLink, Loader2, Mail, Phone, User, Video } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const PUBLIC_BOOKING_TIMEOUT_MS = 8_000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * La forma dei campi che la vista `public_booking_calendars` restituisce.
 * Serve scritta a mano: la vista e' nata oggi e i tipi generati da Supabase
 * (src/integrations/supabase/types.ts) non la conoscono — senza, il risultato
 * della query e' `never` e ogni `calendar.qualcosa` diventa un errore.
 */
/** Il fuso come lo direbbe una persona: «Ora italiana», «Ora di New York». */
const nomeFuso = (fuso: string) =>
  fuso === "Europe/Rome" ? "Ora italiana" : `Ora di ${(fuso.split("/").pop() ?? fuso).replace(/_/g, " ")}`;

/** Gli orari divisi come li si pensa: mattina, pomeriggio, sera. */
const fasceOrarie = (orari: string[]) => [
  { nome: "Mattina", orari: orari.filter((o) => o < "13:00") },
  { nome: "Pomeriggio", orari: orari.filter((o) => o >= "13:00" && o < "18:00") },
  { nome: "Sera", orari: orari.filter((o) => o >= "18:00") },
].filter((f) => f.orari.length > 0);

interface CalendarioPubblico {
  id: string;
  name: string;
  description: string | null;
  company_id: string;
  duration_minutes: number | null;
  booking_slug: string;
  owner_id: string | null;
  default_meeting_provider: string | null;
  default_meeting_enabled: boolean | null;
  buffer_before_min: number | null;
  buffer_after_min: number | null;
  min_notice_minutes: number | null;
  max_per_day: number | null;
  slot_interval_min: number | null;
  timezone?: string;
  booking_settings?: BookingSettings;
}

function withPublicBookingTimeout<T>(promise: PromiseLike<T>, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      reject(new Error(`${label}: caricamento troppo lento. Riprova tra qualche secondo.`));
    }, PUBLIC_BOOKING_TIMEOUT_MS);

    promise.then(
      (value) => {
        window.clearTimeout(timeoutId);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timeoutId);
        reject(error);
      },
    );
  });
}

const EMPTY_SLOT_TIMES:Record<string,string>={};

export default function PublicBooking() {
  const { pathname, search } = useLocation();
  // A new public link starts a distinct booking, including personalized query
  // parameters. An old request can finish without changing the new form.
  return <PublicBookingForm key={`${pathname}${search}`} />;
}

function PublicBookingForm() {
  const { slug, sede } = useParams<{ slug: string; sede?: string }>();
  const [selectedSite,setSelectedSite]=useState(sede??"");
  const [customFields,setCustomFields]=useState<Record<string,string>>({});
  const [website,setWebsite]=useState("");
  const [privacyAccepted,setPrivacyAccepted]=useState(false);
  const [trackingAccepted,setTrackingAccepted]=useState(false);
  const [bookingResult,setBookingResult]=useState<{status?:string;manage_url?:string;conversion_event_id?:string;appointment_start_at?:string;appointment_end_at?:string}|null>(null);
  const requestKeys=useRef(new Map<string,string>());
  const [searchParams] = useSearchParams();
  const initialName = searchParams.get("name") || "";
  const initialNameParts = initialName.trim().split(" ").filter(Boolean);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>();
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [booked, setBooked] = useState(false);
  const [form, setForm] = useState({
    first_name: searchParams.get("first_name") || initialNameParts.slice(0, -1).join(" ") || initialNameParts[0] || "",
    last_name: searchParams.get("last_name") || (initialNameParts.length > 1 ? initialNameParts.at(-1) || "" : ""),
    email: searchParams.get("email") || "",
    phone: searchParams.get("phone") || "",
    notes: "",
  });
  // The legacy endpoint supports personal links. Advanced booking requires
  // explicit details: a public contact UUID alone is not a trusted capability.
  const contattoDalLink = (searchParams.get("c") || "").trim();
  const emailValue = form.email.trim();
  const phoneValue = form.phone.trim();
  const emailIsValid = !emailValue || EMAIL_PATTERN.test(emailValue);

  // Fetch calendar by slug
  const { data: metadata, isLoading: calLoading, isError: calError, error: calLoadError, refetch: refetchCalendar, isFetching: calFetching } = useQuery({
    queryKey: [...queryKeys.publicBooking.calendar(slug),selectedSite],
    queryFn: async () => {
      if (!slug) return null;
      const publicResult=await supabase.functions.invoke("public-booking-slots",{body:{action:"metadata",slug,company_slug:slug,sede_slug:selectedSite||undefined}});
      if(!publicResult.error&&publicResult.data?.advanced===true)return publicResult.data as {advanced:boolean;booking_nonce?:string;calendar:CalendarioPubblico|null;sites:{id:string;nome:string;indirizzo?:string;citta?:string;slug:string;booking_slug:string}[];sede?:{nome:string;indirizzo?:string;citta?:string}};
      if(publicResult.error){let reason="";try{reason=String((await (publicResult.error as {context?:Response}).context?.clone().json())?.error??"");}catch{/* Unavailable metadata must not become certain availability. */}if(reason!=="Giorno o calendario non valido")throw publicResult.error;}
      if(!publicResult.error&&!publicResult.data?.calendar)throw new Error("Calendario non disponibile");
      if(!publicResult.error&&publicResult.data?.calendar)return {...publicResult.data,advanced:false} as {advanced:boolean;booking_nonce?:string;calendar:CalendarioPubblico|null;sites:[];sede?:{nome:string;indirizzo?:string;citta?:string}};
      const { data, error } = await withPublicBookingTimeout(
        // Vista `public_booking_calendars`: solo i calendari con link attivo e
        // solo i campi che questa pagina mostra. Sulla tabella la lettura
        // anonima e' chiusa — ci finivano dentro anche le colonne
        // dell'aggancio, cioe' l'indirizzo dell'account del titolare — e per
        // chi era LOGGATO la policy pubblica non valeva affatto: apriva il
        // link e leggeva "Calendario non trovato".
        supabase
          .from("public_booking_calendars" as never)
          .select("id, name, description, company_id, duration_minutes, booking_slug, owner_id, default_meeting_provider, default_meeting_enabled, buffer_before_min, buffer_after_min, min_notice_minutes, max_per_day, slot_interval_min")
          .eq("booking_slug", slug)
          .maybeSingle(),
        "Calendario",
      );
      if (error) throw error;
      return {advanced:false,calendar:(data??null) as unknown as CalendarioPubblico|null,sites:[] as {id:string;nome:string;indirizzo?:string;citta?:string;slug:string;booking_slug:string}[],sede:undefined as {nome:string;indirizzo?:string;citta?:string}|undefined};
    },
    enabled: !!slug,
    retry: false,
    refetchInterval:12*60_000,
  });

  const calendar=metadata?.calendar;
  const settings=calendar?.booking_settings;
  const effectiveSlug=calendar?.booking_slug??slug;
  const advanced=metadata?.advanced===true;
  const hasContactMethod = !!emailValue || !!phoneValue || (!advanced && !!contattoDalLink);
  const bookingTimezone=calendar?.timezone??"Europe/Rome";
  const [bookingContext,setBookingContext]=useState("");
  const contextKey=`${calendar?.id??""}:${settings?.privacy.version??""}`;
  if(bookingContext!==contextKey){setBookingContext(contextKey);setSelectedDate(undefined);setSelectedSlot(null);setCustomFields({});setPrivacyAccepted(false);setTrackingAccepted(false);}
  // Fetch availability rules
  const { data: availability = [], isLoading: availabilityLoading, isError: availabilityError, error: availabilityLoadError } = useQuery({
    queryKey: queryKeys.publicBooking.availability(calendar?.id),
    queryFn: async () => {
      if (!calendar?.id) return [];
      const { data, error } = await supabase
        .from("marketing_calendar_availability")
        .select("*")
        .eq("calendar_id", calendar.id)
        .eq("is_enabled", true);
      if (error) throw error;
      return data || [];
    },
    enabled: !!calendar?.id&&!advanced,
  });

  // Fetch Google Calendar busy slots for the calendar owner (if they have block_busy_slots enabled)
  const dateStr = selectedDate ? format(selectedDate, "yyyy-MM-dd") : null;
  const {data:slotData,isFetching:serverSlotsFetching,isError:serverSlotsError,refetch:reloadSlots}=useQuery({
    queryKey:["public-booking-authoritative-slots",effectiveSlug,dateStr],enabled:!!calendar?.id&&!!dateStr,refetchInterval:60_000,staleTime:15_000,
    queryFn:async()=>{const {data,error}=await supabase.functions.invoke("public-booking-slots",{body:{slug:effectiveSlug,date:dateStr}});if(error||!Array.isArray(data?.slots))throw new Error("Disponibilità non disponibile");return {slots:data.slots as string[],starts:(data.slot_start_at&&typeof data.slot_start_at==='object'?data.slot_start_at:{}) as Record<string,string>};},
  });

  // Quando la pagina e' dentro un altro sito (script prenota.js) le si parla
  // via postMessage: l'altezza fa crescere il riquadro, la conferma permette al
  // sito di tracciare la conversione.
  const dentroIframe = typeof window !== "undefined" && window.parent !== window;
  useEffect(() => {
    if (!dentroIframe) return;
    // L'altezza da mandare e' quella del CONTENUTO, non del body: il body si
    // estende fino al fondo del riquadro, quindi misurandolo si misura il
    // riquadro stesso — il sito lo allargava, il body cresceva con lui e i due
    // si rincorrevano fino al tetto (2000px di vuoto sotto il calendario).
    const contenuto = document.getElementById("root") ?? document.body;
    const invia = () => {
      try {
        const h = Math.ceil(contenuto.getBoundingClientRect().height);
        if (h > 0) window.parent.postMessage({ source: "eic-prenota", event: "altezza", height: h }, "*");
      } catch { /* origine diversa: nessun problema */ }
    };
    invia();
    const osservatore = new ResizeObserver(invia);
    osservatore.observe(contenuto);
    return () => osservatore.disconnect();
  }, [dentroIframe]);


  const slots=slotData?.slots??[];
  const slotStartAt=slotData?.starts??EMPTY_SLOT_TIMES;
  // Fuso del visitatore: gli orari restano quelli italiani (li tiene il
  // titolare), ma chi prenota da un altro fuso deve sapere che ore sono da lui,
  // altrimenti si presenta con un'ora di scarto.
  const fusoVisitatore = useMemo(() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Rome"; }
    catch { return "Europe/Rome"; }
  }, []);
  const fusoDiverso = fusoVisitatore !== bookingTimezone;
  const oraLocale = useCallback((giorno: Date, hhmm: string): string => {
    try {
      const instant=authoritativeBookingInstant(slotStartAt[hhmm],format(giorno,"yyyy-MM-dd"),hhmm,bookingTimezone);
      return instant?new Intl.DateTimeFormat("it-IT",{hour:"2-digit",minute:"2-digit",timeZone:fusoVisitatore}).format(instant):hhmm;
    } catch { return hhmm; }
  }, [fusoVisitatore,bookingTimezone,slotStartAt]);


  // Disable dates with no availability
  const isDateDisabled = (date: Date) => {
    if (availabilityLoading) return true;
    if (!advanced && isBefore(date, startOfDay(new Date()))) return true;
    if (!advanced && isAfter(date, addDays(new Date(), settings?.max_advance_days??60))) return true;
    if(advanced){const today=new Intl.DateTimeFormat("en-CA",{timeZone:bookingTimezone}).format(new Date());const selected=format(date,"yyyy-MM-dd");return selected<today||selected>format(addDays(new Date(`${today}T12:00:00`),settings?.max_advance_days??60),"yyyy-MM-dd");}
    const dayOfWeek = date.getDay();
    const dateStr = format(date, "yyyy-MM-dd");
    const hasRule = availability.some(
      (a) => (a.specific_date === dateStr) || (a.specific_date === null && a.day_of_week === dayOfWeek)
    );
    return !hasRule;
  };

  const bookMutation = useMutation({
    mutationFn: async () => {
      if (!calendar || !selectedDate || !selectedSlot) throw new Error("Dati mancanti");
      if (!form.first_name.trim()) throw new Error("Inserisci il nome.");
      if (!hasContactMethod) throw new Error("Inserisci almeno email o telefono.");
      if (!emailIsValid) throw new Error("Inserisci un indirizzo email valido.");
      if(advanced&&settings?.privacy.required&&!privacyAccepted)throw new Error("Conferma di aver letto l’informativa privacy.");
      if(!validateBookingCustomFields(settings?.form_fields??[],customFields))throw new Error("Completa i campi richiesti.");
      const day=format(selectedDate,"yyyy-MM-dd");const key=`${effectiveSlug}:${day}:${selectedSlot}`;
      if(!requestKeys.current.has(key))requestKeys.current.set(key,bookingRequestKey(effectiveSlug!,day,selectedSlot));
      // La prenotazione la fa il server (public-booking-crea): ricontrolla che
      // lo slot sia davvero libero — anche rispetto agli impegni del titolare —
      // crea l'appuntamento, conferma al cliente e avvisa chi lo riceve. Prima
      // si scriveva da qui con la chiave anonima: nessuna email, e due persone
      // sullo stesso orario passavano entrambe.
      const { data, error } = await supabase.functions.invoke("public-booking-crea", {
        body: {
          slug:effectiveSlug,
          request_key:requestKeys.current.get(key),
          booking_nonce:metadata?.booking_nonce,
          website,
          custom_fields:customFields,
          privacy_accepted:privacyAccepted,
          privacy_version:settings?.privacy.version,
          attribution:settings?.attribution_enabled?bookingAttribution(searchParams,trackingAccepted,window.location.href,document.referrer):{},
          date: format(selectedDate, "yyyy-MM-dd"),
          time: selectedSlot,
          first_name: form.first_name.trim(),
          last_name: form.last_name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          notes: form.notes.trim(),
          contact: contattoDalLink || undefined,
        },
      });
      if (error) {
        let messaggio = "";
        try {
          const ctx = (error as { context?: Response }).context;
          if (ctx) {
            const failure=(await ctx.clone().json()) as {error?:string;code?:string};
            messaggio=String(failure?.error??"");
            if(failure?.code==='booking_request_inactive'){
              requestKeys.current.delete(key);
              forgetBookingRequestKey(effectiveSlug!,day,selectedSlot);
            }
          }
        } catch { /* body non leggibile */ }
        throw new Error(messaggio || error.message || "Prenotazione non riuscita");
      }
      if ((data as { error?: string } | null)?.error) throw new Error(String((data as { error?: string }).error));
      return data as {status?:string;manage_url?:string;conversion_event_id?:string;appointment_start_at?:string;appointment_end_at?:string};
    },
    onSuccess: (result) => {
      setBookingResult(result);
      setBooked(true);
      if (dentroIframe&&(!advanced||trackingAccepted)) {
        try {
          window.parent.postMessage({
            source: "eic-prenota", event: "prenotato",
            detail: { event_id:result.conversion_event_id, slug, date: selectedDate ? format(selectedDate, "yyyy-MM-dd") : null, time: selectedSlot, calendar: calendar?.name },
          }, "*");
        } catch { /* origine diversa */ }
      }
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Errore durante la prenotazione");
      void refetchCalendar();void reloadSlots();
    },
  });

  if (calLoading) {
    return (
      <div className={cn("flex items-center justify-center bg-muted/30 px-4", dentroIframe ? "min-h-[360px]" : "min-h-screen")}>
        <div className="text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">Carico il calendario...</p>
        </div>
      </div>
    );
  }

  if (calError) {
    return (
      <div className={cn("flex items-center justify-center bg-muted/30 px-4", dentroIframe ? "min-h-[360px]" : "min-h-screen")}>
        <div className="w-full max-w-sm rounded-2xl border bg-background p-6 text-center shadow-sm">
          <CalendarDays className="mx-auto h-10 w-10 text-muted-foreground" />
          <h1 className="mt-3 text-lg font-semibold">Calendario non raggiungibile</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {calLoadError instanceof Error ? calLoadError.message : "Non riesco a caricare il link di prenotazione."}
          </p>
          <Button className="mt-5 h-11 w-full" onClick={() => refetchCalendar()} disabled={calFetching}>
            {calFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Riprova
          </Button>
        </div>
      </div>
    );
  }

  if(metadata?.advanced&&metadata.sites.length>1&&!calendar)return <main className="mx-auto max-w-3xl space-y-4 p-5"><h1 className="text-2xl font-semibold">Scegli showroom</h1><div className="grid gap-3 sm:grid-cols-2">{metadata.sites.map(site=><Button type="button" className="h-auto min-h-24 flex-col whitespace-normal" key={site.id} onClick={()=>{setSelectedSite(site.slug);setSelectedDate(undefined);setSelectedSlot(null);}}><strong>{site.nome}</strong><span>{[site.indirizzo,site.citta].filter(Boolean).join(" · ")}</span></Button>)}</div></main>;
  if (!calendar) {
    return (
      <div className={cn("flex items-center justify-center bg-muted/30 px-4", dentroIframe ? "min-h-[360px]" : "min-h-screen")}>
        <div className="w-full max-w-sm rounded-2xl border bg-background p-6 text-center shadow-sm">
          <CalendarDays className="mx-auto h-10 w-10 text-muted-foreground" />
          <h1 className="mt-3 text-lg font-semibold">Calendario non trovato</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Il link di prenotazione non è valido o il calendario non è più attivo.
          </p>
        </div>
      </div>
    );
  }

  const durata = calendar.duration_minutes || 30;
  const selectedStart = selectedDate && selectedSlot ? authoritativeBookingInstant(bookingResult?.appointment_start_at??slotStartAt[selectedSlot],format(selectedDate,"yyyy-MM-dd"),selectedSlot,bookingTimezone) : null;
  const selectedEnd = selectedStart
    ? bookingResult?.appointment_end_at!==undefined ? authoritativeBookingInstant(bookingResult.appointment_end_at,'','','UTC') : new Date(selectedStart.getTime() + durata * 60000)
    : null;
  const calendarDateRange = selectedStart && selectedEnd
    ? `${selectedStart.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z")}/${selectedEnd.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z")}`
    : "";
  const addToGoogleUrl = selectedStart && selectedEnd
    ? `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(calendar.name)}&dates=${calendarDateRange}&ctz=${encodeURIComponent(bookingTimezone)}&details=${encodeURIComponent(form.notes || calendar.description || "")}`
    : "";
  const addToOutlookUrl = selectedStart && selectedEnd
    ? `https://outlook.live.com/calendar/0/deeplink/compose?subject=${encodeURIComponent(calendar.name)}&startdt=${encodeURIComponent(selectedStart.toISOString())}&enddt=${encodeURIComponent(selectedEnd.toISOString())}&body=${encodeURIComponent(form.notes || calendar.description || "")}`
    : "";
  const usesGoogleMeet = calendar.default_meeting_provider === "google_meet";

  if (booked) {
    return (
      <div className={cn("flex items-center justify-center bg-muted/30 px-4 py-8", dentroIframe ? "min-h-[420px]" : "min-h-screen")}>
        <div className="w-full max-w-md rounded-2xl border bg-background p-6 text-center shadow-sm sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-8 w-8" />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight sm:text-2xl">{bookingResult?.status==="pending_assignment"?"Prenotazione ricevuta":"Prenotazione confermata"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{calendar.name}</p>

          <div className="mt-5 rounded-xl border bg-muted/30 p-4 text-left">
            <p className="text-sm font-medium first-letter:uppercase">
              {selectedDate && format(selectedDate, "EEEE d MMMM yyyy", { locale: it })}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <Clock className="h-4 w-4 shrink-0" />
              <span className="tabular-nums">{selectedSlot}</span>
              <span>· {durata} minuti</span>
              {fusoDiverso && selectedDate && selectedSlot && (
                <span>· le {oraLocale(selectedDate, selectedSlot)} da te</span>
              )}
            </p>
          </div>

          {bookingResult?.manage_url&&<a href={bookingResult.manage_url} className="mt-3 block text-primary underline">Gestisci appuntamento</a>}
          {settings?.branding.thank_you&&<p className="mt-3 text-sm">{settings.branding.thank_you}</p>}
          {usesGoogleMeet && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-left text-xs text-sky-900">
              <Video className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Il link Google Meet viene creato dall'azienda e aggiunto all'evento in calendario.</span>
            </div>
          )}

          {(addToGoogleUrl || addToOutlookUrl) && (
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              {addToGoogleUrl && (
                <Button variant="outline" className="h-11" asChild>
                  <a href={addToGoogleUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="mr-2 h-4 w-4" />
                    Google Calendar
                  </a>
                </Button>
              )}
              {addToOutlookUrl && (
                <Button variant="outline" className="h-11" asChild>
                  <a href={addToOutlookUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="mr-2 h-4 w-4" />
                    Outlook
                  </a>
                </Button>
              )}
            </div>
          )}

          <p className="mt-4 text-xs text-muted-foreground">
            Riceverai conferma dall'azienda se servono altre informazioni.
          </p>
        </div>
      </div>
    );
  }

  const slotsLoading = !!selectedDate && serverSlotsFetching;
  const canSubmit = selectedDate && selectedSlot && form.first_name.trim() && hasContactMethod && emailIsValid && slots.includes(selectedSlot) && !slotsLoading && !serverSlotsError && (!advanced||!settings?.privacy.required||privacyAccepted) && validateBookingCustomFields(settings?.form_fields??[],customFields);
  // Cosa manca perché il pulsante si accenda: un pulsante grigio senza spiegazione lascia il dubbio.
  const manca = [
    !form.first_name.trim() && "il nome",
    !hasContactMethod && "email o telefono",
    hasContactMethod && !emailIsValid && "un'email valida",
    !validateBookingCustomFields(settings?.form_fields??[],customFields) && "i campi con l'asterisco",
    advanced&&settings?.privacy.required&&!privacyAccepted && "la spunta sulla privacy",
  ].filter(Boolean);
  // Due passi veri: prima quando, poi chi sei. Su telefono il secondo passo
  // prende tutto lo schermo — il calendario resta solo da tablet in su.
  const passo = selectedSlot ? 2 : 1;
  const selectedSummary = selectedDate && selectedSlot
    ? `${format(selectedDate, "EEEE d MMMM yyyy", { locale: it })} alle ${selectedSlot}${
        fusoDiverso ? ` (le ${oraLocale(selectedDate, selectedSlot)} da te)` : ""
      }`
    : null;

  return (
    // Dentro un iframe l'altezza la decide il contenuto: con min-h-screen la
    // pagina e' alta quanto il riquadro, il riquadro si adatta all'altezza
    // della pagina, e i due si rincorrono fino al tetto dei 2000px.
    <div className={cn("bg-muted/30 sm:px-4", dentroIframe ? "py-0 sm:py-4" : "min-h-screen sm:py-10")}>
      <div className={cn(
        "mx-auto max-w-5xl overflow-hidden bg-background sm:rounded-2xl sm:border sm:shadow-sm",
        !dentroIframe && "min-h-screen sm:min-h-0",
      )}>
        {/* The receipt belongs to the submitted selection. Keep the date, slot,
            details and consent stable while that request is in flight. */}
        <fieldset disabled={bookMutation.isPending} className="min-w-0">
        <div className={cn("lg:grid lg:grid-cols-[300px_1fr]", !dentroIframe && "lg:min-h-[640px]")}>
          <aside style={/^#[0-9a-f]{6}$/i.test(settings?.branding.primary_color??"")?{borderTopColor:settings?.branding.primary_color,borderTopWidth:4}:undefined} className="border-b bg-muted/20 px-4 py-5 sm:px-6 lg:border-b-0 lg:border-r lg:p-6">
            <div className="space-y-4 lg:sticky lg:top-6 lg:space-y-6">
              <div>
                {settings?.branding.hero_image_url?.startsWith("https://")&&<img src={settings.branding.hero_image_url} alt="" className="mb-4 h-32 w-full rounded-lg object-cover"/>}
                <div className="mb-4 hidden h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary lg:flex">
                  <CalendarDays className="h-5 w-5" />
                </div>
                <h1 className="text-lg font-semibold tracking-tight sm:text-xl lg:text-2xl lg:font-bold">
                  {settings?.branding.title||calendar.name}
                </h1>
                {metadata?.sede&&<p className="mt-2 text-sm">{metadata.sede.nome} · {[metadata.sede.indirizzo,metadata.sede.citta].filter(Boolean).join(" · ")}</p>}
                {settings?.branding.logo_url?.startsWith("https://")&&<img src={settings.branding.logo_url} alt="" className="my-2 max-h-20 max-w-48 object-contain"/>}
                {(settings?.branding.description||calendar.description) && (
                  <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground lg:line-clamp-none">
                    {settings?.branding.description||calendar.description}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground lg:flex-col lg:items-start lg:gap-3 lg:text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />
                  {durata} minuti
                </span>
                {usesGoogleMeet && (
                  <span className="inline-flex items-center gap-1.5">
                    <Video className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />
                    Google Meet
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" />
                  {nomeFuso(bookingTimezone)}{fusoDiverso && <> · accanto trovi l'ora da te</>}
                </span>
              </div>

              {selectedSummary && (
                <div className="hidden rounded-xl border bg-background p-3 text-sm lg:block">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hai scelto</p>
                  <p className="mt-1.5 font-medium leading-snug first-letter:uppercase">{selectedSummary}</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-2 h-7 gap-1 px-0 text-primary hover:bg-transparent"
                    onClick={() => setSelectedSlot(null)}
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Cambia orario
                  </Button>
                </div>
              )}
            </div>
          </aside>

          <main className="p-4 sm:p-6">
            <div className="lg:hidden">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-medium">{passo === 1 ? "Scegli data e ora" : "Lascia i tuoi dati"}</p>
                <p className="shrink-0 text-xs tabular-nums text-muted-foreground">Passo {passo} di 2</p>
              </div>
              <div className="mt-2 flex gap-1.5" aria-hidden>
                <span className="h-1 flex-1 rounded-full bg-primary" />
                <span className={cn("h-1 flex-1 rounded-full", passo === 2 ? "bg-primary" : "bg-border")} />
              </div>
            </div>

            <div className="mt-5 grid gap-5 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)] md:gap-6 lg:mt-0">
              {/* Passo 1 — la data */}
              <div className={cn("space-y-3", selectedSlot && "hidden md:block")}>
                <p className="hidden text-sm font-medium md:block">Scegli una data</p>
                {/* Senza giorni pubblicati un mese tutto grigio non serve a niente: resta solo
                    il messaggio qui sotto. */}
                {(advanced||!(!availabilityLoading && !availabilityError && availability.length === 0)) && <Calendar
                  mode="single"
                  selected={selectedDate}
                  onSelect={(d) => { setSelectedDate(d); setSelectedSlot(null); }}
                  disabled={isDateDisabled}
                  locale={it}
                  className="w-full rounded-xl border p-2 sm:p-3"
                  classNames={{
                    month: "w-full space-y-4",
                    // Le frecce stanno alla stessa altezza del mese, non sopra i giorni.
                    nav: "absolute inset-x-0 top-0 z-10 !h-7 !min-h-0 flex max-md:!h-8 items-center justify-between",
                    month_grid: "w-full border-collapse",
                    weekdays: "flex justify-between",
                    weekday: "w-full max-w-10 rounded-md text-[0.8rem] font-normal text-muted-foreground",
                    week: "mt-1.5 flex w-full justify-between",
                    // Celle piu' grandi (dito, non mouse) e giorno scelto pieno,
                    // con il numero in bianco: e' l'unico punto della pagina in
                    // cui si capisce dove sei.
                    // Larghe al massimo 40px ma capaci di stringersi: dentro un
                    // riquadro stretto (l'iframe di una pagina, su telefono)
                    // sette celle fisse da 40 uscivano a destra e la domenica
                    // spariva.
                    day: "relative h-10 w-full max-w-10 rounded-lg p-0 text-center text-sm focus-within:relative focus-within:z-20 [&>button]:w-full",
                    selected: "rounded-lg bg-primary [&>button]:text-primary-foreground [&>button:hover]:bg-primary/90 [&>button:hover]:text-primary-foreground",
                  }}
                />}
                {!selectedDate && !availabilityLoading && (advanced||availability.length > 0) && (
                  <p className="text-center text-xs text-muted-foreground md:hidden">
                    Tocca un giorno per vedere gli orari liberi.
                  </p>
                )}
                {availabilityLoading && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Carico i giorni disponibili...
                  </p>
                )}
                {availabilityError && (
                  <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                    {availabilityLoadError instanceof Error
                      ? availabilityLoadError.message
                      : "Non riesco a caricare la disponibilità del calendario."}
                  </p>
                )}
                {!advanced && !availabilityLoading && !availabilityError && availability.length === 0 && (
                  <p className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
                    Questo calendario non ha ancora giorni e orari pubblicati.
                  </p>
                )}
              </div>

              {/* Passo 1b — gli orari · Passo 2 — i dati */}
              {/* Finche' non c'e' una data, su telefono qui non va niente: il
                  riquadro "scegli un giorno" sarebbe solo altro da scorrere. */}
              <div className={cn("space-y-3", !selectedDate && "hidden md:block")}>
                {!selectedDate ? (
                  <div className="flex min-h-[280px] items-center justify-center rounded-xl border border-dashed bg-muted/20 p-6 text-center">
                    <div className="max-w-[15rem]">
                      <CalendarDays className="mx-auto h-8 w-8 text-muted-foreground" />
                      <p className="mt-3 text-sm font-medium">Scegli un giorno</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Gli orari liberi compaiono qui.
                      </p>
                    </div>
                  </div>
                ) : !selectedSlot ? (
                  <>
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm font-medium first-letter:uppercase">
                        {format(selectedDate, "EEEE d MMMM", { locale: it })}
                      </p>
                      {!slotsLoading && slots.length > 0 && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {slots.length} {slots.length === 1 ? "orario libero" : "orari liberi"}
                        </span>
                      )}
                    </div>

                    {serverSlotsError ? <div role="alert" className="rounded border p-4 text-sm">Non riesco a leggere gli orari. Nessuna disponibilità viene presunta.<Button variant="outline" onClick={()=>void reloadSlots()}>Riprova</Button></div> : slotsLoading ? (
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-3">
                        {Array.from({ length: 6 }).map((_, i) => (
                          <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
                        ))}
                      </div>
                    ) : slots.length === 0 ? (
                      <div className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground">
                        Nessun orario libero in questa data. Prova con un altro giorno.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {fasceOrarie(slots).map((fascia) => (
                          <div key={fascia.nome} role="group" aria-label={fascia.nome}>
                            <p className="mb-1.5 text-xs font-medium text-muted-foreground">{fascia.nome}</p>
                            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-3">
                              {fascia.orari.map((slot) => (
                                <button
                                  key={slot}
                                  type="button"
                                  onClick={() => setSelectedSlot(slot)}
                                  className="flex h-12 flex-col items-center justify-center rounded-lg border bg-background text-sm font-medium tabular-nums transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                >
                                  {slot}
                                  {fusoDiverso && (
                                    <span className="text-[10px] font-normal text-muted-foreground">
                                      {oraLocale(selectedDate, slot)} da te
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3 lg:hidden">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium first-letter:uppercase">
                          {format(selectedDate, "EEEE d MMMM", { locale: it })} · {selectedSlot}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {durata} minuti
                          {fusoDiverso ? ` · le ${oraLocale(selectedDate, selectedSlot)} da te` : ""}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-9 shrink-0 gap-1 px-2 text-primary"
                        onClick={() => setSelectedSlot(null)}
                      >
                        <ArrowLeft className="h-4 w-4" />
                        Cambia
                      </Button>
                    </div>

                    <p className="hidden text-sm font-medium md:block">I tuoi dati</p>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="pb-nome" className="inline-flex items-center gap-1.5 text-xs font-medium">
                          <User className="h-3.5 w-3.5" /> Nome *
                        </Label>
                        <Input
                          id="pb-nome"
                          autoComplete="given-name"
                          value={form.first_name}
                          onChange={(e) => setForm(f => ({ ...f, first_name: e.target.value }))}
                          placeholder="Mario"
                          className="h-11 md:h-10"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="pb-cognome" className="text-xs font-medium">Cognome</Label>
                        <Input
                          id="pb-cognome"
                          autoComplete="family-name"
                          value={form.last_name}
                          onChange={(e) => setForm(f => ({ ...f, last_name: e.target.value }))}
                          placeholder="Rossi"
                          className="h-11 md:h-10"
                        />
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="pb-email" className="inline-flex items-center gap-1.5 text-xs font-medium">
                          <Mail className="h-3.5 w-3.5" /> Email
                        </Label>
                        <Input
                          id="pb-email"
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          value={form.email}
                          onChange={(e) => setForm(f => ({ ...f, email: e.target.value }))}
                          placeholder="mario@email.com"
                          aria-invalid={!emailIsValid}
                          className={cn("h-11 md:h-10", !emailIsValid && "border-destructive focus-visible:ring-destructive")}
                        />
                        {!emailIsValid && <p className="text-xs text-destructive">Email non valida.</p>}
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="pb-telefono" className="inline-flex items-center gap-1.5 text-xs font-medium">
                          <Phone className="h-3.5 w-3.5" /> Telefono
                        </Label>
                        <Input
                          id="pb-telefono"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          value={form.phone}
                          onChange={(e) => setForm(f => ({ ...f, phone: e.target.value }))}
                          placeholder="+39 333 1234567"
                          className="h-11 md:h-10"
                        />
                      </div>
                    </div>

                    {/* L'avviso arriva quando serve — all'apertura del modulo
                        sarebbe un rimprovero a chi non ha ancora scritto nulla. */}
                    {!hasContactMethod && !!form.first_name.trim() && (
                      <p className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs text-orange-900 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-200">
                        Lascia almeno email o telefono: servono all'azienda per confermarti l'appuntamento.
                      </p>
                    )}

                    <div className="space-y-1.5">
                      <Label htmlFor="pb-note" className="text-xs font-medium">Note (facoltative)</Label>
                      <Textarea
                        id="pb-note"
                        value={form.notes}
                        onChange={(e) => setForm(f => ({ ...f, notes: e.target.value }))}
                        placeholder="Di cosa vuoi parlare?"
                        className="resize-none text-sm"
                        rows={3}
                      />
                    </div>

                    <label className="sr-only" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={e=>setWebsite(e.target.value)}/></label>
                    {(settings?.form_fields??[]).map(field=><label key={field.key} className="block space-y-1.5"><span className="text-sm font-medium">{field.label}{field.required?" *":""}</span>{field.type==="select"?<select className="h-11 w-full rounded border bg-background px-2" value={customFields[field.key]??""} onChange={e=>setCustomFields(v=>({...v,[field.key]:e.target.value}))}><option value="">Seleziona</option>{(field.options??[]).map(option=><option key={option} value={option}>{option}</option>)}</select>:field.type==="textarea"?<Textarea value={customFields[field.key]??""} maxLength={2000} onChange={e=>setCustomFields(v=>({...v,[field.key]:e.target.value}))}/>:<Input value={customFields[field.key]??""} maxLength={500} onChange={e=>setCustomFields(v=>({...v,[field.key]:e.target.value}))}/>}</label>)}
                    {advanced&&settings?.privacy.required&&<label className="flex items-start gap-2 text-sm"><Checkbox checked={privacyAccepted} onCheckedChange={v=>setPrivacyAccepted(v===true)}/><span>{settings.privacy.text}{settings.privacy.url?.startsWith("https://")&&<a href={settings.privacy.url} target="_blank" rel="noopener noreferrer" className="ml-1 underline">Informativa privacy</a>}</span></label>}
                    {settings?.attribution_enabled&&<label className="flex items-start gap-2 text-sm"><Checkbox checked={trackingAccepted} onCheckedChange={v=>setTrackingAccepted(v===true)}/><span>Consento la misurazione della campagna (facoltativo).</span></label>}
                    {/* Su telefono il tasto resta incollato in basso: con la
                        tastiera aperta sulle note sparirebbe sotto. Dentro un
                        iframe no — li' il riquadro cresce con il contenuto e una
                        barra fissa coprirebbe il modulo. */}
                    <div
                      className={cn(
                        "md:static md:z-auto md:border-0 md:bg-transparent md:px-0 md:pb-0 md:pt-0 md:backdrop-blur-none",
                        !dentroIframe &&
                          "fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur supports-[backdrop-filter]:bg-background/80",
                      )}
                    >
                      <Button
                        className="h-12 w-full text-base md:h-10 md:text-sm"
                        disabled={!canSubmit || bookMutation.isPending}
                        onClick={() => bookMutation.mutate()}
                      >
                        {bookMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Conferma prenotazione
                      </Button>
                      <p className="mt-2 text-center text-xs text-muted-foreground">
                        {canSubmit ? `${format(selectedDate, "EEEE d MMMM", { locale: it })} alle ${selectedSlot}, ${durata} minuti` : manca.length > 0 ? `Per prenotare manca: ${manca.join(", ")}.` : "L'orario non è più libero: scegline un altro."}
                      </p>
                    </div>
                    {!dentroIframe && <div className="h-24 md:hidden" aria-hidden />}
                  </div>
                )}
              </div>
            </div>
          </main>
        </div>
        </fieldset>
      </div>
    </div>
  );
}
