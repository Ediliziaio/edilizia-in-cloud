import { apriServizio } from "./apriServizio";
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
import {
  posizione,
  type Pulsante,
  collegamentoDa,
  riferimento,
} from "./posizioni";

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
  const regola = usePulsantePagina(azienda, utente, pagina);
  if (!regola?.servizio || !pagina) return null;
  const id = regola.servizio;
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
  const { titolo, url } = collegamentoDa(
    regola,
    pagina,
    riferimento(pagina, path),
  );
  return (
    <Button
      type="button"
      aria-haspopup="dialog"
      aria-label={titolo}
      title={titolo}
      onClick={() => apriServizio({ url, titolo })}
      size="sm"
      variant="outline"
      className="shrink-0 rounded-full border-orange-200 bg-orange-50/60 hover:bg-orange-100 dark:border-orange-900 dark:bg-orange-950/30"
    >
      <Icona className="text-orange-600" />
      <span className="hidden lg:inline max-w-[25vw] truncate">{titolo}</span>
    </Button>
  );
}

export function usePulsantePagina(
  azienda: string,
  utente: string,
  pagina?: string,
) {
  const { data: regola, isError } = useQuery({
    queryKey: ["servizi-pulsante", azienda, utente, pagina],
    enabled:
      !!azienda &&
      !!utente &&
      !!pagina &&
      import.meta.env.DEV &&
      import.meta.env.VITE_SUPABASE_URL === "http://127.0.0.1:58980",
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "servizi_pulsante" as never,
        { impresa: azienda, pagina } as never,
      );
      if (error) throw error;
      return data as Pulsante | null;
    },
    retry: false,
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });
  return isError ? null : regola;
}
