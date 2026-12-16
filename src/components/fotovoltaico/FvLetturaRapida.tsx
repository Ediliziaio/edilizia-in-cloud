import { useState } from "react";
import { leggiBollettaDeterministica } from "../../../supabase/functions/_shared/fvBollette";
import { Button } from "@/components/ui/button";

export function FvLetturaRapida({ onUsa }: { onUsa: (n: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [kwh, setKwh] = useState<number | null>(null);
  async function leggi(file: File) {
    setKwh(null);
    setMsg("");
    if (
      !file.size ||
      file.size > 20 * 1024 * 1024 ||
      !/\.pdf$/i.test(file.name)
    ) {
      setMsg("Scegli un PDF fino a 20 MB.");
      return;
    }
    setBusy(true);
    try {
      const pdf = await import("pdfjs-dist");
      pdf.GlobalWorkerOptions.workerSrc = (
        await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
      ).default;
      const task = pdf.getDocument({ data: await file.arrayBuffer() });
      try {
        const doc = await task.promise;
        if (doc.numPages > 40) {
          setMsg("Oltre 40 pagine. Usa l’analisi completa.");
          return;
        }
        const pages = [];
        for (let page = 1; page <= doc.numPages; page++) {
          const p = await doc.getPage(page);
          const content = await p.getTextContent();
          pages.push({
            page,
            text: content.items
              .map((i) => ("str" in i ? i.str : ""))
              .join(" ")
              .replace(/\s+/g, " "),
          });
        }
        const r = leggiBollettaDeterministica(pages);
        const pods = new Set(
          pages.flatMap(
            (p): string[] => p.text.toUpperCase().match(/\bIT\d{3}E\d{8,9}\b/g) ?? [],
          ),
        );
        if (pods.size > 1 || !r.consumo_annuo_kwh) {
          setMsg(
            "Consumo annuo non identificato con certezza. Inseriscilo a mano o usa l’analisi completa.",
          );
          return;
        }
        setKwh(r.consumo_annuo_kwh);
        setMsg(
          file.name +
            " · pagina " +
            r.pagine.consumo_annuo_kwh +
            " · " +
            r.consumo_annuo_kwh.toLocaleString("it-IT") +
            " kWh/anno",
        );
      } finally {
        await task.destroy();
      }
    } catch {
      setMsg("PDF non leggibile. Verifica che sia integro e senza password.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
      <div>
        <strong className="text-sm">Lettura rapida</strong>
        <p className="text-xs text-slate-600">
          Solo consumo annuo · PDF con testo fino a 20 MB · il file resta sul
          dispositivo
        </p>
      </div>
      <label className="relative cursor-pointer overflow-hidden rounded-lg bg-emerald-800 px-4 py-2 text-sm text-white focus-within:ring-2">
        {busy ? "Lettura…" : "Leggi bolletta PDF"}
        <input
          className="absolute inset-0 w-full cursor-pointer opacity-0"
          type="file"
          accept="application/pdf"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void leggi(f);
          }}
        />
      </label>
      {msg && (
        <div
          role="status"
          className="flex w-full flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm"
        >
          <span className="break-all">{msg}</span>
          {kwh && (
            <Button
              type="button"
              onClick={() => {
                onUsa(kwh);
                setKwh(null);
                setMsg(
                  "Consumo inserito. Controlla il costo per kWh, rimasto invariato.",
                );
              }}
            >
              Usa consumo annuo
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
