import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type InfoArchivio = {
  foto?: { bucket: string; path: string };
  origine: string;
  rimborso: string;
  fornitore: string;
  manca: boolean;
  doppia: boolean;
};
export function MiniaturaSpesa({ foto, chiave }: { foto: NonNullable<InfoArchivio["foto"]>; chiave: string }) {
  const [errore, fallita] = useState(false);
  const { data } = useQuery({
    queryKey: ["miniatura-spesa", chiave, foto.bucket, foto.path],
    gcTime: 0,
    staleTime: 220000,
    refetchInterval: 240000,
    retry: false,
    queryFn: async () => {
      const { data } = await supabase.storage
        .from(foto.bucket)
        .createSignedUrl(foto.path, 300, { transform: { width: 88, height: 100, resize: "contain" } });
      return data?.signedUrl ?? null;
    },
  });
  return data && !errore ? (
    <img loading="lazy" src={data} alt="" onError={() => fallita(true)} />
  ) : (
    <span aria-label="Foto allegata">▧</span>
  );
}
