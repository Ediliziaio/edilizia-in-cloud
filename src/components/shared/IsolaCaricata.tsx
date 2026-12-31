import { type ComponentType, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PillIslandProps } from "@/components/ui/pill-island";

/**
 * Se il pezzo dell'isola non si carica (rete debole, versione appena cambiata)
 * telefonata e registrazione devono restare governabili: nome, stato e tasti.
 */
function PannelloEssenziale({
  call,
  onAccept,
  onHangup,
  labels,
}: PillIslandProps) {
  if (!call) return null;
  const arrivo = call.phase === "incoming";
  const registra = call.phase === "recording";
  return (
    <div className="pointer-events-auto flex w-72 items-center gap-2 rounded-2xl border border-primary/30 bg-accent p-3 text-accent-foreground shadow-lg">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{call.name}</p>
        <p className="text-xs">{call.time ?? call.note}</p>
      </div>
      {(arrivo || registra) && (
        <Button type="button" size="sm" onClick={onAccept}>
          {labels.accept}
        </Button>
      )}
      {(!registra || onHangup) && (
        <Button type="button" size="sm" variant="destructive" onClick={onHangup}>
          {arrivo || registra ? labels.decline : labels.hangup}
        </Button>
      )}
    </div>
  );
}

/** L'isola, con le sue animazioni scaricate solo quando `serve`. */
export function IsolaCaricata({
  serve,
  ...props
}: PillIslandProps & { serve: boolean }) {
  const [Isola, setIsola] =
    useState<ComponentType<PillIslandProps>>(() => PannelloEssenziale);
  useEffect(() => {
    if (!serve) return;
    let vivo = true;
    import("@/components/ui/pill-island")
      .then((m) => {
        if (vivo) setIsola(() => m.PillIsland);
      })
      .catch(() => {
        /* resta il pannello essenziale */
      });
    return () => {
      vivo = false;
    };
  }, [serve]);
  return <Isola {...props} />;
}
