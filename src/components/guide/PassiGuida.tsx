import { useState } from "react";
import { Check, Play } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { DettaglioGuida } from "@/lib/guide/archivio";

type Momento = NonNullable<DettaglioGuida["schermate"]>[number];

/** La schermata intera, con un cerchio sul punto da premere: il cerchio è vuoto, sotto si legge tutto. */
function Schermata({ src, momento, alt, grande }: { src: string; momento: Momento; alt: string; grande?: boolean }) {
  return (
    <span className="relative mx-auto block w-fit max-w-full">
      <img src={src} alt={alt} className={grande ? "max-h-[85vh] max-w-full" : "max-h-[34rem] max-w-full rounded-lg border"} />
      {momento?.length === 3 && <span aria-hidden className="pointer-events-none absolute aspect-square w-[max(3.6%,1.75rem)] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-orange-500 shadow-[0_0_0_2px_white]"
        style={{ left: `${momento[1] * 100}%`, top: `${momento[2] * 100}%` }} />}
    </span>
  );
}

function leggiFatti(chiave: string): number[] {
  try { return JSON.parse(localStorage.getItem(chiave) ?? "[]"); } catch { return []; }
}

/** I passi spuntati restano su questo dispositivo: chi chiude la guida a metà riparte da dove era. */
export function PassiGuida({ passi, momenti, foto, chiave, vaiAlVideo }: {
  passi: string[]; momenti?: Momento[]; foto: Record<number, string>; chiave: string; vaiAlVideo?: (secondo: number) => void;
}) {
  const [aperta, apri] = useState<number>();
  const [fatti, imposta] = useState(() => leggiFatti(chiave).filter(i => i < passi.length));
  function segna(nuovi: number[]) {
    imposta(nuovi);
    try { localStorage.setItem(chiave, JSON.stringify(nuovi)); } catch { /* memoria piena o spenta */ }
  }
  return (
    <section aria-label="Come si fa" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold">Come si fa</h4>
        {fatti.length === 0 ? <p className="text-xs text-muted-foreground">Premi il numero quando hai fatto un passo</p>
          : <p className="text-xs text-muted-foreground" role="status">{fatti.length} di {passi.length} fatti · <button type="button" className="underline" onClick={() => segna([])}>Ricomincia</button></p>}
      </div>
      <ol className="space-y-4">
        {passi.map((testo, i) => {
          const fatto = fatti.includes(i);
          const momento = momenti?.[i];
          return (
            <li key={i} className="space-y-2">
              <div className="flex gap-2.5">
                <button type="button" aria-pressed={fatto} aria-label={`Passo ${i + 1} fatto`} onClick={() => segna(fatto ? fatti.filter(n => n !== i) : [...fatti, i])}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${fatto ? "bg-emerald-600" : "bg-primary"}`}>
                  {fatto ? <Check aria-hidden className="h-4 w-4" /> : i + 1}
                </button>
                <div className="min-w-0 flex-1 pt-1">
                  <p className={fatto ? "text-muted-foreground" : undefined}>{testo}</p>
                  {momento && vaiAlVideo && !fatto && (
                    <button type="button" className="mt-1 inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary" onClick={() => vaiAlVideo(momento[0])}>
                      <Play aria-hidden className="h-3.5 w-3.5" />Guarda nel video
                    </button>
                  )}
                </div>
              </div>
              {/* Un passo fatto si richiude: per rivedere la schermata basta togliere la spunta. */}
              {!fatto && (foto[i] ? (
                <button type="button" className="block w-full cursor-zoom-in" aria-label={`Ingrandisci la schermata del passo ${i + 1}`} onClick={() => apri(i)}>
                  <Schermata src={foto[i]} momento={momento ?? null} alt={`Schermata del passo ${i + 1}`} />
                </button>
              ) : momento && <span aria-hidden className="block aspect-video w-full rounded-lg bg-muted" />)}
            </li>
          );
        })}
      </ol>
      <Dialog open={aperta !== undefined} onOpenChange={si => !si && apri(undefined)}>
        <DialogContent aria-describedby={undefined} className="w-[96vw] max-w-[96vw] p-3">
          <DialogTitle className="pr-8 text-sm font-medium">{aperta !== undefined && passi[aperta]}</DialogTitle>
          {aperta !== undefined && foto[aperta] && <Schermata grande src={foto[aperta]} momento={momenti?.[aperta] ?? null} alt={`Schermata del passo ${aperta + 1}`} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
