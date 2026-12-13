import { useCallback, useEffect, useRef, useState } from "react";
import type { FormatoCasa, ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";

const messaggi: Record<string, string> = {
  attesa:
    "Generazione in corso. Puoi riaprire questa versione e controllare l’esito.",
  completato:
    "Video pronto. Scarica subito il file prima della scadenza del collegamento.",
  assente: "Nessun video disponibile per questo progetto e questa versione.",
  prenotato:
    "La clip pilota è già stata richiesta. Controlla l’esito dal progetto originale.",
  incerto: "Invio non confermato. Verifica la richiesta prima di riprovare.",
  fallito: "Generazione non riuscita. Nessun nuovo invio automatico.",
  configurazione: "Servizio video non configurato. Puoi scaricare le scene.",
  scaduto: "Il video non è più disponibile sul servizio.",
  riprova:
    "Impossibile verificare il video. Controlla l’esito senza ripetere l’invio.",
};

function immagine(blob: Blob): Promise<string> {
  return new Promise((ok, ko) => {
    if (blob.type !== "image/png" || blob.size > 1124900) {
      ko(new Error("Dimensioni"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result));
    reader.onerror = () => ko(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function VideoCasaAI({ pianta, versione, scene, vista, formato }: {
  pianta: string;
  versione: number;
  scene: ScenaCasa[];
  vista: "fatto" | "progetto";
  formato: FormatoCasa;
}) {
  const [viste, mostra] = useState<string[]>([]);
  const [stato, segnala] = useState("");
  const [conferma, consenti] = useState(false);
  const [attivo, attendi] = useState(false);
  const lock = useRef(false);
  const tentativi = useRef(0);
  async function prepara() {
    if (scene.length !== 2 || lock.current) return;
    lock.current = true;
    attendi(true);
    consenti(false);
    segnala("");
    try {
      const { anteprimaScena } = await import("./tred/filmatoCasa");
      const immagini = [];
      for (const s of scene) {
        immagini.push(await immagine(await anteprimaScena(s, vista, formato)));
      }
      if (immagini[0] === immagini[1]) throw Error("Viste uguali");
      mostra(immagini);
    } catch {
      segnala(
        "Scegli due viste diverse e controlla che entrambe si aprano in 3D.",
      );
    } finally {
      attendi(false);
      lock.current = false;
    }
  }
  const esegui = useCallback(async (azione: "crea" | "stato" | "scarica") => {
    if (
      lock.current || (azione === "crea" && (!conferma || viste.length !== 2))
    ) return;
    lock.current = true;
    attendi(true);
    try {
      const body = {
        pianta,
        versione,
        azione,
        ...(azione === "crea"
          ? { conferma, viste, formato, movimento: scene[0].movimento }
          : {}),
      };
      if (azione === "crea") {
        consenti(false);
        mostra([]);
      }
      const { data, error } = await supabase.functions.invoke(
        "planimetria-video",
        { body },
      );
      if (error) throw error;
      if (azione === "scarica" && data instanceof Blob && data.size > 0) {
        scaricaBlob(data, "casa-seedance.mp4");
        return;
      }
      segnala(data?.stato in messaggi ? data.stato : "riprova");
    } catch {
      segnala("riprova");
    } finally {
      lock.current = false;
      attendi(false);
    }
  }, [pianta, versione, formato, viste, conferma, scene]);
  useEffect(() => {
    if (stato !== "attesa" || attivo || tentativi.current >= 24) return;
    const timer = setTimeout(() => {
      tentativi.current++;
      void esegui("stato");
    }, 10000);
    return () => clearTimeout(timer);
  }, [stato, attivo, esegui]);
  return (
    <details className="rounded-xl border bg-muted/20 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        Video AI con Seedance 2.0 · Pilota
      </summary>
      <div className="mt-3 grid gap-3">
        <p>
          Scegli due scene in ordine di ripresa. La prima indica la partenza e
          la seconda l’arrivo. Il video è indicativo e può differire dalla
          geometria del progetto.
        </p>
        <div className="flex flex-wrap gap-2">
          {(!stato || stato === "assente" || !(stato in messaggi)) && (
            <Button
              disabled={attivo || scene.length !== 2}
              variant="outline"
              onClick={() => void prepara()}
            >
              Prepara anteprima · {scene.length}/2
            </Button>
          )}
          <Button
            disabled={attivo}
            variant="outline"
            onClick={() => void esegui("stato")}
          >
            Controlla esito
          </Button>
        </div>
        {viste.length === 2 && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {viste.map((src, i) => (
                <figure key={i}>
                  <img
                    alt={i ? "Arrivo" : "Partenza"}
                    className="max-h-40 w-full rounded-md object-contain"
                    src={src}
                  />
                  <figcaption>
                    {i ? "Arrivo" : "Partenza"} · {scene[i].nome}
                  </figcaption>
                </figure>
              ))}
            </div>
            <label className="flex items-start gap-2">
              <input
                className="mt-1"
                type="checkbox"
                checked={conferma}
                onChange={(e) => consenti(e.target.checked)}
              />
              Autorizzo l’invio delle due viste interne e delle istruzioni a
              OpenRouter e al fornitore Seedance. Una clip a pagamento sul conto
              OpenRouter per l’intera azienda pilota.
            </label>
            <Button
              disabled={!conferma || attivo}
              onClick={() => void esegui("crea")}
            >
              Genera a pagamento · 5 s · 720p
            </Button>
          </>
        )}
        <p role="status">
          {attivo ? "Operazione in corso…" : messaggi[stato] ?? stato}
        </p>
        {stato === "completato" && (
          <Button
            disabled={attivo}
            onClick={() => void esegui("scarica")}
          >
            Scarica MP4
          </Button>
        )}
      </div>
    </details>
  );
}
