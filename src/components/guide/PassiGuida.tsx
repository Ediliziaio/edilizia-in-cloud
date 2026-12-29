import { useState } from "react";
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

export function PassiGuida({ passi, momenti, foto }: { passi: string[]; momenti?: Momento[]; foto: Record<number, string> }) {
  const [aperta, apri] = useState<number>();
  return (
    <section aria-label="Come si fa" className="space-y-3">
      <h4 className="text-sm font-semibold">Come si fa</h4>
      <ol className="space-y-4">
        {passi.map((testo, i) => (
          <li key={i} className="space-y-2">
            <p className="flex gap-2.5">
              <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{i + 1}</span>
              <span className="min-w-0 pt-0.5">{testo}</span>
            </p>
            {foto[i] ? (
              <button type="button" className="block w-full cursor-zoom-in" aria-label={`Ingrandisci la schermata del passo ${i + 1}`} onClick={() => apri(i)}>
                <Schermata src={foto[i]} momento={momenti?.[i] ?? null} alt={`Schermata del passo ${i + 1}`} />
              </button>
            ) : momenti?.[i] && <span aria-hidden className="block aspect-video w-full rounded-lg bg-muted" />}
          </li>
        ))}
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
