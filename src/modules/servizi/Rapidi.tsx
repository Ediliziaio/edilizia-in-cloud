import {
  FileSearch,
  MapPinned,
  ChartColumn,
  Building2,
  ShieldCheck,
  FileSignature,
  ChevronRight,
  Zap,
} from "lucide-react";
import { prezzo, type Scheda } from "./modello";
const scorciatoie = [
  ["visure", "Visura camerale ordinaria", "Visura camerale", FileSearch],
  ["visure", "Visura catastale", "Visura catastale", MapPinned],
  ["visure", "Bilancio aziendale", "Bilancio aziendale", ChartColumn],
  ["rischio", "Verifica partita IVA", "Verifica partita IVA", ShieldCheck],
  ["rischio", "Report aziendale", "Report aziendale", Building2],
  ["invii", "Firma elettronica avanzata", "Firma elettronica", FileSignature],
] as const;
export function Rapidi({
  schede,
  apri,
}: {
  schede: Scheda[];
  apri: (id: string, voce?: string) => void;
}) {
  const api = schede.filter((s) => s.modalita === "API");
  if (!api.length) return null;
  const voci = scorciatoie.flatMap(([id, voce, titolo, Icona]) => {
    const s = api.find((x) => x.id === id && x.opzioni.includes(voce));
    return s ? [{ s, voce, titolo, Icona }] : [];
  });
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Zap className="size-5 text-orange-600" />
          Servizi rapidi
        </h2>
        <span className="text-xs text-muted-foreground">
          Prova locale · Nessun ordine esterno
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {voci.map(({ s, voce, titolo, Icona }) => (
          <button
            key={voce}
            type="button"
            onClick={() => apri(s.id, voce)}
            className="group flex items-center gap-3 rounded-xl border bg-card p-3 text-left shadow-sm transition hover:border-orange-300 hover:shadow-md motion-safe:hover:-translate-y-0.5"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-orange-50 text-orange-700 dark:bg-orange-950 dark:text-orange-300">
              <Icona className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <strong className="block text-sm">{titolo}</strong>
              <span className="text-xs text-muted-foreground">
                {prezzo(s, voce)}
                {s.tempi && " · " + s.tempi}
              </span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground group-hover:text-orange-600" />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <span className="text-muted-foreground">
          {[...new Set(api.map((s) => s.fornitore).filter(Boolean))].join(
            " · ",
          )}
        </span>
        {api.map((s) => (
          <button
            key={s.id}
            onClick={() => apri(s.id)}
            className="font-medium hover:underline"
          >
            {s.titolo} ↗
          </button>
        ))}
      </div>
    </section>
  );
}
