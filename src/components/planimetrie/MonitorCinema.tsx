import { useEffect, useRef, useState } from "react";
import type { ScelteCinema } from "./TourCinema";
export interface Studio {
  pianoFoto?:import("./StudioFotografico").PianoFoto;
  riproduci: (op: ScelteCinema, signal: AbortSignal) => Promise<void>;
  riordina: (da: number, a: number) => void;
  memoria?: string;
  piano?: { pianta: string; versione: number };
  scene?: import("@/lib/planimetrie/regiaCasa").ScenaCasa[];
}
export function MonitorCinema({
  op,
  nomi,
  secondi,
  riproduci,
  riordina,
}: Studio & { op: ScelteCinema; nomi: string[]; secondi: number }) {
  const [formato, cambia] = useState(op.tagli[0]);
  const [indice, vai] = useState(0),
    [stato, segnala] = useState("Carico la scena…");
  const [miniature, mostra] = useState<Record<number, string>>({});
  const [play, avvia] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    tempo = useRef(0),
    riproduzione = useRef(false),
    slider = useRef<HTMLInputElement>(null);
  const disegna = useRef<((u: number) => void) | undefined>(undefined);
  const lista =
    op.programma === "confronto"
      ? nomi.flatMap((n) => ["Prima · " + n, "Dopo · " + n])
      : op.esterno
        ? ["Esterno", ...nomi]
        : nomi;
  const durata = secondi / lista.length;
  const controlla = (v: boolean) => {
    riproduzione.current = v;
    avvia(v);
  };
  function seleziona(i: number) {
    tempo.current = 0;
    if (indice !== i) segnala("Carico la scena…");
    vai(i);
    if (indice === i) disegna.current?.(0);
  }
  const ultimo = useRef({ op, riproduci });
  useEffect(() => {
    ultimo.current = { op, riproduci };
  }, [op, riproduci]);
  const totale = lista.length;
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal;
    const timer = setTimeout(() => {
      segnala("Carico la scena…");
      const { op, riproduci } = ultimo.current;
      void riproduci(
        {
          ...op,
          tagli: [formato],
          live: {
            indice,
            avvia: async (frame) => {
              if (signal.aborted) return;
              const tela = canvas.current!,
                ctx = tela.getContext("2d")!;
              const dipingi = (t: number) => {
                const origine = frame(t);
                if (tela.width !== origine.width || tela.height !== origine.height) {
                  tela.width = origine.width;
                  tela.height = origine.height;
                }
                ctx.drawImage(origine, 0, 0);
                if (slider.current) slider.current.value = String(t);
              };
              dipingi(tempo.current);
              const mini = document.createElement("canvas");
              mini.width = 144;
              mini.height = Math.round((144 * tela.height) / tela.width);
              mini.getContext("2d")!.drawImage(tela, 0, 0, mini.width, mini.height);
              mostra((prev) => ({ ...prev, [indice]: mini.toDataURL("image/jpeg", 0.76) }));
              segnala("");
              await new Promise<void>((ok, ko) => {
                let id = 0,
                  prima = 0;
                function tick(now: number) {
                  if (signal.aborted) return;
                  if (riproduzione.current) {
                    tempo.current = Math.min(
                      1,
                      tempo.current + (prima ? Math.min(now - prima, 150) : 0) / (durata * 1000),
                    );
                    prima = now;
                    try {
                      dipingi(tempo.current);
                    } catch (e) {
                      ko(e);
                      return;
                    }
                    if (tempo.current >= 1) {
                      if (indice + 1 < totale) {
                        tempo.current = 0;
                        segnala("Carico la scena…");
                        vai(indice + 1);
                        return;
                      }
                      controlla(false);
                    }
                  } else prima = 0;
                  if (riproduzione.current) id = requestAnimationFrame(tick);
                }
                disegna.current = (u) => {
                  cancelAnimationFrame(id);
                  prima = 0;
                  try {
                    dipingi(u);
                    if (riproduzione.current) id = requestAnimationFrame(tick);
                  } catch (e) {
                    ko(e);
                  }
                };
                if (riproduzione.current) id = requestAnimationFrame(tick);
                signal.addEventListener(
                  "abort",
                  () => {
                    cancelAnimationFrame(id);
                    ok();
                  },
                  { once: true },
                );
              });
            },
          },
        },
        signal,
      ).catch(() => {
        if (!signal.aborted) {
          controlla(false);
          segnala("Anteprima non disponibile. Controlla il 3D.");
        }
      });
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
      disegna.current = undefined;
    };
  }, [indice, formato, durata, totale]);
  const offset = Number(!!op.esterno),
    sposta = op.programma !== "confronto";
  return (
    <div className="min-w-0 space-y-2 rounded-xl bg-[#102724] p-3 text-white">
      <div className="flex items-center justify-between gap-2 text-xs">
        <b className="truncate">
          {indice + 1} / {totale} · {lista[indice]}
        </b>
        <div className="flex gap-1">
          {op.tagli.map((f) => (
            <button
              key={f}
              aria-pressed={formato === f}
              className="rounded-md px-3 py-2 aria-pressed:bg-white/20"
              onClick={() => {
                cambia(f);
                mostra({});
              }}
            >
              {f}
            </button>
          ))}
        </div>
      </div>
      <div className="relative grid h-52 place-items-center overflow-hidden rounded-lg bg-black sm:h-72">
        <canvas
          ref={canvas}
          aria-label="Anteprima 3D della scena"
          className="absolute h-full w-full object-contain"
        />
        {stato && (
          <span role="status" className="absolute rounded-lg bg-black/70 p-3 text-sm">
            {stato}
          </span>
        )}
      </div>
      <div className="flex items-center gap-3 text-xs">
        <button
          className="min-h-10 rounded-lg bg-white px-3 font-semibold text-teal-950"
          disabled={!!stato}
          onClick={() => {
            if (tempo.current === 1) seleziona(0);
            controlla(!play);
            disegna.current?.(tempo.current);
          }}
        >
          {play ? "Pausa" : "Riproduci"}
        </button>
        <input
          className="min-w-0 flex-1 accent-teal-300"
          ref={slider}
          type="range"
          min="0"
          max="1"
          step=".005"
          aria-label="Posizione nella scena"
          defaultValue="0"
          disabled={!!stato}
          onChange={(e) => {
            controlla(false);
            tempo.current = +e.target.value;
            disegna.current?.(tempo.current);
          }}
        />
        <span>{+durata.toFixed(1)} s</span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-2">
        {lista.map((nome, i) => (
          <button
            key={i}
            draggable={sposta && i >= offset}
            onDragStart={(e) => e.dataTransfer.setData("application/x-eic-scena", String(i))}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const n = e.dataTransfer.getData("application/x-eic-scena");
              if (sposta && /^\d+$/.test(n) && +n >= offset && +n < totale && i >= offset && i !== +n)
                riordina(+n - offset, i - offset);
            }}
            onClick={() => seleziona(i)}
            aria-pressed={i === indice}
            className="w-28 shrink-0 truncate rounded-lg border border-white/20 bg-white/10 p-1.5 text-left text-xs aria-pressed:border-teal-300"
          >
            {miniature[i] ? (
              <img className="mb-1 h-12 w-full rounded object-cover" alt="" src={miniature[i]} />
            ) : (
              <span className="mb-1 grid h-12 place-items-center rounded bg-black/25 text-base">
                {String(i + 1).padStart(2, "0")}
              </span>
            )}
            {nome}
          </button>
        ))}
      </div>
      {sposta && indice>=offset && nomi.length>1 && <div className="flex flex-wrap gap-2 text-xs">
        <button className="rounded border border-white/30 p-2 disabled:opacity-40" disabled={indice===offset} onClick={()=>riordina(indice-offset,indice-offset-1)}>← Anticipa scena</button>
        <button className="rounded border border-white/30 p-2 disabled:opacity-40" disabled={indice===totale-1} onClick={()=>riordina(indice-offset,indice-offset+1)}>Posticipa scena →</button>
      </div>}
    </div>
  );
}
