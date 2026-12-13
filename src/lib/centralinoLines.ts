import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";

export type VoiceLine = {
  line_id: string;
  numero: string;
  agent_id: string | null;
  browser: boolean;
  fish: boolean;
  eleven: boolean;
  route: string;
};

export function useVoiceLines(enabled = true) {
  const company = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["centralino-lines", company],
    enabled: !!company && enabled,
    refetchInterval: 60000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "centralino_lines" as never,
        { p_company: company } as never,
      );
      if (error) throw new Error("Non riesco a verificare le linee aziendali.");
      return (data || []) as unknown as VoiceLine[];
    },
  });
}
