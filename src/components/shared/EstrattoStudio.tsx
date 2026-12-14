import { Capacitor } from "@capacitor/core";
import { useEffect, useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";
import { readPdfPreviewBlob } from "@/lib/pdfPreviewSource";
import { condividiFile } from "@/lib/mobile/condividiFile";
import { type SectionDestinationDocument } from "@/components/preventivi/pdf/sectionDestinations";
import { proposteEstratto } from "@/lib/preventivi/pagineEstratto";
import { estrattoStudio } from "@/lib/preventivi/estrattoStudio";

export function EstrattoStudio({
  doc,
  url,
}: {
  doc: SectionDestinationDocument;
  url: string;
}) {
  const t = useT(),
    [busy, setBusy] = useState(false),
    [voci, setVoci] = useState<number[]>([]);
  const [incomplete, avvisa] = useState(false);
  const [proposte, imposta] = useState<Awaited<
    ReturnType<typeof proposteEstratto>
  > | null>(null);
  useEffect(() => {
    let alive = true;
    // Il genitore ricrea il componente a ogni cambio di URL.
    proposteEstratto(doc)
      .then((lista) => {
        if (!alive) return;
        imposta(lista);
        setVoci(lista.rapida);
      })
      .catch(() => {
        if (alive) avvisa(true);
      });
    return () => {
      alive = false;
    };
  }, [doc]);
  async function scarica() {
    setBusy(true);
    try {
      const b = await readPdfPreviewBlob(url);
      const pdf = await estrattoStudio(
        new Uint8Array(await b.arrayBuffer()),
        voci,
      );
      const blob = new Blob([pdf], { type: "application/pdf" });
      const nome = "Estratto-preventivo.pdf";
      if (Capacitor.isNativePlatform())
        await condividiFile(blob, nome, t("Estratto preventivo"));
      else {
        const a = document.createElement("a");
        const fonte = URL.createObjectURL(blob);
        a.href = fonte;
        a.download = nome;
        a.click();
        setTimeout(() => URL.revokeObjectURL(fonte), 30000);
      }
    } catch {
      toast.error(t("Impossibile creare l’estratto. Controlla l’anteprima."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="my-1 border-y py-1">
      <summary className="cursor-pointer font-medium">
        {t("Crea estratto PDF")} · {voci.length}
      </summary>
      <p className="my-2">
        {t(
          "Seleziona le pagine da includere. Controlla che il totale e le esclusioni siano leggibili per intero. Per la firma resta valido solo il documento completo.",
        )}
      </p>
      {incomplete && (
        <p role="alert">
          {t(
            "Seleziona le pagine a mano. Non è stato possibile verificare tutte le sezioni.",
          )}
        </p>
      )}
      {proposte && (
        <div className="mb-2 flex flex-wrap gap-1">
          {"tecnica" in proposte && Array.isArray(proposte.tecnica) && (
            <button
              className="rounded border bg-muted px-2 py-1"
              disabled={busy}
              type="button"
              onClick={() => setVoci(proposte.tecnica as number[])}
            >
              {t("Tecnica")} · {proposte.tecnica.length}
            </button>
          )}
          {(["rapida", "commerciale", "premium"] as const).map((k) => (
            <button
              type="button"
              className="rounded border bg-muted px-2 py-1"
              key={k}
              disabled={busy}
              onClick={() => setVoci(proposte[k])}
            >
              {t(
                {
                  rapida: "Rapida",
                  commerciale: "Commerciale",
                  premium: "Premium",
                }[k],
              )}{" "}
              · {proposte[k].length}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1">
        {Array.from({ length: doc.numPages }, (_, i) => i + 1).map((n) => (
          <button
            type="button"
            key={n}
            aria-pressed={voci.includes(n)}
            disabled={busy}
            className="rounded border px-2 py-1 aria-pressed:border-teal-700 aria-pressed:bg-teal-800 aria-pressed:text-white"
            onClick={() =>
              setVoci((old) =>
                old.includes(n) ? old.filter((x) => x !== n) : [...old, n],
              )
            }
          >
            {n}
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={!voci.length || busy}
        className="my-2 font-semibold text-teal-800 disabled:opacity-50"
        onClick={() => void scarica()}
      >
        {busy ? t("Preparazione…") : t("Scarica estratto")}
      </button>
    </details>
  );
}
