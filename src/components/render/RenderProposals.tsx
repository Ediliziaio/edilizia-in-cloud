import { useState } from "react";
import type { RenderStoredSession } from "@/lib/render/renderSessionData";
import { RenderPdfDownloadButton } from "./RenderPdfDownloadButton";
export function quoteAmount(raw: string) {
  if (!raw.trim()) return "Su richiesta";
  if (!/^\d{1,8}([.,]\d{1,2})?$/.test(raw.trim())) return null;
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
  }).format(Number(raw.replace(",", ".")));
}
export function RenderProposals({
  current,
  before,
  sessions,
}: {
  current: string;
  before?: string | null;
  sessions: RenderStoredSession[];
}) {
  const [rows, set] = useState<
    Record<string, { name: string; price: string; description: string }>
  >({});
  const urls = Array.from(
    new Set([current, ...sessions.flatMap((s) => s.results)]),
  );
  if (urls.length < 2) return null;
  const selected = urls.filter((url) => Object.hasOwn(rows, url));
  const times = sessions.flatMap((s) =>
    s.evidence ? [s.evidence.durationMs] : [],
  );
  const valid =
    selected.length >= 2 &&
    selected.every(
      (url) => quoteAmount(rows[url].price) && rows[url].name.trim(),
    );
  return (
    <details className="space-y-3 rounded-xl border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        Proposta al cliente · {urls.length} immagini
      </summary>
      <p>
        {sessions.length} sessioni caricate ·{" "}
        {sessions.filter((s) => s.verdict === "verified").length} verificate ·{" "}
        {sessions.filter((s) => s.verdict === "review").length} da rivedere ·{" "}
        {
          sessions.filter((s) => !s.verdict || s.verdict === "unavailable")
            .length
        }{" "}
        senza esito
        {times.length > 0 &&
          " · Tempo medio " +
            Math.round(times.reduce((a, b) => a + b, 0) / times.length / 1000) +
            " s su " +
            times.length}
      </p>
      <p>
        Scegli due o tre alternative. Inserisci i prezzi del preventivo al netto
        dell’IVA oppure lascia vuoto per indicare “Su richiesta”. I valori
        restano qui fino alla chiusura della pagina.
      </p>
      <div className="grid max-h-96 gap-3 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
        {urls.map((url, i) => {
          const row = Object.hasOwn(rows, url) ? rows[url] : undefined;
          const patch = (data: Partial<(typeof rows)[string]>) =>
            set({ ...rows, [url]: { ...rows[url], ...data } });
          return (
            <div key={url} className="space-y-2 rounded-lg border p-2">
              <label className="block cursor-pointer">
                <img
                  alt=""
                  src={url}
                  loading="lazy"
                  className="mb-2 h-28 w-full rounded-md object-contain"
                />
                <input
                  type="checkbox"
                  checked={!!row}
                  disabled={!row && selected.length >= 3}
                  onChange={() => {
                    if (row) {
                      const next = { ...rows };
                      delete next[url];
                      set(next);
                    } else
                      patch({
                        name: "Soluzione " + (i + 1),
                        description: "",
                        price: "",
                      });
                  }}
                />{" "}
                Variante {i + 1}
              </label>
              {row && (
                <>
                  <input
                    className="w-full rounded border p-2"
                    aria-label="Nome proposta"
                    maxLength={22}
                    placeholder="Es. Premium"
                    value={row.name}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                  <textarea
                    className="w-full rounded border p-2"
                    maxLength={120}
                    placeholder="Materiali e lavorazioni"
                    value={row.description}
                    onChange={(e) => patch({ description: e.target.value })}
                  />
                  <input
                    className="w-full rounded border p-2"
                    inputMode="decimal"
                    placeholder="Euro IVA esclusa"
                    value={row.price}
                    onChange={(e) => patch({ price: e.target.value })}
                  />
                  {quoteAmount(row.price) === null && (
                    <p role="alert">Usa un importo come 1200,50.</p>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      {valid && (
        <div className="flex flex-wrap gap-2">
          <RenderPdfDownloadButton
            allowQuote
            allowMobile
            beforeUrl={before}
            afterUrl={selected[0]}
            filename="soluzioni"
            title="Proposta di intervento"
            label="PDF delle soluzioni"
            proposals={selected.map((url) => ({
              ...rows[url],
              url,
              amount: quoteAmount(rows[url].price)!,
            }))}
          />
        </div>
      )}
    </details>
  );
}
