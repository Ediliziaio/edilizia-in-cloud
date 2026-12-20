import { useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { readLocalTemplateImage } from "@/lib/moduli-vendita/localTemplateImage";
import {
  tavoleStudio,
  paginaTavola,
  urlTavola,
  type TavolaStudio,
} from "@/lib/moduli-vendita/tavoleStudio";
import type { PaginaLibera } from "./pdf/ordineCapitoli";

type Pagina = Omit<PaginaLibera, "id">;
async function coppia(foto: string[]) {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 780;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error();
  ctx.fillStyle = "#f1f3f2";
  ctx.fillRect(0, 0, 1600, 780);
  for (const [i, src] of foto.entries()) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const scala = Math.min(790 / img.naturalWidth, 780 / img.naturalHeight);
    const w = img.naturalWidth * scala,
      h = img.naturalHeight * scala;
    ctx.drawImage(img, i * 810 + (790 - w) / 2, (780 - h) / 2, w, h);
  }
  return canvas.toDataURL("image/jpeg", 0.88);
}
export function LibreriaStudio({
  aggiungi,
}: {
  aggiungi: (p: Pagina) => void;
}) {
  const t = useT(),
    [foto, setFoto] = useState(["", ""]),
    [busy, setBusy] = useState(false),
    [errore, setErrore] = useState("");
  const esegui = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErrore("");
    try {
      await fn();
    } catch {
      setErrore(t("Immagine non disponibile. Riprova con un altro file."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="rounded-lg border p-3 text-xs">
      <summary className="cursor-pointer font-medium">
        {t("Tavole tecniche e prima/dopo")}
      </summary>
      <fieldset className="mt-3 space-y-3" disabled={busy}>
        <p>
          {t(
            "Scegli una tavola illustrativa. Puoi cambiare il testo prima di salvare.",
          )}
        </p>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
          {(Object.keys(tavoleStudio) as TavolaStudio[]).map((id) => (
            <button
              type="button"
              className="overflow-hidden rounded-md border text-left hover:border-teal-700"
              key={id}
              onClick={() =>
                void esegui(async () => {
                  const r = await fetch(urlTavola(id));
                  if (!r.ok) throw Error();
                  const blob = await r.blob();
                  if (!blob.type.startsWith("image/")) throw Error();
                  const fotoUrl = await readLocalTemplateImage(
                    new File([blob], id + ".jpg", { type: "image/jpeg" }),
                  );
                  aggiungi(paginaTavola(id, fotoUrl));
                })
              }
            >
              <img src={urlTavola(id)} loading="lazy" alt="" />
              <span className="block p-2">{t(tavoleStudio[id][0])}</span>
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {[t("Prima"), t("Dopo")].map((nome, i) => (
            <label key={nome} className="min-w-0 font-medium">
              {nome}
              <input
                disabled={busy}
                className="my-1 block w-full"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file)
                    void esegui(async () => {
                      const src = await readLocalTemplateImage(file);
                      setFoto((old) => old.map((v, k) => (i === k ? src : v)));
                    });
                }}
              />
              {foto[i] && (
                <img
                  alt={nome}
                  src={foto[i]}
                  className="h-24 w-full object-contain"
                />
              )}
            </label>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          disabled={busy || foto.some((x) => !x)}
          onClick={() =>
            void esegui(async () => {
              const fotoUrl = await coppia(foto);
              aggiungi({
                titolo: "Prima e *dopo*",
                occhiello: "Il progetto",
                fotoUrl,
                didascalia:
                  "A sinistra, lo stato iniziale. A destra, il risultato.",
                testoHtml: null,
              });
              setFoto(["", ""]);
            })
          }
        >
          {t("Inserisci confronto fotografico")}
        </Button>
        {errore && <p role="alert">{errore}</p>}
      </fieldset>
    </details>
  );
}
