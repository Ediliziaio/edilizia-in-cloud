import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Package,
  Scale,
  ChartNoAxesCombined,
  HousePlug,
  FileSearch,
  Megaphone,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { posizione, pulsanti } from "./posizioni";

export function PulsanteServizio({
  azienda,
  utente,
  path,
  search,
}: {
  azienda: string;
  utente: string;
  path: string;
  search: string;
}) {
  const pagina = posizione(path, search);
  const { data: id, isError } = useQuery({
    queryKey: ["servizi-pulsante", azienda, utente, pagina],
    enabled:
      !!pagina &&
      import.meta.env.DEV &&
      import.meta.env.VITE_SUPABASE_URL === "http://127.0.0.1:58980",
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "servizi_pulsante" as never,
        { impresa: azienda, pagina } as never,
      );
      if (error) throw error;
      return typeof data === "string" ? String(data) : null;
    },
    retry: false,
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });
  if (!id || !pagina || isError) return null;
  const Icona =
    (
      {
        legale: Scale,
        numeri: ChartNoAxesCombined,
        enea: HousePlug,
        visure: FileSearch,
        marketing: Megaphone,
      } as Record<string, typeof Package>
    )[id] || Package;
  const titolo = pulsanti[id] || "Scopri servizio";
  return (
    <Button
      asChild
      size="sm"
      variant="outline"
      className="shrink-0 rounded-full"
    >
      <Link
        to={
          "/azienda/servizi?vista=catalogo&servizio=" + encodeURIComponent(id)
        }
        aria-label={titolo}
        title={titolo}
      >
        <Icona className="text-orange-600" />
        <span className="hidden xl:inline">{titolo}</span>
      </Link>
    </Button>
  );
}
