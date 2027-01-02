import type { CSSProperties } from "react";

/** Il foro è trasparente agli eventi, anche per selezione del testo e tastiera. */
export function LuceGuida({ box, freccia }: { box: DOMRect; freccia?: CSSProperties }) {
  if (box.bottom <= 0 || box.top >= innerHeight || box.left >= innerWidth || box.right <= 0) return null;
  return <>
    <div aria-hidden data-silvio-luce className="pointer-events-none fixed z-[60] rounded-xl" style={{
      top: box.top-6, left: box.left-6, width: box.width+12, height: box.height+12,
      boxShadow: "0 0 0 3px #ff8529, 0 0 0 6px #ffffff90, 0 0 0 150vmax rgba(12,30,54,.40)",
    }} />
    {freccia && <span aria-hidden className="pointer-events-none fixed z-[72] size-4 rotate-45 bg-background" style={freccia} />}
  </>;
}
