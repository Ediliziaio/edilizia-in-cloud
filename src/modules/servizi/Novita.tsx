import {
  ArrowRight,
  FileCheck2,
  Download,
  MessageCircle,
  Clock3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { Richiesta, Scarica } from "./modello";
export function Novita({
  richieste,
  apri,
  scarica,
}: {
  richieste: Richiesta[];
  apri: (id: string) => void;
  scarica: Scarica;
}) {
  const ordine = [...richieste].sort(
    (a, b) => (b.eventi.at(-1)?.id ?? 0) - (a.eventi.at(-1)?.id ?? 0),
  );
  const risposte = ordine.filter((r) =>
    ["Preventivo inviato", "In attesa"].includes(r.stato),
  );
  const aperte = ordine.filter((r) =>
    [
      "Ricevuta",
      "In valutazione",
      "Accettata",
      "In lavorazione",
      "In attesa di pagamento",
    ].includes(r.stato),
  );
  const r = risposte[0] ?? aperte[0];
  const consegna = ordine.find(
    (a) =>
      a.stato === "Consegnata" &&
      a.eventi.some((e) => e.tipo === "consegna" && e.documento),
  );
  const file =
    consegna &&
    [...consegna.eventi]
      .reverse()
      .find((e) => e.tipo === "consegna" && e.documento);
  if (!r && !file) return null;
  const Icona = risposte.length ? MessageCircle : Clock3;
  const titolo = (a: Richiesta) =>
    [a.titolo, a.cantiere || a.voce].filter(Boolean).join(" · ");
  return (
    <Card className="grid overflow-hidden text-sm md:grid-flow-col md:auto-cols-fr md:divide-x">
      {r && (
        <button
          className="flex min-w-0 items-center gap-3 p-4 text-left transition-colors hover:bg-muted/60"
          onClick={() => apri(r.id)}
        >
          <span className="rounded-xl bg-orange-100 p-2 text-orange-700 dark:bg-orange-950 dark:text-orange-300">
            <Icona className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-muted-foreground">
              {risposte.length ? "Da verificare" : "Pratiche aperte"} ·{" "}
              {risposte.length || aperte.length}
            </div>
            <p className="truncate font-semibold">{titolo(r)}</p>
            <p className="text-xs">{r.stato}</p>
          </div>
          <ArrowRight className="size-4 shrink-0" />
        </button>
      )}
      {consegna && file && (
        <div className="flex min-w-0 items-center gap-3 p-4">
          <span className="rounded-xl bg-emerald-100 p-2 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            <FileCheck2 className="size-5" />
          </span>
          <button
            onClick={() => apri(consegna.id)}
            className="min-w-0 flex-1 text-left hover:underline"
          >
            <div className="text-xs font-medium text-muted-foreground">
              Ultima consegna ·{" "}
              {new Date(file.data).toLocaleDateString("it-IT")}
            </div>
            <p className="truncate font-semibold">{titolo(consegna)}</p>
            <p className="truncate text-xs">{file.file}</p>
          </button>
          <Button
            variant="outline"
            size="sm"
            aria-label={"Scarica " + file.file}
            onClick={() => void scarica(file.documento!)}
          >
            <Download />
            <span className="hidden sm:inline">Scarica</span>
          </Button>
        </div>
      )}
    </Card>
  );
}
