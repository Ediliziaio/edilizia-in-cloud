import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { DirezioneSync } from "@/lib/calendar/direzioneSync";

export interface TeamAccount {
  id: string;
  user_id: string;
  provider: "google" | "apple" | "outlook";
  account: string | null;
  status: string;
  history?: {at:string; status:"ok"|"error"|"in_progress"}[] | null;
  last_sync_at: string | null;
}
export interface TeamOverview {
  flags: { inbound: boolean; importAll: boolean };
  people: { id: string; first_name: string; last_name: string }[];
  accounts: TeamAccount[];
  calendars: {
    id: string;
    name: string;
    owner_id: string;
    calendar_type?: string;
    external_connection_id: string | null;
    external_calendar_name: string | null;
    external_calendar_id: string | null;
    is_active: boolean;
  }[];
  teams: { google_connection_id: string; google_calendar_id: string }[];
  settings: {
    user_id: string;
    connection_id: string;
    primary_calendar_id: string | null;
    conflict_calendar_ids: string[] | null;
    sync_mode: string;
    event_privacy: string;
    import_google_events_to_crm: boolean;
    updated_at: string;
  }[];
  prefs: {
    user_id: string;
    sync_direction: DirezioneSync;
    sync_enabled: boolean;
    updated_at: string;
  }[];
}
export function useTeamCalendars(enabled = true) {
  const { effectiveCompany, user, role } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["team-calendars", companyId, user?.id, role],
    enabled: enabled && !!companyId && !!user?.id,
    staleTime: 30000,
    retry: 1,
    queryFn: async () => {
      const { error, data } = await supabase.functions.invoke(
        "google-calendar-auth",
        { body: { companyId, action: "team-overview" } },
      );
      if (error || !Array.isArray(data?.accounts)) {
        throw new Error("Impossibile verificare i collegamenti");
      }
      return data as TeamOverview;
    },
  });
}
