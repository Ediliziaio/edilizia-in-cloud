import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { promptCinema } from "../../../shared/planimetrie/regiaSeedance";
import { regiaPilota, type ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import type { Studio } from "./MonitorCinema";
import type { ScelteCinema } from "./TourCinema";
import { useBlobRef } from "./useBlobRef";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
type Piano = { pianta: string; versione: number };
const messaggi: Record<string, string> = {
  foto: "Per questa prova scegli il PNG originale del soggiorno.",
  attesa: "Generazione in corso…",
  prenotato: "Richiesta già registrata. Controlla l’esito.",
  assente: "Nessuna clip per questa versione.",
  completato: "Clip pronta. Scaricala prima che scada.",
  fallito: "Generazione non riuscita.",
  incerto: "Invio incerto. Non ripetere la richiesta.",
  configurazione: "Tariffa non disponibile.",
  saldo: "Crediti insufficienti.",
  scaduto: "File scaduto.",
};

export function Risultato({
  foto,
  piano,
  modello,
  viste,
  scena,
  formato,
}: {
  foto?: string;
  piano: Piano;
  modello: string;
  viste: string[];
  scena: ScenaCasa;
  formato: "16:9" | "9:16";
}) {
  const [stato, set] = useState(""),
    [ok, consenti] = useState(false),
    [busy, attendi] = useState(false);
  const [clip, salva] = useState<Blob>();
  const video = useBlobRef<HTMLVideoElement>(clip, "src");
  const lock = useRef(false),
    tentativi = useRef(0);
  const [tariffa, prezzo] = useState<{ crediti: number; prova: boolean }>();
  const { pianta, versione } = piano;
  const fotografica = modello === "seedance-2.6-foto";
  const pronto = fotografica ? !!foto : viste.length === 2;
  const nome = modello.endsWith("flash") ? "Seedance 2.6 Flash" : "Seedance 2.6";
  const richiesta = useRef(crypto.randomUUID());
  useEffect(() => {
    let annullato = false;
    void supabase.functions
      .invoke("planimetria-video", {
        body: { pianta, versione, studio: true, azione: "tariffa", modello, formato },
      })
      .then(({ data }) => {
        if (!annullato && Number.isInteger(data?.crediti)) prezzo(data);
      });
    return () => {
      annullato = true;
    };
  }, [pianta, versione, modello, formato]);
  async function esegui(azione: "crea" | "stato" | "scarica") {
    if (lock.current || (azione === "crea" && (!ok || !tariffa || !pronto))) return;
    lock.current = true;
    attendi(true);
    consenti(false);
    try {
      const { data, error } = await supabase.functions.invoke("planimetria-video", {
        body: {
          pianta,
          versione,
          studio: true,
          modello,
          azione,
          ...(azione === "crea"
            ? {
                conferma: true,
                formato,
                ...(fotografica
                  ? { foto }
                  : { viste, regia: regiaPilota([scena], formato), movimento: scena.movimento }),
                richiesta: richiesta.current,
                crediti: tariffa?.crediti,
                prova: tariffa?.prova,
              }
            : {}),
        },
      });
      if (error) throw error;
      if (data instanceof Blob && data.size > 0) {
        salva(new Blob([data], { type: "video/mp4" }));
        set("completato");
      } else set(data?.stato ?? "errore");
    } catch {
      set("errore");
    } finally {
      attendi(false);
      lock.current = false;
    }
  }
  useEffect(() => {
    if (stato !== "attesa" || busy || tentativi.current >= 24) return;
    const timer = setTimeout(() => {
      tentativi.current++;
      void esegui("stato");
    }, 12000);
    return () => clearTimeout(timer);
  });
  return (
    <section className="min-w-0 space-y-3 rounded-xl border bg-background p-3">
      <strong>{nome}</strong>
      {tariffa ? (
        <p>
          {tariffa.prova
            ? "Prova Demo · 720p · conto OpenRouter · circa " +
              (modello.endsWith("flash") ? "0,51" : "1,27") +
              " USD"
            : "Full HD · " + tariffa.crediti + " crediti render"}{" "}
          · 5 s
        </p>
      ) : (
        <p>Tariffa da configurare</p>
      )}
      {tariffa && pronto && (!stato || stato === "assente" || stato === "saldo") && (
        <>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              aria-label={"Conferma costo e invio a " + nome}
              checked={ok}
              disabled={busy}
              onChange={(e) => consenti(e.target.checked)}
            />
            Autorizzo l’invio {fotografica ? "del render selezionato" : "delle due viste"} e del prompt a
            OpenRouter e ByteDance e il costo indicato.
          </label>
          <Button disabled={!ok || busy} onClick={() => void esegui("crea")}>
            Genera con {nome}
          </Button>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {fotografica && (
          <p className="w-full text-xs">
            Il controllo recupera la tua ultima clip fotografica per questa versione della pianta, anche se
            hai cambiato stanza.
          </p>
        )}
        <Button variant="outline" disabled={busy} onClick={() => void esegui("stato")}>
          Controlla {nome}
        </Button>
        {stato === "completato" && !clip && (
          <Button disabled={busy} onClick={() => void esegui("scarica")}>
            Apri {nome}
          </Button>
        )}
      </div>
      <p role="status">
        {busy ? "Operazione in corso…" : stato && (messaggi[stato] ?? "Verifica l’esito prima di riprovare.")}
      </p>
      {clip && (
        <>
          <video className="w-full rounded-lg" aria-label={nome} controls playsInline ref={video} />
          <Button onClick={() => scaricaBlob(clip, modello + ".mp4")}>Scarica {nome}</Button>
        </>
      )}
    </section>
  );
}

export function ClipAI({
  piano,
  scene,
  op,
  riproduci,
}: {
  piano: Piano;
  scene: ScenaCasa[];
  op: ScelteCinema;
  riproduci: Studio["riproduci"];
}) {
  const [aperto, apri] = useState(false);
  const [i, scegli] = useState(0),
    [viste, mostra] = useState<string[]>([]),
    [busy, attendi] = useState(false),
    [errore, segnala] = useState("");
  const [formato, orienta] = useState<"16:9" | "9:16">(op.tagli[0] === "9:16" ? "9:16" : "16:9");
  const stop = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => stop.current?.abort(), []);
  const scena = scene[i];
  async function prepara() {
    const c = new AbortController();
    stop.current = c;
    attendi(true);
    segnala("");
    try {
      await riproduci(
        {
          ...op,
          programma: "immobiliare",
          esterno: false,
          cammina: false,
          marchio: "",
          tagli: [formato],
          live: {
            riferimentoAI: true,
            indice: i,
            avvia: async (frame) => {
              c.signal.throwIfAborted();
              const immagini = [0, 1].map((t) => frame(t).toDataURL("image/png"));
              if (immagini[0] === immagini[1] || immagini.some((s) => s.length > 1500000)) throw Error();
              mostra(immagini);
            },
          },
        },
        c.signal,
      );
    } catch {
      segnala("Impossibile preparare due viste distinte. Cambia scena.");
    } finally {
      attendi(false);
    }
  }
  if (!scena) return null;
  return (
    <details
      onToggle={(e) => apri(e.currentTarget.open)}
      className="mx-3 mb-4 rounded-xl border bg-muted/30 p-4 text-sm"
    >
      <summary className="cursor-pointer font-semibold">
        Clip AI fotorealistica · Seedance 2.6 e Flash
      </summary>
      <p className="my-3">
        Ripresa interna senza audio, con porte e luce ferme. Controlla i due fotogrammi prima dell’invio. L’AI
        può alterare la geometria. Le anteprime sono gratuite.
      </p>
      <div className="flex flex-wrap gap-2">
        <select
          className="max-w-full rounded-lg border p-2"
          aria-label="Ambiente della clip"
          disabled={busy}
          value={i}
          onChange={(e) => {
            scegli(+e.target.value);
            mostra([]);
          }}
        >
          {scene.map((s, j) => (
            <option key={j} value={j}>
              {s.nome}
            </option>
          ))}
        </select>
        <select
          aria-label="Formato AI"
          className="rounded-lg border p-2"
          disabled={busy}
          value={formato}
          onChange={(e) => {
            orienta(e.target.value as typeof formato);
            mostra([]);
          }}
        >
          <option>16:9</option>
          <option>9:16</option>
        </select>
        {!viste.length && (
          <Button disabled={busy} onClick={() => void prepara()}>
            {busy ? "Preparo le viste…" : "Prepara viste AI"}
          </Button>
        )}
      </div>
      {errore && <p role="alert">{errore}</p>}
      <details className="my-3">
        <summary>Leggi il prompt</summary>
        <p lang="en">{promptCinema(scena.movimento, regiaPilota([scena], formato))}</p>
      </details>
      <div className="grid gap-3 sm:grid-cols-2">
        {viste.map((src, j) => (
          <img
            key={j}
            className="max-h-64 w-full rounded-lg object-contain"
            src={src}
            alt={j ? "Arrivo AI" : "Partenza AI"}
          />
        ))}
        {aperto &&
          ["seedance-2.6", "seedance-2.6-flash"].map((m) => (
            <Risultato
              key={m + formato + i}
              piano={piano}
              formato={formato}
              scena={scena}
              modello={m}
              viste={viste}
            />
          ))}
      </div>
    </details>
  );
}
