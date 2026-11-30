import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { pdfDocumentoBlob } from "@/lib/fatturazione/generatePDF";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * L'anteprima della scheda documento mostra il PDF VERO (30/11/2026).
 *
 * Il titolare: «devi mandare esattamente il PDF che si scarica» e poi «fai anche
 * l'anteprima col PDF». Prima qui si disegnava una pagina HTML somigliante: era comoda
 * da vedere ma non era il documento, e le piccole differenze (logo, misure, riquadri)
 * facevano dubitare di quello che partiva al cliente. Ora si guarda il file che il
 * server genera: lo stesso che «Salva PDF» scarica e che il cliente riceve in allegato,
 * con il logo nella misura e nella posizione scelte in Impostazioni → Fatturazione.
 *
 * Se il PDF non si genera (rete, permessi, un documento appena creato), si ricade sul
 * disegno HTML passato in `riserva`: meglio un'anteprima somigliante che un riquadro vuoto.
 */
export function AnteprimaPdfDocumento({
  documentoId,
  riserva,
  /** Si rigenera quando cambia: basta passare `version` o `updated_at` del documento. */
  versione,
}: {
  documentoId: string;
  riserva?: React.ReactNode;
  versione?: string | number | null;
}) {
  const t = useT();
  /**
   * Uno stato solo, con dentro la chiave del documento a cui appartiene: così l'effetto
   * non azzera niente in modo sincrono (lo vieta `react-hooks/set-state-in-effect`) e
   * una risposta in ritardo non può sovrascrivere l'anteprima di un altro documento.
   */
  const chiave = `${documentoId}|${versione ?? ""}`;
  const [esito, setEsito] = useState<{ chiave: string; url?: string; errore?: string } | null>(null);
  const urlCorrente = useRef<string | null>(null);

  useEffect(() => {
    let annullato = false;
    (async () => {
      try {
        const { blob } = await pdfDocumentoBlob(documentoId);
        if (annullato) return;
        const nuovo = URL.createObjectURL(blob);
        if (urlCorrente.current) URL.revokeObjectURL(urlCorrente.current);
        urlCorrente.current = nuovo;
        setEsito({ chiave, url: nuovo });
      } catch (e) {
        if (!annullato) setEsito({ chiave, errore: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => { annullato = true; };
  }, [documentoId, chiave]);

  // Finché l'esito è quello del documento precedente vale come «sto ancora caricando».
  const corrente = esito?.chiave === chiave ? esito : null;
  const url = corrente?.url ?? null;
  const errore = corrente?.errore ?? null;

  // L'oggetto URL vive quanto il componente: si libera all'uscita, non a ogni giro.
  useEffect(() => () => {
    if (urlCorrente.current) URL.revokeObjectURL(urlCorrente.current);
    urlCorrente.current = null;
  }, []);

  if (errore) {
    return (
      <div className="w-full">
        {riserva}
        <p className="mt-2 text-center text-xs text-amber-600">
          {t("Anteprima del PDF non disponibile ({errore}): qui sotto il disegno del documento.", { errore })}
        </p>
      </div>
    );
  }

  if (!url) {
    return (
      <div className="flex min-h-[60vh] w-full items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("Preparo l'anteprima del documento…")}
      </div>
    );
  }

  return (
    <iframe
      title={t("Anteprima del documento")}
      src={`${url}#toolbar=0&navpanes=0&view=FitH`}
      className="h-[min(80vh,1000px)] w-full rounded-lg border bg-white"
    />
  );
}
