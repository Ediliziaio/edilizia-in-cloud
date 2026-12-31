import { useBlobRef } from "./useBlobRef";
import { haFilmatoDemo } from "../../../shared/planimetrie/regiaSeedance";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";

const messaggi: Record<string, string> = {
  attesa: "Generazione in corso. Puoi riaprire questa versione e controllare l’esito.",
  completato: "Video pronto. Scarica subito il file prima della scadenza del collegamento.",
  assente: "Nessun video disponibile per questo progetto e questa versione.",
  prenotato: "La clip pilota è già stata richiesta. Controlla l’esito dal progetto originale.",
  incerto: "Invio non confermato. Verifica la richiesta prima di riprovare.",
  fallito: "Generazione non riuscita. Nessun nuovo invio automatico.",
  configurazione: "Servizio video non configurato. Puoi scaricare le scene.",
  scaduto: "Il video non è più disponibile sul servizio.",
  riprova: "Impossibile verificare il video. Controlla l’esito senza ripetere l’invio.",
};

export function VideoCasaAI({ pianta, versione }: { pianta: string; versione: number }) {
  const [nota, set] = useState("");
  return (
    <Button
      variant="outline"
      onClick={async () => {
        const { data, error } = await supabase.functions.invoke("planimetria-video", {
          body: { pianta, versione, azione: "scarica" },
        });
        if (!error && data instanceof Blob) scaricaBlob(data, "casa-seedance.mp4");
        else set(messaggi[data?.stato] ?? "Video non disponibile.");
      }}
    >
      Recupera clip pilota precedente {nota}
    </Button>
  );
}

export function FilmatoDemo({ pianta, versione }: { pianta: string; versione: number }) {
  const [file, setFile] = useState<Blob>();
  const [stato, setStato] = useState<"pronto" | "caricamento" | "errore">("pronto");
  const ref = useBlobRef<HTMLVideoElement>(file, "src");
  if (!haFilmatoDemo(pianta, versione)) return null;
  async function apri() {
    setStato("caricamento");
    try {
      const { data, error } = await supabase.functions.invoke("planimetria-video", {
        body: { pianta, versione, azione: "demo" },
      });
      if (error || !(data instanceof Blob) || !data.size) throw Error();
      setFile(data.slice(0, data.size, "video/mp4"));
      setStato("pronto");
    } catch {
      setStato("errore");
    }
  }
  return (
    <section className="space-y-2 rounded-xl border bg-muted/20 p-3 text-sm">
      <strong>Soggiorno in rovere · Seedance 2.5</strong>
      <p>
        Filmato dimostrativo · 5 s · 720p. Luce e decorazioni sono indicative. La visione non consuma crediti.
      </p>
      {file ? (
        <>
          <video
            aria-label="Soggiorno in rovere"
            className="mx-auto max-h-[45dvh] w-full rounded-lg bg-black"
            controls
            playsInline
            ref={ref}
            onError={() => setStato("errore")}
          />
          <Button variant="outline" onClick={() => scaricaBlob(file, "Trilocale-rovere-720p.mp4")}>
            Scarica MP4 · 720p
          </Button>
        </>
      ) : (
        <Button disabled={stato === "caricamento"} onClick={() => void apri()}>
          {stato === "caricamento" ? "Caricamento…" : "Apri video demo"}
        </Button>
      )}
      {stato === "errore" && <p role="alert">Video non disponibile per la riproduzione. Riprova tra poco.</p>}
    </section>
  );
}
