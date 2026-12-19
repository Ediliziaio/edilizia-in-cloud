import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { CHIAVE_ARCHIVIO } from "../../supabase/functions/_shared/condizioniArchivio";
import { enrichBagniPdf } from "@/hooks/useBagniPDF";
import { BagniPDF } from "@/components/bagni/BagniPDF";
import { enrichTettiPdf } from "@/hooks/useTettiPDF";
import { TettiPDF } from "@/components/tetti/TettiPDF";
import { enrichRistrutturazionePdf } from "@/hooks/useRistrutturazionePDF";
import { RistrutturazionePDF } from "@/components/ristrutturazione/RistrutturazionePDF";
import { enrichClimatizzazionePdf } from "@/hooks/useClimatizzazionePDF";
import { ClimatizzazionePDF } from "@/components/climatizzazione/ClimatizzazionePDF";
import { enrichElettricoPdf } from "@/hooks/useElettricoPDF";
import { ElettricoPDF } from "@/components/elettrico/ElettricoPDF";
import { enrichPavimentiPdf } from "@/hooks/usePavimentiPDF";
import { PavimentiPDF } from "@/components/pavimenti/PavimentiPDF";
import { enrichPiscinePdf } from "@/hooks/usePiscinePDF";
import { PiscinePDF } from "@/components/piscine/PiscinePDF";
import { enrichTermoidraulicoPdf } from "@/hooks/useTermoidraulicoPDF";
import { TermoidraulicoPDF } from "@/components/termoidraulico/TermoidraulicoPDF";

import { enrichForPdfPublic } from "@/hooks/useSerramentoPDF";
import { SerramentoPDF } from "@/components/serramenti/SerramentoPDF";
import { richieste } from "./shims/dbChat";
import type { SupabaseClient } from "@supabase/supabase-js";

export function renderConSessione(db: SupabaseClient, modulo: string, input: any) {
  return richieste.run(db, () => renderModello(modulo, input));
}

// Rigenera con node scripts/bgn-render/build.mjs --mcp
export async function renderModello(modulo: string, input: any): Promise<Uint8Array> {
  const { progetto, condizioni_archivio } = input;
  const template = progetto.modello_snapshot.template;
  if (condizioni_archivio) template[CHIAVE_ARCHIVIO] = condizioni_archivio;
  const render = async (data: any, Component: React.ComponentType<any>) => {
    for (const [actual, saved] of [[data.totali.totale, progetto.totale], [data.totali.imponibile, progetto.totale_imponibile]]) {
      if (!Number.isFinite(actual) || !Number.isFinite(saved) || Math.abs(actual - saved) > 0.005)
        throw new Error("Totali diversi dal progetto");
    }
    return new Uint8Array(await renderToBuffer(<Component {...data} />));
  };
  if (modulo === "serramenti") {
    const detail = { ...input.detail, progetto, media: input.media };
    const data = await enrichForPdfPublic({ detail, company: input.company, useFreshTemplate: true });
    return new Uint8Array(await renderToBuffer(<SerramentoPDF {...data} />));
  }
  switch (modulo) {
    case "bagni": return render(await enrichBagniPdf(input), BagniPDF);
    case "tetti": return render(await enrichTettiPdf(input), TettiPDF);
    case "ristrutturazione": return render(await enrichRistrutturazionePdf(input), RistrutturazionePDF);
    case "climatizzazione": return render(await enrichClimatizzazionePdf(input), ClimatizzazionePDF);
    case "elettrico": return render(await enrichElettricoPdf(input), ElettricoPDF);
    case "pavimenti": return render(await enrichPavimentiPdf(input), PavimentiPDF);
    case "piscine": return render(await enrichPiscinePdf(input), PiscinePDF);
    case "termoidraulico": return render(await enrichTermoidraulicoPdf(input), TermoidraulicoPDF);
    default: throw new Error("Modulo sconosciuto");
  }
}
