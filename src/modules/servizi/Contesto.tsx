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
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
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
const locale =
  import.meta.env.DEV &&
  import.meta.env.VITE_SUPABASE_URL === "http://127.0.0.1:58980";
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
      locale &&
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
  const [nascosti, nascondi] = useState<string[]>([]);
  const { data, isError } = useQuery({
    queryKey: ["servizi-spunti", azienda, utente, pagina, rif],
    enabled: locale && regole.length > 0,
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
  if (!x || isError || !locale) return null;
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
          onClick={() => apriServizio(collegamentoDa(x, x.evento, x.fonte))}
        >
          {x.titolo}
          <ArrowRight />{" "}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => nascondi((old) => [...old, chiave(x)])}
        >
          Non ora
        </Button>
      </div>
    </aside>
  );
}
