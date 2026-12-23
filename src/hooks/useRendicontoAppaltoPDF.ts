/**
 * useRendicontoAppaltoPDF — stampa il rendiconto da mandare al committente.
 *
 *   const { stampa, isGenerating } = useRendicontoAppaltoPDF();
 *   await stampa(salId);   // scarica Rendiconto-{numero}.pdf
 *
 * Legge il documento, le sue righe congelate, i cantieri a cui appartengono,
 * il contratto e le due anagrafiche; raggruppa per cantiere e genera il PDF.
 *
 * Le righe NON si rileggono dalle tariffe: si leggono dal rendiconto, dove sono
 * state congelate. È il senso del congelamento — la carta che il committente ha
 * in mano deve restare quella anche se domani il listino cambia.
 *
 * `@react-pdf/renderer` e il template arrivano con un import dinamico al primo
 * click, come in useShipmentDDTPDF: sono il pezzo pesante del bundle.
 *
 * Fase 5 del Modulo Appaltatori (28/10/2026).
 *
 * Dall'08/12/2026 legge anche il modello PDF `rendiconto_appalto` dell'azienda (Modelli PDF) e lo
 * passa al documento: senza modello salvato il PDF resta identico a quello di prima.
 */
import { useCallback, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { logger } from "@/utils/logger";
import { datiRendicontoAppalto } from "@/lib/appalto/documentoSal";
import { leggiModelloPdf } from "@/lib/modelliPdf/repository";
import { leggiModelloPdfConAvviso } from "@/lib/modelliPdf/leggiConAvviso";

let pdfModulePromise: Promise<{
  pdf: typeof import("@react-pdf/renderer").pdf;
  RendicontoAppaltoPDF: typeof import("@/components/orders/RendicontoAppaltoPDF").RendicontoAppaltoPDF;
}> | null = null;

function loadPdfModule() {
  if (!pdfModulePromise) {
    pdfModulePromise = Promise.all([
      import("@react-pdf/renderer"),
      import("@/components/orders/RendicontoAppaltoPDF"),
    ]).then(([pdfMod, tplMod]) => ({
      pdf: pdfMod.pdf,
      RendicontoAppaltoPDF: tplMod.RendicontoAppaltoPDF,
    })).catch((error: unknown) => {
      pdfModulePromise = null;
      throw new Error("Impossibile caricare il generatore del rendiconto. Riprova o ricarica la pagina.", { cause: error });
    });
  }
  return pdfModulePromise;
}

export function useRendicontoAppaltoPDF() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const companyName = effectiveCompany?.name;
  const [isGenerating, setIsGenerating] = useState(false);
  // setState non è sincrono: due click ravvicinati vedrebbero entrambi false.
  const inCorso = useRef(false);

  const stampa = useCallback(
    /** Con `soloFile` restituisce il PDF senza scaricarlo (per mandarlo in firma). */
    async (salId: string, opzioni?: { soloFile?: boolean }): Promise<Blob | null> => {
      if (!companyId) {
        toast.error("Nessuna azienda attiva");
        return null;
      }
      if (inCorso.current) return null;
      inCorso.current = true;
      setIsGenerating(true);
      try {
        const dati = await datiRendicontoAppalto(companyId, companyName, salId);
        // Il modello dei Modelli PDF. Chi lo stampa ha il PDF davanti: se la lettura non riesce esce con lo standard e un
        // avviso. Chi lo manda in firma non lo vede prima dell'email: lì si ferma e si riprova (22/12/2026).
        const modello = opzioni?.soloFile
          ? await leggiModelloPdf(companyId, "rendiconto_appalto")
          : await leggiModelloPdfConAvviso(companyId, "rendiconto_appalto");

        const { pdf, RendicontoAppaltoPDF } = await loadPdfModule();
        const blob = await pdf(
          RendicontoAppaltoPDF({ ...dati, modello }),
        ).toBlob();
        if (opzioni?.soloFile) return blob;

        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Rendiconto-${dati.numero}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return blob;
      } catch (e) {
        logger.error("useRendicontoAppaltoPDF", e);
        toast.error("Rendiconto non stampato", {
          description: e instanceof Error ? e.message : "Riprova",
        });
        return null;
      } finally {
        inCorso.current = false;
        setIsGenerating(false);
      }
    },
    [companyId, companyName],
  );

  return { stampa, isGenerating };
}
