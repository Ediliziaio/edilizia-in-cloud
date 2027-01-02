import type { CSSProperties } from "react";

// Privilegia il lato libero, così anche il menu sotto un campo può aprirsi.
export function posizioneGuida(box: DOMRect | undefined, width: number, height: number, piede: number): {scheda: CSSProperties; freccia?: CSSProperties} {
  const w = Math.min(364, width - 24);
  const fondo = height - Math.max(12, piede);
  const base: CSSProperties = { width: w, maxHeight: Math.max(100, fondo - 12) };
  if (!box || box.bottom <= 0 || box.top >= height || box.right <= 0 || box.left >= width) {
    return { scheda: { ...base, bottom: Math.max(12, piede), left: 12 }, freccia: undefined };
  }
  const destra = width - box.right >= w + 36;
  if (destra || box.left >= w + 36) {
    const left = destra ? box.right + 24 : box.left - 24 - w;
    const y = Math.max(0, Math.min(height, box.top + box.height / 2));
    const top = Math.max(12, Math.min(y - 72, fondo - 275));
    return {
      scheda: { ...base, top, left, maxHeight: Math.max(100, fondo-top) },
      freccia: { left: destra ? left - 8 : left + w - 8, top: Math.max(top+16, Math.min(top+128, y-8)) },
    };
  }
  const left = Math.max(12, Math.min(box.left, width - w - 12));
  const sopra = box.top - 12 > fondo - box.bottom;
  const spazio = sopra ? box.top - 12 : fondo - box.bottom;
  const verticale = sopra ? { bottom: height - box.top + 22 } : { top: box.bottom + 22 };
  return {
    scheda: { ...base, left, maxHeight: Math.max(104, spazio - 22),
      ...(spazio > 126 ? verticale : sopra ? {top:12} : {bottom:height-fondo}) },
    freccia: spazio > 126 ? {left: Math.min(left+w-32, Math.max(left+16, box.left+Math.min(50,box.width/2)-8)),
      top: sopra ? box.top-30 : box.bottom+14} : undefined,
  };
}
