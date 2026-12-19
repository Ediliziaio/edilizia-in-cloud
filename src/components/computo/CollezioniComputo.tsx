import { useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ModelloComputo } from "@/lib/computo/modelloComputo";
import { fontDelDocumento } from "@/lib/computo/fontDocumento";

export const collezioni = [
  ["Architettura", "#343c40", "garamond", "lato", "cornice", 38],
  ["Editoriale", "#8b4937", "ptserif", "lato", "editoriale", 36],
  ["Tecnico", "#30485e", "ptsans", "helvetica", "fascia", 28],
  ["Corporate", "#183661", "lato", "carlito", "colonna", 32],
  ["Naturale", "#386456", "caladea", "lato", "diagonale", 35],
  ["Minimal", "#22272a", "helvetica", "helvetica", "sobria", 30],
] as const;
export function CollezioniComputo({
  m,
  cambia,
}: {
  m: ModelloComputo;
  cambia: (v: Partial<ModelloComputo>) => void;
}) {
  const t = useT();
  const [iniziale, salva] = useState<Partial<ModelloComputo> | null>(null);
  function applica(patch: Partial<ModelloComputo>) {
    const prima = Object.fromEntries(
      (Object.keys(patch) as (keyof ModelloComputo)[]).map((k) => [k, m[k]]),
    );
    salva((prev) => ({ ...prima, ...prev }));
    cambia(patch);
  }
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
        <h3 className="text-xs font-semibold">{t("Collezioni grafiche")}</h3>
        {iniziale && (
          <button
            type="button"
            className="py-1 text-xs text-teal-800 hover:underline"
            onClick={() => {
              cambia(iniziale);
              salva(null);
            }}
          >
            {t("Ripristina stile iniziale")}
          </button>
        )}
        <button
          type="button"
          className="py-1 text-xs font-medium text-teal-800 hover:underline"
          onClick={() => applica({ colorePrimario: "" })}
        >
          {t("Usa il colore aziendale")}
        </button>
      </div>
      <div
        className="grid gap-1.5"
        style={{
          gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,128px),1fr))",
        }}
      >
        {collezioni.map(
          ([
            label,
            colorePrimario,
            fontTitoli,
            fontFamiglia,
            copertina,
            dimensioneTitolo,
          ]) => {
            const active =
              m.colorePrimario === colorePrimario &&
              m.fontTitoli === fontTitoli &&
              m.fontFamiglia === fontFamiglia &&
              m.copertina === copertina &&
              m.dimensioneTitolo === dimensioneTitolo;
            return (
              <button
                type="button"
                key={label}
                aria-pressed={active}
                onClick={() =>
                  applica({
                    colorePrimario,
                    fontFamiglia,
                    fontTitoli,
                    copertina,
                    dimensioneTitolo,
                    modelloOffertaId: null,
                  })
                }
                className="flex min-h-11 items-center gap-2 rounded-lg border bg-white px-2 py-1 text-left hover:border-slate-400 aria-pressed:border-teal-700 aria-pressed:ring-1 aria-pressed:ring-teal-700"
              >
                <span
                  aria-hidden
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-lg"
                  style={{
                    background: colorePrimario + "16",
                    color: colorePrimario,
                    fontFamily: fontDelDocumento(fontTitoli)?.css,
                  }}
                >
                  Aa
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium">{t(label)}</span>
                  <span className="block text-[10px] text-slate-500">
                    {fontDelDocumento(fontTitoli)?.nome}
                  </span>
                </span>
              </button>
            );
          },
        )}
      </div>
    </div>
  );
}
