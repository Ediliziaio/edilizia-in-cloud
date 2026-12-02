import { useEffect, useRef, useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { salvaDocumento } from "@/lib/mobile/salvaDocumento";
import type { BozzaWordPos } from "@/lib/sicurezza/posDocx";

/** Copia modificabile della bozza visualizzata, senza salvataggi o servizi AI. */
export function EsportaWordPos({ dati }: { dati: BozzaWordPos }) {
  return <AzioneEsportaWordPos key={JSON.stringify(dati)} dati={dati} />;
}

function AzioneEsportaWordPos({ dati }: { dati: BozzaWordPos }) {
  const t = useT();
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState(false);
  const lavoro = useRef(0);
  const occupato = useRef(false);
  useEffect(() => () => { lavoro.current++; occupato.current = false; }, []);

  async function scarica() {
    if (occupato.current) return;
    occupato.current = true;
    const numero = ++lavoro.current;
    setInCorso(true); setErrore(false);
    try {
      const { generaDocxBozzaPos, MIME_DOCX_POS, nomeDocxBozzaPos } = await import("@/lib/sicurezza/posDocx");
      if (numero !== lavoro.current) return;
      const bytes = generaDocxBozzaPos(dati);
      await salvaDocumento(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME_DOCX_POS }), nomeDocxBozzaPos(dati.codiceCommessa));
    } catch {
      if (numero === lavoro.current) setErrore(true);
    } finally {
      if (numero === lavoro.current) { occupato.current = false; setInCorso(false); }
    }
  }
  return <div className="space-y-1">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">{t("Copia di lavoro modificabile, senza allegati originali.")}</p>
      <Button type="button" size="sm" variant="outline" disabled={inCorso} onClick={() => void scarica()}>
        {inCorso ? <Loader2 className="mr-1 size-4 animate-spin" aria-hidden="true" /> : <FileDown className="mr-1 size-4" aria-hidden="true" />}
        {t("Scarica bozza Word")}
      </Button>
    </div>
    {errore && <p role="alert" className="text-xs text-destructive">{t("Non riesco a preparare il documento Word. Riprova.")}</p>}
  </div>;
}
