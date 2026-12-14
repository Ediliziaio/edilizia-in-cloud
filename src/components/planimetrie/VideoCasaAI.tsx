import { useBlobRef } from "./useBlobRef";
import {
  haFilmatoDemo,
  promptPilota,
} from "../../../shared/planimetrie/regiaSeedance";
import { regiaPilota } from "@/lib/planimetrie/regiaCasa";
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

export function VideoCasaAI({
  pianta,
  versione,
  scene,
  vista,
  formato,
}: {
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
  const singola = scene.length === 1 && !!scene[0].tratto;
  async function prepara() {
    if ((!singola && scene.length !== 2) || lock.current) return;
    lock.current = true;
    attendi(true);
    consenti(false);
    segnala("");
    try {
      const { anteprimaScena } = await import("./tred/filmatoCasa");
      const immagini = [];
      for (const [i, s] of (singola ? [scene[0], scene[0]] : scene).entries()) {
        immagini.push(
          await immagine(
            await anteprimaScena(
              s,
              vista,
              formato,
              i === 1 && s.tratto ? 1 : 0,
            ),
          ),
        );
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
  const esegui = useCallback(
    async (azione: "crea" | "stato" | "scarica") => {
      if (
        lock.current ||
        (azione === "crea" && (!conferma || viste.length !== 2))
      )
        return;
      lock.current = true;
      attendi(true);
      try {
        const body = {
          pianta,
          versione,
          azione,
          ...(azione === "crea"
            ? {
                conferma,
                viste,
                formato,
                regia: regiaPilota(scene, formato),
                movimento: scene[0].movimento,
              }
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
    },
    [pianta, versione, formato, viste, conferma, scene],
  );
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
          Disegna il movimento su una scena oppure scegli due scene. Seedance
          usa la prima e l’ultima vista e il movimento principale. La
          traiettoria intermedia può variare. Il video è indicativo e può
          differire dalla geometria del progetto.
        </p>
        {(singola || scene.length === 2) && (
          <details className="rounded-lg border p-2">
            <summary className="cursor-pointer">
              Leggi il prompt di ripresa
            </summary>
            <p className="my-2 text-muted-foreground">
              Le viste 3D fissano gli estremi del video e possono conservarne lo
              stile. Il prompt descrive il movimento senza inviare nomi o
              indirizzi.
            </p>
            <p
              lang="en"
              className="whitespace-pre-line text-xs leading-relaxed"
            >
              {promptPilota(scene[0].movimento, regiaPilota(scene, formato))}
            </p>
          </details>
        )}
        <div className="flex flex-wrap gap-2">
          {(!stato || stato === "assente" || !(stato in messaggi)) && (
            <Button
              disabled={attivo || (!singola && scene.length !== 2)}
              variant="outline"
              onClick={() => void prepara()}
            >
              Prepara anteprima · {singola ? 2 : scene.length}/2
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
                    {i ? "Arrivo" : "Partenza"} · {scene[singola ? 0 : i].nome}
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
          {attivo ? "Operazione in corso…" : (messaggi[stato] ?? stato)}
        </p>
        {stato === "completato" && (
          <Button disabled={attivo} onClick={() => void esegui("scarica")}>
            Scarica MP4
          </Button>
        )}
      </div>
    </details>
  );
}

export function FilmatoDemo({
  pianta,
  versione,
}: {
  pianta: string;
  versione: number;
}) {
  const [file, setFile] = useState<Blob>();
  const [stato, setStato] = useState<"pronto" | "caricamento" | "errore">(
    "pronto",
  );
  const ref = useBlobRef<HTMLVideoElement>(file, "src");
  if (!haFilmatoDemo(pianta, versione)) return null;
  async function apri() {
    setStato("caricamento");
    try {
      const { data, error } = await supabase.functions.invoke(
        "planimetria-video",
        { body: { pianta, versione, azione: "demo" } },
      );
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
        Filmato dimostrativo · 5 s · 720p. Luce e decorazioni sono indicative.
        La visione non consuma crediti.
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
          <Button
            variant="outline"
            onClick={() => scaricaBlob(file, "Trilocale-rovere-720p.mp4")}
          >
            Scarica MP4 · 720p
          </Button>
        </>
      ) : (
        <Button disabled={stato === "caricamento"} onClick={() => void apri()}>
          {stato === "caricamento" ? "Caricamento…" : "Apri video demo"}
        </Button>
      )}
      {stato === "errore" && (
        <p role="alert">
          Video non disponibile per la riproduzione. Riprova tra poco.
        </p>
      )}
    </section>
  );
}
