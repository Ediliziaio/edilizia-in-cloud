import { apriServizio } from "./apriServizio";
import { useQuery } from "@tanstack/react-query";
import {
  ShieldCheck,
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
  const regola = usePulsantePagina(azienda, utente, pagina === "fornitori" ? undefined : pagina);
  if (!regola || !pagina) return null;
  return <AccessoServizio regola={regola} pagina={pagina} rif={riferimento(pagina, path)} />;
}

const brevi: Record<string, string> = {
  "Richiedi una visura": "Visura",
  "Richiedi visura catastale": "Visura catastale",
  "Aggiorna visura aziendale": "Visura aziendale",
  "Analizza il flusso di cassa": "Flusso di cassa",
  "Affida i tuoi social a un esperto": "Gestione social",
  "Fai revisionare il subappalto": "Revisione subappalto",
  "Stipula il contratto con un legale": "Consulenza legale",
  "Analizza la situazione fiscale": "Consulenza fiscale",
  "Pratica Rapida · ENEA": "Pratica ENEA",
};

export function AccessoServizio({regola, pagina, rif, nome}: {
  regola: Pulsante;
  pagina: string;
  rif?: string;
  nome?: string;
}) {
  const id = regola.servizio;
  if (id === "enea" && pagina === "preventivi") return null;
  if (id === "visure" && regola.voce === "Estratto di mappa") return null;

  const Icona =
    (
      {
        legale: Scale,
        numeri: ChartNoAxesCombined,
        enea: HousePlug,
        visure: FileSearch,
        marketing: Megaphone,
        rischio: ShieldCheck,
        incassi: Scale,
      } as Record<string, typeof Package>
    )[id] || Package;
  const { url } = collegamentoDa(regola, pagina, rif);
  const titolo =
    id === "marketing" && (pagina === "marketing" || pagina === "opportunita")
      ? "Trova Nuovi Clienti"
      : regola.titolo;
  const riga = pagina === "fornitori";
  const label = brevi[titolo] ?? titolo;
  return (
    <Button
      type="button"
      data-servizio={id}
      aria-haspopup="dialog"
      aria-label={nome ? label + " · " + nome : label}
      title={titolo}
      onClick={(event) => {
        event.stopPropagation();
        apriServizio({ url, titolo });
      }}
      size="sm"
      variant="outline"
      className={`shrink-0 gap-1.5 rounded-lg border-emerald-200 bg-emerald-50/70 text-xs font-medium text-emerald-800 shadow-none hover:border-emerald-300 hover:bg-emerald-100 hover:text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900 [&_svg]:size-3.5 ${riga ? "h-7 px-2" : "h-8 px-2 lg:px-2.5"}`}
    >
      <Icona aria-hidden />
      <span className={riga ? "max-w-28 truncate" : "hidden max-w-[16vw] truncate lg:inline"}>{label}</span>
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
      !!pagina,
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
