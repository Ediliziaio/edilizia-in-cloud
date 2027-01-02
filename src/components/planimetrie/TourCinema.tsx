import { UniformSelect } from "@/components/ui/uniform-select";
import { StudioFotografico } from "./StudioFotografico";
import { Camera } from "lucide-react";
import { ClipAI } from "./ClipAI";
import { MonitorCinema, type Studio } from "./MonitorCinema";
import { useState } from "react";
import {
  Clapperboard,
  Download,
  Monitor,
  Smartphone,
  Square,
  PanelsTopLeft,
  Play,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
import { useBlobRef } from "./useBlobRef";
import type { Cinema, Programma, QualitaCinema, Taglio } from "@/lib/planimetrie/cinemaCasa";
import type { StileVideo } from "./tred/allestisciVideo";

export interface ScelteCinema extends Omit<Cinema, "piani"> {
  tagli: Taglio[];
  stile: StileVideo;
  luce: "giorno" | "diffusa" | "sera";
}
export interface ClipCinema {
  formato: Taglio;
  blob: Blob;
}

function Clip({ formato, blob }: ClipCinema) {
  const ref = useBlobRef<HTMLVideoElement>(blob, "src");
  const nome = formato === "16:9" ? "Orizzontale" : formato === "9:16" ? "Verticale" : "Quadrato";
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <video
        aria-label={nome}
        ref={ref}
        controls
        playsInline
        className="h-52 w-full rounded-md bg-black object-contain"
      />
      <span className="text-xs">
        {blob.type === "video/mp4" ? "MP4" : "WebM"} · {(blob.size / 1048576).toFixed(1)} MB
      </span>
      {typeof navigator.share === "function" &&
        navigator.canShare?.({
          files: [
            new File([blob], "tour." + (blob.type === "video/mp4" ? "mp4" : "webm"), { type: blob.type }),
          ],
        }) && (
          <Button
            variant="outline"
            onClick={() =>
              void navigator
                .share({
                  files: [
                    new File([blob], "tour." + (blob.type === "video/mp4" ? "mp4" : "webm"), {
                      type: blob.type,
                    }),
                  ],
                })
                .catch((): void => {})
            }
          >
            Condividi {nome.toLowerCase()}
          </Button>
        )}
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          scaricaBlob(blob, "tour-" + nome.toLowerCase() + (blob.type === "video/mp4" ? ".mp4" : ".webm"))
        }
      >
        <Download className="size-4" /> Scarica {nome.toLowerCase()}
      </Button>
    </div>
  );
}

