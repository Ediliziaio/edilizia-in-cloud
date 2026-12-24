import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { pdfDocumentoBlob } from "@/lib/fatturazione/generatePDF";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

/** Il foglio di riserva è largo 210mm: su tablet e telefono si rimpicciolisce quanto serve, altrimenti il lato destro resta tagliato. */
function FoglioAdattato({ children }: { children: ReactNode }) {
  const posto = useRef<HTMLDivElement>(null);
  const [scala, setScala] = useState(1);
  useLayoutEffect(() => {
    const el = posto.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const misura = () => { if (el.clientWidth) setScala(Math.min(1, el.clientWidth / 800)); };
    misura();
    const osserva = new ResizeObserver(misura);
    osserva.observe(el);
    return () => osserva.disconnect();
  }, []);
  return <div ref={posto} className="w-full overflow-hidden"><div style={{ zoom: scala }}>{children}</div></div>;
}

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
 *
 * Il file lo tiene react-query per dieci minuti: riaprendo la stessa fattura — e capita
 * di continuo, aprendo e chiudendo le schede — il server non la rigenera da capo. La
 * chiave porta dentro `versione`, quindi appena il documento cambia l'anteprima si
 * rifà, e non si rischia di guardare un PDF vecchio.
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
  const chiave = `${documentoId}|${versione ?? ""}`;

  const { data: blob, isError, error: erroreQuery } = useQuery({
    queryKey: ["anteprima-pdf-documento", chiave],
    enabled: !!documentoId,
    retry: false,
    staleTime: 10 * 60_000,
    gcTime: 15 * 60_000,
    queryFn: async () => (await pdfDocumentoBlob(documentoId)).blob,
  });

  // L'indirizzo del blob si ricava dal blob, non si mette in uno stato dentro un
  // effetto (`react-hooks/set-state-in-effect`): l'effetto qui serve solo a liberarlo
  // quando il file cambia o la scheda si chiude.
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const errore = isError ? messaggioErrore(erroreQuery) : null;

  if (errore) {
    return (
      <div className="w-full">
        <FoglioAdattato>{riserva}</FoglioAdattato>
        <p className="mt-2 text-center text-xs text-orange-700 dark:text-orange-300">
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
