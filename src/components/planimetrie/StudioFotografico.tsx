import { useEffect, useRef, useState } from "react";
import { Camera, Clapperboard, RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRenderDellaPianta } from "@/lib/planimetrie/render/renderDallaPianta";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import type { ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import { promptFotografia } from "../../../shared/planimetrie/regiaSeedance";
import { Risultato } from "./ClipAI";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";

export type PianoFoto = { pianta: string; versione: number; ambito: string };
type Foto = { src: string; blob: Blob; formato: "16:9" | "9:16" };
async function preparaFoto(blob: Blob): Promise<Foto> {
  if (!/^image\/(png|jpeg|webp)$/.test(blob.type) || !blob.size || blob.size > 16 * 1024 ** 2) throw Error();
  const img = await createImageBitmap(blob);
  try {
    const w = img.width,
      h = img.height,
      oriz = w >= h;
    if (Math.min(w, h) < 360 || w * h > 36000000) throw Error();
    let pronto = blob;
    // Preserva il PNG approvato. Le altre proporzioni vengono ritagliate al centro e mostrate prima dell'invio.
    if (
      blob.type !== "image/png" ||
      blob.size > 2280000 ||
      Math.max(w, h) > 2400 ||
      Math.abs(w / h - (oriz ? 16 / 9 : 9 / 16)) > 0.003
    ) {
      const tela = document.createElement("canvas");
      const ctx = tela.getContext("2d");
      if (!ctx) throw Error();
      let lato = Math.min(100, Math.floor(Math.min(w, h) / 9), Math.floor(Math.max(w, h) / 16));
      if (lato < 40) throw Error();
      do {
        tela.width = lato * (oriz ? 16 : 9);
        tela.height = lato * (oriz ? 9 : 16);
        const k = Math.max(tela.width / w, tela.height / h);
        ctx.drawImage(img, (tela.width - w * k) / 2, (tela.height - h * k) / 2, w * k, h * k);
        pronto = await new Promise<Blob>((ok, ko) =>
          tela.toBlob((b) => (b ? ok(b) : ko(Error())), "image/png"),
        );
        lato = Math.floor(lato * 0.84);
      } while (pronto.size > 2280000 && lato >= 40);
    }
    if (pronto.size > 2280000) throw Error();
    const src = await new Promise<string>((ok, ko) => {
      const reader = new FileReader();
      reader.onload = () => ok(String(reader.result));
      reader.onerror = () => ko(Error());
      reader.readAsDataURL(pronto);
    });
    return { src, blob: pronto, formato: oriz ? "16:9" : "9:16" };
  } finally {
    img.close();
  }
}

export function StudioFotografico({
  piano,
  scene,
  premium,
  cambia,
}: {
  piano: PianoFoto;
  scene: ScenaCasa[];
  premium: boolean;
  cambia: (v: boolean) => void;
}) {
  const [indice, scegli] = useState(0);
  const s = scene[indice] ?? scene[0];
  if (!s) return <p className="p-5">Crea una stanza chiusa per preparare un render.</p>;
  return (
    <div className="space-y-4 p-4">
      <label className="block text-sm">
        Ambiente da presentare
        <select
          aria-label="Ambiente fotografico"
          value={indice}
          className="mt-1 block w-full rounded-lg border bg-background p-2"
          onChange={(e) => scegli(+e.target.value)}
        >
          {scene.map((v, i) => (
            <option key={i} value={i}>
              {v.nome}
            </option>
          ))}
        </select>
      </label>
      <Ambiente
        key={JSON.stringify([s.piano, s.locale, piano.versione, piano.ambito])}
        piano={piano}
        scena={s}
        premium={premium}
        cambia={cambia}
      />
    </div>
  );
}
function Ambiente({
  piano,
  scena,
  premium,
  cambia,
}: {
  piano: PianoFoto;
  scena: ScenaCasa;
  premium: boolean;
  cambia: (v: boolean) => void;
}) {
  const archivio = useRenderDellaPianta(piano.pianta);
  const [foto, mostra] = useState<Foto>();
  const [errore, segnala] = useState("");
  const [busy, attendi] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [rev, aggiorna] = useState(0);
  const inCorso = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => inCorso.current?.abort(), []);
  const immagini = (archivio.data ?? [])
    .filter(
      (r) =>
        r.status === "completed" &&
        r.planimetria?.locale_id === scena.locale &&
        r.planimetria.livello_id === scena.piano &&
        r.planimetria.versione === piano.versione &&
        r.planimetria.ambito === piano.ambito,
    )
    .flatMap((r) => r.result_urls ?? [])
    .filter((u) => u.startsWith("https://"));
  async function scegliFoto(input: Blob | string) {
    const c = new AbortController();
    inCorso.current?.abort();
    inCorso.current = c;
    attendi(true);
    segnala("");
    mostra(undefined);
    try {
      let blob: Blob;
      if (typeof input === "string") {
        const r = await fetch(input, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.any([c.signal, AbortSignal.timeout(30000)]),
        });
        if (!r.ok) throw Error();
        blob = await r.blob();
      } else blob = input;
      const f = await preparaFoto(blob);
      if (!c.signal.aborted) {
        mostra(f);
        aggiorna((v) => v + 1);
      }
    } catch {
      if (!c.signal.aborted)
        segnala("Immagine non disponibile. Usa un PNG, JPEG o WebP da almeno 640 × 360 px, fino a 16 MB.");
    } finally {
      if (!c.signal.aborted) attendi(false);
    }
  }
  return (
    <div className="grid min-w-0 gap-4 text-sm md:grid-cols-[1.4fr_1fr]">
      <div className="min-w-0 space-y-3">
        <div className="grid min-h-60 place-items-center overflow-hidden rounded-xl bg-[#102724] text-white">
          {foto ? (
            <img
              className="max-h-[50vh] w-full object-contain"
              src={foto.src}
              alt="Render fotografico da animare"
            />
          ) : (
            <div className="max-w-sm p-6 text-center">
              <Camera className="mx-auto mb-4 size-8" />
              <strong>{busy ? "Preparo il fotogramma…" : "Scegli il render di partenza"}</strong>
              <p className="mt-2 text-sm text-white/80">
                Genera una fotografia dalla stanza o carica un render già pronto.
              </p>
            </div>
          )}
        </div>
        {foto && (
          <>
            <p>
              {foto.formato} · Verifica il ritaglio, le aperture e gli arredi. La simulazione può differire
              dalla pianta.
            </p>
            <Button variant="outline" onClick={() => scaricaBlob(foto.blob, "render-fotografico.png")}>
              Scarica PNG
            </Button>
          </>
        )}
        {errore && <p role="alert">{errore}</p>}
      </div>
      <div className="min-w-0 space-y-3">
        <h3 className="font-semibold">1 · Render fotografico AI</h3>
        <Button asChild variant="outline" className="w-full">
          <a
            href={percorsiPlanimetrie.renderStanza(piano.pianta, scena.locale, {
              livelloId: scena.piano,
              ambito: piano.ambito,
              versione: piano.versione,
            })}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Camera className="mr-2 size-4" />
            Crea render dalla stanza
          </a>
        </Button>
        <p className="text-xs text-muted-foreground">
          Nella nuova scheda scegli la vista 3D e conferma i crediti del render. Poi torna qui e aggiorna la
          galleria.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={archivio.isFetching}
            onClick={() => void archivio.refetch()}
          >
            <RefreshCw className="mr-1 size-4" />
            Aggiorna galleria
          </Button>
          <input
            hidden
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Immagine del soggiorno o di un altro ambiente"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void scegliFoto(f);
            }}
          />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => file.current?.click()}>
            <Upload className="mr-1 size-4" />
            Carica render
          </Button>
        </div>
        {archivio.isError && <p role="alert">Galleria non disponibile. Riprova o carica un file.</p>}
        {immagini.length > 0 ? (
          <div className="grid max-h-44 grid-cols-3 gap-2 overflow-auto">
            {immagini.map((u, i) => (
              <button disabled={busy} key={i} onClick={() => void scegliFoto(u)}>
                <img
                  className="aspect-video w-full rounded object-cover"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  src={u}
                  alt={"Scegli render " + (i + 1)}
                />
              </button>
            ))}
          </div>
        ) : (
          !archivio.isFetching &&
          !archivio.isError && <p className="text-xs">Nessun render salvato per questa stanza e versione.</p>
        )}
        <h3 className="border-t pt-3 font-semibold">2 · Cinema AI Premium</h3>
        {!premium ? (
          <Button
            disabled={!foto || busy}
            onClick={() => cambia(true)}
            className="w-full bg-teal-800 text-white"
          >
            <Clapperboard className="mr-2 size-4" />
            Anima questo render
          </Button>
        ) : (
          <>
            <p className="text-xs">
              Una ripresa di 5 secondi senza audio. L’immagine scelta è il primo fotogramma. Nessuna vista 3D
              aggiuntiva.
            </p>
            <details>
              <summary className="cursor-pointer">Leggi la regia</summary>
              <p className="text-xs" lang="en">
                {promptFotografia}
              </p>
            </details>
            <Risultato
              key={rev}
              piano={piano}
              scena={scena}
              modello="seedance-2.6-foto"
              formato={foto?.formato ?? "16:9"}
              viste={[]}
              foto={foto?.src}
            />
          </>
        )}
      </div>
    </div>
  );
}
