import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { AnnuncioStriscia } from "@/components/company/AnnuncioStriscia";
import {
  annuncioPerAzienda, annuncioScaduto, improntaAnnuncio, leggiAnnunciChiusi, ricordaAnnuncioChiuso,
  type AnnuncioVisibile,
} from "@/lib/admin/annunci";

const MASSIMO_A_SCHERMO = 5;

export function AnnouncementBanner() {
  const { effectiveCompany } = useAuth();
  const [chiusi, setChiusi] = useState<string[]>(leggiAnnunciChiusi);

  const { data: announcements = [] } = useQuery({
    // Chiave diversa da quella della pagina admin, che legge anche gli annunci spenti e scaduti.
    queryKey: queryKeys.platformAnnouncements,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("platform_announcements")
        .select("id, title, content, type, target_status, expires_at")
        .eq("is_active", true)
        .or("expires_at.is.null,expires_at.gt." + new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(50)
        .abortSignal(signal);
      if (error) throw error;
      return data as AnnuncioVisibile[];
    },
    staleTime: 5 * 60 * 1000,
  });

  // La scadenza si ricontrolla qui: la risposta può arrivare dalla memoria del browser.
  const visible = announcements
    .filter((a) => annuncioPerAzienda(a, effectiveCompany?.status) && !annuncioScaduto(a) && !chiusi.includes(improntaAnnuncio(a)))
    .slice(0, MASSIMO_A_SCHERMO);

  if (visible.length === 0) return null;

  return (
    <div>
      {visible.map((a) => (
        <AnnuncioStriscia
          key={a.id}
          title={a.title}
          content={a.content}
          type={a.type}
          onChiudi={() => {
            const impronta = improntaAnnuncio(a);
            ricordaAnnuncioChiuso(impronta);
            setChiusi((prima) => [...prima, impronta]);
          }}
        />
      ))}
    </div>
  );
}
