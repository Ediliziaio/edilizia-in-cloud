SET LOCAL lock_timeout = '5s';

ALTER VIEW public.campo_rapportini_visibili   RESET (security_invoker);
ALTER VIEW public.public_appointment_slots    RESET (security_invoker);
ALTER VIEW public.public_booking_calendars    RESET (security_invoker);
ALTER VIEW public.public_calendar_busy_slots  RESET (security_invoker);
ALTER VIEW public.public_calendar_owner_prefs RESET (security_invoker);