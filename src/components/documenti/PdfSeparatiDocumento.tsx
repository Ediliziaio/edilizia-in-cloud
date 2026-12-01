import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { preparaDocumentiSeparati, type DocumentoSeparato } from "@/lib/documenti/separaPagineDocumento";
import { mimeDocumentoOcr } from "../../../shared/documenti/formati";
import type { SegmentazioneDocumento } from "../../../shared/documenti/segmentazione";

type Props = {
  file: File | null; segmentazione: SegmentazioneDocumento; analysisId?: string;
};

/** Copie solo locali: la conferma non importa, non carica e non analizza i PDF derivati. */
export function PdfSeparatiDocumento(props: Props) {
  const gruppi = JSON.stringify(props.segmentazione);
  const [contesto, setContesto] = useState({ file: props.file, gruppi, analysisId: props.analysisId, revisione: 0 });
  // Una copia o conferma precedente non deve diventare l'output del nuovo originale.
  // I normalizzatori possono ricreare l'oggetto senza cambiarne il contenuto.
  if (contesto.file !== props.file || contesto.gruppi !== gruppi || contesto.analysisId !== props.analysisId)
    setContesto({ file: props.file, gruppi, analysisId: props.analysisId, revisione: contesto.revisione + 1 });
  return <PdfSeparatiSessione key={contesto.revisione} {...props} />;
}

function PdfSeparatiSessione({ file, segmentazione, analysisId }: Props) {
  const t = useT(), confirm = useConfirm();
  const [documenti, setDocumenti] = useState<DocumentoSeparato[]>([]);
  const [occupato, setOccupato] = useState(false), [errore, setErrore] = useState(false);
  const attiva = useRef(true), lavoro = useRef(false);
  useEffect(() => { attiva.current = true; return () => { attiva.current = false; }; }, []);
  if (!file || mimeDocumentoOcr(file) !== "application/pdf" || !segmentazione.segments.length) return null;

  const prepara = async () => {
    if (lavoro.current) return;
    lavoro.current = true; setOccupato(true); setErrore(false);
    try {
      const accettato = await confirm({
        title: t("Prepara PDF separati"),
        description: t("Confermi i gruppi di pagine mostrati? Verranno preparate copie da scaricare, senza importazione o lettura AI automatica. L'originale resta conservato."),
        confirmLabel: t("Prepara le copie"), cancelLabel: t("Torna al documento"), variant: "default",
      });
      if (!accettato || !attiva.current) return;
      const copie = await preparaDocumentiSeparati({ file, segmentazione, confermaUtente: true, originalAnalysisId: analysisId });
      if (attiva.current) setDocumenti(copie);
    } catch { if (attiva.current) setErrore(true); }
    finally { lavoro.current = false; if (attiva.current) setOccupato(false); }
  };
  const scarica = (documento: DocumentoSeparato) => {
    const url = URL.createObjectURL(documento.file), link = document.createElement("a");
    link.href = url; link.download = documento.file.name.replace(/[\\/]/g, "_");
    document.body.appendChild(link);
    try { link.click(); }
    finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  };
  return <div className="space-y-2 border-t border-amber-200 pt-2">
    <Button type="button" size="sm" variant="outline" disabled={occupato} onClick={() => void prepara()}>
      {occupato ? t("Preparo i PDF…") : t("Prepara PDF separati")}
    </Button>
    {errore && <p role="alert">{t("Non riesco a separare il PDF. Verifica che sia l'originale corretto e che i gruppi coprano tutte le pagine senza sovrapporsi.")}</p>}
    {documenti.length > 0 && <>
      <p>{t("Copie pronte sul dispositivo: non sono ancora importate né analizzate.")}</p>
      <ul className="space-y-1">{documenti.map((documento, i) => <li key={i}>
        <Button type="button" size="sm" variant="outline" onClick={() => scarica(documento)}>{t("Scarica {nome}", { nome: documento.file.name })}</Button>
      </li>)}</ul>
    </>}
  </div>;
}
