import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { sectorLabels } from "@/lib/companyUtils";
import { pagine, type Pulsante } from "./posizioni";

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
