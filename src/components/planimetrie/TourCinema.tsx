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
      <Button
        size="sm"
        variant="outline"
        onClick={() => scaricaBlob(blob, "tour-" + nome.toLowerCase() + ".webm")}
      >
        <Download className="size-4" /> Scarica {nome.toLowerCase()}
      </Button>
    </div>
  );
}

export function TourCinema({
  progetto,
  occupato,
  avvia,
  stato,
  interrompi,
  errore,
  nomi,
  automatica,
  sequenza,
}: {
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
  const [programma, regia] = useState<Programma>("visita");
  const [qualita, scegli] = useState<QualitaCinema>("hd");
  const [taglio, ritaglia] = useState<Taglio | "duo">("duo");
  const [stile, arreda] = useState<StileVideo>("organico");
  const [urbano, citta] = useState(false);
  const [cammina, passeggiata] = useState(false);
  const [esterno, fuori] = useState(false);
  const [illuminazione, illumina] = useState("giorno");
  const tramonto = illuminazione === "tramonto";
  const [importo, prezzo] = useState("");
  const [clip, salva] = useState<ClipCinema[]>([]);
  const [sorgente, origine] = useState("");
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
    nomi,
    sequenza,
  ]);
  async function crea() {
    origine(firma);
    genera(true);
    salva([]);
    try {
      await avvia(
        {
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
        },
        (c) => salva((prima) => [...prima, c]),
      );
    } finally {
      genera(false);
    }
  }
  return (
    <section className="min-h-max shrink-0 overflow-hidden rounded-2xl border shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#133b37] px-4 py-3 text-white">
        <strong className="flex items-center gap-2 text-sm">
          <Clapperboard className="size-4 text-emerald-200" /> Tour cinematografico
        </strong>
        <span className="text-xs tabular-nums text-emerald-50">
          {tagli.length} video · {secondi} s{tagli.length > 1 ? " ciascuno" : ""} · 0 crediti
        </span>
      </div>
      <div className="space-y-3 p-3 sm:p-4">
        <fieldset
          disabled={occupato || attivo}
          className="grid min-w-0 grid-cols-2 gap-3 text-xs text-muted-foreground md:grid-cols-4"
        >
          <div
            role="group"
            aria-label="Formati del tour"
            className="col-span-full grid grid-cols-2 gap-2 sm:grid-cols-4"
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
            <select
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
            </select>
          </label>
          <label>
            Qualità cinema
            <select
              className={campo}
              value={qualita}
              onChange={(e) => scegli(e.target.value as QualitaCinema)}
            >
              <option value="rapida">Rapida · 12 fps</option>
              <option value="hd">HD · 24 fps</option>
              <option value="full">Full HD · 30 fps</option>
              <option value="fluida">Full HD · 60 fps</option>
              <option value="uhd">4K · 30 fps</option>
            </select>
          </label>
          <label>
            Arredo cinema
            <select
              className={campo}
              disabled={confronto}
              value={confronto ? "originale" : stile}
              onChange={(e) => arreda(e.target.value as StileVideo)}
            >
              <option value="organico">Rovere e lino</option>
              <option value="contemporaneo">Contemporaneo</option>
              <option value="originale">Da pianta</option>
            </select>
          </label>
          <label>
            Luce cinema
            <select className={campo} value={illuminazione} onChange={(e) => illumina(e.target.value)}>
              <option value="giorno">Giorno</option>
              <option value="tramonto">Tramonto</option>
              <option value="diffusa">Diffusa</option>
              <option value="sera">Sera</option>
            </select>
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
        {!!clip.length && (
          <>
            <p className="text-sm font-semibold" role="status">
              {sorgente === firma
                ? "Video pronti per il download"
                : "Video precedenti · genera di nuovo per applicare le modifiche"}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {clip.map((c) => (
                <Clip key={c.formato} {...c} />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
