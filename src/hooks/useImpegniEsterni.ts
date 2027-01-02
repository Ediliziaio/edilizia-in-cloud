import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { chiaveImpegni, finestraImpegni, leggiPagine, type AmbitoImpegni } from "@/lib/calendar/disponibilita";
import type { GoogleBusySlot } from "@/types/calendar";

const campi = "id,start_at,end_at,summary,is_all_day,user_id";
const fonti = {
  google: (azienda: string) => supabase.from("google_calendar_busy_slots").select(`${campi},google_calendar_id,google_event_id`).eq("company_id", azienda),
  apple: (azienda: string) => supabase.from("apple_calendar_busy_slots").select(`${campi},google_calendar_id:caldav_calendar_url`).eq("company_id", azienda),
  outlook: (azienda: string) => supabase.from("outlook_calendar_busy_slots").select(`${campi},google_calendar_id:outlook_event_id`).eq("company_id", azienda),
};
const vuoto: GoogleBusySlot[] = [];

export function useImpegniEsterni(provider: keyof typeof fonti, ambito: AmbitoImpegni, attivo: boolean) {
  const { azienda, utente, visibilita } = ambito;
  const enabled = !!azienda && !!utente && attivo;
  const query = useQuery({
    queryKey: chiaveImpegni(provider, ambito),
    enabled,
    staleTime: 120_000,
    queryFn: async ({signal}) => {
      if (!azienda || !utente || !attivo) return vuoto;
      const { da, fino } = finestraImpegni(ambito);
      const righe = await leggiPagine<GoogleBusySlot>((inizio, fine) => {
        const q = fonti[provider](azienda).lt("start_at", fino).gt("end_at", da);
        if (visibilita === "personale") q.eq("user_id", utente);
        return q.order("start_at").order("id").range(inizio, fine).abortSignal(signal);
      }, signal);
      return righe.map(r => ({ ...r, provider }));
    },
  });
  return { data: enabled && query.data ? query.data : vuoto, error: enabled ? query.error : null,
    refetch: query.refetch, updatedAt: enabled ? query.dataUpdatedAt : 0 };
}

export function useCollegamentiGoogle(ambito: AmbitoImpegni, ids: string[], attivo: boolean) {
  const { azienda, utente } = ambito;
  const enabled = !!azienda && !!utente && attivo && ids.length > 0;
  const query = useQuery({
    queryKey: ["gcal-crm-event-ids", azienda, utente, ambito.visibilita, ids],
    enabled,
    staleTime: 120_000,
    queryFn: async ({signal}) => {
      const tutti: { appointment_id: string | null; google_event_id: string; source: string }[] = [];
      if (!azienda || !enabled) return tutti;
      for (let i = 0; i < ids.length; i += 100) {
        const righe = await leggiPagine((da, a) => supabase.from("google_calendar_event_map")
          .select("appointment_id,google_event_id,source").eq("company_id", azienda)
          .in("appointment_id", ids.slice(i, i + 100)).order("id").range(da, a).abortSignal(signal), signal);
        tutti.push(...righe);
      }
      return tutti;
    },
  });
  return { data: enabled ? query.data : undefined, error: enabled ? query.error : null, refetch: query.refetch };
}