export function TourCinema({
  riproduci,
  riordina,
  memoria,
  pianoFoto,
  piano,
  scene,
  progetto,
  occupato,
  avvia,
  stato,
  interrompi,
  errore,
  nomi,
  automatica,
  sequenza,
}: Studio & {
  progetto: boolean;
  occupato: boolean;
  stato: string;
  errore: string;
  nomi: string[];
  automatica: boolean;
  sequenza: string;
  avvia: (op: ScelteCinema, aggiungi: (c: ClipCinema) => void) => Promise<void>;
  interrompi: () => void;
}) {
  const quanti = nomi.length;
  const chiave = memoria && "studio." + memoria;
  const [iniziale] = useState(() => {
    try {
      const dati: unknown = chiave && JSON.parse(localStorage.getItem(chiave) ?? "null");
      return Array.isArray(dati) ? dati.map(String) : [];
    } catch {
      return [];
    }
  });
  const [marchio, firmaVideo] = useState((iniziale[8] ?? "").slice(0, 42));
  const [mp4, formatoFile] = useState(iniziale[9] !== "false");
  const [nota, notifica] = useState("");
  const [programma, regia] = useState<Programma>(
    "visita immobiliare social cliente confronto".split(" ").includes(iniziale[0]) &&
      (progetto || iniziale[0] !== "confronto")
      ? (iniziale[0] as Programma)
      : "visita",
  );
  const [qualita, scegli] = useState<QualitaCinema>(
    "rapida hd full fluida uhd".split(" ").includes(iniziale[1]) ? (iniziale[1] as QualitaCinema) : "hd",
  );
  const [taglio, ritaglia] = useState<Taglio | "duo">(
    "duo 16:9 9:16 1:1".split(" ").includes(iniziale[2]) ? (iniziale[2] as Taglio | "duo") : "duo",
  );
  const [stile, arreda] = useState<StileVideo>(
    "organico originale contemporaneo".split(" ").includes(iniziale[3])
      ? (iniziale[3] as StileVideo)
      : "organico",
  );
  const [urbano, citta] = useState(iniziale[5] === "true");
  const [cammina, passeggiata] = useState(iniziale[6] === "true");
  const [esterno, fuori] = useState(iniziale[7] === "true");
  const [illuminazione, illumina] = useState(
    "giorno tramonto diffusa sera".split(" ").includes(iniziale[4]) ? iniziale[4] : "giorno",
  );
  const tramonto = illuminazione === "tramonto";
  const [importo, prezzo] = useState("");
  const [clip, salva] = useState<ClipCinema[]>([]);
  const [sorgente, origine] = useState("");
  const [modo,modalita]=useState<"3d"|"foto"|"cinema">("3d");
  const [attivo, genera] = useState(false);
  const confronto = programma === "confronto";
  const tagli: Taglio[] = taglio === "duo" ? ["16:9", "9:16"] : [taglio];
  const campo =
    "mt-1 min-h-10 min-w-0 w-full rounded-lg border bg-background px-2 text-sm font-medium text-foreground";
  const progressoTaglio = Number(stato.match(/(\d+)%/)?.[1] ?? 0);
  const progress = Math.min(
    100,
    (100 *
      Math.max(
        0,
        tagli.findIndex((t) => stato.startsWith(t)),
      ) +
      progressoTaglio) /
      tagli.length,
  );
  const formati = [
    ["duo", "Entrambi", "16:9 + 9:16", PanelsTopLeft],
    ["16:9", "Orizzontale", "16:9", Monitor],
    ["9:16", "Verticale", "9:16", Smartphone],
    ["1:1", "Quadrato", "1:1", Square],
  ] as const;
  const costo = programma === "cliente" && importo ? Number(importo) : undefined;
  const invalido = costo !== undefined && (!Number.isFinite(costo) || costo < 0);
  const n = confronto ? quanti * 2 : quanti + Number(esterno);
  const secondi = programma === "immobiliare" ? 60 : programma === "social" ? 30 : n === 1 ? 5 : n * 3;
  const firma = JSON.stringify([
    taglio,
    programma,
    qualita,
    stile,
    esterno,
    cammina,
    urbano,
    illuminazione,
    importo,
    marchio,
    mp4,
    nomi,
    sequenza,
  ]);
  const op: ScelteCinema = {
    marchio,
    mp4,
    luce: illuminazione === "sera" || illuminazione === "diffusa" ? illuminazione : "giorno",
    programma,
    qualita,
    tagli,
    esterno: esterno && !confronto,
    cammina: cammina && !confronto,
    urbano,
    tramonto,
    stile: confronto ? "originale" : stile,
    importo: costo,
  };
  async function crea() {
    genera(true);
    let ricevuti = 0;
    try {
      await avvia(op, (c) => {
        ricevuti++;
        origine(firma);
        const primo = ricevuti === 1;
        salva((prima) => (primo ? [c] : [...prima, c]));
      });
    } finally {
      genera(false);
    }
  }
  return (
    <section className="min-h-max shrink-0 overflow-hidden rounded-2xl border shadow-sm">
{pianoFoto && scene && <nav aria-label="Modalità video" className="grid gap-1 bg-muted p-1 sm:grid-cols-3">
{([["3d","Anteprima 3D",Monitor],["foto","Render fotografico AI",Camera],["cinema","Cinema AI Premium",Clapperboard]] as const).map(([m,t,Icon])=><button type="button" className="flex items-center justify-center gap-2 rounded-xl p-3 text-sm font-medium hover:bg-background aria-pressed:bg-teal-900 aria-pressed:text-white" key={m} aria-pressed={modo===m} disabled={occupato||attivo} onClick={()=>modalita(m)}><Icon className="size-4"/>{t}</button>)}
</nav>}
{modo!=="3d" && pianoFoto && scene ? <StudioFotografico piano={pianoFoto} scene={scene} premium={modo==="cinema"} cambia={v=>modalita(v?"cinema":"foto")}/> : <>
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#133b37] px-4 py-3 text-white">
        <strong className="flex items-center gap-2 text-sm">
          <Clapperboard className="size-4 text-emerald-200" /> Tour cinematografico
        </strong>
        <span className="text-xs tabular-nums text-emerald-50">
          {tagli.length} video · {secondi} s{tagli.length > 1 ? " ciascuno" : ""} · 0 crediti
        </span>
      </div>
      <div className="grid min-w-0 gap-4 p-3 sm:p-4 lg:grid-cols-[1.25fr_1fr]">
        {!!quanti && !occupato && !attivo ? (
          <MonitorCinema
            key={firma}
            op={op}
            nomi={nomi}
            secondi={secondi}
            riproduci={riproduci}
            riordina={riordina}
          />
        ) : (
          <div className="grid place-items-center rounded-xl bg-muted p-5 text-sm">
            {quanti ? "Anteprima sospesa durante l’elaborazione" : "Nessun ambiente disponibile"}
          </div>
        )}
        <div className="min-w-0 space-y-3">
          <fieldset
            disabled={occupato || attivo}
            className="grid min-w-0 grid-cols-2 gap-3 text-xs text-muted-foreground md:grid-cols-2"
          >
            <div
              role="group"
              aria-label="Formati del tour"
              className="col-span-full grid grid-cols-2 gap-2 sm:grid-cols-2"
            >
              {formati.map(([id, nome, ratio, Icon]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={taglio === id}
                  onClick={() => ritaglia(id)}
                  className="flex min-w-0 items-center gap-2 rounded-xl border p-2 text-left text-foreground transition-colors hover:bg-muted focus-visible:ring-2 aria-pressed:border-teal-700 aria-pressed:bg-teal-50 aria-pressed:text-teal-950 sm:p-3"
                >
                  <Icon className="size-5 shrink-0" />
                  <span>
                    <strong className="block text-xs sm:text-sm">{nome}</strong>
                    {ratio}
                  </span>
                  {taglio === id && <CheckCircle2 className="ml-auto hidden size-4 sm:block" />}
                </button>
              ))}
            </div>
            <label>
              Regia
              <UniformSelect
                className={campo}
                value={programma}
                onChange={(e) => regia(e.target.value as Programma)}
              >
                <option value="visita">Visita breve</option>
                <option value="immobiliare">Immobiliare · 60 s</option>
                <option value="social">Social · 30 s</option>
                <option value="cliente">Presentazione cliente</option>
                <option value="confronto" disabled={!progetto}>
                  Prima e dopo{!progetto && " · apri un progetto"}
                </option>
              </UniformSelect>
            </label>
            <label>
              Qualità cinema
              <UniformSelect
                className={campo}
                value={qualita}
                onChange={(e) => scegli(e.target.value as QualitaCinema)}
              >
                <option value="rapida">Rapida · 12 fps</option>
                <option value="hd">HD · 24 fps</option>
                <option value="full">Full HD · 30 fps</option>
                <option value="fluida">Full HD · 60 fps</option>
                <option value="uhd">4K · 30 fps</option>
              </UniformSelect>
            </label>
            <label>
              Arredo cinema
              <UniformSelect
                className={campo}
                disabled={confronto}
                value={confronto ? "originale" : stile}
                onChange={(e) => arreda(e.target.value as StileVideo)}
              >
                <option value="organico">Rovere e lino</option>
                <option value="contemporaneo">Contemporaneo</option>
                <option value="originale">Da pianta</option>
              </UniformSelect>
            </label>
            <label>
              Luce cinema
              <UniformSelect className={campo} value={illuminazione} onChange={(e) => illumina(e.target.value)}>
                <option value="giorno">Giorno</option>
                <option value="tramonto">Tramonto</option>
                <option value="diffusa">Diffusa</option>
                <option value="sera">Sera</option>
              </UniformSelect>
            </label>
            {!confronto && (
              <label className="col-span-2 flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={esterno} onChange={(e) => fuori(e.target.checked)} />
                Volo esterno
              </label>
            )}

            {!confronto && (
              <label className="col-span-2 flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={cammina} onChange={(e) => passeggiata(e.target.checked)} />
                Attraversa le porte libere
              </label>
            )}
            <label className="col-span-2 flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={urbano} onChange={(e) => citta(e.target.checked)} />
              Piazza urbana illustrativa
            </label>
            {programma === "cliente" && (
              <label className="col-span-2">
                Totale da mostrare nel video (€), facoltativo
                <input
                  type="number"
                  min="0"
                  step=".01"
                  className={campo}
                  value={importo}
                  onChange={(e) => prezzo(e.target.value)}
                />
              </label>
            )}
            <label className="col-span-full">
              Firma aziendale
              <input
                className={campo}
                maxLength={42}
                value={marchio}
                onChange={(e) => firmaVideo(e.target.value)}
                placeholder="Nome impresa · facoltativo"
              />
            </label>
            <label className="col-span-full flex items-center gap-2 text-foreground">
              <input type="checkbox" checked={mp4} onChange={(e) => formatoFile(e.target.checked)} />
              MP4 se disponibile · altrimenti WebM
            </label>
            {chiave && (
              <button
                type="button"
                className="col-span-full rounded-lg border p-2 text-foreground"
                onClick={() => {
                  try {
                    localStorage.setItem(
                      chiave,
                      JSON.stringify([
                        programma,
                        qualita,
                        taglio,
                        stile,
                        illuminazione,
                        urbano,
                        cammina,
                        esterno,
                        marchio,
                        mp4,
                      ]),
                    );
                    notifica("Regia salvata nel browser, importo escluso.");
                  } catch {
                    notifica("Memoria locale non disponibile.");
                  }
                }}
              >
                Salva regia nel browser
              </button>
            )}
            {nota && (
              <span role="status" className="col-span-full">
                {nota}
              </span>
            )}
          </fieldset>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="mr-1 text-muted-foreground">
              {automatica ? "Tour automatico" : "Scene scelte"}
            </span>
            {esterno && !confronto && <span className="rounded-md bg-muted px-2 py-1">Esterno</span>}
            {nomi.map((nome, i) => (
              <span key={i} className="max-w-full truncate rounded-md bg-muted px-2 py-1">
                <b className="mr-1">{i + 1}</b>
                {nome}
              </span>
            ))}
          </div>
          {!quanti ? (
            <p role="status">Disegna almeno una stanza chiusa per creare il tour.</p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {confronto
                ? "Confronto tra stanze con lo stesso identificativo."
                : stile !== "originale"
                  ? "Arredo illustrativo. La pianta resta invariata."
                  : "Arredo della planimetria."}{" "}
              {urbano && "Il fondale si applica dove non sono presenti aree o alberi di progetto. "}
              {taglio === "duo" && "Ogni formato ha una propria inquadratura."}{" "}
              {qualita !== "hd" &&
                qualita !== "rapida" &&
                "Serve un dispositivo compatibile. L’esportazione può richiedere diversi minuti."}
            </p>
          )}
          {attivo ? (
            <div className="space-y-2" role="status">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">{stato}</span>
                <Button variant="outline" onClick={interrompi}>
                  Ferma tour
                </Button>
              </div>
              <progress
                aria-label="Creazione del tour"
                className="block h-2 w-full accent-teal-700"
                max={100}
                value={progress}
              />
              <p className="text-xs text-muted-foreground">
                Tieni aperta questa scheda. Puoi scaricare ogni video appena è pronto.
              </p>
            </div>
          ) : (
            <Button
              className="h-11 w-full gap-2 rounded-xl bg-teal-800 text-white hover:bg-teal-900"
              disabled={occupato || !quanti || invalido}
              onClick={() => void crea()}
            >
              <Play className="size-4" />
              Genera tour cinematografico
            </Button>
          )}
          {invalido && <p role="alert">Inserisci un importo positivo oppure lascia il campo vuoto.</p>}
          {!attivo && errore && <p className="text-sm text-destructive">{errore}</p>}
        </div>
      </div>
      {piano && scene && !occupato && !attivo && (
        <ClipAI key={firma} piano={piano} scene={scene} op={op} riproduci={riproduci} />
      )}
      {!!clip.length && (
        <div className="space-y-2 p-4">
          <>
            <p className="text-sm font-semibold" role="status">
              {sorgente === firma && clip.length === tagli.length
                ? "Video pronti per il download"
                : "Esportazione parziale o precedente · puoi conservare i file disponibili"}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {clip.map((c) => (
                <Clip key={c.formato} {...c} />
              ))}
            </div>
          </>
        </div>
      )}
    </>}
    </section>
  );
}
