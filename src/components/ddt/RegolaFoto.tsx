import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { mimeDocumentoOcr } from "../../../shared/documenti/formati";
import { intero, valido, type Angoli } from "@/lib/scanner/foglio";
import { anteprima, manuale } from "@/lib/scanner/scansione";

type Props = {
  file: File;
  copia?: File | null;
  scegli: (file: File | null | undefined) => void;
};

export function RegolaFoto(props: Props) {
  const t = useT(),
    [open, setOpen] = useState(false);
  if (
    !mimeDocumentoOcr(props.file).startsWith("image/") ||
    typeof createImageBitmap !== "function"
  )
    return null;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label={t("Regola foto") + " " + props.file.name}
      >
        {props.copia
          ? t("Ritagliata")
          : props.copia === null
            ? t("Intera")
            : t("Regola foto")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <Editor
            {...props}
            scegli={(f) => {
              props.scegli(f);
              setOpen(false);
            }}
          />
        )}
      </Dialog>
    </>
  );
}
function Editor({ file, scegli, copia }: Props) {
  const t = useT(),
    [src, setSrc] = useState(""),
    [q, setQ] = useState<Angoli>(intero),
    [ombre, setOmbre] = useState(false);
  const [risultato, setRisultato] = useState<File | null>(copia ?? null),
    foto = useRef<HTMLImageElement>(null),
    [errore, setErrore] = useState(false),
    [busy, setBusy] = useState(false);
  const sessione = useRef<AbortController | null>(null);
  useEffect(() => {
    const c = new AbortController();
    sessione.current = c;
    void anteprima(file)
      .then((p) => {
        if (!c.signal.aborted) {
          setSrc(p.url);
          setQ(p.angoli ?? intero);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setErrore(true);
      });
    return () => c.abort();
  }, [file]);
  useEffect(() => {
    if (!risultato || !foto.current) return;
    const u = URL.createObjectURL(risultato);
    foto.current.src = u;
    return () => URL.revokeObjectURL(u);
  }, [risultato]);
  function sposta(i: number, x: number, y: number) {
    const next = [...q] as Angoli;
    next[i] = {
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
    };
    setQ(next);
  }
  async function prepara() {
    setBusy(true);
    setErrore(false);
    try {
      setRisultato(await manuale(file, q, ombre, sessione.current?.signal));
    } catch {
      setErrore(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent className="max-w-lg max-h-[92dvh] overflow-y-auto">
      <DialogTitle>{t("Regola foto")}</DialogTitle>
      <DialogDescription>
        {t(
          "Controlla che si vedano tutte le righe. Solo la copia per la lettura viene modificata.",
        )}
      </DialogDescription>
      {errore && (
        <p role="alert">
          {t("Non riesco a preparare la foto. Puoi usare l’originale.")}
        </p>
      )}
      {risultato ? (
        <>
          <img
            className="mx-auto max-h-[50dvh] object-contain"
            ref={foto}
            alt={t("Anteprima della scansione")}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRisultato(null)}
            >
              {t("Modifica")}
            </Button>
            <Button type="button" onClick={() => scegli(risultato)}>
              {t("Usa scansione")}
            </Button>
          </div>
        </>
      ) : src ? (
        <>
          <p className="text-sm">
            {t("Trascina i quattro angoli del foglio o usa le frecce.")}
          </p>
          <div className="p-5">
            <div className="relative mx-auto w-fit">
              <img
                draggable={false}
                src={src}
                alt={t("Foto originale")}
                className="block max-h-[42dvh] max-w-full"
              />
              <svg
                className="absolute inset-0 size-full pointer-events-none"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <polygon
                  points={q
                    .map((p) => [p.x * 100, p.y * 100].join(","))
                    .join(" ")}
                  fill="#14b8a622"
                  stroke={valido(q) ? "#0d9488" : "#dc2626"}
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              {q.map((p, i) => (
                <button
                  type="button"
                  key={i}
                  aria-label={t("Angolo") + " " + (i + 1)}
                  disabled={busy}
                  className="absolute grid place-items-center size-10 -translate-x-1/2 -translate-y-1/2 touch-none"
                  style={{ left: p.x * 100 + "%", top: p.y * 100 + "%" }}
                  onPointerDown={(e) =>
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }
                  onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      const r =
                        e.currentTarget.parentElement!.getBoundingClientRect();
                      sposta(
                        i,
                        (e.clientX - r.left) / r.width,
                        (e.clientY - r.top) / r.height,
                      );
                    }
                  }}
                  onKeyDown={(e) => {
                    if (
                      ![
                        "ArrowRight",
                        "ArrowLeft",
                        "ArrowUp",
                        "ArrowDown",
                      ].includes(e.key)
                    )
                      return;
                    e.preventDefault();
                    sposta(
                      i,
                      p.x +
                        (e.key === "ArrowRight"
                          ? 0.01
                          : e.key === "ArrowLeft"
                            ? -0.01
                            : 0),
                      p.y +
                        (e.key === "ArrowDown"
                          ? 0.01
                          : e.key === "ArrowUp"
                            ? -0.01
                            : 0),
                    );
                  }}
                >
                  <span className="size-5 rounded-full bg-teal-600 border-2 border-white shadow" />
                </button>
              ))}
            </div>
          </div>
          {!valido(q) && (
            <p role="alert">
              {t(
                "Allarga il ritaglio e controlla che i bordi non si incrocino.",
              )}
            </p>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={ombre}
              disabled={busy}
              onChange={(e) => setOmbre(e.target.checked)}
            />
            {t("Attenua le ombre")}
          </label>
          <Button
            type="button"
            disabled={!valido(q) || busy}
            onClick={() => void prepara()}
          >
            {busy ? t("Preparazione…") : t("Anteprima")}
          </Button>
        </>
      ) : (
        !errore && <p role="status">{t("Cerco i bordi…")}</p>
      )}
      <div className="flex flex-wrap gap-1">
        <Button type="button" variant="ghost" onClick={() => scegli(null)}>
          {t("Usa originale")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => scegli(undefined)}>
          {t("Automatico")}
        </Button>
      </div>
    </DialogContent>
  );
}
