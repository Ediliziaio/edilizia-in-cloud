import { useId, useState } from "react";
import type { ConfigurazionePavimento as Floor } from "../../../shared/render-floor/types";
import type { PhotoEntry } from "../../../shared/render-references/referencePicker";
import { ReferenceThumb } from "../render/ReferenceThumb";
const joints = {
  bianco: "#fff",
  nero: "#151515",
  beige: "#cfbfa8",
  grigio_scuro: "#555",
  grigio_chiaro: "#ccc",
  tono_su_tono: "#0003",
};
export function tileSize(f: Floor, boards: boolean) {
  const format = f.formato_piastrella
    ?.replaceAll(",", ".")
    .match(/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i);
  const [a, b] = boards
    ? [f.lunghezza_listello_mm || 1200, f.larghezza_listello_mm || 160]
    : format
      ? [+format[1] * 10, +format[2] * 10]
      : [600, 600];
  return [Math.max(a, b), Math.min(a, b)];
}
export function finishOnly(f: Floor) {
  const keys = [
    "tipo",
    "finitura",
    "colore_mode",
    "colore_nome",
    "colore_hex",
    "colore_ral",
    "effetto_visivo",
    "essenza_legno",
    "variazione_tono",
    "bisellatura",
    "direzione_posa",
    "scala_pattern",
    "pattern_posa",
    "formato_piastrella",
    "larghezza_listello_mm",
    "lunghezza_listello_mm",
    "fuga_larghezza_mm",
    "fuga_colore",
  ] as const;
  return Object.fromEntries(keys.map((k) => [k, f[k]])) as Partial<Floor>;
}
export function StudioPosa({
  value: f,
  boards,
  seamless,
  photo,
  companyId,
  apply,
  disabled,
}: {
  value: Floor;
  boards: boolean;
  seamless: boolean;
  photo?: PhotoEntry;
  companyId?: string;
  apply: (v: Partial<Floor>) => void;
  disabled?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const [zoom, set] = useState(false);
  const key = "render:posa:" + companyId;
  const [saved, save] = useState<Partial<Floor>[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) || "[]");
    } catch {
      return [];
    }
  });
  const [warning, warn] = useState(false);
  function store(next: Partial<Floor>[]) {
    save(next);
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
      warn(false);
    } catch {
      warn(true);
    }
  }
  const [w, h] = tileSize(f, boards);
  const pattern = f.pattern_posa;
  const shifts: Record<string, number[]> = {
    rettilineo_dritto: [0],
    a_correre: [0, 0.5],
    sfalsato_33: [0, 1 / 3, 2 / 3],
    diagonale_45: [0],
    cassero_irregolare: [0, 0.32, 0.71, 0.18, 0.59],
    doppia_fila: [0, 0, 0.5, 0.5],
  };
  const rows = shifts[pattern];
  const angle =
    pattern === "diagonale_45" || f.direzione_posa === "diagonale_45"
      ? 45
      : f.direzione_posa === "perpendicolare_parete_lunga"
        ? 90
        : 0;
  const tone = { uniforme: 0, leggera: 0.045, naturale: 0.1, marcata: 0.18 }[
    f.variazione_tono ?? "leggera"
  ];
  const span = zoom ? 1400 : 3600;
  const gap = f.fuga_larghezza_mm ?? 2;
  const colour =
    f.colore_hex && /^#[a-f0-9]{6}$/i.test(f.colore_hex)
      ? f.colore_hex
      : "#c4b197";
  return (
    <div className="space-y-2 rounded-xl border p-3 text-sm">
      <div className="flex items-center justify-between">
        <strong>
          {seamless
            ? "Superficie continua"
            : rows
              ? "Simulazione della posa"
              : "Riferimento della posa"}
        </strong>
        {!seamless && rows && (
          <button
            type="button"
            className="rounded border px-2 py-1"
            onClick={() => set(!zoom)}
          >
            {zoom ? "Campo intero" : "Ingrandisci"}
          </button>
        )}
      </div>
      {!seamless && !rows ? (
        photo ? (
          <ReferenceThumb
            photo={photo}
            alt={pattern.replaceAll("_", " ")}
            className="mx-auto h-44 w-auto rounded-lg"
          />
        ) : (
          <p>{pattern.replaceAll("_", " ")}</p>
        )
      ) : (
        <svg
          role="img"
          aria-label="Schema indicativo della superficie"
          className="w-full rounded-lg"
          viewBox={"0 0 " + span + " " + span * 0.32}
        >
          <defs>
            <pattern
              id={id}
              patternUnits="userSpaceOnUse"
              width={w * 3}
              height={h * (rows?.length || 1) * 2}
              patternTransform={"rotate(" + angle + ")"}
            >
              {rows &&
                [...rows, ...rows].map((shift, i) =>
                  [-1, 0, 1, 2].map((j) => (
                    <g
                      key={i + "-" + j}
                      transform={
                        "translate(" + (j + shift) * w + " " + i * h + ")"
                      }
                    >
                      <rect width={w} height={h} fill={colour} />
                      <rect
                        width={w}
                        height={h}
                        fill={i % 2 ? "#fff" : "#000"}
                        fillOpacity={(tone * ((j + 3 + i * 2) % 3)) / 2}
                        stroke={joints[f.fuga_colore ?? "tono_su_tono"]}
                        strokeWidth={
                          gap ? Math.max(span / 750, gap) : boards ? 1 : 0
                        }
                      />
                    </g>
                  )),
                )}
            </pattern>
            <linearGradient id={id + "shine"} x2="1" y2=".3">
              <stop stopOpacity=".12" />
              <stop
                offset=".65"
                stopColor="white"
                stopOpacity={f.finitura === "lucido" ? 0.5 : 0.12}
              />
              <stop offset="1" stopOpacity=".08" />
            </linearGradient>
          </defs>
          <rect
            width="100%"
            height="100%"
            fill={seamless ? colour : "url(#" + id + ")"}
          />
          <rect width="100%" height="100%" fill={"url(#" + id + "shine)"} />
        </svg>
      )}
      <p className="text-xs text-muted-foreground">
        {!seamless && rows
          ? "Campo " +
            (span / 1000).toLocaleString("it-IT") +
            " m · " +
            w +
            " × " +
            h +
            " mm · Fuga " +
            gap +
            " mm · Giunti sottili enfatizzati. "
          : ""}
        Colori e resa indicativi.
      </p>
      {companyId && (
        <div className="flex flex-wrap gap-2">
          <button
            className="rounded-md border px-2 py-1"
            type="button"
            disabled={disabled || saved.length >= 5}
            onClick={() => store([...saved, finishOnly(f)])}
          >
            Salva finitura nella scheda ({saved.length}/5)
          </button>
          {saved.map((v, i) => (
            <div className="flex rounded-md bg-muted" key={i}>
              <button
                disabled={disabled}
                className="px-2"
                type="button"
                onClick={() => apply(finishOnly(v as Floor))}
              >
                Applica {v.colore_nome || v.tipo} ·{" "}
                {v.pattern_posa?.replaceAll("_", " ")}
              </button>
              <button
                type="button"
                aria-label={"Elimina finitura " + (i + 1)}
                className="p-2"
                onClick={() => store(saved.filter((_, j) => i !== j))}
              >
                ×
              </button>
            </div>
          ))}
          {warning && (
            <p role="alert">
              Memoria temporanea non disponibile. Le finiture restano solo in
              questa schermata.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
