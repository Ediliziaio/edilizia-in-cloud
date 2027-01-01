import { usePostoRicordato } from "@/lib/mobile/postoRicordato";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apriServizio } from "./apriServizio";
import {
  ArrowRight,
  HousePlug,
  Lightbulb,
  Scale,
  FileSearch,
  ShieldCheck,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { sectorLabels } from "@/lib/companyUtils";
import {
  posizione,
  eventi,
  riferimento,
  collegamentoDa,
  pagine,
  type Pulsante,
} from "./posizioni";

export type Contesto = Pulsante & {
  fonte: string;
  evento: string;
  motivo?: string;
  nota?: string;
  zona?: string;
  settore?: string;
  fine?: string;
  luogo?: string;
  iva?: string;
  fornitore?: string;
};
async function leggi(impresa: string, evento: string, rif?: string | null) {
  const { data, error } = await supabase.rpc(
    "servizi_contesto" as never,
    { impresa, evento, riferimento: rif || null } as never,
  );
  if (error) throw error;
  return data as Contesto | null;
}
export function useContesto(
  azienda: string,
  scope: string,
  p: URLSearchParams,
) {
  const origine = p.get("origine") || "",
    rif = p.get("rif"),
    servizio = p.get("servizio"),
    voce = p.get("voce");
  return useQuery({
    queryKey: ["servizi-prefill", azienda, scope, origine, rif, servizio, voce],
    enabled: !!(
      azienda &&
      servizio &&
      Object.hasOwn(pagine, origine) &&
      !p.has("bozza")
    ),
    queryFn: async () => {
      const x = await leggi(azienda, origine, rif);
      return x && x.servizio === servizio && x.voce === voce ? x : null;
    },
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
}
export function compila(x?: Contesto | null) {
  const risposte: Record<string, string> = {};
  if (!x) return risposte;
  const settore = sectorLabels[x.settore || ""];
  if (x.servizio === "marketing") {
    if (x.zona) risposte.Zona = x.zona;
    risposte.Obiettivo =
      x.nota ||
      "Ricevere nuove richieste di preventivo" +
        (settore && settore !== "Altro"
          ? " per " + settore.toLowerCase()
          : "") +
        ".";
  } else if (x.servizio === "enea") {
    if (x.fine) risposte["Fine lavori"] = x.fine;
  } else if (["visure", "rischio"].includes(x.servizio)) {
    if (x.fornitore) risposte.Impresa = x.fornitore;
    if (x.iva) risposte["P. IVA di riferimento"] = x.iva;
    if (x.luogo) risposte.Immobile = x.luogo;
  } else if (
    x.nota &&
    ["legale", "incassi", "numeri", "fisco", "sito"].includes(x.servizio)
  ) {
    risposte.Dettagli = [x.motivo, x.nota].filter(Boolean).join(" · ");
  }
  return risposte;
}
export function SuggerimentoServizio({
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
  const pagina = posizione(path, search) || "",
    rif = riferimento(pagina, path);
  const regole = eventi[pagina] || [];
  const telefono = useIsMobile();
  const [nascosti, nascondi] = useState<string[]>([]);
  const { data, isError, isLoading } = useQuery({
    queryKey: ["servizi-spunti", azienda, utente, pagina, rif],
    enabled: regole.length > 0,
    queryFn: async () =>
      Promise.all(regole.map((evento) => leggi(azienda, evento, rif))),
    staleTime: 15000,
    refetchInterval: 60000,
    retry: false,
  });
  const chiave = (x: Contesto) =>
    [azienda, utente, x.evento, x.fonte].join(":");
  const x = data?.find(
    (v): v is Contesto => !!v?.motivo && !nascosti.includes(chiave(v)),
  );
  const posto = usePostoRicordato(
    ["servizi", azienda, utente, pagina].join(":"),
    isLoading ? undefined : !!x && !isError,
  );
  // Ancora in lettura, ma l'ultima volta qui c'era: stessa altezza della riga vera (min-h-12 più i bordi).
  if (isLoading && posto && telefono)
    return <div aria-hidden="true" className="mb-2 h-[50px]" />;
  if (!x || isError) return null;
  const Icona =
    (
      {
        enea: HousePlug,
        incassi: Scale,
        legale: Scale,
        visure: FileSearch,
        rischio: ShieldCheck,
      } as Record<string, typeof Lightbulb>
    )[x.servizio] || Lightbulb;
  const apri = () => apriServizio(collegamentoDa(x, x.evento, x.fonte));
  const rimanda = () => nascondi((old) => [...old, chiave(x)]);
  // Telefono: una riga sola. Il riquadro intero spingeva la pagina sotto metà schermo.
  if (telefono)
    return (
      <aside
        aria-label="Suggerimento per l’impresa"
        className="mb-2 flex items-center rounded-xl border border-orange-200 bg-orange-50 text-sm dark:border-orange-900 dark:bg-orange-950/30"
      >
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={apri}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-3 text-left"
        >
          <Icona aria-hidden="true" className="size-4 shrink-0 text-orange-600" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs text-muted-foreground">
              <strong className="text-foreground">{x.motivo}</strong>
              {x.nota && " · " + x.nota}
            </span>
            <span className="flex items-center gap-1 font-semibold text-orange-700 dark:text-orange-300">
              <span className="truncate">{x.titolo}</span>
              <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
            </span>
          </span>
        </button>
        <button
          type="button"
          aria-label="Non ora"
          onClick={rimanda}
          className="flex size-11 shrink-0 items-center justify-center text-muted-foreground"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </aside>
    );
  return (
    <aside
      aria-label="Suggerimento per l’impresa"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-orange-200 bg-gradient-to-r from-orange-50 to-card p-4 text-sm shadow-sm dark:from-orange-950/30 dark:border-orange-900"
    >
      <span className="rounded-xl bg-background p-2.5 text-orange-600 shadow-sm">
        <Icona className="size-5" />
      </span>
      <div className="min-w-0 flex-[1_1_260px]">
        <h2 className="font-bold">{x.motivo}</h2>
        <p className="mt-1 break-words text-muted-foreground">{x.nota}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          aria-haspopup="dialog"
          size="sm"
          variant="brand"
          onClick={apri}
        >
          {x.titolo}
          <ArrowRight />{" "}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={rimanda}
        >
          Non ora
        </Button>
      </div>
    </aside>
  );
}
