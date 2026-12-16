import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useRef, useState } from "react";
import CampoAudioRecorder from "@/components/campo/CampoAudioRecorder";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export default function AudioNota({
  company,
  aggiungi,
  chiudi,
}: {
  company: string;
  aggiungi: (s: string) => boolean;
  chiudi: () => void;
}) {
  const invio = useRef<AbortController | null>(null);
  const [lingua, scegli] = useState("it");
  const [occupato, attendi] = useState(false);
  const [testo, trascritto] = useState("");
  useEffect(
    () => () => {
      invio.current?.abort();
    },
    [],
  );
  async function trascrivi(blob: Blob, secondi: number) {
    if (invio.current) return;
    const ctrl = new AbortController();
    invio.current = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 70000);
    attendi(true);
    try {
      const body = new FormData();
      body.append("company", company);
      body.append(
        "audio",
        blob,
        blob.type.includes("mp4") ? "nota.m4a" : "nota.webm",
      );
      body.append("language", lingua);
      body.append("duration_seconds", String(secondi));
      const { data, error } = await supabase.functions.invoke(
        "programmazione-interpreta",
        { body, signal: ctrl.signal },
      );
      if (
        error ||
        typeof data?.testo !== "string" ||
        !data.testo.trim() ||
        data.testo.length > 16000
      )
        throw Error();
      if (!ctrl.signal.aborted) trascritto(data.testo);
    } catch {
      if (!ctrl.signal.aborted)
        toast.error(
          "Trascrizione non disponibile. Controlla rete e limite giornaliero.",
        );
      throw Error("Trascrizione interrotta");
    } finally {
      clearTimeout(timer);
      invio.current = null;
      attendi(false);
    }
  }
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <p>
        Da 3 secondi a 3 minuti. Riascolta prima di inviare. La trascrizione usa
        crediti e invia l’audio al servizio OpenAI. Il gestionale non archivia
        la registrazione.
      </p>
      {testo ? (
        <>
          <textarea
            className="w-full rounded border p-2"
            aria-label="Trascrizione da verificare"
            value={testo}
            onChange={(e) => trascritto(e.target.value)}
          />
          <Button
            onClick={() => {
              if (aggiungi(testo)) chiudi();
            }}
          >
            Inserisci nella nota
          </Button>
        </>
      ) : (
        <>
          <UniformSelect
            aria-label="Lingua della registrazione"
            disabled={occupato}
            value={lingua}
            onChange={(e) => scegli(e.target.value)}
          >
            <option value="it">Italiano</option>
            <option value="ro">Română</option>
            <option value="en">English</option>
            <option value="es">Español</option>
          </UniformSelect>
          <CampoAudioRecorder
            confirmLabel="Invia per trascrivere"
            disabled={occupato}
            onConfirm={trascrivi}
          />
        </>
      )}
      <Button variant="outline" disabled={occupato} onClick={chiudi}>
        Annulla
      </Button>
    </div>
  );
}
